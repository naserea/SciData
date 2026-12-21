/**
 * Quantitative Membrane Optimisation Engines:
 *  1. Total Membrane Percentage / DES Concentration Regression & Region Detection
 *     (Linear, Quadratic, Cubic [only when justified], Nonlinear Gaussian-peak &
 *      Asymptotic saturation; exact PRESS Pred R², AICc, 95% CI/PI bands,
 *      strict separation of Observed vs Interpolated Model-Predicted Optimum)
 *  2. Mixture Design Generator (Simplex-Lattice & Simplex-Centroid — blank response cells)
 *     + Strict Mixture Constraint Validator + Scheffé Canonical Polynomial Models
 *  3. DES-Specific Comparison (DES1 vs DES3 vs custom DES vs conventional gel membranes)
 *  4. Multi-Response Membrane Performance Ranking (Derringer–Suich composite desirability,
 *     individual rankings, weights, constraints, CLD tie disclosure, Pareto frontier)
 *  5. Extraction Recovery (%), Enrichment Factor (EF), and Volume Calculator
 *     with strict dimensional consistency checks & batch dataset calculation
 *  6. Auto-detection of EME membrane dataset columns & 4-part Scientific Report Builder
 */

import { fSurvival, tCriticalTwoSided, tPValueTwoSided } from '../stats/distributions';
import { matInverse, matMul, matTranspose, matVec } from '../stats/regression';
import { describe, mean, sd, type DescriptiveStats } from '../stats/tests';
import { profileColumns } from '../ingest/csvParser';
import type { DataTableAsset, DatasetRow, ScientificTableOutput } from '../types';
import {
  formatDesMolarRatio,
  isDesLabel,
  matchMembraneLabel,
  resolveMembraneColor,
} from './membraneLibrary';
import { runMembraneScreening, type MembraneScreeningResult } from './membraneStats';
import type {
  MembraneColumnMapping,
  MembraneFormulation,
  MembraneWorkspaceState,
  MultiplicityCorrection,
  RankingCriterionConfig,
} from './types';

// ---------------------------------------------------------------------------
// 1. Auto-detect membrane columns from an uploaded dataset
// ---------------------------------------------------------------------------

export function autoDetectMembraneMapping(table: DataTableAsset | null): MembraneColumnMapping {
  if (!table) return {};
  const cols = table.columns;
  const pick = (patterns: RegExp[], kindFilter?: 'num' | 'cat'): string | undefined => {
    for (const p of patterns) {
      const found = cols.find((c) => {
        if (!p.test(c)) return false;
        const prof = table.profiles.find((pr) => pr.name === c);
        if (!prof) return true;
        if (kindFilter === 'num')
          return (
            prof.kind === 'continuous' ||
            prof.kind === 'ordinal' ||
            (prof.kind === 'binary' && prof.min !== undefined)
          );
        if (kindFilter === 'cat')
          return (
            prof.kind === 'categorical' ||
            prof.kind === 'text' ||
            (prof.kind === 'binary' && prof.min === undefined)
          );
        return true;
      });
      if (found) return found;
    }
    return undefined;
  };

  const membraneCol = pick(
    [/membrane[\s_]*(type|name|formulation|model|id)?$/i, /^formulation$/i, /^membrane$/i, /^group$/i],
    'cat'
  );
  const desConcCol = pick(
    [/des[\s_]*(conc|pct|percent|%)/i, /deep[\s_]*eutectic.*(conc|%)/i],
    'num'
  );
  const membraneConcCol = pick(
    [
      /total[\s_]*membrane[\s_]*(conc|pct|percent|%)/i,
      /membrane[\s_]*(conc|pct|percent|%)/i,
      /gel[\s_]*(conc|pct|percent|%)/i,
      /agarose[\s_]*(conc|pct|percent|%)/i,
      /^ag[\s_]*(conc|pct|percent|%)$/i,
    ],
    'num'
  );
  const desTypeCol = pick([/des[\s_]*(type|system|name|id|formulation)/i], 'cat');
  const replicateCol = pick([/^rep(licate)?[\s_]*(id|no|#)?$/i, /^run[\s_]*(id|no)?$/i]);
  const analyteCol = pick([/^analyte$/i, /^compound$/i, /^drug$/i], 'cat');
  const batchCol = pick([/^batch$/i, /^block$/i, /^day$/i], 'cat');
  const recoveryCol = pick([/recovery/i, /^er[\s_]*(\(%|pct)?/i], 'num');
  const efficiencyCol = pick([/efficiency/i, /^ee[\s_]*(\(%|pct)?/i], 'num');
  const efCol = pick([/enrichment/i, /^ef(\b|_|\s)/i], 'num');
  const signalCol = pick([/signal|peak[\s_]*area|intensity|absorbance|response|height/i], 'num');
  const cInitialCol = pick([/^c[\s_]*(0|init|initial|donor|sample)/i, /initial[\s_]*conc/i, /donor[\s_]*conc/i], 'num');
  const cAcceptorCol = pick([/^c[\s_]*(a|acc|acceptor|final)/i, /acceptor[\s_]*conc/i, /final[\s_]*conc/i], 'num');
  const vDonorCol = pick([/^v[\s_]*(0|d|donor|sample)/i, /donor[\s_]*vol/i, /sample[\s_]*vol/i], 'num');
  const vAcceptorCol = pick([/^v[\s_]*(a|acc|acceptor)/i, /acceptor[\s_]*vol/i], 'num');
  const extractedAmountCol = pick([/extracted[\s_]*(amount|mass|mol)/i], 'num');
  const rsdCol = pick([/^rsd/i, /cv[\s_]*%/i], 'num');
  const donorPhCol = pick([/donor[\s_]*ph|ph[\s_]*donor|sample[\s_]*ph/i], 'num');
  const acceptorPhCol = pick([/acceptor[\s_]*ph|ph[\s_]*acceptor/i], 'num');
  const voltageCol = pick([/voltage|volt/i], 'num');
  const timeCol = pick([/time|duration/i], 'num');

  // Identify likely component columns (AG, AA, CTAB, urea, ST, PA, DES)
  const componentCols = cols.filter((c) => {
    const prof = table.profiles.find((pr) => pr.name === c);
    if (!prof || (prof.kind !== 'continuous' && prof.kind !== 'ordinal')) return false;
    return /^(ag|aa|ctab|urea|st|pa|des|des1|des3|chcl|starch|agarose|polyacrylamide|comp(onent)?[\s_]*\d+|x\d+)([\s_]*(%|pct|wt|w\/v|w\/w|conc|frac|ratio|\(.*\)))?$/i.test(
      c.trim()
    );
  });

  const extractUnit = (col?: string): string => {
    if (!col) return '% w/v';
    const m = col.match(/\(([^)]+)\)/);
    return m ? m[1].trim() : '% w/v';
  };

  return {
    tableId: table.id,
    membraneCol,
    membraneConcCol,
    membraneConcUnit: extractUnit(membraneConcCol),
    desConcCol,
    desConcUnit: extractUnit(desConcCol),
    desTypeCol,
    componentCols,
    replicateCol,
    analyteCol,
    batchCol,
    recoveryCol,
    efficiencyCol,
    efCol,
    signalCol,
    cInitialCol,
    cAcceptorCol,
    vDonorCol,
    vAcceptorCol,
    extractedAmountCol,
    rsdCol,
    donorPhCol,
    acceptorPhCol,
    voltageCol,
    timeCol,
  };
}

// ---------------------------------------------------------------------------
// 2. Total Membrane Percentage / Concentration Regression & Region Detection
// ---------------------------------------------------------------------------

export type ConcModelKind = 'linear' | 'quadratic' | 'cubic' | 'gaussian_peak' | 'saturation';

export interface ConcLevelSummary {
  level: number;
  values: number[];
  rowIndices: number[];
  stats: DescriptiveStats;
}

export interface ConcCoeff {
  term: string;
  estimate: number;
  se: number;
  t: number;
  p: number;
  ciLow: number;
  ciHigh: number;
}

export interface ConcCurvePoint {
  x: number;
  yHat: number;
  ciLow: number;
  ciHigh: number;
  piLow: number;
  piHigh: number;
}

export interface ConcModelFit {
  kind: ConcModelKind;
  label: string;
  equation: string;
  n: number;
  p: number;
  dfModel: number;
  dfResidual: number;
  r2: number;
  adjR2: number;
  predR2: number | null; // exact PRESS-based for linear-in-parameters models
  rmse: number;
  aicc: number;
  fValue: number;
  pValue: number;
  lofF: number | null;
  lofP: number | null;
  coefficients: ConcCoeff[];
  /** Interpolated optimum strictly inside [minX, maxX] */
  predictedOptimumX: number;
  predictedOptimumY: number;
  predictedOptimumCiLow: number | null;
  predictedOptimumCiHigh: number | null;
  optimumIsBoundary: boolean;
  optimumNote: string;
  curve: ConcCurvePoint[];
  fittedValues: { x: number; actual: number; predicted: number; residual: number; rowIndex: number }[];
  justified: boolean;
  justificationNote: string;
  predict: (x: number) => number;
}

export interface ConcBehaviourRegion {
  kind: 'increasing' | 'decreasing' | 'peak' | 'plateau' | 'over_concentration';
  fromX: number;
  toX: number;
  deltaY: number;
  description: string;
}

export interface ConcentrationAnalysisResult {
  xCol: string;
  yCol: string;
  unit: string;
  n: number;
  distinctLevels: number;
  minX: number;
  maxX: number;
  levels: ConcLevelSummary[];
  observedBest: {
    x: number;
    mean: number;
    sd: number;
    sem: number;
    rsd: number;
    n: number;
    isHighestTested: boolean;
  };
  models: ConcModelFit[];
  recommendedModelKind: ConcModelKind;
  recommendationNote: string;
  regions: ConcBehaviourRegion[];
  overConcentrationDetected: boolean;
  overConcentrationNote: string | null;
  optimalRange: { lowX: number; highX: number; basis: string } | null;
  warnings: string[];
}

function fitPolynomialInternal(
  obs: { x: number; y: number; rowIndex: number }[],
  degree: 1 | 2 | 3,
  levels: ConcLevelSummary[],
  alpha = 0.05
): ConcModelFit | null {
  const n = obs.length;
  const p = degree + 1;
  if (levels.length < p || n <= p) return null;

  // Center & scale x for numerical stability, then unscale equation display via shifted power basis
  const xs = obs.map((o) => o.x);
  const ys = obs.map((o) => o.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const span = maxX - minX;
  if (span <= 0) return null;

  const X: number[][] = obs.map((o) => {
    const row = [1];
    let pw = 1;
    for (let d = 1; d <= degree; d++) {
      pw *= o.x;
      row.push(pw);
    }
    return row;
  });

  // Also test condition via centered scaling if raw matrix is poorly scaled
  const muX = (minX + maxX) / 2;
  const sX = span / 2;
  const Z: number[][] = obs.map((o) => {
    const z = (o.x - muX) / sX;
    const row = [1];
    let pw = 1;
    for (let d = 1; d <= degree; d++) {
      pw *= z;
      row.push(pw);
    }
    return row;
  });

  let ZtZInv: number[][];
  let betaZ: number[];
  try {
    const Zt = matTranspose(Z);
    ZtZInv = matInverse(matMul(Zt, Z));
    betaZ = matVec(ZtZInv, matVec(Zt, ys));
  } catch {
    return null;
  }

  // Raw-scale coefficients (fallback to centered if ill-conditioned)
  let rawBeta: number[] | null = null;
  let rawXtXInv: number[][] | null = null;
  try {
    const Xt = matTranspose(X);
    rawXtXInv = matInverse(matMul(Xt, X));
    rawBeta = matVec(rawXtXInv, matVec(Xt, ys));
  } catch {
    rawBeta = null;
    rawXtXInv = null;
  }

  const predict = (x: number): number => {
    const z = (x - muX) / sX;
    let sum = betaZ[0];
    let pw = 1;
    for (let d = 1; d <= degree; d++) {
      pw *= z;
      sum += betaZ[d] * pw;
    }
    return sum;
  };

  const yMean = mean(ys);
  const fittedValues = obs.map((o) => {
    const pred = predict(o.x);
    return { x: o.x, actual: o.y, predicted: pred, residual: o.y - pred, rowIndex: o.rowIndex };
  });

  const sse = fittedValues.reduce((a, f) => a + f.residual ** 2, 0);
  const sst = ys.reduce((a, y) => a + (y - yMean) ** 2, 0);
  const ssr = Math.max(0, sst - sse);
  const dfModel = degree;
  const dfResidual = n - p;
  const mse = dfResidual > 0 ? sse / dfResidual : NaN;
  const rmse = Math.sqrt(Math.max(0, mse));
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const adjR2 = sst > 0 && dfResidual > 0 ? 1 - (sse / dfResidual) / (sst / (n - 1)) : r2;

  // Exact PRESS using leverage h_ii from scaled design matrix Z
  let press = 0;
  let pressValid = true;
  for (let i = 0; i < n; i++) {
    const zi = Z[i];
    const tmp = matVec(ZtZInv, zi);
    const hii = zi.reduce((acc, v, j) => acc + v * tmp[j], 0);
    if (hii >= 1 - 1e-10) {
      pressValid = false;
      break;
    }
    const e = fittedValues[i].residual;
    press += (e / (1 - hii)) ** 2;
  }
  const predR2 = pressValid && sst > 0 ? 1 - press / sst : null;

  const fValue = mse > 0 ? (ssr / dfModel) / mse : ssr === 0 ? 0 : Infinity;
  const pValue = Number.isFinite(fValue) ? fSurvival(fValue, dfModel, dfResidual) : 0;

  // Pure error & Lack-of-Fit when replicates exist
  let ssPure = 0;
  let dfPure = 0;
  for (const lv of levels) {
    if (lv.values.length > 1) {
      const m = lv.stats.mean;
      for (const v of lv.values) ssPure += (v - m) ** 2;
      dfPure += lv.values.length - 1;
    }
  }
  const dfLof = dfResidual - dfPure;
  let lofF: number | null = null;
  let lofP: number | null = null;
  if (dfPure >= 1 && dfLof >= 1) {
    const ssLof = Math.max(0, sse - ssPure);
    const msPure = ssPure / dfPure;
    const msLof = ssLof / dfLof;
    lofF = msPure > 0 ? msLof / msPure : ssLof === 0 ? 0 : Infinity;
    lofP = Number.isFinite(lofF) ? fSurvival(lofF, dfLof, dfPure) : 0;
  }

  // AICc (Gaussian small-sample)
  const kParam = p + 1; // + variance parameter
  const safeSse = Math.max(sse, 1e-15);
  const aic = n * Math.log(safeSse / n) + 2 * kParam;
  const aicc = n - kParam - 1 > 0 ? aic + (2 * kParam * (kParam + 1)) / (n - kParam - 1) : Infinity;

  const tc = dfResidual > 0 ? tCriticalTwoSided(alpha, dfResidual) : NaN;
  const termNames =
    degree === 1
      ? ['Intercept', 'x']
      : degree === 2
      ? ['Intercept', 'x', 'x²']
      : ['Intercept', 'x', 'x²', 'x³'];

  const useRaw = rawBeta !== null && rawXtXInv !== null;
  const coefficients: ConcCoeff[] = termNames.map((term, j) => {
    const est = useRaw ? rawBeta![j] : betaZ[j];
    const se = Math.sqrt(Math.max(0, (useRaw ? rawXtXInv![j][j] : ZtZInv[j][j]) * mse));
    const t = se > 0 ? est / se : est === 0 ? 0 : Math.sign(est) * Infinity;
    const pv = Number.isFinite(t) ? tPValueTwoSided(t, dfResidual) : est === 0 ? 1 : 0;
    return {
      term: useRaw ? term : `${term} (scaled)`,
      estimate: est,
      se,
      t,
      p: pv,
      ciLow: est - tc * se,
      ciHigh: est + tc * se,
    };
  });

  // Dense curve inside [minX, maxX] + exact pointwise 95% CI and PI
  const curveSteps = 80;
  const curve: ConcCurvePoint[] = [];
  let bestX = minX;
  let bestY = -Infinity;
  let bestCiL: number | null = null;
  let bestCiH: number | null = null;

  const evalCiPi = (x: number) => {
    const z = (x - muX) / sX;
    const zv = [1];
    let pw = 1;
    for (let d = 1; d <= degree; d++) {
      pw *= z;
      zv.push(pw);
    }
    const tmp = matVec(ZtZInv, zv);
    const lev = Math.max(0, zv.reduce((acc, v, j) => acc + v * tmp[j], 0));
    const yHat = predict(x);
    const seMean = Math.sqrt(mse * lev);
    const sePred = Math.sqrt(mse * (1 + lev));
    return {
      x,
      yHat,
      ciLow: yHat - tc * seMean,
      ciHigh: yHat + tc * seMean,
      piLow: yHat - tc * sePred,
      piHigh: yHat + tc * sePred,
    };
  };

  for (let i = 0; i <= curveSteps; i++) {
    const x = minX + (span * i) / curveSteps;
    const pt = evalCiPi(x);
    curve.push(pt);
    if (pt.yHat > bestY) {
      bestY = pt.yHat;
      bestX = x;
      bestCiL = pt.ciLow;
      bestCiH = pt.ciHigh;
    }
  }

  // Exact analytical stationary point refinement inside [minX, maxX]
  if (degree === 2 && betaZ[2] < -1e-12) {
    const zStar = -betaZ[1] / (2 * betaZ[2]);
    const xStar = muX + zStar * sX;
    if (xStar >= minX && xStar <= maxX) {
      const pt = evalCiPi(xStar);
      if (pt.yHat >= bestY) {
        bestX = pt.x;
        bestY = pt.yHat;
        bestCiL = pt.ciLow;
        bestCiH = pt.ciHigh;
      }
    }
  } else if (degree === 3 && Math.abs(betaZ[3]) > 1e-12) {
    // 3*b3*z^2 + 2*b2*z + b1 = 0
    const a = 3 * betaZ[3];
    const b = 2 * betaZ[2];
    const c = betaZ[1];
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const roots = [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)];
      for (const rz of roots) {
        const rx = muX + rz * sX;
        if (rx >= minX && rx <= maxX) {
          const pt = evalCiPi(rx);
          if (pt.yHat > bestY) {
            bestX = pt.x;
            bestY = pt.yHat;
            bestCiL = pt.ciLow;
            bestCiH = pt.ciHigh;
          }
        }
      }
    }
  }

  const fmtC = (v: number) => (Math.abs(v) >= 0.01 || v === 0 ? v.toFixed(4) : v.toExponential(2));
  const bEq = useRaw ? rawBeta! : betaZ;
  const vSym = useRaw ? 'x' : 'z';
  let equation = `ŷ = ${fmtC(bEq[0])}`;
  for (let d = 1; d <= degree; d++) {
    const sign = bEq[d] >= 0 ? ' + ' : ' − ';
    const pwr = d === 1 ? vSym : d === 2 ? `${vSym}²` : `${vSym}³`;
    equation += `${sign}${fmtC(Math.abs(bEq[d]))}${pwr}`;
  }

  const optimumIsBoundary =
    Math.abs(bestX - minX) <= span * 1e-4 || Math.abs(bestX - maxX) <= span * 1e-4;
  const highestCoeffP = coefficients[degree].p;
  const justified =
    degree === 1
      ? true
      : degree === 2
      ? levels.length >= 3 && n >= 4
      : levels.length >= 4 && n >= 6 && highestCoeffP < 0.1;

  const justificationNote =
    degree === 3 && !justified
      ? `Cubic term is ${levels.length < 4 || n < 6 ? 'under-supported (requires ≥ 4 distinct levels & n ≥ 6)' : `not statistically justified (p = ${highestCoeffP.toFixed(3)})`}.`
      : degree === 2 && highestCoeffP < 0.05
      ? `Quadratic curvature statistically significant (p = ${highestCoeffP.toFixed(4)}).`
      : `Model estimated from ${n} observations across ${levels.length} distinct concentration levels.`;

  return {
    kind: degree === 1 ? 'linear' : degree === 2 ? 'quadratic' : 'cubic',
    label:
      degree === 1
        ? 'Linear Regression'
        : degree === 2
        ? 'Quadratic Polynomial (RSM 1D)'
        : 'Cubic Polynomial',
    equation,
    n,
    p,
    dfModel,
    dfResidual,
    r2,
    adjR2,
    predR2,
    rmse,
    aicc,
    fValue,
    pValue,
    lofF,
    lofP,
    coefficients,
    predictedOptimumX: bestX,
    predictedOptimumY: bestY,
    predictedOptimumCiLow: Number.isFinite(bestCiL ?? NaN) ? bestCiL : null,
    predictedOptimumCiHigh: Number.isFinite(bestCiH ?? NaN) ? bestCiH : null,
    optimumIsBoundary,
    optimumNote: optimumIsBoundary
      ? `Predicted maximum lies at the tested domain boundary (${bestX.toFixed(3)}). Do not extrapolate beyond [${minX}, ${maxX}] without new experiments.`
      : `Interpolated interior optimum inside [${minX}, ${maxX}] (requires experimental confirmation).`,
    curve,
    fittedValues,
    justified,
    justificationNote,
    predict,
  };
}

/** Damped Gauss–Newton nonlinear Gaussian peak: y = y0 + A * exp(-((x - mu)^2) / (2 * sigma^2)) */
function fitGaussianPeakInternal(
  obs: { x: number; y: number; rowIndex: number }[],
  levels: ConcLevelSummary[]
): ConcModelFit | null {
  const n = obs.length;
  const p = 4;
  if (levels.length < 4 || n <= p) return null;

  const xs = obs.map((o) => o.x);
  const ys = obs.map((o) => o.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const span = maxX - minX;
  if (span <= 0) return null;

  const bestLv = [...levels].sort((a, b) => b.stats.mean - a.stats.mean)[0];
  const minY = Math.min(...levels.map((l) => l.stats.mean));
  let y0 = minY * 0.9;
  let A = Math.max(1e-3, bestLv.stats.mean - y0);
  let mu = bestLv.level;
  let sigma = Math.max(span * 0.25, 1e-3);

  const evalFn = (x: number, py0: number, pA: number, pmu: number, psig: number) =>
    py0 + pA * Math.exp(-((x - pmu) ** 2) / (2 * psig * psig));
  const sseFn = (py0: number, pA: number, pmu: number, psig: number) =>
    obs.reduce((acc, o) => acc + (o.y - evalFn(o.x, py0, pA, pmu, psig)) ** 2, 0);

  let lambda = 1e-2;
  let curSse = sseFn(y0, A, mu, sigma);

  for (let iter = 0; iter < 60; iter++) {
    const J: number[][] = [];
    const r: number[] = [];
    for (const o of obs) {
      const dx = o.x - mu;
      const s2 = sigma * sigma;
      const ex = Math.exp(-(dx * dx) / (2 * s2));
      const f = y0 + A * ex;
      r.push(o.y - f);
      J.push([
        1,
        ex,
        A * ex * (dx / s2),
        A * ex * ((dx * dx) / (s2 * sigma)),
      ]);
    }
    const Jt = matTranspose(J);
    const JtJ = matMul(Jt, J);
    for (let i = 0; i < 4; i++) JtJ[i][i] += lambda * Math.max(1e-6, JtJ[i][i]);
    let delta: number[];
    try {
      delta = matVec(matInverse(JtJ), matVec(Jt, r));
    } catch {
      lambda *= 10;
      continue;
    }
    const ny0 = y0 + delta[0];
    const nA = Math.max(1e-6, A + delta[1]);
    const nmu = Math.max(minX - span * 0.2, Math.min(maxX + span * 0.2, mu + delta[2]));
    const nsig = Math.max(span * 0.05, Math.min(span * 5, sigma + delta[3]));
    const nextSse = sseFn(ny0, nA, nmu, nsig);
    if (nextSse < curSse) {
      const rel = (curSse - nextSse) / Math.max(curSse, 1e-12);
      y0 = ny0;
      A = nA;
      mu = nmu;
      sigma = nsig;
      curSse = nextSse;
      lambda = Math.max(1e-6, lambda * 0.3);
      if (rel < 1e-9) break;
    } else {
      lambda *= 5;
      if (lambda > 1e8) break;
    }
  }

  const predict = (x: number) => evalFn(x, y0, A, mu, sigma);
  const yMean = mean(ys);
  const sst = ys.reduce((a, y) => a + (y - yMean) ** 2, 0);
  const ssr = Math.max(0, sst - curSse);
  const dfModel = p - 1;
  const dfResidual = n - p;
  const mse = curSse / dfResidual;
  const rmse = Math.sqrt(Math.max(0, mse));
  const r2 = sst > 0 ? 1 - curSse / sst : 0;
  const adjR2 = sst > 0 ? 1 - (curSse / dfResidual) / (sst / (n - 1)) : r2;
  const fValue = mse > 0 ? (ssr / dfModel) / mse : Infinity;
  const pValue = Number.isFinite(fValue) ? fSurvival(fValue, dfModel, dfResidual) : 0;

  const kParam = p + 1;
  const aic = n * Math.log(Math.max(curSse, 1e-15) / n) + 2 * kParam;
  const aicc = n - kParam - 1 > 0 ? aic + (2 * kParam * (kParam + 1)) / (n - kParam - 1) : Infinity;

  // Approximate Jacobian covariance at optimum
  const Jfinal = obs.map((o) => {
    const dx = o.x - mu;
    const s2 = sigma * sigma;
    const ex = Math.exp(-(dx * dx) / (2 * s2));
    return [1, ex, A * ex * (dx / s2), A * ex * ((dx * dx) / (s2 * sigma))];
  });
  let cov: number[][] | null = null;
  try {
    const JtJ = matMul(matTranspose(Jfinal), Jfinal);
    for (let i = 0; i < 4; i++) JtJ[i][i] += 1e-9;
    cov = matInverse(JtJ).map((row) => row.map((v) => v * mse));
  } catch {
    cov = null;
  }

  const tc = tCriticalTwoSided(0.05, dfResidual);
  const params = [
    { term: 'y₀ (baseline)', est: y0 },
    { term: 'A (amplitude)', est: A },
    { term: 'µ (peak conc.)', est: mu },
    { term: 'σ (width)', est: sigma },
  ];
  const coefficients: ConcCoeff[] = params.map((pm, j) => {
    const se = cov ? Math.sqrt(Math.max(0, cov[j][j])) : NaN;
    const t = Number.isFinite(se) && se > 0 ? pm.est / se : NaN;
    const pv = Number.isFinite(t) ? tPValueTwoSided(t, dfResidual) : NaN;
    return {
      term: pm.term,
      estimate: pm.est,
      se,
      t,
      p: pv,
      ciLow: Number.isFinite(se) ? pm.est - tc * se : NaN,
      ciHigh: Number.isFinite(se) ? pm.est + tc * se : NaN,
    };
  });

  const optX = Math.max(minX, Math.min(maxX, mu));
  const optY = predict(optX);
  const optimumIsBoundary = optX === minX || optX === maxX;

  const curve: ConcCurvePoint[] = [];
  for (let i = 0; i <= 80; i++) {
    const x = minX + (span * i) / 80;
    const yHat = predict(x);
    let seMean = 0;
    if (cov) {
      const dx = x - mu;
      const s2 = sigma * sigma;
      const ex = Math.exp(-(dx * dx) / (2 * s2));
      const g = [1, ex, A * ex * (dx / s2), A * ex * ((dx * dx) / (s2 * sigma))];
      const tmp = matVec(cov, g);
      seMean = Math.sqrt(Math.max(0, g.reduce((acc, v, j) => acc + v * tmp[j], 0)));
    }
    const sePred = Math.sqrt(Math.max(0, mse + seMean * seMean));
    curve.push({
      x,
      yHat,
      ciLow: yHat - tc * seMean,
      ciHigh: yHat + tc * seMean,
      piLow: yHat - tc * sePred,
      piHigh: yHat + tc * sePred,
    });
  }

  return {
    kind: 'gaussian_peak',
    label: 'Nonlinear Gaussian Peak',
    equation: `ŷ = ${y0.toFixed(3)} + ${A.toFixed(3)}·exp(−(x − ${mu.toFixed(3)})² / (2·${sigma.toFixed(3)}²))`,
    n,
    p,
    dfModel,
    dfResidual,
    r2,
    adjR2,
    predR2: null,
    rmse,
    aicc,
    fValue,
    pValue,
    lofF: null,
    lofP: null,
    coefficients,
    predictedOptimumX: optX,
    predictedOptimumY: optY,
    predictedOptimumCiLow: null,
    predictedOptimumCiHigh: null,
    optimumIsBoundary,
    optimumNote: optimumIsBoundary
      ? `Nonlinear peak lies near/beyond tested edge (${optX.toFixed(3)}); bounded to [${minX}, ${maxX}].`
      : `Asymptotic delta-method nonlinear peak inside [${minX}, ${maxX}] (requires experimental confirmation).`,
    curve,
    fittedValues: obs.map((o) => {
      const pr = predict(o.x);
      return { x: o.x, actual: o.y, predicted: pr, residual: o.y - pr, rowIndex: o.rowIndex };
    }),
    justified: levels.length >= 5 && n >= 6 && r2 > 0.5 && !optimumIsBoundary,
    justificationNote:
      levels.length >= 5 && !optimumIsBoundary
        ? 'Nonlinear bell-shaped peak fitted via Levenberg–Marquardt damped Gauss–Newton.'
        : 'Requires ≥ 5 distinct concentration levels with an interior peak to justify 4 nonlinear parameters.',
    predict,
  };
}

export function analyseConcentrationEffect(args: {
  obs: { x: number; y: number; rowIndex: number }[];
  xCol: string;
  yCol: string;
  unit: string;
  alpha?: number;
}): ConcentrationAnalysisResult | null {
  const clean = args.obs.filter(
    (o) => Number.isFinite(o.x) && Number.isFinite(o.y)
  );
  if (clean.length < 3) return null;

  const grouped = new Map<number, { values: number[]; rowIndices: number[] }>();
  for (const o of clean) {
    const k = Math.round(o.x * 1e6) / 1e6;
    const entry = grouped.get(k) ?? { values: [], rowIndices: [] };
    entry.values.push(o.y);
    entry.rowIndices.push(o.rowIndex);
    grouped.set(k, entry);
  }
  const levels: ConcLevelSummary[] = Array.from(grouped.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([level, e]) => ({
      level,
      values: e.values,
      rowIndices: e.rowIndices,
      stats: describe(e.values, args.alpha ?? 0.05),
    }));

  if (levels.length < 2) return null;

  const minX = levels[0].level;
  const maxX = levels[levels.length - 1].level;
  const warnings: string[] = [];

  if (levels.every((l) => l.values.length === 1)) {
    warnings.push(
      'No replicate observations at identical concentration levels; pure-error Lack-of-Fit test and within-level RSD% are unavailable.'
    );
  }

  // Strictly pick highest MEAN observed level (never blindly the highest concentration!)
  const bestLv = [...levels].sort((a, b) => b.stats.mean - a.stats.mean)[0];
  const observedBest = {
    x: bestLv.level,
    mean: bestLv.stats.mean,
    sd: bestLv.stats.sd,
    sem: bestLv.stats.sem,
    rsd: bestLv.stats.rsd,
    n: bestLv.stats.n,
    isHighestTested: bestLv.level === maxX,
  };

  const models: ConcModelFit[] = [];
  const lin = fitPolynomialInternal(clean, 1, levels, args.alpha ?? 0.05);
  if (lin) models.push(lin);
  const quad = fitPolynomialInternal(clean, 2, levels, args.alpha ?? 0.05);
  if (quad) models.push(quad);
  const cub = fitPolynomialInternal(clean, 3, levels, args.alpha ?? 0.05);
  if (cub) models.push(cub);
  const gauss = fitGaussianPeakInternal(clean, levels);
  if (gauss) models.push(gauss);

  if (models.length === 0) return null;

  // Choose recommended model using justified models + lowest AICc / highest Pred R²
  const justifiedModels = models.filter((m) => m.justified);
  const pool = justifiedModels.length > 0 ? justifiedModels : models;
  let recommended = pool[0];
  for (const m of pool.slice(1)) {
    const finiteAicc = Number.isFinite(m.aicc) && Number.isFinite(recommended.aicc);
    if (finiteAicc) {
      if (m.aicc < recommended.aicc - 2) recommended = m;
    } else if (m.adjR2 > recommended.adjR2 + 0.02) {
      recommended = m;
    }
  }

  const recommendationNote = `Recommended: ${recommended.label} (Adj R² = ${recommended.adjR2.toFixed(3)}${
    recommended.predR2 !== null ? `, Pred R² = ${recommended.predR2.toFixed(3)}` : ''
  }${Number.isFinite(recommended.aicc) ? `, AICc = ${recommended.aicc.toFixed(2)}` : ''}).`;

  // Detect behavioural regions across consecutive tested levels
  const means = levels.map((l) => l.stats.mean);
  const yRange = Math.max(...means) - Math.min(...means);
  const pooledSdVals = levels.filter((l) => l.values.length > 1).map((l) => l.stats.sd);
  const typicalSd = pooledSdVals.length > 0 ? mean(pooledSdVals) : yRange * 0.05;
  const plateauThresh = Math.max(yRange * 0.04, typicalSd * 0.6, 1e-9);

  const regions: ConcBehaviourRegion[] = [];
  const bestIdx = levels.findIndex((l) => l.level === bestLv.level);

  for (let i = 0; i < levels.length - 1; i++) {
    const x1 = levels[i].level;
    const x2 = levels[i + 1].level;
    const dy = means[i + 1] - means[i];
    if (Math.abs(dy) <= plateauThresh) {
      regions.push({
        kind: 'plateau',
        fromX: x1,
        toX: x2,
        deltaY: dy,
        description: `Plateau region (${x1}–${x2} ${args.unit}): Δ = ${dy >= 0 ? '+' : ''}${dy.toFixed(2)} (within noise/plateau band ±${plateauThresh.toFixed(2)}).`,
      });
    } else if (dy > 0) {
      regions.push({
        kind: 'increasing',
        fromX: x1,
        toX: x2,
        deltaY: dy,
        description: `Increasing response (${x1} → ${x2} ${args.unit}): +${dy.toFixed(2)}.`,
      });
    } else {
      const isOver = i >= bestIdx;
      regions.push({
        kind: isOver ? 'over_concentration' : 'decreasing',
        fromX: x1,
        toX: x2,
        deltaY: dy,
        description: isOver
          ? `Potential over-concentration decline (${x1} → ${x2} ${args.unit}): ${dy.toFixed(2)} after peak at ${bestLv.level} ${args.unit}.`
          : `Decreasing response (${x1} → ${x2} ${args.unit}): ${dy.toFixed(2)}.`,
      });
    }
  }

  // Record maximum/peak point
  regions.push({
    kind: 'peak',
    fromX: bestLv.level,
    toX: bestLv.level,
    deltaY: 0,
    description: `Observed maximum mean response at ${bestLv.level} ${args.unit} (mean = ${bestLv.stats.mean.toFixed(2)}, n = ${bestLv.stats.n}).`,
  });

  const lastMean = means[means.length - 1];
  const dropAfterPeak = bestLv.stats.mean - lastMean;
  const overConcentrationDetected =
    bestIdx < levels.length - 1 && dropAfterPeak > plateauThresh;
  const overConcentrationNote = overConcentrationDetected
    ? `Over-concentration effect detected: mean ${args.yCol} dropped by ${dropAfterPeak.toFixed(2)} (${((dropAfterPeak / Math.max(Math.abs(bestLv.stats.mean), 1e-9)) * 100).toFixed(1)}%) between peak ${bestLv.level} ${args.unit} and highest tested ${maxX} ${args.unit}. Highest concentration is NOT optimal.`
    : null;

  // Optimal performance range: levels within 1 SD (or 5% of peak) of observed maximum
  const bandTol = Math.max(typicalSd, Math.abs(bestLv.stats.mean) * 0.05);
  const nearPeak = levels.filter((l) => bestLv.stats.mean - l.stats.mean <= bandTol);
  const optimalRange =
    nearPeak.length > 0
      ? {
          lowX: nearPeak[0].level,
          highX: nearPeak[nearPeak.length - 1].level,
          basis: `Tested levels within ±${bandTol.toFixed(2)} of observed peak mean (${bestLv.stats.mean.toFixed(2)}).`,
        }
      : null;

  return {
    xCol: args.xCol,
    yCol: args.yCol,
    unit: args.unit,
    n: clean.length,
    distinctLevels: levels.length,
    minX,
    maxX,
    levels,
    observedBest,
    models,
    recommendedModelKind: recommended.kind,
    recommendationNote,
    regions,
    overConcentrationDetected,
    overConcentrationNote,
    optimalRange,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 3. Mixture Design Generator, Strict Constraint Validator & Scheffé Models
// ---------------------------------------------------------------------------

export interface MixtureConstraintCheck {
  valid: boolean;
  componentCols: string[];
  nRows: number;
  targetTotal: number;
  tolerance: number;
  minSum: number;
  maxSum: number;
  meanSum: number;
  negativeRowCount: number;
  violatingRowCount: number;
  violatingRowIndices: number[];
  reason: string;
}

/**
 * Strictly checks whether a dataset satisfies mixture-design constraints:
 *  - At least 2 numeric component columns
 *  - Every component value x_i >= 0
 *  - Constant total sum |sum(x_i) - T| <= tolerance for all rows
 */
export function checkMixtureConstraints(
  rows: DatasetRow[],
  componentCols: string[],
  expectedTotal?: number,
  tolerance?: number
): MixtureConstraintCheck {
  if (componentCols.length < 2) {
    return {
      valid: false,
      componentCols,
      nRows: 0,
      targetTotal: expectedTotal ?? 100,
      tolerance: tolerance ?? 0.5,
      minSum: NaN,
      maxSum: NaN,
      meanSum: NaN,
      negativeRowCount: 0,
      violatingRowCount: 0,
      violatingRowIndices: [],
      reason: 'Select at least 2 numeric component columns to validate mixture constraints.',
    };
  }

  const validRows: { rowIndex: number; vals: number[]; sum: number }[] = [];
  let negativeRowCount = 0;

  for (const r of rows) {
    const vals: number[] = [];
    let ok = true;
    for (const col of componentCols) {
      const v = r[col];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        ok = false;
        break;
      }
      vals.push(v);
    }
    if (!ok) continue;
    if (vals.some((v) => v < -1e-9)) negativeRowCount++;
    validRows.push({ rowIndex: r.__rowIndex, vals, sum: vals.reduce((a, b) => a + b, 0) });
  }

  if (validRows.length < 3) {
    return {
      valid: false,
      componentCols,
      nRows: validRows.length,
      targetTotal: expectedTotal ?? 100,
      tolerance: tolerance ?? 0.5,
      minSum: NaN,
      maxSum: NaN,
      meanSum: NaN,
      negativeRowCount,
      violatingRowCount: 0,
      violatingRowIndices: [],
      reason: 'Fewer than 3 complete rows with numeric values for all selected component columns.',
    };
  }

  const sums = validRows.map((v) => v.sum);
  const minSum = Math.min(...sums);
  const maxSum = Math.max(...sums);
  const meanSum = mean(sums);

  // Detect natural total if not supplied (1 for fractions, 100 for percentages, else meanSum)
  let targetTotal = expectedTotal;
  if (targetTotal === undefined || !Number.isFinite(targetTotal) || targetTotal <= 0) {
    if (Math.abs(meanSum - 1) < 0.05) targetTotal = 1;
    else if (Math.abs(meanSum - 100) < 2) targetTotal = 100;
    else targetTotal = meanSum;
  }

  const tol = tolerance !== undefined && tolerance >= 0 ? tolerance : Math.max(1e-4, targetTotal * 0.01);
  const violating = validRows.filter((v) => Math.abs(v.sum - targetTotal!) > tol);

  if (targetTotal <= 0) {
    return {
      valid: false,
      componentCols,
      nRows: validRows.length,
      targetTotal,
      tolerance: tol,
      minSum,
      maxSum,
      meanSum,
      negativeRowCount,
      violatingRowCount: validRows.length,
      violatingRowIndices: validRows.map((v) => v.rowIndex),
      reason: 'Component sums are zero or non-positive; dataset is not a valid mixture.',
    };
  }

  const valid = negativeRowCount === 0 && violating.length === 0;
  let reason = '';
  if (valid) {
    reason = `Mixture constraints satisfied: all ${validRows.length} rows are non-negative with Σxᵢ ∈ [${minSum.toFixed(4)}, ${maxSum.toFixed(4)}] (target ${targetTotal} ± ${tol}).`;
  } else if (negativeRowCount > 0) {
    reason = `Mixture constraint violated: ${negativeRowCount} row(s) contain negative component values. Scheffé mixture equations cannot be applied.`;
  } else {
    reason = `Mixture constraint violated: ${violating.length} of ${validRows.length} rows deviate from constant sum ${targetTotal} (±${tol}). Observed sums span ${minSum.toFixed(3)} to ${maxSum.toFixed(3)}. Treat these as independent concentration variables (multiple regression) rather than a constrained mixture design.`;
  }

  return {
    valid,
    componentCols,
    nRows: validRows.length,
    targetTotal,
    tolerance: tol,
    minSum,
    maxSum,
    meanSum,
    negativeRowCount,
    violatingRowCount: violating.length,
    violatingRowIndices: violating.map((v) => v.rowIndex),
    reason,
  };
}

/** Generate Simplex-Lattice {q, m} or Simplex-Centroid mixture design (response columns intentionally BLANK!) */
export function generateSimplexDesign(args: {
  designKind: 'simplex_lattice' | 'simplex_centroid';
  components: string[]; // length q >= 2
  degree?: 2 | 3; // for simplex-lattice
  total: number; // e.g., 100 (%) or 1 (fraction)
  augmentAxial?: boolean;
  replicates?: number;
  responseName?: string;
}): DataTableAsset {
  const q = Math.max(2, args.components.length);
  const total = args.total > 0 ? args.total : 100;
  const reps = Math.max(1, Math.min(4, args.replicates ?? 1));
  const m = args.degree ?? 2;
  const points: { coords: number[]; pointType: string }[] = [];
  const seen = new Set<string>();

  const addPt = (coords: number[], pointType: string) => {
    const key = coords.map((v) => v.toFixed(6)).join('|');
    if (seen.has(key)) return;
    seen.add(key);
    points.push({ coords, pointType });
  };

  if (args.designKind === 'simplex_lattice') {
    const cur = new Array<number>(q).fill(0);
    const rec = (idx: number, rem: number) => {
      if (idx === q - 1) {
        cur[idx] = rem;
        const frac = cur.map((c) => c / m);
        const nz = cur.filter((c) => c > 0).length;
        const ptype = nz === 1 ? 'vertex' : nz === 2 ? 'edge' : 'interior';
        addPt(frac, ptype);
        return;
      }
      for (let v = rem; v >= 0; v--) {
        cur[idx] = v;
        rec(idx + 1, rem - v);
      }
    };
    rec(0, m);
    // Add overall centroid if not present
    addPt(new Array(q).fill(1 / q), 'centroid');
  } else {
    // Simplex-centroid: all non-empty subsets of size 1..q with equal proportions 1/s
    const totalMasks = 1 << q;
    for (let s = 1; s <= q; s++) {
      for (let mask = 1; mask < totalMasks; mask++) {
        let bits = 0;
        for (let i = 0; i < q; i++) if ((mask >> i) & 1) bits++;
        if (bits !== s) continue;
        const frac = Array.from({ length: q }, (_, i) => ((mask >> i) & 1 ? 1 / s : 0));
        const ptype = s === 1 ? 'vertex' : s === 2 ? 'binary_blend' : s === q ? 'centroid' : `${s}-blend`;
        addPt(frac, ptype);
      }
    }
  }

  if (args.augmentAxial && q >= 3) {
    // Axial check blends halfway between vertices and centroid: (q+1)/(2q) on i, 1/(2q) elsewhere
    for (let i = 0; i < q; i++) {
      const frac = Array.from({ length: q }, (_, j) => (i === j ? (q + 1) / (2 * q) : 1 / (2 * q)));
      addPt(frac, 'axial_check');
    }
  }

  const respCol = (args.responseName ?? 'Extraction_Recovery (%)').trim() || 'Extraction_Recovery (%)';
  const columns = ['Run', 'Point_Type', ...args.components, 'Total_Sum', respCol];
  const rows: DatasetRow[] = [];
  let runNo = 1;
  for (let rep = 0; rep < reps; rep++) {
    for (const pt of points) {
      const row: DatasetRow = {
        __rowIndex: runNo,
        Run: runNo,
        Point_Type: pt.pointType,
        Total_Sum: Number(total.toFixed(4)),
        [respCol]: null, // NEVER fabricate experimental measurements!
      };
      args.components.forEach((c, i) => {
        row[c] = Number((pt.coords[i] * total).toFixed(4));
      });
      rows.push(row);
      runNo++;
    }
  }

  const label =
    args.designKind === 'simplex_lattice'
      ? `Simplex-Lattice {${q}, ${m}}`
      : `Simplex-Centroid (q=${q})`;

  return {
    id: `mix_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${label} Mixture Design`,
    fileName: `mixture_${args.designKind}_q${q}.generated`,
    provenance: 'raw',
    description: `Generated ${label} membrane mixture matrix (${rows.length} runs, Σ = ${total}). Response column "${respCol}" is intentionally blank until measured in the laboratory.`,
    mappedTargets: [],
    columns,
    rows,
    profiles: profileColumns(columns, rows),
  };
}

export type ScheffeOrder = 'linear' | 'quadratic' | 'special_cubic';

export interface ScheffeTerm {
  key: string;
  label: string;
  indices: number[]; // e.g., [0], [0,1], [0,1,2]
  beta: number;
  se: number;
  t: number;
  p: number;
  significant: boolean;
}

export interface ScheffeModelFit {
  order: ScheffeOrder;
  components: string[];
  responseCol: string;
  total: number;
  n: number;
  p: number;
  dfModel: number; // p - 1 relative to grand mean (no-intercept Scheffé!)
  dfResidual: number;
  r2: number;
  adjR2: number;
  predR2: number | null;
  rmse: number;
  fValue: number;
  pValue: number;
  equation: string;
  terms: ScheffeTerm[];
  predictedOptimum: {
    proportions: Record<string, number>; // on original scale summing to `total`
    fractions: number[]; // summing to 1
    predictedY: number;
  };
  fitted: { actual: number; predicted: number; residual: number; fractions: number[]; rowIndex: number }[];
  predictFraction: (frac: number[]) => number;
}

/**
 * Fit canonical no-intercept Scheffé mixture polynomial strictly on validated mixture rows.
 * Note: Returns null with reason if constraints are violated or matrix is rank-deficient.
 */
export function fitScheffeModel(args: {
  rows: DatasetRow[];
  componentCols: string[];
  responseCol: string;
  order: ScheffeOrder;
  expectedTotal?: number;
  tolerance?: number;
  alpha?: number;
}): { fit: ScheffeModelFit | null; constraint: MixtureConstraintCheck; error?: string } {
  const constraint = checkMixtureConstraints(
    args.rows,
    args.componentCols,
    args.expectedTotal,
    args.tolerance
  );
  if (!constraint.valid) {
    return { fit: null, constraint, error: constraint.reason };
  }

  const q = args.componentCols.length;
  const total = constraint.targetTotal;
  const obs: { rowIndex: number; frac: number[]; y: number }[] = [];
  for (const r of args.rows) {
    const y = r[args.responseCol];
    if (typeof y !== 'number' || !Number.isFinite(y)) continue;
    const raw = args.componentCols.map((c) => r[c]);
    if (raw.some((v) => typeof v !== 'number' || !Number.isFinite(v))) continue;
    const vals = raw as number[];
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum <= 0) continue;
    obs.push({ rowIndex: r.__rowIndex, frac: vals.map((v) => v / sum), y });
  }

  // Build canonical Scheffé term indices (NO intercept!)
  const termSpecs: { key: string; label: string; indices: number[] }[] = [];
  for (let i = 0; i < q; i++) {
    termSpecs.push({ key: `x${i + 1}`, label: args.componentCols[i], indices: [i] });
  }
  if (args.order === 'quadratic' || args.order === 'special_cubic') {
    for (let i = 0; i < q; i++) {
      for (let j = i + 1; j < q; j++) {
        termSpecs.push({
          key: `x${i + 1}*x${j + 1}`,
          label: `${args.componentCols[i]} × ${args.componentCols[j]}`,
          indices: [i, j],
        });
      }
    }
  }
  if (args.order === 'special_cubic' && q >= 3) {
    for (let i = 0; i < q; i++) {
      for (let j = i + 1; j < q; j++) {
        for (let k = j + 1; k < q; k++) {
          termSpecs.push({
            key: `x${i + 1}*x${j + 1}*x${k + 1}`,
            label: `${args.componentCols[i]} × ${args.componentCols[j]} × ${args.componentCols[k]}`,
            indices: [i, j, k],
          });
        }
      }
    }
  }

  const p = termSpecs.length;
  const n = obs.length;
  if (n < p) {
    return {
      fit: null,
      constraint,
      error: `Need at least ${p} complete runs with non-missing "${args.responseCol}" to fit a Scheffé ${args.order} model (found ${n}).`,
    };
  }

  const evalRow = (frac: number[]) =>
    termSpecs.map((t) => t.indices.reduce((prod, idx) => prod * frac[idx], 1));

  const X = obs.map((o) => evalRow(o.frac));
  const ys = obs.map((o) => o.y);

  let XtXInv: number[][];
  let beta: number[];
  try {
    const Xt = matTranspose(X);
    XtXInv = matInverse(matMul(Xt, X));
    beta = matVec(XtXInv, matVec(Xt, ys));
  } catch {
    return {
      fit: null,
      constraint,
      error: `Design matrix is singular / collinear for Scheffé ${args.order} model. Try a lower-order model (e.g., Linear) or add interior blend points.`,
    };
  }

  const predictFraction = (frac: number[]): number => {
    const row = evalRow(frac);
    return row.reduce((acc, v, j) => acc + v * beta[j], 0);
  };

  const fitted = obs.map((o) => {
    const pred = predictFraction(o.frac);
    return { actual: o.y, predicted: pred, residual: o.y - pred, fractions: o.frac, rowIndex: o.rowIndex };
  });

  const yMean = mean(ys);
  const sse = fitted.reduce((acc, f) => acc + f.residual ** 2, 0);
  const sst = ys.reduce((acc, y) => acc + (y - yMean) ** 2, 0);
  const ssr = Math.max(0, sst - sse);
  const dfModel = Math.max(1, p - 1); // corrected for mean since sum(x_i) = 1 spans the intercept!
  const dfResidual = n - p;
  const mse = dfResidual > 0 ? sse / dfResidual : NaN;
  const rmse = dfResidual > 0 ? Math.sqrt(Math.max(0, mse)) : 0;
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const adjR2 =
    sst > 0 && dfResidual > 0 ? 1 - (sse / dfResidual) / (sst / (n - 1)) : r2;

  let press = 0;
  let pressOk = dfResidual > 0;
  if (pressOk) {
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      const tmp = matVec(XtXInv, xi);
      const hii = xi.reduce((acc, v, j) => acc + v * tmp[j], 0);
      if (hii >= 1 - 1e-10) {
        pressOk = false;
        break;
      }
      press += (fitted[i].residual / (1 - hii)) ** 2;
    }
  }
  const predR2 = pressOk && sst > 0 ? 1 - press / sst : null;

  const fValue = dfResidual > 0 && mse > 0 ? (ssr / dfModel) / mse : dfResidual === 0 ? NaN : Infinity;
  const pValue = Number.isFinite(fValue) && dfResidual > 0 ? fSurvival(fValue, dfModel, dfResidual) : NaN;

  const alpha = args.alpha ?? 0.05;
  const terms: ScheffeTerm[] = termSpecs.map((ts, j) => {
    const se = dfResidual > 0 ? Math.sqrt(Math.max(0, XtXInv[j][j] * mse)) : NaN;
    const t = Number.isFinite(se) && se > 0 ? beta[j] / se : NaN;
    const pv = Number.isFinite(t) ? tPValueTwoSided(t, dfResidual) : NaN;
    return {
      key: ts.key,
      label: ts.label,
      indices: ts.indices,
      beta: beta[j],
      se,
      t,
      p: pv,
      significant: Number.isFinite(pv) && pv < alpha,
    };
  });

  // Search simplex for predicted maximum response
  let bestFrac = new Array<number>(q).fill(1 / q);
  let bestY = predictFraction(bestFrac);
  const gridSteps = q === 2 ? 100 : q === 3 ? 40 : q === 4 ? 14 : 8;
  const cur = new Array<number>(q).fill(0);
  const search = (idx: number, rem: number) => {
    if (idx === q - 1) {
      cur[idx] = rem;
      const f = cur.map((c) => c / gridSteps);
      const y = predictFraction(f);
      if (y > bestY) {
        bestY = y;
        bestFrac = f;
      }
      return;
    }
    for (let v = 0; v <= rem; v++) {
      cur[idx] = v;
      search(idx + 1, rem - v);
    }
  };
  if (q <= 5) {
    search(0, gridSteps);
  } else {
    // Also evaluate observed compositions for high q
    for (const o of obs) {
      const y = predictFraction(o.frac);
      if (y > bestY) {
        bestY = y;
        bestFrac = [...o.frac];
      }
    }
  }

  const proportions: Record<string, number> = {};
  args.componentCols.forEach((c, i) => {
    proportions[c] = bestFrac[i] * total;
  });

  const equation =
    'ŷ = ' +
    terms
      .map((t, i) => {
        const sgn = i === 0 ? (t.beta < 0 ? '−' : '') : t.beta < 0 ? ' − ' : ' + ';
        return `${sgn}${Math.abs(t.beta).toFixed(3)}·(${t.label})`;
      })
      .join('');

  return {
    fit: {
      order: args.order,
      components: args.componentCols,
      responseCol: args.responseCol,
      total,
      n,
      p,
      dfModel,
      dfResidual,
      r2,
      adjR2,
      predR2,
      rmse,
      fValue,
      pValue,
      equation,
      terms,
      predictedOptimum: { proportions, fractions: bestFrac, predictedY: bestY },
      fitted,
      predictFraction,
    },
    constraint,
  };
}

// ---------------------------------------------------------------------------
// 4. Multi-Response Membrane Performance Ranking & Desirability
// ---------------------------------------------------------------------------

/** Derringer–Suich individual desirability d_i in [0, 1] */
export function individualDesirability(
  value: number,
  goal: 'maximize' | 'minimize' | 'target',
  lower: number,
  upper: number,
  target?: number,
  s = 1
): number {
  if (!Number.isFinite(value) || !Number.isFinite(lower) || !Number.isFinite(upper)) return NaN;
  const span = upper - lower;
  if (span <= 1e-12) return 1;
  if (goal === 'maximize') {
    if (value <= lower) return 0;
    if (value >= upper) return 1;
    return Math.pow((value - lower) / span, s);
  }
  if (goal === 'minimize') {
    if (value <= lower) return 1;
    if (value >= upper) return 0;
    return Math.pow((upper - value) / span, s);
  }
  // target
  const t = target !== undefined && Number.isFinite(target) ? target : (lower + upper) / 2;
  if (value <= lower || value >= upper) return 0;
  if (Math.abs(value - t) <= 1e-12) return 1;
  if (value < t) return Math.pow((value - lower) / Math.max(1e-12, t - lower), s);
  return Math.pow((upper - value) / Math.max(1e-12, upper - t), s);
}

export interface RankedMembraneRow {
  label: string;
  color: string;
  isDes: boolean;
  nMin: number;
  nMax: number;
  overallRank: number;
  compositeDesirability: number; // weighted geometric mean (Derringer–Suich)
  weightedScore: number; // weighted arithmetic mean (0..100) for transparent comparison when a d_i=0
  isParetoOptimal: boolean;
  primaryCld: string;
  criteriaValues: Record<
    string,
    {
      rawValue: number;
      desirability: number;
      individualRank: number;
    }
  >;
  tradeoffNote: string;
}

export interface MembraneRankingResult {
  criteria: (RankingCriterionConfig & { effLower: number; effUpper: number })[];
  rows: RankedMembraneRow[];
  primaryResponseCol: string;
  statisticalTiesWithTop: string[];
  practicalNote: string;
}

export function rankMembranes(args: {
  rows: DatasetRow[];
  groupCol: string;
  criteria: RankingCriterionConfig[];
  library: MembraneFormulation[];
  correction?: MultiplicityCorrection;
}): MembraneRankingResult | null {
  const active = args.criteria.filter((c) => c.enabled && c.weight > 0);
  if (active.length === 0 || !args.groupCol) return null;

  const groupLabels: string[] = [];
  const seen = new Set<string>();
  for (const r of args.rows) {
    const g = r[args.groupCol];
    if (g === null || g === undefined) continue;
    const s = String(g).trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    groupLabels.push(s);
  }
  if (groupLabels.length === 0) return null;

  // Compute raw criterion values per membrane
  const rawTable = new Map<string, Record<string, number>>();
  const nMap = new Map<string, { min: number; max: number }>();

  for (const label of groupLabels) {
    const gRows = args.rows.filter((r) => String(r[args.groupCol] ?? '').trim() === label);
    const vals: Record<string, number> = {};
    let nMin = Infinity;
    let nMax = 0;
    for (const crit of active) {
      const nums = gRows
        .map((r) => r[crit.column])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      nMin = Math.min(nMin, nums.length);
      nMax = Math.max(nMax, nums.length);
      if (nums.length === 0) {
        vals[crit.id] = NaN;
      } else {
        const d = describe(nums);
        vals[crit.id] =
          crit.metric === 'mean'
            ? d.mean
            : crit.metric === 'median'
            ? d.median
            : crit.metric === 'sd'
            ? nums.length >= 2
              ? d.sd
              : NaN
            : nums.length >= 2
            ? d.rsd
            : NaN;
      }
    }
    rawTable.set(label, vals);
    nMap.set(label, { min: Number.isFinite(nMin) ? nMin : 0, max: nMax });
  }

  // Resolve effective lower/upper bounds per criterion
  const resolvedCriteria = active.map((c) => {
    const allVals = groupLabels
      .map((l) => rawTable.get(l)![c.id])
      .filter((v) => Number.isFinite(v));
    const minV = allVals.length > 0 ? Math.min(...allVals) : 0;
    const maxV = allVals.length > 0 ? Math.max(...allVals) : 1;
    // Slight padding when min == max handled in individualDesirability
    const effLower = c.lower !== undefined && Number.isFinite(c.lower) ? c.lower : minV;
    const effUpper = c.upper !== undefined && Number.isFinite(c.upper) ? c.upper : maxV;
    return { ...c, effLower, effUpper };
  });

  // Individual ranks per criterion
  const indRanks = new Map<string, Record<string, number>>();
  for (const label of groupLabels) indRanks.set(label, {});

  for (const c of resolvedCriteria) {
    const scored = groupLabels
      .map((l) => ({
        l,
        v: rawTable.get(l)![c.id],
      }))
      .filter((x) => Number.isFinite(x.v));
    scored.sort((a, b) => {
      if (c.goal === 'maximize') return b.v - a.v;
      if (c.goal === 'minimize') return a.v - b.v;
      const t = c.target ?? (c.effLower + c.effUpper) / 2;
      return Math.abs(a.v - t) - Math.abs(b.v - t);
    });
    scored.forEach((item, idx) => {
      indRanks.get(item.l)![c.id] = idx + 1;
    });
  }

  // Primary response CLD (highest-weight mean/median criterion)
  const primaryCrit =
    [...resolvedCriteria]
      .filter((c) => c.metric === 'mean' || c.metric === 'median')
      .sort((a, b) => b.weight - a.weight)[0] ?? resolvedCriteria[0];

  const primaryGroups = groupLabels.map((label, i) => {
    const matches = args.rows.filter((r) => String(r[args.groupCol] ?? '').trim() === label);
    const values: number[] = [];
    const rowIndices: number[] = [];
    for (const r of matches) {
      const v = r[primaryCrit.column];
      if (typeof v === 'number' && Number.isFinite(v)) {
        values.push(v);
        rowIndices.push(r.__rowIndex);
      }
    }
    return {
      label,
      values,
      rowIndices,
      color: resolveMembraneColor(label, args.library, i),
      isDes: isDesLabel(label, args.library),
    };
  });

  const screening: MembraneScreeningResult | null =
    primaryGroups.filter((g) => g.values.length > 0).length >= 2
      ? runMembraneScreening({
          groups: primaryGroups,
          responseCol: primaryCrit.column,
          groupCol: args.groupCol,
          correction: args.correction ?? 'holm',
        })
      : null;

  const cldMap = new Map<string, string>();
  screening?.groups.forEach((g) => cldMap.set(g.label, g.cld));

  // Build scored rows
  const draft: RankedMembraneRow[] = groupLabels.map((label, idx) => {
    const vals = rawTable.get(label)!;
    const criteriaValues: RankedMembraneRow['criteriaValues'] = {};
    let wSum = 0;
    let arithSum = 0;
    let logProd = 0;
    let hasZero = false;

    for (const c of resolvedCriteria) {
      const rv = vals[c.id];
      const d = individualDesirability(rv, c.goal, c.effLower, c.effUpper, c.target, 1);
      criteriaValues[c.id] = {
        rawValue: rv,
        desirability: d,
        individualRank: indRanks.get(label)![c.id] ?? groupLabels.length,
      };
      if (Number.isFinite(d)) {
        wSum += c.weight;
        arithSum += c.weight * d;
        if (d <= 0) hasZero = true;
        else logProd += c.weight * Math.log(d);
      }
    }

    const compositeDesirability = wSum > 0 ? (hasZero ? 0 : Math.exp(logProd / wSum)) : 0;
    const weightedScore = wSum > 0 ? (arithSum / wSum) * 100 : 0;

    // Trade-off note: flag when ranked #1 on primary recovery/response but penalised by precision/another metric
    const bestOnPrimary = criteriaValues[primaryCrit.id]?.individualRank === 1;
    const worstCrit = [...resolvedCriteria]
      .filter((c) => Number.isFinite(criteriaValues[c.id]?.desirability))
      .sort((a, b) => criteriaValues[a.id].desirability - criteriaValues[b.id].desirability)[0];
    let tradeoffNote = 'Balanced profile';
    if (hasZero && worstCrit) {
      tradeoffNote = `Desirability = 0 due to boundary/worst score in ${worstCrit.label}`;
    } else if (bestOnPrimary && worstCrit && worstCrit.id !== primaryCrit.id && criteriaValues[worstCrit.id].desirability < 0.4) {
      tradeoffNote = `Top ${primaryCrit.label}, penalised by ${worstCrit.label}`;
    } else if (worstCrit && criteriaValues[worstCrit.id].desirability < 0.3) {
      tradeoffNote = `Weakness in ${worstCrit.label}`;
    }

    return {
      label,
      color: resolveMembraneColor(label, args.library, idx),
      isDes: isDesLabel(label, args.library),
      nMin: nMap.get(label)!.min,
      nMax: nMap.get(label)!.max,
      overallRank: 0,
      compositeDesirability,
      weightedScore,
      isParetoOptimal: false,
      primaryCld: cldMap.get(label) ?? '—',
      criteriaValues,
      tradeoffNote,
    };
  });

  // Pareto optimality check over individual desirabilities (maximize all d_i)
  for (let i = 0; i < draft.length; i++) {
    let dominated = false;
    for (let j = 0; j < draft.length; j++) {
      if (i === j) continue;
      let allGe = true;
      let anyGt = false;
      let comparable = 0;
      for (const c of resolvedCriteria) {
        const di = draft[i].criteriaValues[c.id].desirability;
        const dj = draft[j].criteriaValues[c.id].desirability;
        if (!Number.isFinite(di) || !Number.isFinite(dj)) continue;
        comparable++;
        if (dj < di - 1e-9) {
          allGe = false;
          break;
        }
        if (dj > di + 1e-9) anyGt = true;
      }
      if (comparable > 0 && allGe && anyGt) {
        dominated = true;
        break;
      }
    }
    draft[i].isParetoOptimal = !dominated;
  }

  // Sort by composite desirability desc, breaking D=0 ties by weightedScore desc
  draft.sort((a, b) => {
    if (Math.abs(b.compositeDesirability - a.compositeDesirability) > 1e-9) {
      return b.compositeDesirability - a.compositeDesirability;
    }
    return b.weightedScore - a.weightedScore;
  });
  draft.forEach((r, i) => {
    r.overallRank = i + 1;
  });

  const top = draft[0];
  const primaryBest = draft.find((r) => r.criteriaValues[primaryCrit.id]?.individualRank === 1);
  let practicalNote =
    'Composite desirability reflects your selected weights across all active criteria. Always distinguish statistical significance (CLD grouping letters) from practical extraction trade-offs (e.g., reproducibility vs. recovery).';
  if (top && primaryBest && top.label !== primaryBest.label) {
    practicalNote = `Note: "${primaryBest.label}" achieved the highest ${primaryCrit.label}, but "${top.label}" ranked #1 overall (D = ${top.compositeDesirability.toFixed(3)}) after accounting for your multi-response weights (e.g., reproducibility / enrichment).`;
  }

  return {
    criteria: resolvedCriteria,
    rows: draft,
    primaryResponseCol: primaryCrit.column,
    statisticalTiesWithTop: screening?.topGroupStatisticallyTiedWith ?? [],
    practicalNote,
  };
}

// ---------------------------------------------------------------------------
// 5. Extraction Recovery (%), Enrichment Factor & Volume Calculator
// ---------------------------------------------------------------------------

export type ConcUnit = 'ng/mL' | 'µg/L' | 'µg/mL' | 'mg/L' | 'mg/mL' | 'g/L' | 'nM' | 'µM' | 'mM' | 'M';
export type VolUnit = 'nL' | 'µL' | 'mL' | 'L';
export type AmountUnit = 'pg' | 'ng' | 'µg' | 'mg' | 'g' | 'pmol' | 'nmol' | 'µmol' | 'mmol' | 'mol';

const CONC_INFO: Record<ConcUnit, { basis: 'mass' | 'molar'; toBasePerL: number }> = {
  // Base mass conc = mg/L (= µg/mL); base molar conc = mol/L (M)
  'ng/mL': { basis: 'mass', toBasePerL: 1e-3 },
  'µg/L': { basis: 'mass', toBasePerL: 1e-3 },
  'µg/mL': { basis: 'mass', toBasePerL: 1 },
  'mg/L': { basis: 'mass', toBasePerL: 1 },
  'mg/mL': { basis: 'mass', toBasePerL: 1e3 },
  'g/L': { basis: 'mass', toBasePerL: 1e3 },
  nM: { basis: 'molar', toBasePerL: 1e-9 },
  µM: { basis: 'molar', toBasePerL: 1e-6 },
  mM: { basis: 'molar', toBasePerL: 1e-3 },
  M: { basis: 'molar', toBasePerL: 1 },
};

const VOL_TO_L: Record<VolUnit, number> = {
  nL: 1e-9,
  µL: 1e-6,
  mL: 1e-3,
  L: 1,
};

const AMOUNT_INFO: Record<AmountUnit, { basis: 'mass' | 'molar'; toBase: number }> = {
  // Base mass = mg; base molar = mol
  pg: { basis: 'mass', toBase: 1e-9 },
  ng: { basis: 'mass', toBase: 1e-6 },
  µg: { basis: 'mass', toBase: 1e-3 },
  mg: { basis: 'mass', toBase: 1 },
  g: { basis: 'mass', toBase: 1e3 },
  pmol: { basis: 'molar', toBase: 1e-12 },
  nmol: { basis: 'molar', toBase: 1e-9 },
  µmol: { basis: 'molar', toBase: 1e-6 },
  mmol: { basis: 'molar', toBase: 1e-3 },
  mol: { basis: 'molar', toBase: 1 },
};

export interface ExtractionCalcInput {
  mode: 'conc_volume' | 'amount';
  // Concentration & volume inputs
  cInitial?: number | null;
  cInitialUnit?: ConcUnit;
  cAcceptor?: number | null;
  cAcceptorUnit?: ConcUnit;
  vDonor?: number | null;
  vDonorUnit?: VolUnit;
  vAcceptor?: number | null;
  vAcceptorUnit?: VolUnit;
  /** Optional molar mass (g/mol) — required ONLY if converting between mass and molar concentration */
  molarMassGPerMol?: number | null;
  /** Optional dilution factor applied to acceptor phase before instrumental injection */
  acceptorDilutionFactor?: number | null;
  // Direct mass/molar amount inputs
  nInitial?: number | null;
  nInitialUnit?: AmountUnit;
  nExtracted?: number | null;
  nExtractedUnit?: AmountUnit;
}

export interface ExtractionCalcResult {
  enrichmentFactor: number | null;
  recoveryPct: number | null;
  maxTheoreticalEf: number | null; // V_donor / V_acceptor
  phaseRatio: number | null; // V_acceptor / V_donor
  initialAmountBase: number | null;
  extractedAmountBase: number | null;
  amountBaseUnit: string;
  correctedCAcceptor: number | null;
  formulaUsed: string[];
  errors: string[];
  warnings: string[];
}

export function computeExtractionMetrics(input: ExtractionCalcInput): ExtractionCalcResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const formulaUsed: string[] = [];

  if (input.mode === 'amount') {
    const n0 = input.nInitial;
    const na = input.nExtracted;
    const u0 = input.nInitialUnit ?? 'µg';
    const ua = input.nExtractedUnit ?? 'µg';
    if (n0 === null || n0 === undefined || !Number.isFinite(n0) || n0 <= 0) {
      errors.push('Initial analyte amount in donor phase must be a strictly positive number.');
    }
    if (na === null || na === undefined || !Number.isFinite(na) || na < 0) {
      errors.push('Extracted analyte amount in acceptor phase must be a non-negative number.');
    }
    const i0 = AMOUNT_INFO[u0];
    const ia = AMOUNT_INFO[ua];
    if (i0.basis !== ia.basis) {
      const mm = input.molarMassGPerMol;
      if (!mm || !Number.isFinite(mm) || mm <= 0) {
        errors.push(
          `Dimensional mismatch: "${u0}" (${i0.basis}) cannot be divided by "${ua}" (${ia.basis}) without providing molar mass (g/mol).`
        );
      }
    }
    if (errors.length > 0) {
      return {
        enrichmentFactor: null,
        recoveryPct: null,
        maxTheoreticalEf: null,
        phaseRatio: null,
        initialAmountBase: null,
        extractedAmountBase: null,
        amountBaseUnit: i0.basis === 'mass' ? 'mg' : 'mol',
        correctedCAcceptor: null,
        formulaUsed,
        errors,
        warnings,
      };
    }

    let n0Base = n0! * i0.toBase;
    let naBase = na! * ia.toBase;
    let baseUnit = i0.basis === 'mass' ? 'mg' : 'mol';
    if (i0.basis !== ia.basis) {
      const mm = input.molarMassGPerMol!; // g/mol = mg/mmol; 1 mol = mm * 1000 mg
      if (i0.basis === 'mass') {
        naBase = naBase * mm * 1000;
      } else {
        n0Base = n0Base * mm * 1000;
        baseUnit = 'mg';
      }
      formulaUsed.push(`Converted between mass and molar amounts using M = ${mm} g/mol.`);
    }

    const recoveryPct = (naBase / n0Base) * 100;
    formulaUsed.push('ER (%) = (n_extracted,acceptor / n_initial,donor) × 100');
    if (recoveryPct > 100) {
      warnings.push(
        `Calculated Recovery (${recoveryPct.toFixed(2)}%) exceeds 100%. Check calibration matrix enhancement, evaporation of acceptor phase, or unit entries.`
      );
    }
    warnings.push(
      'Enrichment Factor (EF = C_acceptor / C_initial) requires concentration (or both donor and acceptor volumes) and is distinct from mass-based Recovery (%).'
    );

    // If volumes were also supplied, compute derived EF
    let ef: number | null = null;
    let maxEf: number | null = null;
    let phaseRatio: number | null = null;
    if (
      typeof input.vDonor === 'number' &&
      input.vDonor > 0 &&
      typeof input.vAcceptor === 'number' &&
      input.vAcceptor > 0
    ) {
      const vdL = input.vDonor * VOL_TO_L[input.vDonorUnit ?? 'mL'];
      const vaL = input.vAcceptor * VOL_TO_L[input.vAcceptorUnit ?? 'µL'];
      maxEf = vdL / vaL;
      phaseRatio = vaL / vdL;
      ef = (naBase / vaL) / (n0Base / vdL);
      formulaUsed.push('EF = (n_extracted / V_acceptor) / (n_initial / V_donor)');
    }

    return {
      enrichmentFactor: ef,
      recoveryPct,
      maxTheoreticalEf: maxEf,
      phaseRatio,
      initialAmountBase: n0Base,
      extractedAmountBase: naBase,
      amountBaseUnit: baseUnit,
      correctedCAcceptor: null,
      formulaUsed,
      errors,
      warnings,
    };
  }

  // Mode: concentration + volume
  const c0 = input.cInitial;
  const caRaw = input.cAcceptor;
  const uC0 = input.cInitialUnit ?? 'µg/mL';
  const uCa = input.cAcceptorUnit ?? 'µg/mL';
  const df =
    input.acceptorDilutionFactor !== null &&
    input.acceptorDilutionFactor !== undefined &&
    Number.isFinite(input.acceptorDilutionFactor) &&
    input.acceptorDilutionFactor > 0
      ? input.acceptorDilutionFactor
      : 1;

  if (c0 === null || c0 === undefined || !Number.isFinite(c0) || c0 <= 0) {
    errors.push('Initial donor concentration (C_initial) must be a strictly positive number.');
  }
  if (caRaw === null || caRaw === undefined || !Number.isFinite(caRaw) || caRaw < 0) {
    errors.push('Final acceptor concentration (C_acceptor) must be a non-negative number.');
  }

  const info0 = CONC_INFO[uC0];
  const infoA = CONC_INFO[uCa];
  if (info0.basis !== infoA.basis) {
    const mm = input.molarMassGPerMol;
    if (!mm || !Number.isFinite(mm) || mm <= 0) {
      errors.push(
        `Dimensional mismatch: C_initial is in ${uC0} (${info0.basis}/vol) while C_acceptor is in ${uCa} (${infoA.basis}/vol). Provide molar mass (g/mol) or use matching dimensions.`
      );
    }
  }

  if (errors.length > 0) {
    return {
      enrichmentFactor: null,
      recoveryPct: null,
      maxTheoreticalEf: null,
      phaseRatio: null,
      initialAmountBase: null,
      extractedAmountBase: null,
      amountBaseUnit: info0.basis === 'mass' ? 'mg' : 'mol',
      correctedCAcceptor: null,
      formulaUsed,
      errors,
      warnings,
    };
  }

  const correctedCAcceptor = caRaw! * df;
  if (df !== 1) {
    formulaUsed.push(`Volume/dilution correction: C_acceptor,corr = C_measured × ${df}`);
  }

  let c0Base = c0! * info0.toBasePerL;
  let caBase = correctedCAcceptor * infoA.toBasePerL;
  let baseAmtUnit = info0.basis === 'mass' ? 'mg' : 'mol';

  if (info0.basis !== infoA.basis) {
    const mm = input.molarMassGPerMol!; // 1 mol/L = mm * 1000 mg/L
    if (info0.basis === 'mass') {
      caBase = caBase * mm * 1000;
    } else {
      c0Base = c0Base * mm * 1000;
      baseAmtUnit = 'mg';
    }
    formulaUsed.push(`Unit basis conversion applied using molar mass M = ${mm} g/mol.`);
  }

  const ef = caBase / c0Base;
  formulaUsed.push('EF = C_acceptor / C_initial (concentration-based enrichment)');

  // Strictly require BOTH donor and acceptor volumes before computing mass-based Recovery (%)!
  const hasVd = input.vDonor !== null && input.vDonor !== undefined && Number.isFinite(input.vDonor) && input.vDonor > 0;
  const hasVa = input.vAcceptor !== null && input.vAcceptor !== undefined && Number.isFinite(input.vAcceptor) && input.vAcceptor > 0;

  if (!hasVd || !hasVa) {
    warnings.push(
      'Extraction Recovery (%) NOT computed: both donor volume (V_initial) and acceptor volume (V_acceptor) are required. Recovery cannot be inferred from concentration values alone when phase volumes are missing.'
    );
    return {
      enrichmentFactor: ef,
      recoveryPct: null,
      maxTheoreticalEf: null,
      phaseRatio: null,
      initialAmountBase: null,
      extractedAmountBase: null,
      amountBaseUnit: baseAmtUnit,
      correctedCAcceptor,
      formulaUsed,
      errors,
      warnings,
    };
  }

  const vdL = input.vDonor! * VOL_TO_L[input.vDonorUnit ?? 'mL'];
  const vaL = input.vAcceptor! * VOL_TO_L[input.vAcceptorUnit ?? 'µL'];
  const initialAmountBase = c0Base * vdL;
  const extractedAmountBase = caBase * vaL;
  const recoveryPct = (extractedAmountBase / initialAmountBase) * 100;
  const maxTheoreticalEf = vdL / vaL;
  const phaseRatio = vaL / vdL;

  formulaUsed.push(
    'ER (%) = [(C_acceptor × V_acceptor) / (C_initial × V_initial)] × 100 = EF × (V_acceptor / V_initial) × 100'
  );
  formulaUsed.push('EF_max (100% recovery limit) = V_initial / V_acceptor');

  if (recoveryPct > 100.001) {
    warnings.push(
      `Recovery (${recoveryPct.toFixed(2)}%) exceeds 100% (EF = ${ef.toFixed(2)} > EF_max = ${maxTheoreticalEf.toFixed(2)}). Check volume units, acceptor evaporation, or matrix effect.`
    );
  }

  return {
    enrichmentFactor: ef,
    recoveryPct,
    maxTheoreticalEf,
    phaseRatio,
    initialAmountBase,
    extractedAmountBase,
    amountBaseUnit: baseAmtUnit,
    correctedCAcceptor,
    formulaUsed,
    errors,
    warnings,
  };
}

/** Build a new derived worksheet appending calculated EF & Recovery (%) to every row */
export function buildBatchExtractionTable(args: {
  sourceTable: DataTableAsset;
  cInitialCol: string;
  cInitialUnit: ConcUnit;
  cAcceptorCol: string;
  cAcceptorUnit: ConcUnit;
  vDonorCol?: string;
  vDonorConst?: number | null;
  vDonorUnit: VolUnit;
  vAcceptorCol?: string;
  vAcceptorConst?: number | null;
  vAcceptorUnit: VolUnit;
  dilutionFactor?: number;
  molarMassGPerMol?: number | null;
}): { table: DataTableAsset; computedEf: number; computedEr: number; warningCount: number } {
  const newCols = [
    ...args.sourceTable.columns,
    'Calc_EF',
    'Calc_Recovery (%)',
    'Calc_EF_max',
  ];
  let computedEf = 0;
  let computedEr = 0;
  let warningCount = 0;

  const newRows: DatasetRow[] = args.sourceTable.rows.map((r) => {
    const c0 = r[args.cInitialCol];
    const ca = r[args.cAcceptorCol];
    const vd = args.vDonorCol ? r[args.vDonorCol] : args.vDonorConst;
    const va = args.vAcceptorCol ? r[args.vAcceptorCol] : args.vAcceptorConst;

    const res = computeExtractionMetrics({
      mode: 'conc_volume',
      cInitial: typeof c0 === 'number' ? c0 : null,
      cInitialUnit: args.cInitialUnit,
      cAcceptor: typeof ca === 'number' ? ca : null,
      cAcceptorUnit: args.cAcceptorUnit,
      vDonor: typeof vd === 'number' ? vd : null,
      vDonorUnit: args.vDonorUnit,
      vAcceptor: typeof va === 'number' ? va : null,
      vAcceptorUnit: args.vAcceptorUnit,
      acceptorDilutionFactor: args.dilutionFactor ?? 1,
      molarMassGPerMol: args.molarMassGPerMol ?? null,
    });

    if (res.enrichmentFactor !== null) computedEf++;
    if (res.recoveryPct !== null) computedEr++;
    if (res.warnings.length > 0 || res.errors.length > 0) warningCount++;

    return {
      ...r,
      Calc_EF: res.enrichmentFactor !== null ? Number(res.enrichmentFactor.toFixed(4)) : null,
      'Calc_Recovery (%)': res.recoveryPct !== null ? Number(res.recoveryPct.toFixed(3)) : null,
      Calc_EF_max: res.maxTheoreticalEf !== null ? Number(res.maxTheoreticalEf.toFixed(4)) : null,
    };
  });

  return {
    table: {
      id: `calc_er_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: `${args.sourceTable.name} + EF & ER%`,
      fileName: args.sourceTable.fileName,
      provenance: 'calculated',
      description: `Derived from "${args.sourceTable.name}" using exact dimensional conversion (C_0: ${args.cInitialUnit}, C_a: ${args.cAcceptorUnit}, V_0: ${args.vDonorUnit}, V_a: ${args.vAcceptorUnit}). Raw source columns preserved verbatim.`,
      mappedTargets: [],
      columns: newCols,
      rows: newRows,
      profiles: profileColumns(newCols, newRows),
    },
    computedEf,
    computedEr,
    warningCount,
  };
}

// ---------------------------------------------------------------------------
// 6. Structured 4-Part Membrane Optimisation Report Builder
// ---------------------------------------------------------------------------

export interface MembraneReportBundle {
  markdown: string;
  tables: ScientificTableOutput[];
}

export function buildMembraneScientificReport(args: {
  projectTitle: string;
  datasetName: string;
  library: MembraneFormulation[];
  workspace: MembraneWorkspaceState;
  screening: MembraneScreeningResult | null;
  concAnalysis: ConcentrationAnalysisResult | null;
  desConcAnalysis: ConcentrationAnalysisResult | null;
  ranking: MembraneRankingResult | null;
  scheffeFit: ScheffeModelFit | null;
}): MembraneReportBundle {
  const {
    projectTitle,
    datasetName,
    library,
    workspace,
    screening,
    concAnalysis,
    desConcAnalysis,
    ranking,
    scheffeFit,
  } = args;

  const selected =
    library.find((m) => m.id === workspace.selectedMembraneId) ??
    (screening ? matchMembraneLabel(screening.highestMeanGroup, library) : null);

  const tables: ScientificTableOutput[] = [];
  const md: string[] = [
    `# Membrane Screening & Optimisation Scientific Report`,
    ``,
    `- **Project:** ${projectTitle}`,
    `- **Source Dataset:** ${datasetName || 'No dataset linked'}`,
    `- **Generated:** ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`,
    `- **Integrity Policy:** All metrics below are recalculated strictly from uploaded experimental measurements; model-predicted optima are explicitly separated from experimentally observed and laboratory-validated optima.`,
    ``,
    `---`,
    ``,
    `## A. Membrane Screening`,
  ];

  if (screening && screening.groups.length > 0) {
    const omText =
      screening.appliedMode === 'anova_tukey' && screening.anova
        ? `One-way ANOVA F(${screening.anova.dfBetween}, ${screening.anova.dfWithin}) = ${screening.anova.F.toFixed(3)}, p = ${screening.anova.p.toExponential(3)}, η² = ${screening.anova.eta2.toFixed(3)} + Tukey–Kramer HSD`
        : screening.appliedMode === 'welch_gh' && screening.welch
        ? `Welch's ANOVA F(${screening.welch.df1}, ${screening.welch.df2.toFixed(2)}) = ${screening.welch.F.toFixed(3)}, p = ${screening.welch.p.toExponential(3)} + Games–Howell (${screening.correction})`
        : screening.kruskal
        ? `Kruskal–Wallis H(${screening.kruskal.df}) = ${screening.kruskal.H.toFixed(3)}, p = ${screening.kruskal.p.toExponential(3)} + ${screening.appliedMode === 'mw_pairwise' ? 'Mann–Whitney U' : "Dunn's test"} (${screening.correction})`
        : 'Descriptive only';

    md.push(
      `- **Evaluated Formulations:** ${screening.groups.length} (total n = ${screening.totalN}, missing = ${screening.missingCount})`,
      `- **Primary Response:** ${screening.responseCol}`,
      `- **Statistical Method Applied:** ${omText}`,
      `- **Assumption Rationale:** ${screening.recommendationReason}`,
      `- **Highest Observed Mean:** ${screening.highestMeanGroup} (${screening.highestMean.toFixed(3)})`,
      `- **Lowest Observed RSD%:** ${screening.lowestRsdGroup} (${Number.isFinite(screening.lowestRsd) ? screening.lowestRsd.toFixed(2) + '%' : '—'})`,
      screening.topGroupStatisticallyTiedWith.length > 0
        ? `- **Statistical Equivalence Note:** "${screening.highestMeanGroup}" is NOT statistically significantly different (α = ${screening.alpha}) from: ${screening.topGroupStatisticallyTiedWith.join(', ')}.`
        : `- **Statistical Equivalence Note:** "${screening.highestMeanGroup}" is statistically separated from all other compared formulations at α = ${screening.alpha}.`,
      ``
    );

    const screenTable: ScientificTableOutput = {
      id: `tbl_mem_screening_${Date.now()}`,
      title: `Membrane Screening Summary — ${screening.responseCol}`,
      subtitle: `${datasetName} · ${omText}`,
      footnote: `Shared compact letter display (CLD) letters indicate no statistically significant difference at α = ${screening.alpha}. Abbreviations preserved verbatim.`,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: ['Formulation', 'Class', 'n', 'Mean', 'SD', 'SEM', 'RSD%', '95% CI', 'Median', 'IQR', 'Shapiro p', 'CLD'],
      numericColIndices: [2, 3, 4, 5, 6, 8, 9, 10],
      rows: screening.groups.map((g) => [
        g.label,
        g.isDes ? 'DES-modified' : 'Gel/Polymer',
        g.stats.n,
        g.stats.mean.toFixed(3),
        g.stats.n >= 2 ? g.stats.sd.toFixed(3) : '—',
        g.stats.n >= 2 ? g.stats.sem.toFixed(3) : '—',
        g.stats.n >= 2 && Number.isFinite(g.stats.rsd) ? g.stats.rsd.toFixed(2) : '—',
        g.stats.n >= 2 ? `[${g.stats.ci95Low.toFixed(2)}, ${g.stats.ci95High.toFixed(2)}]` : '—',
        g.stats.median.toFixed(3),
        g.stats.iqr.toFixed(3),
        Number.isFinite(g.stats.shapiroP) ? g.stats.shapiroP.toFixed(4) : '—',
        g.cld || '—',
      ]),
    };
    tables.push(screenTable);
  } else {
    md.push(`*No membrane screening dataset analysed yet.*`, ``);
  }

  if (ranking && ranking.rows.length > 0) {
    const rankTable: ScientificTableOutput = {
      id: `tbl_mem_ranking_${Date.now()}`,
      title: 'Multi-Response Membrane Performance Ranking (Derringer–Suich Desirability)',
      subtitle: `${datasetName} · Criteria: ${ranking.criteria.map((c) => `${c.label} (w=${c.weight})`).join(', ')}`,
      footnote: ranking.practicalNote,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: ['Rank', 'Formulation', 'Composite D', 'Weighted Score (%)', 'Pareto', 'Primary CLD', 'Trade-off Note'],
      numericColIndices: [0, 2, 3],
      rows: ranking.rows.map((r) => [
        r.overallRank,
        r.label,
        r.compositeDesirability.toFixed(4),
        r.weightedScore.toFixed(2),
        r.isParetoOptimal ? 'Yes' : 'No',
        r.primaryCld,
        r.tradeoffNote,
      ]),
    };
    tables.push(rankTable);
  }

  md.push(`## B. Composition Optimisation`, ``);

  if (concAnalysis) {
    const rec = concAnalysis.models.find((m) => m.kind === concAnalysis.recommendedModelKind) ?? concAnalysis.models[0];
    md.push(
      `### Total Membrane Percentage / Concentration (${concAnalysis.xCol} → ${concAnalysis.yCol})`,
      `- **Tested Range:** ${concAnalysis.minX} – ${concAnalysis.maxX} ${concAnalysis.unit} (${concAnalysis.distinctLevels} distinct levels, n = ${concAnalysis.n})`,
      `- **Experimentally Observed Maximum:** **${concAnalysis.observedBest.x} ${concAnalysis.unit}** (mean = ${concAnalysis.observedBest.mean.toFixed(3)} ± ${concAnalysis.observedBest.n >= 2 ? concAnalysis.observedBest.sd.toFixed(3) : '—'})`,
      `- **Recommended Regression Model:** ${rec.label} — \`${rec.equation}\``,
      `- **Diagnostics:** R² = ${rec.r2.toFixed(4)}, Adj R² = ${rec.adjR2.toFixed(4)}, Pred R² = ${rec.predR2 !== null ? rec.predR2.toFixed(4) : 'N/A'}, RMSE = ${rec.rmse.toFixed(4)}, F = ${rec.fValue.toFixed(3)}, p = ${rec.pValue.toExponential(3)}`,
      `- **Model-Predicted Interpolated Optimum:** **${rec.predictedOptimumX.toFixed(3)} ${concAnalysis.unit}** (ŷ = ${rec.predictedOptimumY.toFixed(3)}${rec.predictedOptimumCiLow !== null && rec.predictedOptimumCiHigh !== null ? `, 95% CI [${rec.predictedOptimumCiLow.toFixed(3)}, ${rec.predictedOptimumCiHigh.toFixed(3)}]` : ''}) — *${rec.optimumNote}*`,
      concAnalysis.overConcentrationNote ? `- **Over-Concentration Alert:** ${concAnalysis.overConcentrationNote}` : `- **Over-Concentration Alert:** None detected within tested range.`,
      ``
    );
  } else {
    md.push(`- **Total Membrane Percentage:** Not yet fitted from current dataset.`, ``);
  }

  if (desConcAnalysis) {
    const rec = desConcAnalysis.models.find((m) => m.kind === desConcAnalysis.recommendedModelKind) ?? desConcAnalysis.models[0];
    md.push(
      `### DES Concentration Optimisation (${desConcAnalysis.xCol} → ${desConcAnalysis.yCol})`,
      `- **Experimentally Observed Best DES Conc.:** **${desConcAnalysis.observedBest.x} ${desConcAnalysis.unit}** (mean = ${desConcAnalysis.observedBest.mean.toFixed(3)})`,
      `- **Model-Predicted Optimum DES Conc.:** **${rec.predictedOptimumX.toFixed(3)} ${desConcAnalysis.unit}** (ŷ = ${rec.predictedOptimumY.toFixed(3)}, R² = ${rec.r2.toFixed(4)})`,
      desConcAnalysis.optimalRange ? `- **Optimal Performance Band:** ${desConcAnalysis.optimalRange.lowX} – ${desConcAnalysis.optimalRange.highX} ${desConcAnalysis.unit}` : '',
      ``
    );
  }

  if (scheffeFit) {
    md.push(
      `### Mixture Design (Scheffé ${scheffeFit.order} Polynomial)`,
      `- **Components (Σ = ${scheffeFit.total}):** ${scheffeFit.components.join(', ')}`,
      `- **Equation:** \`${scheffeFit.equation}\``,
      `- **Diagnostics:** R² = ${scheffeFit.r2.toFixed(4)}, Adj R² = ${scheffeFit.adjR2.toFixed(4)}, Pred R² = ${scheffeFit.predR2 !== null ? scheffeFit.predR2.toFixed(4) : 'N/A'}, RMSE = ${scheffeFit.rmse.toFixed(4)}`,
      `- **Model-Predicted Optimal Blend:** ${Object.entries(scheffeFit.predictedOptimum.proportions).map(([k, v]) => `${k} = ${v.toFixed(2)}`).join(', ')} (ŷ = ${scheffeFit.predictedOptimum.predictedY.toFixed(3)}) — *model-predicted, requires lab confirmation.*`,
      ``
    );
  }

  md.push(`## C. Final Selected Membrane`, ``);
  if (selected) {
    md.push(
      `- **Membrane ID & Name:** ${selected.id} — **${selected.name}**`,
      `- **Family:** ${selected.family}`,
      `- **Base Gel / Polymer Matrix:** ${selected.baseMatrix || 'Not specified'}${selected.baseMatrixPercentage !== null && selected.baseMatrixPercentage !== undefined ? ` (${selected.baseMatrixPercentage} ${selected.baseMatrixUnit ?? '% w/v'})` : ''}`,
      `- **Total Membrane Concentration:** ${workspace.selectedTotalPct ?? selected.totalMembraneConcentration ?? 'Not specified'} ${workspace.selectedTotalPctUnit ?? selected.totalMembraneUnit ?? ''}`.trim(),
      `- **Chemical Constituents:** ${selected.constituents.map((c) => `${c.name}${c.concentration !== null && c.concentration !== undefined ? ` (${c.concentration} ${c.concentrationUnit ?? ''})` : ''}${c.percentage !== null && c.percentage !== undefined ? ` [${c.percentage} ${c.percentageBasis ?? ''}]` : ''}`).join(', ')}`,
      selected.isDesSystem && selected.desSpec
        ? `- **DES Molar Ratio (${selected.desSpec.desCode}):** ${formatDesMolarRatio(selected)}${!selected.desSpec.molarRatioConfigured ? ' *(WARNING: molar ratio not yet entered by user)*' : ''}`
        : '',
      selected.isDesSystem && selected.desSpec?.desConcentration !== null && selected.desSpec?.desConcentration !== undefined
        ? `- **DES Concentration in Membrane:** ${selected.desSpec.desConcentration} ${selected.desSpec.desConcentrationUnit ?? '% w/v'}`
        : '',
      selected.preparationMethod ? `- **Preparation Method:** ${selected.preparationMethod}` : '',
      selected.associatedAnalyte ? `- **Associated Analyte:** ${selected.associatedAnalyte}` : '',
      ``
    );
  } else {
    md.push(`*No final membrane selected yet. Select a formulation in the Membrane Library or Ranking tab.*`, ``);
  }

  const vr = workspace.validationRecord;
  md.push(
    `## D. Scientific Validation (Observed vs. Predicted vs. Validated)`,
    ``,
    `1. **Experimentally Observed Optimum (Screening / Concentration trials):** ${
      screening
        ? `${screening.highestMeanGroup} (${screening.responseCol} = ${screening.highestMean.toFixed(3)})`
        : 'Not yet evaluated'
    }${
      concAnalysis
        ? `; total conc. = ${concAnalysis.observedBest.x} ${concAnalysis.unit} (${concAnalysis.observedBest.mean.toFixed(3)})`
        : ''
    }`,
    `2. **Model-Predicted Optimum (Interpolated — NOT yet confirmed unless listed in #3):** ${
      concAnalysis
        ? (() => {
            const r = concAnalysis.models.find((m) => m.kind === concAnalysis.recommendedModelKind) ?? concAnalysis.models[0];
            return `${r.predictedOptimumX.toFixed(3)} ${concAnalysis.unit} (ŷ = ${r.predictedOptimumY.toFixed(3)}, ${r.label})`;
          })()
        : 'No regression model fitted'
    }${
      scheffeFit
        ? `; Scheffé blend ŷ = ${scheffeFit.predictedOptimum.predictedY.toFixed(3)}`
        : ''
    }`,
    `3. **Experimentally Validated Optimum (Independent Confirmation Runs):** ${
      vr && (vr.observedRecovery !== null && vr.observedRecovery !== undefined)
        ? `Confirmed on ${vr.experimentDate || 'unspecified date'} — ${vr.validatedMembraneName || selected?.name || 'selected membrane'}: Recovery = ${vr.observedRecovery.toFixed(2)}%${vr.observedRecoverySd !== null && vr.observedRecoverySd !== undefined ? ` ± ${vr.observedRecoverySd.toFixed(2)}%` : ''}${vr.replicateN ? ` (n = ${vr.replicateN})` : ''}${vr.observedEf !== null && vr.observedEf !== undefined ? `, EF = ${vr.observedEf.toFixed(2)}` : ''}${vr.observedRsd !== null && vr.observedRsd !== undefined ? `, RSD = ${vr.observedRsd.toFixed(2)}%` : ''}. ${vr.conditionsNote ?? ''}`
        : '**Pending laboratory confirmation.** Model-predicted optima have NOT been confirmed experimentally yet.'
    }`,
    ``
  );

  if (workspace.reportNotes?.trim()) {
    md.push(`### Researcher Notes`, ``, workspace.reportNotes.trim(), ``);
  }

  return {
    markdown: md.filter((line) => line !== undefined).join('\n'),
    tables,
  };
}
