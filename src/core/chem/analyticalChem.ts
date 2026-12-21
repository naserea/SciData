/**
 * Analytical Chemistry, Electro-Membrane Extraction (EME), Calibration,
 * Method Validation, PLS1 Regression, and Paper Table Parser Engine.
 * Pure TypeScript · Exact double-precision statistical calculations.
 */

import { fSurvival, tCriticalTwoSided } from '../stats/distributions';
import { matInverse, matMul, matTranspose, matVec } from '../stats/regression';
import { mean, sd, shapiroWilk } from '../stats/tests';
import type {
  CellProvenance,
  DataTableAsset,
  DatasetRow,
  ReconstructedTableAsset,
  ScientificTableOutput,
} from '../types';
import { profileColumns } from '../ingest/csvParser';

// ---------------------------------------------------------------------------
// 1. EME Factor & Analytical Response Recogniser (18+ Factors, 17+ Responses)
// ---------------------------------------------------------------------------

export interface EmeVariableClassification {
  column: string;
  role: 'factor' | 'response' | 'meta' | 'unclassified';
  canonicalType: string;
  defaultUnit: string;
  category: 'electrical' | 'time' | 'chemical_ph' | 'membrane' | 'phase_volume' | 'physical' | 'performance' | 'sensitivity' | 'precision' | 'selectivity' | 'meta' | 'custom';
}

const EME_FACTOR_RULES: { type: string; unit: string; category: EmeVariableClassification['category']; re: RegExp }[] = [
  { type: 'Applied Voltage', unit: 'V', category: 'electrical', re: /\b(volt\w*|potential|kv|mv|applied v)\b/i },
  { type: 'Extraction Time', unit: 'min', category: 'time', re: /\b(ext\w* time|time|duration|min|minutes|seconds|sec)\b/i },
  { type: 'Donor-Phase pH', unit: 'pH', category: 'chemical_ph', re: /\b(donor.*ph|ph.*donor|sample.*ph|feed.*ph)\b/i },
  { type: 'Acceptor-Phase pH', unit: 'pH', category: 'chemical_ph', re: /\b(accept\w*.*ph|ph.*accept\w*|receiv\w*.*ph|strip\w*.*ph)\b/i },
  { type: 'DES Composition / Conc.', unit: '% w/v', category: 'membrane', re: /\b(des|deep eutectic|nad?es|choline|menthol|hbd|hba)\b/i },
  { type: 'Agarose Concentration', unit: '% w/v', category: 'membrane', re: /\b(agarose|ag conc|ag pct|ag %)\b/i },
  { type: 'Polymer Concentration', unit: '% w/v', category: 'membrane', re: /\b(polymer|chitosan|pa|pva|pvdf|peg|polyacrylamide|cellulose|alginate|gel conc|total polymer)\b/i },
  { type: 'Membrane Thickness', unit: 'mm', category: 'membrane', re: /\b(thick\w*|depth mem|film mm|um thick)\b/i },
  { type: 'Membrane Porosity', unit: '%', category: 'membrane', re: /\b(poros\w*|pore size|void frac)\b/i },
  { type: 'Membrane Additives / Modifiers', unit: '% w/v', category: 'membrane', re: /\b(urea|additive|modif\w*|nanopart\w*|cnt|graphene|go|mof|surfactant|carrier|dehp|tehp|npoe|ionic liquid)\b/i },
  { type: 'Membrane Composition / Formulation', unit: '', category: 'membrane', re: /\b(membrane|formul\w*|slm|gel type|support|composition)\b/i },
  { type: 'Acceptor-Phase Volume', unit: 'µL', category: 'phase_volume', re: /\b(accept\w*.*vol|vol.*accept\w*|final.*vol)\b/i },
  { type: 'Donor-Phase Volume', unit: 'mL', category: 'phase_volume', re: /\b(donor.*vol|sample.*vol|feed.*vol)\b/i },
  { type: 'Stirring / Agitation Speed', unit: 'rpm', category: 'physical', re: /\b(stir\w*|rpm|agitat\w*|shak\w*|vortex|speed)\b/i },
  { type: 'Ionic Strength / Salt Conc.', unit: 'mol/L', category: 'chemical_ph', re: /\b(salt|nacl|ionic strength|electrolyte|buffer conc)\b/i },
  { type: 'Temperature', unit: '°C', category: 'physical', re: /\b(temp\w*|celsius|kelvin)\b/i },
  { type: 'Analyte Concentration', unit: 'mg/L', category: 'chemical_ph', re: /\b(conc\w*|spike|initial c|analyte c|std|standard|dose|ppm|ppb|ug l|mg l)\b/i },
  { type: 'Generic pH', unit: 'pH', category: 'chemical_ph', re: /(^|\s)ph(\s|$)/i },
];

const EME_RESPONSE_RULES: { type: string; unit: string; category: EmeVariableClassification['category']; re: RegExp }[] = [
  { type: 'Extraction Recovery', unit: '%', category: 'performance', re: /(\b(recov\w*|er pct|er %)\b|\ber(?=\s|$))/i },
  { type: 'Extraction Efficiency', unit: '%', category: 'performance', re: /(\b(effic\w*)\b|^ee\b)/i },
  { type: 'Enrichment Factor', unit: 'fold', category: 'performance', re: /(\b(enrich\w*|preconc\w*)\b|\bef\b)/i },
  { type: 'Extraction Yield', unit: '%', category: 'performance', re: /\b(yield|mass transfer|flux)\b/i },
  { type: 'Peak Area', unit: 'mAU·s', category: 'sensitivity', re: /\b(peak area|area|chromat\w* area|auc)\b/i },
  { type: 'Peak Intensity / Height', unit: 'a.u.', category: 'sensitivity', re: /\b(intens\w*|peak height|fluor\w*|absorb\w*|signal|response|counts)\b/i },
  { type: 'Analytical Sensitivity', unit: 'slope', category: 'sensitivity', re: /\b(sensitiv\w*|slope|calibration factor)\b/i },
  { type: 'Signal-to-Noise Ratio', unit: 'S/N', category: 'sensitivity', re: /\b(s n|snr|signal to noise)\b/i },
  { type: 'Limit of Detection (LOD)', unit: 'mg/L', category: 'sensitivity', re: /\b(lod|detection limit)\b/i },
  { type: 'Limit of Quantification (LOQ)', unit: 'mg/L', category: 'sensitivity', re: /\b(loq|quantif\w* limit)\b/i },
  { type: 'Relative Standard Deviation (RSD%)', unit: '%', category: 'precision', re: /\b(rsd|cv pct|cv %|repeat\w*|reproduc\w*|precision)\b/i },
  { type: 'Selectivity / Separation Factor', unit: 'ratio', category: 'selectivity', re: /\b(selectiv\w*|alpha|resolution|separat\w* factor|cleanup)\b/i },
  { type: 'Matrix Effect', unit: '%', category: 'selectivity', re: /(\b(matrix effect|ion suppress\w*)\b|^me\b)/i },
  { type: 'Current / Electrical Performance', unit: 'mA', category: 'electrical', re: /\b(current|microamp|milliamp|ma|ua|conduct\w*|resist\w*|power|joule)\b/i },
  { type: 'Analysis Time', unit: 'min', category: 'time', re: /\b(analysis time|run time|retention|elution)\b/i },
];

const META_RE = /^(std order|run order|run|order|block|point type|replicate|rep|id|sample id|trial|no|index)$/i;

export function classifyEmeColumns(columns: string[]): EmeVariableClassification[] {
  return columns.map((col) => {
    const clean = col.replace(/[_.-]+/g, ' ').trim();
    if (META_RE.test(clean)) {
      return { column: col, role: 'meta', canonicalType: 'Design Metadata', defaultUnit: '', category: 'meta' };
    }
    for (const rr of EME_RESPONSE_RULES) {
      if (rr.re.test(clean)) {
        return { column: col, role: 'response', canonicalType: rr.type, defaultUnit: rr.unit, category: rr.category };
      }
    }
    for (const fr of EME_FACTOR_RULES) {
      if (fr.re.test(clean)) {
        return { column: col, role: 'factor', canonicalType: fr.type, defaultUnit: fr.unit, category: fr.category };
      }
    }
    return { column: col, role: 'unclassified', canonicalType: 'User-Defined Variable', defaultUnit: '', category: 'custom' };
  });
}

// ---------------------------------------------------------------------------
// 2. Calibration & Quantification Suite (OLS, WLS, Quadratic + Mandel Test)
// ---------------------------------------------------------------------------

export type CalibrationWeightMode = 'none' | 'inv_x' | 'inv_x2' | 'inv_y2';

export interface CalibrationPointResult {
  index: number;
  x: number;
  y: number;
  weight: number;
  fittedLinear: number;
  fittedPoly: number;
  residualLinear: number;
  backCalcConc: number;
  pctBias: number; // 100 * (backCalc - x) / x
  within15Pct: boolean;
}

export interface CalibrationSuiteResult {
  n: number;
  weightMode: CalibrationWeightMode;
  xMin: number;
  xMax: number;
  // Linear (OLS or WLS)
  slope: number;
  intercept: number;
  seSlope: number;
  seIntercept: number;
  slopeCiLow: number;
  slopeCiHigh: number;
  interceptCiLow: number;
  interceptCiHigh: number;
  r2: number;
  r: number;
  adjR2: number;
  syx: number; // residual SD of y on x
  // Quadratic polynomial y = c0 + c1*x + c2*x^2
  polyCoeffs: [number, number, number] | null;
  polyR2: number | null;
  polySyx: number | null;
  // Mandel's linearity F-test (ISO 8466-1): linear vs quadratic
  mandelF: number | null;
  mandelP: number | null;
  linearityConclusion: string;
  // Documented LOD / LOQ methods
  lodLoq: {
    ichResidual: { lod: number; loq: number; formula: string };
    interceptSe: { lod: number; loq: number; formula: string };
    blankSd: { lod: number; loq: number; formula: string } | null;
    snrRef: { lod: number; loq: number; formula: string } | null;
  };
  // Matrix effect if second series provided
  matrixEffectPct: number | null;
  matrixSlope: number | null;
  points: CalibrationPointResult[];
  meanAbsPctBias: number;
  warnings: string[];
}

export function fitCalibrationSuite(
  xs: number[],
  ys: number[],
  weightMode: CalibrationWeightMode = 'none',
  options?: {
    blankSd?: number;
    noiseSd?: number;
    matrixYs?: number[];
    alpha?: number;
  }
): CalibrationSuiteResult | null {
  const pairs: { x: number; y: number }[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      pairs.push({ x: xs[i], y: ys[i] });
    }
  }
  const n = pairs.length;
  if (n < 3) return null;

  const alpha = options?.alpha ?? 0.05;
  const warnings: string[] = [];

  const rawW = pairs.map((p) => {
    if (weightMode === 'inv_x') return Math.abs(p.x) > 1e-12 ? 1 / Math.abs(p.x) : 1;
    if (weightMode === 'inv_x2') return Math.abs(p.x) > 1e-12 ? 1 / (p.x * p.x) : 1;
    if (weightMode === 'inv_y2') return Math.abs(p.y) > 1e-12 ? 1 / (p.y * p.y) : 1;
    return 1;
  });
  // Normalise weights so sum(w) = n (standard WLS analytical chemistry convention)
  const sumRawW = rawW.reduce((a, b) => a + b, 0);
  const w = rawW.map((wi) => (wi * n) / (sumRawW || 1));

  const xBarW = pairs.reduce((a, p, i) => a + w[i] * p.x, 0) / n;
  const yBarW = pairs.reduce((a, p, i) => a + w[i] * p.y, 0) / n;
  const sxx = pairs.reduce((a, p, i) => a + w[i] * (p.x - xBarW) ** 2, 0);
  const syy = pairs.reduce((a, p, i) => a + w[i] * (p.y - yBarW) ** 2, 0);
  const sxy = pairs.reduce((a, p, i) => a + w[i] * (p.x - xBarW) * (p.y - yBarW), 0);
  if (sxx <= 1e-18) return null;

  const slope = sxy / sxx;
  const intercept = yBarW - slope * xBarW;
  const fittedLin = pairs.map((p) => intercept + slope * p.x);
  const resLin = pairs.map((p, i) => p.y - fittedLin[i]);
  const sseLin = resLin.reduce((a, e, i) => a + w[i] * e * e, 0);
  const dfLin = n - 2;
  const mseLin = sseLin / dfLin;
  const syx = Math.sqrt(Math.max(0, mseLin));

  // Also unweighted syx for classic ICH residual SD if WLS not requested
  const seSlope = Math.sqrt(Math.max(0, mseLin / sxx));
  const seIntercept = Math.sqrt(Math.max(0, mseLin * (1 / n + (xBarW * xBarW) / sxx)));
  const tc = tCriticalTwoSided(alpha, dfLin);
  const r2 = syy > 1e-18 ? Math.max(0, Math.min(1, 1 - sseLin / syy)) : 1;
  const adjR2 = 1 - ((1 - r2) * (n - 1)) / dfLin;
  const r = Math.sign(slope) * Math.sqrt(r2);

  // Quadratic polynomial calibration + Mandel's linearity test (ISO 8466-1)
  let polyCoeffs: [number, number, number] | null = null;
  let polyR2: number | null = null;
  let polySyx: number | null = null;
  let mandelF: number | null = null;
  let mandelP: number | null = null;
  let fittedPoly = [...fittedLin];

  const uniqX = new Set(pairs.map((p) => Number(p.x.toFixed(8)))).size;
  if (n >= 4 && uniqX >= 3) {
    try {
      const Xq = pairs.map((p) => [1, p.x, p.x * p.x]);
      const sw = w.map((wi) => Math.sqrt(wi));
      const Xw = Xq.map((row, i) => row.map((v) => v * sw[i]));
      const yw = pairs.map((p, i) => p.y * sw[i]);
      const Xt = matTranspose(Xw);
      const inv = matInverse(matMul(Xt, Xw));
      const bq = matVec(inv, matVec(Xt, yw));
      polyCoeffs = [bq[0], bq[1], bq[2]];
      fittedPoly = pairs.map((p) => bq[0] + bq[1] * p.x + bq[2] * p.x * p.x);
      const ssePoly = pairs.reduce((a, p, i) => a + w[i] * (p.y - fittedPoly[i]) ** 2, 0);
      const dfPoly = n - 3;
      const msePoly = ssePoly / dfPoly;
      polySyx = Math.sqrt(Math.max(0, msePoly));
      polyR2 = syy > 1e-18 ? Math.max(0, Math.min(1, 1 - ssePoly / syy)) : 1;
      const ds2 = Math.max(0, sseLin - ssePoly);
      if (msePoly > 1e-16) {
        mandelF = ds2 / msePoly;
        mandelP = fSurvival(mandelF, 1, dfPoly);
      }
    } catch {
      // Singular quadratic matrix (e.g. only 2 distinct levels)
    }
  }

  let linearityConclusion = 'Linear model retained (insufficient distinct levels for Mandel test).';
  if (mandelP !== null) {
    if (mandelP < alpha) {
      linearityConclusion = `Significant curvature detected by Mandel's test (F = ${mandelF?.toFixed(2)}, p = ${mandelP.toFixed(4)} < ${alpha}). Consider narrower linear range or quadratic calibration.`;
      warnings.push(linearityConclusion);
    } else {
      linearityConclusion = `Linearity confirmed by Mandel's ISO 8466-1 test (F = ${mandelF?.toFixed(2)}, p = ${mandelP.toFixed(4)} ≥ ${alpha}); quadratic term is not justified.`;
    }
  }

  // Check heteroscedasticity (residual variance ratio upper half vs lower half)
  const sortedIdx = pairs.map((_, i) => i).sort((a, b) => pairs[a].x - pairs[b].x);
  const half = Math.floor(n / 2);
  if (half >= 2 && weightMode === 'none') {
    const lowVar = mean(sortedIdx.slice(0, half).map((i) => resLin[i] ** 2));
    const hiVar = mean(sortedIdx.slice(n - half).map((i) => resLin[i] ** 2));
    if (lowVar > 1e-14 && hiVar / lowVar > 10) {
      warnings.push(
        `Variance increases ${(hiVar / lowVar).toFixed(1)}× across concentration range — weighted regression (1/x or 1/x²) is recommended.`
      );
    }
  }

  const absSlope = Math.abs(slope) || 1e-12;
  const lodIch = (3.3 * syx) / absSlope;
  const loqIch = (10 * syx) / absSlope;
  const lodInt = (3.3 * seIntercept) / absSlope;
  const loqInt = (10 * seIntercept) / absSlope;

  const blankSd =
    options?.blankSd !== undefined && Number.isFinite(options.blankSd) && options.blankSd > 0
      ? {
          lod: (3.3 * options.blankSd) / absSlope,
          loq: (10 * options.blankSd) / absSlope,
          formula: `3.3 × s_blank / S and 10 × s_blank / S (s_blank = ${options.blankSd})`,
        }
      : null;

  const snrRef =
    options?.noiseSd !== undefined && Number.isFinite(options.noiseSd) && options.noiseSd > 0
      ? {
          lod: (3 * options.noiseSd) / absSlope,
          loq: (10 * options.noiseSd) / absSlope,
          formula: `S/N = 3 and S/N = 10 using baseline noise = ${options.noiseSd}`,
        }
      : null;

  // Matrix effect via slope ratio
  let matrixEffectPct: number | null = null;
  let matrixSlope: number | null = null;
  if (options?.matrixYs && options.matrixYs.length === pairs.length) {
    const mPairs = pairs
      .map((p, i) => ({ x: p.x, y: options.matrixYs![i] }))
      .filter((mp) => Number.isFinite(mp.y));
    if (mPairs.length >= 3) {
      const mxBar = mean(mPairs.map((p) => p.x));
      const myBar = mean(mPairs.map((p) => p.y));
      const msxx = mPairs.reduce((a, p) => a + (p.x - mxBar) ** 2, 0);
      const msxy = mPairs.reduce((a, p) => a + (p.x - mxBar) * (p.y - myBar), 0);
      if (msxx > 1e-14 && Math.abs(slope) > 1e-14) {
        matrixSlope = msxy / msxx;
        matrixEffectPct = 100 * (matrixSlope / slope - 1);
      }
    }
  }

  const points: CalibrationPointResult[] = pairs.map((p, i) => {
    const backCalc = (p.y - intercept) / slope;
    const pctBias = Math.abs(p.x) > 1e-12 ? ((backCalc - p.x) / p.x) * 100 : 0;
    const limit = i === sortedIdx[0] ? 20 : 15; // FDA/ICH bioanalytical ±15% (±20% at LLOQ)
    return {
      index: i + 1,
      x: p.x,
      y: p.y,
      weight: w[i],
      fittedLinear: fittedLin[i],
      fittedPoly: fittedPoly[i],
      residualLinear: resLin[i],
      backCalcConc: backCalc,
      pctBias,
      within15Pct: Math.abs(pctBias) <= limit,
    };
  });

  const nonzeroBiases = points
    .filter((pt) => Math.abs(pt.x) > 1e-12)
    .map((pt) => Math.abs(pt.pctBias));
  const meanAbsPctBias = nonzeroBiases.length > 0 ? mean(nonzeroBiases) : 0;

  if (r2 < 0.99) {
    warnings.push(`R² = ${r2.toFixed(5)} is below typical analytical validation criterion (≥ 0.995).`);
  }
  const outsideCount = points.filter((pt) => !pt.within15Pct).length;
  if (outsideCount > 0) {
    warnings.push(
      `${outsideCount} of ${n} calibration points exceed ±15% back-calculated accuracy (±20% at LLOQ).`
    );
  }

  return {
    n,
    weightMode,
    xMin: Math.min(...pairs.map((p) => p.x)),
    xMax: Math.max(...pairs.map((p) => p.x)),
    slope,
    intercept,
    seSlope,
    seIntercept,
    slopeCiLow: slope - tc * seSlope,
    slopeCiHigh: slope + tc * seSlope,
    interceptCiLow: intercept - tc * seIntercept,
    interceptCiHigh: intercept + tc * seIntercept,
    r2,
    r,
    adjR2,
    syx,
    polyCoeffs,
    polyR2,
    polySyx,
    mandelF,
    mandelP,
    linearityConclusion,
    lodLoq: {
      ichResidual: { lod: lodIch, loq: loqIch, formula: '3.3 × s_{y/x} / S and 10 × s_{y/x} / S (ICH Q2(R1))' },
      interceptSe: { lod: lodInt, loq: loqInt, formula: '3.3 × s_intercept / S and 10 × s_intercept / S' },
      blankSd,
      snrRef,
    },
    matrixEffectPct,
    matrixSlope,
    points,
    meanAbsPctBias,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 3. Analytical Method Validation & Measurement Uncertainty (GUM / EURACHEM)
// ---------------------------------------------------------------------------

export interface ValidationLevelInput {
  label: string;
  nominal: number;
  day1: number[];
  day2?: number[];
  day3?: number[];
}

export interface ValidationLevelResult {
  label: string;
  nominal: number;
  nTotal: number;
  meanFound: number;
  recoveryPct: number;
  biasPct: number;
  repeatabilityRsdPct: number; // within-day pooled RSD%
  intermediateRsdPct: number | null; // ANOVA between+within day RSD%
  ci95Low: number;
  ci95High: number;
  combinedUncertaintyPct: number; // u_c %
  expandedUncertaintyPct: number; // U = 2 * u_c % (k=2, ~95%)
}

export function computeMethodValidation(
  levels: ValidationLevelInput[],
  calibrationRelUncertaintyPct = 1.0,
  coverageFactorK = 2
): ValidationLevelResult[] {
  return levels
    .map((lv) => {
      const days = [lv.day1, lv.day2 ?? [], lv.day3 ?? []].filter((d) => d.length > 0);
      const all = days.flat().filter((v) => Number.isFinite(v));
      if (all.length === 0 || lv.nominal === 0) return null;
      const m = mean(all);
      const rec = (m / lv.nominal) * 100;
      const bias = rec - 100;

      // One-way ANOVA decomposition across days for repeatability (s_r) & intermediate precision (s_I)
      let ssWithin = 0;
      let dfWithin = 0;
      for (const d of days) {
        if (d.length > 1) {
          const dm = mean(d);
          ssWithin += d.reduce((a, v) => a + (v - dm) ** 2, 0);
          dfWithin += d.length - 1;
        }
      }
      const msWithin = dfWithin > 0 ? ssWithin / dfWithin : 0;
      const sr = Math.sqrt(Math.max(0, msWithin));
      const repRsd = Math.abs(m) > 1e-12 ? (sr / Math.abs(m)) * 100 : 0;

      let interRsd: number | null = null;
      if (days.length >= 2) {
        const ssBetween = days.reduce((a, d) => a + d.length * (mean(d) - m) ** 2, 0);
        const msBetween = ssBetween / (days.length - 1);
        const n0 =
          (all.length - days.reduce((a, d) => a + d.length * d.length, 0) / all.length) /
          (days.length - 1);
        const sDay2 = n0 > 0 ? Math.max(0, (msBetween - msWithin) / n0) : 0;
        const sInter = Math.sqrt(msWithin + sDay2);
        interRsd = Math.abs(m) > 1e-12 ? (sInter / Math.abs(m)) * 100 : 0;
      }

      const overallSd = all.length > 1 ? sd(all) : 0;
      const tc = all.length > 1 ? tCriticalTwoSided(0.05, all.length - 1) : 1.96;
      const se = overallSd / Math.sqrt(all.length);

      // EURACHEM / Nordtest combined relative standard uncertainty (%)
      const uPrec = interRsd ?? repRsd;
      const uBias = Math.sqrt((bias / Math.sqrt(3)) ** 2 + (se / Math.abs(lv.nominal) * 100) ** 2);
      const uCal = Math.max(0, calibrationRelUncertaintyPct);
      const uC = Math.sqrt(uPrec * uPrec + uBias * uBias + uCal * uCal);

      return {
        label: lv.label,
        nominal: lv.nominal,
        nTotal: all.length,
        meanFound: m,
        recoveryPct: rec,
        biasPct: bias,
        repeatabilityRsdPct: repRsd,
        intermediateRsdPct: interRsd,
        ci95Low: m - tc * se,
        ci95High: m + tc * se,
        combinedUncertaintyPct: uC,
        expandedUncertaintyPct: uC * coverageFactorK,
      };
    })
    .filter((x): x is ValidationLevelResult => x !== null);
}

// ---------------------------------------------------------------------------
// 4. PLS1 Regression (NIPALS Algorithm + LOO-CV Q² + VIP Scores)
// ---------------------------------------------------------------------------

export interface Pls1Result {
  n: number;
  p: number;
  nComponents: number;
  xCols: string[];
  yCol: string;
  r2Y: number;
  r2X: number;
  q2Loo: number;
  rmsec: number;
  rmsecv: number;
  actual: number[];
  fitted: number[];
  cvPredicted: number[];
  coefficientsStd: number[];
  vipScores: { col: string; vip: number; betaStd: number }[];
  tScores: number[][]; // n × nComp
  compVarY: number[]; // fraction of Y variance per LV
}

function fitPls1Core(Xraw: number[][], yRaw: number[], nComp: number) {
  const n = Xraw.length;
  const p = Xraw[0].length;
  const A = Math.max(1, Math.min(nComp, p, n - 1));

  const xMean = Array.from({ length: p }, (_, j) => mean(Xraw.map((r) => r[j])));
  const xSd = Array.from({ length: p }, (_, j) => sd(Xraw.map((r) => r[j])) || 1);
  const yMean = mean(yRaw);
  const ySd = sd(yRaw) || 1;

  const E = Xraw.map((r) => r.map((v, j) => (v - xMean[j]) / xSd[j]));
  let f = yRaw.map((v) => (v - yMean) / ySd);

  const ssX0 = E.reduce((acc, r) => acc + r.reduce((s, v) => s + v * v, 0), 0) || 1;
  const ssY0 = f.reduce((acc, v) => acc + v * v, 0) || 1;

  const W: number[][] = []; // p vectors (A × p)
  const P: number[][] = []; // loadings (A × p)
  const T: number[][] = []; // scores (A × n)
  const q: number[] = [];
  const ssyExpl: number[] = [];

  for (let a = 0; a < A; a++) {
    // w = E' f / ||E' f||
    const w = new Array<number>(p).fill(0);
    for (let j = 0; j < p; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += E[i][j] * f[i];
      w[j] = s;
    }
    const wNorm = Math.sqrt(w.reduce((acc, v) => acc + v * v, 0));
    if (wNorm < 1e-12) break;
    for (let j = 0; j < p; j++) w[j] /= wNorm;

    // t = E w
    const t = E.map((r) => r.reduce((acc, v, j) => acc + v * w[j], 0));
    const tt = t.reduce((acc, v) => acc + v * v, 0);
    if (tt < 1e-12) break;

    // pLoad = E' t / (t' t)
    const pLoad = new Array<number>(p).fill(0);
    for (let j = 0; j < p; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += E[i][j] * t[i];
      pLoad[j] = s / tt;
    }

    // qa = f' t / (t' t)
    const qa = f.reduce((acc, v, i) => acc + v * t[i], 0) / tt;

    // Deflate E and f
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < p; j++) E[i][j] -= t[i] * pLoad[j];
      f[i] -= t[i] * qa;
    }

    W.push(w);
    P.push(pLoad);
    T.push(t);
    q.push(qa);
    ssyExpl.push((qa * qa * tt) / ssY0);
  }

  const kAct = W.length;
  const Wmat = matTranspose(W); // p × kAct
  const Pmat = matTranspose(P); // p × kAct
  const PtW = matMul(matTranspose(Pmat), Wmat); // kAct × kAct
  let Rmat = Wmat;
  try {
    Rmat = matMul(Wmat, matInverse(PtW));
  } catch {
    // fallback to Wmat
  }
  const betaStd = matVec(Rmat, q);

  const predict = (xNew: number[]) => {
    const z = xNew.map((v, j) => (v - xMean[j]) / xSd[j]);
    const yStd = z.reduce((acc, v, j) => acc + v * betaStd[j], 0);
    return yMean + ySd * yStd;
  };

  const ssXRem = E.reduce((acc, r) => acc + r.reduce((s, v) => s + v * v, 0), 0);
  const r2X = Math.max(0, Math.min(1, 1 - ssXRem / ssX0));

  // VIP_j = sqrt( p * sum_a( SSY_a * w_{ja}^2 ) / sum_a( SSY_a ) )
  const totalSsy = ssyExpl.reduce((a, b) => a + b, 0) || 1;
  const vip = Array.from({ length: p }, (_, j) => {
    const num = ssyExpl.reduce((acc, sy, a) => acc + sy * W[a][j] * W[a][j], 0);
    return Math.sqrt((p * num) / totalSsy);
  });

  return { kAct, betaStd, predict, r2X, vip, T, ssyExpl };
}

export function fitPls1(
  rows: DatasetRow[],
  xCols: string[],
  yCol: string,
  nComponents = 2
): Pls1Result | null {
  if (xCols.length < 2 || !yCol) return null;
  const X: number[][] = [];
  const y: number[] = [];
  for (const r of rows) {
    const yv = r[yCol];
    if (typeof yv !== 'number' || !Number.isFinite(yv)) continue;
    const xr: number[] = [];
    let ok = true;
    for (const c of xCols) {
      const v = r[c];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        ok = false;
        break;
      }
      xr.push(v);
    }
    if (ok) {
      X.push(xr);
      y.push(yv);
    }
  }
  const n = X.length;
  if (n < 5) return null;

  const core = fitPls1Core(X, y, nComponents);
  const fitted = X.map((xr) => core.predict(xr));
  const yMean = mean(y);
  const sst = y.reduce((a, v) => a + (v - yMean) ** 2, 0) || 1;
  const sse = y.reduce((a, v, i) => a + (v - fitted[i]) ** 2, 0);
  const r2Y = Math.max(0, 1 - sse / sst);
  const rmsec = Math.sqrt(sse / n);

  // Leave-one-out cross-validation (cap fast path at n <= 150)
  const cvPredicted: number[] = [];
  for (let i = 0; i < n; i++) {
    const Xtr = X.filter((_, idx) => idx !== i);
    const ytr = y.filter((_, idx) => idx !== i);
    const sub = fitPls1Core(Xtr, ytr, core.kAct);
    cvPredicted.push(sub.predict(X[i]));
  }
  const press = y.reduce((a, v, i) => a + (v - cvPredicted[i]) ** 2, 0);
  const q2Loo = 1 - press / sst;
  const rmsecv = Math.sqrt(press / n);

  const tScores = Array.from({ length: n }, (_, i) =>
    Array.from({ length: core.kAct }, (_, a) => core.T[a][i])
  );

  const vipScores = xCols
    .map((col, j) => ({ col, vip: core.vip[j], betaStd: core.betaStd[j] }))
    .sort((a, b) => b.vip - a.vip);

  return {
    n,
    p: xCols.length,
    nComponents: core.kAct,
    xCols,
    yCol,
    r2Y,
    r2X: core.r2X,
    q2Loo,
    rmsec,
    rmsecv,
    actual: y,
    fitted,
    cvPredicted,
    coefficientsStd: core.betaStd,
    vipScores,
    tScores,
    compVarY: core.ssyExpl,
  };
}

// ---------------------------------------------------------------------------
// 5. Statistical Assumption Advisor
// ---------------------------------------------------------------------------

export interface AssumptionCheckSummary {
  groupCount: number;
  minGroupN: number;
  normalityOk: boolean;
  varianceHomogeneous: boolean;
  recommendedTest: string;
  postHocTest: string;
  rationale: string;
  groupNormality: { group: string; n: number; shapiroW: number | null; shapiroP: number | null; sd: number }[];
}

export function checkComparisonAssumptions(
  groups: { name: string; values: number[] }[]
): AssumptionCheckSummary {
  const valid = groups.filter((g) => g.values.length > 0);
  const k = valid.length;
  const minN = valid.length > 0 ? Math.min(...valid.map((g) => g.values.length)) : 0;

  const groupNormality = valid.map((g) => {
    let w: number | null = null;
    let p: number | null = null;
    if (g.values.length >= 3 && g.values.length <= 500) {
      try {
        const sw = shapiroWilk(g.values);
        if (Number.isFinite(sw.W)) {
          w = sw.W;
          p = sw.p;
        }
      } catch {
        // ignore
      }
    }
    return {
      group: g.name,
      n: g.values.length,
      shapiroW: w,
      shapiroP: p,
      sd: g.values.length > 1 ? sd(g.values) : 0,
    };
  });

  const normalityOk = groupNormality.every((g) => g.shapiroP === null || g.shapiroP >= 0.05);
  const sds = groupNormality.map((g) => g.sd).filter((s) => s > 0);
  const varRatio = sds.length >= 2 ? (Math.max(...sds) / Math.min(...sds)) ** 2 : 1;
  const varianceHomogeneous = varRatio <= 4;

  if (k <= 1) {
    return {
      groupCount: k,
      minGroupN: minN,
      normalityOk,
      varianceHomogeneous,
      recommendedTest: 'Descriptive statistics only (need ≥ 2 groups)',
      postHocTest: 'None',
      rationale: 'At least two experimental groups are required for hypothesis testing.',
      groupNormality,
    };
  }

  if (k === 2) {
    if (!normalityOk || minN < 5) {
      return {
        groupCount: 2,
        minGroupN: minN,
        normalityOk,
        varianceHomogeneous,
        recommendedTest: 'Mann–Whitney U test (Wilcoxon rank-sum)',
        postHocTest: 'Not applicable (2 groups)',
        rationale: !normalityOk
          ? 'At least one group failed Shapiro–Wilk normality (p < 0.05); rank-based test is robust.'
          : 'Small subgroup sample size (n < 5) cannot reliably verify normality; prefer non-parametric or exact test.',
        groupNormality,
      };
    }
    return {
      groupCount: 2,
      minGroupN: minN,
      normalityOk,
      varianceHomogeneous,
      recommendedTest: varianceHomogeneous ? "Welch's or Student's t-test" : "Welch's unequal-variance t-test",
      postHocTest: 'Not applicable (2 groups)',
      rationale: varianceHomogeneous
        ? 'Both groups consistent with normality and variance ratio ≤ 4; Welch’s t-test remains safe by default.'
        : `Variance ratio = ${varRatio.toFixed(1)}× (> 4); use Welch's t-test without assuming equal variance.`,
      groupNormality,
    };
  }

  if (!normalityOk) {
    return {
      groupCount: k,
      minGroupN: minN,
      normalityOk,
      varianceHomogeneous,
      recommendedTest: 'Kruskal–Wallis H test (non-parametric)',
      postHocTest: 'Pairwise Mann–Whitney with Holm–Bonferroni correction',
      rationale: 'Non-normal subgroup distribution detected (Shapiro–Wilk p < 0.05).',
      groupNormality,
    };
  }
  return {
    groupCount: k,
    minGroupN: minN,
    normalityOk,
    varianceHomogeneous,
    recommendedTest: varianceHomogeneous ? 'One-way ANOVA (Fisher F)' : 'Welch ANOVA / sensitivity Kruskal–Wallis',
    postHocTest: varianceHomogeneous ? 'Tukey HSD (all pairwise)' : 'Pairwise Welch t with Holm–Bonferroni',
    rationale: varianceHomogeneous
      ? 'Subgroups consistent with normality and homogeneous variances.'
      : `Variance ratio = ${varRatio.toFixed(1)}× (> 4); corroborate ANOVA with non-parametric Kruskal–Wallis.`,
    groupNormality,
  };
}

// ---------------------------------------------------------------------------
// 6. Direct Pasted Table Parser (Paper Reconstruction Utility)
// ---------------------------------------------------------------------------

/** Parse tab, pipe (Markdown), semicolon, comma, or multi-space delimited tables pasted from PDFs */
export function parsePastedScientificTable(
  rawText: string,
  meta?: { title?: string; refLabel?: string; provenance?: CellProvenance; section?: string }
): ReconstructedTableAsset | null {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\|?[-:\s|]+\|?$/.test(l));

  if (lines.length < 2) return null;

  const splitLine = (line: string): string[] => {
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    if (line.includes('|')) {
      return line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
    }
    if (line.includes(';')) return line.split(';').map((c) => c.trim());
    if (line.includes(',')) return line.split(',').map((c) => c.trim());
    return line.split(/\s{2,}/).map((c) => c.trim());
  };

  const parsed = lines.map(splitLine).filter((r) => r.length >= 2);
  if (parsed.length < 2) return null;

  const colCount = Math.max(...parsed.map((r) => r.length));
  const headers = Array.from({ length: colCount }, (_, i) => parsed[0][i] || `Column_${i + 1}`);
  const bodyRows = parsed.slice(1).map((r) =>
    Array.from({ length: colCount }, (_, i) => (r[i] ?? '').trim())
  );

  const prov: CellProvenance = meta?.provenance ?? 'extracted';
  const missingInfo: string[] = [];
  const hasBlank = bodyRows.some((r) => r.some((c) => c === '' || c === '-' || c === '—' || /^n\.?a\.?$/i.test(c)));
  if (hasBlank) missingInfo.push('One or more cells are empty or reported as N/A / —.');

  // Detect numeric columns to check chart sufficiency
  let numericCols = 0;
  for (let j = 0; j < colCount; j++) {
    const numHits = bodyRows.filter((r) => Number.isFinite(Number(r[j].replace(/[±%*,]/g, '').split(/\s+/)[0]))).length;
    if (numHits >= Math.max(2, bodyRows.length * 0.6)) numericCols++;
  }

  return {
    id: `rec_tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    refLabel: meta?.refLabel || 'Table (Pasted)',
    title: meta?.title || 'Reconstructed Published Table',
    tableKind: 'general',
    section: meta?.section || 'Results',
    unitsNote: 'Verify units from original article caption.',
    sampleSizeNote: 'Check replicate count n in original text — never assume replicates from means alone.',
    provenance: prov,
    rowProvenance: bodyRows.map(() => prov),
    headers,
    rows: bodyRows,
    footnote: `Parsed from article text (${bodyRows.length} rows × ${colCount} columns). Provenance: ${prov}.`,
    missingInformation: missingInfo,
    suggestedChartKind: numericCols >= 2 ? 'generic_scatter' : 'generic_bar_error',
    sufficientForChart: numericCols >= 1 && bodyRows.length >= 2,
  };
}

/** Convert an editable ReconstructedTableAsset into a live DataTableAsset worksheet (parsing numeric cells & mean±SD) */
export function reconstructedTableToWorksheet(rec: ReconstructedTableAsset): DataTableAsset {
  const columns: string[] = [];
  const splitMeanSdCols = new Set<number>();

  rec.headers.forEach((h, j) => {
    const cleanH = h.trim() || `Col_${j + 1}`;
    const hasPm = rec.rows.some((r) => /\d\s*±\s*\d/.test(r[j] ?? ''));
    if (hasPm) {
      splitMeanSdCols.add(j);
      columns.push(`${cleanH}_Mean`, `${cleanH}_SD`);
    } else {
      columns.push(cleanH);
    }
  });

  const rows: DatasetRow[] = rec.rows.map((r, rIdx) => {
    const obj: DatasetRow = { __rowIndex: rIdx + 1 };
    let outIdx = 0;
    rec.headers.forEach((_, j) => {
      const raw = (r[j] ?? '').trim();
      if (splitMeanSdCols.has(j)) {
        const m = raw.match(/(-?\d+(?:\.\d+)?)\s*±\s*(\d+(?:\.\d+)?)/);
        obj[columns[outIdx]] = m ? Number(m[1]) : Number.isFinite(Number(raw)) && raw !== '' ? Number(raw) : null;
        obj[columns[outIdx + 1]] = m ? Number(m[2]) : null;
        outIdx += 2;
      } else {
        const cleaned = raw.replace(/,/g, '').replace(/%$/, '').trim();
        const num = cleaned !== '' ? Number(cleaned) : NaN;
        obj[columns[outIdx]] = Number.isFinite(num) ? num : raw === '' ? null : raw;
        outIdx += 1;
      }
    });
    return obj;
  });

  const provMap: Record<CellProvenance, DataTableAsset['provenance']> = {
    extracted: 'extracted',
    recalculated: 'calculated',
    digitised: 'digitised',
    estimated: 'estimated',
    missing: 'missing',
  };

  return {
    id: `ws_rec_${rec.id}`,
    name: `${rec.refLabel}: ${rec.title}`.slice(0, 60),
    fileName: `${rec.refLabel.replace(/[^a-z0-9]+/gi, '_')}_reconstructed.csv`,
    provenance: provMap[rec.provenance] ?? 'extracted',
    description: `Reconstructed from published article (${rec.section}). Provenance: ${rec.provenance}. ${rec.sampleSizeNote}`,
    mappedTargets: [rec.refLabel],
    columns,
    rows,
    profiles: profileColumns(columns, rows),
  };
}

/** Convert an editable ReconstructedTableAsset to a ScientificTableOutput for Tables view & bulk ZIP export */
export function reconstructedToScientificTable(rec: ReconstructedTableAsset): ScientificTableOutput {
  const numericColIndices: number[] = [];
  rec.headers.forEach((_, j) => {
    const numCnt = rec.rows.filter((r) => /^-?\d/.test((r[j] ?? '').trim())).length;
    if (numCnt >= Math.max(1, rec.rows.length * 0.5)) numericColIndices.push(j);
  });
  const provMap: Record<CellProvenance, ScientificTableOutput['provenance']> = {
    extracted: 'extracted',
    recalculated: 'calculated',
    digitised: 'digitised',
    estimated: 'estimated',
    missing: 'missing',
  };
  return {
    id: rec.id,
    title: `${rec.refLabel}. ${rec.title}`,
    subtitle: `Section: ${rec.section} · Type: ${rec.tableKind.replace(/_/g, ' ')} · ${rec.unitsNote}`,
    provenance: provMap[rec.provenance] ?? 'extracted',
    isOriginalReproduction: true,
    originalRef: rec.refLabel,
    equationNote: rec.equationNote,
    headers: [...rec.headers, 'Row Provenance'],
    numericColIndices,
    rows: rec.rows.map((r, i) => [...r, (rec.rowProvenance[i] ?? rec.provenance).toUpperCase()]),
    footnote: `${rec.footnote}${rec.sampleSizeNote ? ` ${rec.sampleSizeNote}` : ''}${rec.missingInformation.length > 0 ? ` Missing: ${rec.missingInformation.join(' ')}` : ''}`,
  };
}
