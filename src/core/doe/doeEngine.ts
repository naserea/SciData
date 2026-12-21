/**
 * Comprehensive Design of Experiments (DOE) & Response Surface Methodology (RSM) Engine.
 * Pure TypeScript · Zero external statistical dependencies · Exact double-precision math.
 *
 * Supports:
 * - 10 Experimental Designs (Full factorial, Fractional factorial, 2-level, 3-level,
 *   Central Composite Design [rotatable/face-centred/inscribed], Box–Behnken,
 *   Plackett–Burman, Taguchi L4/L8/L9/L16, Mixture simplex-lattice/centroid, Custom).
 * - Polynomial models: Linear, 2FI, Quadratic, Cubic (hierarchical term builder).
 * - Exact Type-III ANOVA, Pure Error from exact replicate points, Lack-of-Fit F-test.
 * - Fit summary: R², Adj R², Pred R² (PRESS), CV%, Adequate Precision, AICc, BIC, RMSE.
 * - Coded & Actual (uncoded) regression coefficients, SE, t, p, 95% CI, VIF, % Contribution.
 * - Observation diagnostics: Leverage h_ii, Internally/Externally Studentised residuals,
 *   Cook's Distance, DFFITS, 95% Confidence & Prediction Intervals.
 * - Lenth's method (PSE, ME, SME) for unreplicated factorial designs.
 * - Smart Model Comparison & Suitability Advisor (never blindly rewards R²).
 * - Derringer–Suich Multi-Response Desirability Optimiser strictly inside design space.
 */

import {
  fSurvival,
  normInv,
  tCriticalTwoSided,
  tPValueTwoSided,
} from '../stats/distributions';
import { matInverse, matMul, matTranspose, matVec } from '../stats/regression';
import { mean, sd, shapiroWilk } from '../stats/tests';
import type { DataTableAsset, DatasetRow, ScientificTableOutput } from '../types';
import { profileColumns } from '../ingest/csvParser';

// ---------------------------------------------------------------------------
// 1. Types
// ---------------------------------------------------------------------------

export type DoeDesignType =
  | 'full_factorial'
  | 'fractional_factorial'
  | 'two_level_factorial'
  | 'three_level_factorial'
  | 'ccd'
  | 'bbd'
  | 'plackett_burman'
  | 'taguchi'
  | 'mixture'
  | 'custom';

export type DoeModelOrder = 'linear' | '2fi' | 'quadratic' | 'cubic';

export interface DoeFactorDef {
  id: string;
  name: string;
  symbol: string; // A, B, C, ...
  unit: string;
  type: 'numeric' | 'categorical';
  low: number;
  high: number;
  levels?: string[]; // for categorical factors
}

export interface DoeDesignConfig {
  designType: DoeDesignType;
  factors: DoeFactorDef[];
  responseNames: string[];
  centerPoints: number;
  replicates: number;
  blocks: number;
  randomise: boolean;
  seed: number;
  ccdAlphaMode?: 'rotatable' | 'face_centred' | 'inscribed';
  fractionP?: number; // for 2^(k-p)
  taguchiArray?: 'L4' | 'L8' | 'L9' | 'L16';
  mixtureDegree?: 2 | 3;
  mixtureTotal?: number;
}

export interface GeneratedDoeResult {
  table: DataTableAsset;
  designLabel: string;
  resolutionNote: string;
  alphaValue?: number;
  totalRuns: number;
  centerPointCount: number;
  blockCount: number;
  warnings: string[];
}

export interface DoeTermSpec {
  key: string; // 'Intercept', 'A', 'A*B', 'A^2', 'A^3', 'A^2*B', ...
  label: string; // human-readable with factor name
  shortLabel: string; // 'A', 'AB', 'A²'
  kind: 'intercept' | 'linear' | 'interaction' | 'quadratic' | 'cubic';
  /** Indices into active numeric factors list (with repetition for powers) */
  powers: number[];
}

export interface DoeAnovaRow {
  source: string;
  shortLabel: string;
  kind: 'model' | 'term' | 'residual' | 'lof' | 'pure_error' | 'total';
  termKind?: DoeTermSpec['kind'];
  ss: number;
  df: number;
  ms: number;
  fValue: number | null;
  pValue: number | null;
  pctContribution: number | null;
  significant: 'significant' | 'borderline' | 'not_significant' | 'na';
  note?: string;
}

export interface DoeCoeffRow {
  term: string;
  shortLabel: string;
  kind: DoeTermSpec['kind'];
  codedBeta: number;
  effect: number | null; // 2 * codedBeta for 2-level linear/interaction terms
  se: number;
  tValue: number;
  pValue: number;
  ciLow: number;
  ciHigh: number;
  vif: number | null;
  actualBeta: number | null; // converted for linear/2fi/quadratic/cubic
  pctContribution: number;
  significant: boolean;
}

export interface DoeObsDiagnostic {
  rowIndex: number;
  runOrder: number;
  pointType: 'factorial' | 'axial' | 'centre' | 'custom';
  codedX: number[];
  actualX: number[];
  actual: number;
  predicted: number;
  residual: number;
  leverage: number;
  internalStudent: number;
  externalStudent: number; // R-student
  cooksD: number;
  dffits: number;
  ciLow: number;
  ciHigh: number;
  piLow: number;
  piHigh: number;
  flag: string | null;
}

export interface DoeCodingInfo {
  name: string;
  symbol: string;
  unit: string;
  min: number;
  max: number;
  center: number; // X_0 = (min + max) / 2
  halfRange: number; // delta = (max - min) / 2
  uniqueCount: number;
}

export interface DoeModelFit {
  responseCol: string;
  order: DoeModelOrder;
  alpha: number;
  n: number;
  p: number; // parameters including intercept
  dfModel: number;
  dfResidual: number;
  dfLof: number;
  dfPureError: number;
  factors: DoeCodingInfo[];
  terms: DoeTermSpec[];
  droppedAliasedTerms: string[];
  anova: DoeAnovaRow[];
  coefficients: DoeCoeffRow[];
  diagnostics: DoeObsDiagnostic[];
  // Fit summary
  grandMean: number;
  sse: number;
  ssr: number;
  sst: number;
  mse: number;
  rmse: number;
  cvPct: number;
  r2: number;
  adjR2: number;
  press: number;
  predR2: number;
  adequatePrecision: number;
  aicc: number;
  bic: number;
  modelF: number | null;
  modelP: number | null;
  lofF: number | null;
  lofP: number | null;
  residualShapiroW: number | null;
  residualShapiroP: number | null;
  // Lenth's method for unreplicated effects
  lenthPse: number | null;
  lenthMe: number | null;
  lenthSme: number | null;
  tCrit: number;
  bonferroniT: number;
  // Equations
  codedEquation: string;
  actualEquation: string;
  // Warnings & suitability
  isSuitable: boolean;
  warnings: string[];
  // Internal for prediction
  codedBetaVec: number[];
  xtXInvCoded: number[][];
  predictCoded: (xCoded: number[]) => number;
  predictActual: (xActual: number[]) => number;
  predictActualWithIntervals: (
    xActual: number[],
    alpha?: number
  ) => {
    predicted: number;
    seFit: number;
    sePred: number;
    ciLow: number;
    ciHigh: number;
    piLow: number;
    piHigh: number;
    extrapolated: boolean;
  };
}

export interface DoeModelComparisonRow {
  order: DoeModelOrder;
  label: string;
  p: number;
  dfResidual: number;
  fitable: boolean;
  reason?: string;
  seqF: number | null;
  seqP: number | null;
  lofP: number | null;
  r2: number | null;
  adjR2: number | null;
  predR2: number | null;
  rmse: number | null;
  aicc: number | null;
  adequatePrecision: number | null;
  aliasedCount: number;
  status: 'suggested' | 'acceptable' | 'aliased' | 'overfit' | 'underfit' | 'unavailable';
  rationale: string;
}

export interface DesirabilityGoal {
  responseCol: string;
  goal: 'maximize' | 'minimize' | 'target' | 'in_range';
  lower: number;
  upper: number;
  target?: number;
  weightLow: number; // s >= 0.1
  weightHigh: number; // t >= 0.1
  importance: number; // 1..5
}

export interface DesirabilitySolution {
  rank: number;
  actualFactors: Record<string, number>;
  codedFactors: Record<string, number>;
  responses: {
    responseCol: string;
    predicted: number;
    ciLow: number;
    ciHigh: number;
    piLow: number;
    piHigh: number;
    individualDesirability: number;
    goal: DesirabilityGoal['goal'];
  }[];
  compositeDesirability: number;
  confirmationNote: string;
}

// ---------------------------------------------------------------------------
// 2. Seeded PRNG & Helpers
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundClean(v: number, digits = 4): number {
  const f = 10 ** digits;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export function factorSymbol(idx: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return idx < alphabet.length ? alphabet[idx] : `X${idx + 1}`;
}

function medianArr(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

// Plackett–Burman exact cyclic first-row generators
const PB_GENERATORS: Record<number, number[]> = {
  8: [1, 1, 1, -1, 1, -1, -1],
  12: [1, 1, -1, 1, 1, 1, -1, -1, -1, 1, -1],
  16: [1, 1, 1, 1, -1, 1, -1, 1, 1, -1, -1, 1, -1, -1, -1],
  20: [1, 1, -1, -1, 1, 1, 1, 1, -1, 1, -1, 1, -1, -1, -1, -1, 1, 1, -1],
};

// Taguchi standard orthogonal arrays (1-based level indices)
const TAGUCHI_ARRAYS: Record<'L4' | 'L8' | 'L9' | 'L16', number[][]> = {
  L4: [
    [1, 1, 1],
    [1, 2, 2],
    [2, 1, 2],
    [2, 2, 1],
  ],
  L8: [
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 2, 2, 2, 2],
    [1, 2, 2, 1, 1, 2, 2],
    [1, 2, 2, 2, 2, 1, 1],
    [2, 1, 2, 1, 2, 1, 2],
    [2, 1, 2, 2, 1, 2, 1],
    [2, 2, 1, 1, 2, 2, 1],
    [2, 2, 1, 2, 1, 1, 2],
  ],
  L9: [
    [1, 1, 1, 1],
    [1, 2, 2, 2],
    [1, 3, 3, 3],
    [2, 1, 2, 3],
    [2, 2, 3, 1],
    [2, 3, 1, 2],
    [3, 1, 3, 2],
    [3, 2, 1, 3],
    [3, 3, 2, 1],
  ],
  L16: [
    [1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 2, 2, 2, 2, 2],
    [1, 2, 2, 1, 1, 2, 2, 1],
    [1, 2, 2, 2, 2, 1, 1, 2],
    [2, 1, 2, 1, 2, 1, 2, 2],
    [2, 1, 2, 2, 1, 2, 1, 1],
    [2, 2, 1, 1, 2, 2, 1, 2],
    [2, 2, 1, 2, 1, 1, 2, 1],
    [1, 1, 2, 1, 2, 2, 1, 1],
    [1, 1, 2, 2, 1, 1, 2, 2],
    [1, 2, 1, 1, 2, 1, 2, 1],
    [1, 2, 1, 2, 1, 2, 1, 2],
    [2, 1, 1, 1, 1, 2, 2, 2],
    [2, 1, 1, 2, 2, 1, 1, 1],
    [2, 2, 2, 1, 1, 1, 1, 2],
    [2, 2, 2, 2, 2, 2, 2, 1],
  ],
};

// ---------------------------------------------------------------------------
// 3. DOE Design Generator (All 10 Supported Designs)
// ---------------------------------------------------------------------------

export function generateDoeDesign(cfg: DoeDesignConfig): GeneratedDoeResult {
  const numFactors = cfg.factors.filter((f) => f.type === 'numeric');
  const catFactors = cfg.factors.filter((f) => f.type === 'categorical');
  const k = Math.max(1, numFactors.length);
  const warnings: string[] = [];
  const centerPts = Math.max(0, Math.min(12, Math.round(cfg.centerPoints)));
  const reps = Math.max(1, Math.min(5, Math.round(cfg.replicates)));
  const blocks = Math.max(1, Math.min(6, Math.round(cfg.blocks)));

  interface RawPoint {
    coded: number[];
    pointType: 'Factorial' | 'Axial' | 'Centre' | 'Screening' | 'Vertex' | 'Edge' | 'Centroid' | 'Custom';
    blockHint?: number;
  }

  let basePoints: RawPoint[] = [];
  let designLabel = '';
  let resolutionNote = '';
  let alphaValue: number | undefined;

  const twoLevelGrid = (dims: number): number[][] => {
    const capped = Math.min(dims, 6);
    if (dims > 6) warnings.push(`Full 2^${dims} capped at 6 factors (64 base runs); use Fractional Factorial or Plackett–Burman for k > 6.`);
    const total = 1 << capped;
    const out: number[][] = [];
    for (let r = 0; r < total; r++) {
      const row: number[] = [];
      for (let j = 0; j < dims; j++) {
        row.push(j < capped ? ((r >> j) & 1 ? 1 : -1) : 0);
      }
      out.push(row);
    }
    return out;
  };

  switch (cfg.designType) {
    case 'two_level_factorial':
    case 'full_factorial': {
      designLabel = `2^${k} Full Factorial Design`;
      resolutionNote = 'Full resolution — all main effects and interactions estimable without aliasing.';
      basePoints = twoLevelGrid(k).map((coded) => ({ coded, pointType: 'Factorial' }));
      for (let c = 0; c < centerPts; c++) {
        basePoints.push({ coded: new Array(k).fill(0), pointType: 'Centre' });
      }
      break;
    }

    case 'three_level_factorial': {
      const capped = Math.min(k, 4);
      if (k > 4) warnings.push(`3^${k} exceeds 81 base runs; capped at 4 numeric factors (use BBD or CCD for k ≥ 5).`);
      designLabel = `3^${capped} Three-Level Full Factorial`;
      resolutionNote = 'Full quadratic and interaction estimability across all 3 levels (−1, 0, +1).';
      const total = 3 ** capped;
      for (let r = 0; r < total; r++) {
        let tmp = r;
        const coded: number[] = [];
        for (let j = 0; j < k; j++) {
          if (j < capped) {
            coded.push((tmp % 3) - 1);
            tmp = Math.floor(tmp / 3);
          } else {
            coded.push(0);
          }
        }
        const isCentre = coded.every((v) => v === 0);
        basePoints.push({ coded, pointType: isCentre ? 'Centre' : 'Factorial' });
      }
      for (let c = 0; c < Math.max(0, centerPts - 1); c++) {
        basePoints.push({ coded: new Array(k).fill(0), pointType: 'Centre' });
      }
      break;
    }

    case 'fractional_factorial': {
      const p = Math.max(1, Math.min(cfg.fractionP ?? 1, Math.max(1, k - 2)));
      const baseK = Math.max(2, k - p);
      if (k < 3) {
        warnings.push('Fractional factorial requires at least 3 numeric factors; generated full 2^k instead.');
        basePoints = twoLevelGrid(k).map((coded) => ({ coded, pointType: 'Factorial' }));
        designLabel = `2^${k} Full Factorial (fallback)`;
        resolutionNote = 'Unaliased full design.';
      } else {
        const core = twoLevelGrid(baseK);
        // Standard minimum-aberration defining generators
        const gens: number[][] = [];
        if (k === 3 && p === 1) gens.push([0, 1]); // C = AB (Res III)
        else if (k === 4 && p === 1) gens.push([0, 1, 2]); // D = ABC (Res IV)
        else if (k === 5 && p === 1) gens.push([0, 1, 2, 3]); // E = ABCD (Res V)
        else if (k === 5 && p >= 2) {
          gens.push([0, 1]);
          gens.push([0, 2]); // Res III
        } else if (k >= 6 && p === 1) gens.push([0, 1, 2, 3, 4]); // Res VI
        else {
          for (let g = 0; g < p; g++) {
            const cols = [];
            for (let j = 0; j < baseK; j++) {
              if ((g + j) % 2 === 0 || cols.length < 2) cols.push(j);
            }
            gens.push(cols.slice(0, Math.min(3, baseK)));
          }
        }
        const resLabel =
          k === 3 ? 'Resolution III (main effects aliased with 2FI)'
          : k === 4 && p === 1 ? 'Resolution IV (main effects clear; 2FI aliased with 2FI)'
          : k === 5 && p === 1 ? 'Resolution V (main effects & 2FI clear)'
          : k >= 6 && p === 1 ? 'Resolution VI (main effects & 2FI clear)'
          : 'Resolution III–IV (check alias structure before fitting 2FI)';
        designLabel = `2^(${k}−${p}) Fractional Factorial`;
        resolutionNote = resLabel;
        basePoints = core.map((row) => {
          const full = [...row];
          for (let g = 0; g < k - baseK; g++) {
            const idxs = gens[g] ?? [0, 1];
            const prod = idxs.reduce((acc, idx) => acc * (row[idx] ?? 1), 1);
            full.push(prod);
          }
          return { coded: full, pointType: 'Factorial' };
        });
        for (let c = 0; c < centerPts; c++) {
          basePoints.push({ coded: new Array(k).fill(0), pointType: 'Centre' });
        }
      }
      break;
    }

    case 'ccd': {
      const mode = cfg.ccdAlphaMode ?? 'rotatable';
      const nf = 1 << Math.min(k, 5);
      const rawAlpha =
        mode === 'face_centred' ? 1
        : mode === 'inscribed' ? 1
        : roundClean(Math.pow(nf, 0.25), 4);
      alphaValue = mode === 'inscribed' ? roundClean(Math.pow(nf, 0.25), 4) : rawAlpha;
      const factScale = mode === 'inscribed' ? 1 / Math.pow(nf, 0.25) : 1;
      const axialScale = mode === 'face_centred' ? 1 : mode === 'inscribed' ? 1 : rawAlpha;
      designLabel = `Central Composite Design (CCD, ${mode === 'face_centred' ? 'CCF α=1' : mode === 'inscribed' ? 'CCI' : `Rotatable α=${rawAlpha}`})`;
      resolutionNote = 'Full second-order RSM estimability (linear + 2FI + pure quadratic terms) with axial star points.';
      const factPts = twoLevelGrid(k).map((c) => ({
        coded: c.map((v) => roundClean(v * factScale, 4)),
        pointType: 'Factorial' as const,
        blockHint: 1,
      }));
      const axialPts: RawPoint[] = [];
      for (let j = 0; j < k; j++) {
        const lo = new Array(k).fill(0);
        const hi = new Array(k).fill(0);
        lo[j] = roundClean(-axialScale, 4);
        hi[j] = roundClean(axialScale, 4);
        axialPts.push({ coded: lo, pointType: 'Axial', blockHint: blocks >= 2 ? 2 : 1 });
        axialPts.push({ coded: hi, pointType: 'Axial', blockHint: blocks >= 2 ? 2 : 1 });
      }
      const nCent = Math.max(centerPts, 1);
      const cPts: RawPoint[] = Array.from({ length: nCent }, (_, i) => ({
        coded: new Array(k).fill(0),
        pointType: 'Centre',
        blockHint: blocks >= 2 ? (i < Math.ceil(nCent / 2) ? 1 : 2) : 1,
      }));
      if (mode === 'rotatable') {
        warnings.push(
          `Rotatable CCD axial points lie at ±${rawAlpha} coded units (outside [low, high]). Ensure ±${rawAlpha} is physically safe in the lab, or switch to Face-Centred (α = 1).`
        );
      }
      basePoints = [...factPts, ...axialPts, ...cPts];
      break;
    }

    case 'bbd': {
      if (k < 3) {
        warnings.push('Box–Behnken Design requires at least 3 numeric factors; generated Face-Centred CCD instead.');
        return generateDoeDesign({ ...cfg, designType: 'ccd', ccdAlphaMode: 'face_centred' });
      }
      designLabel = `Box–Behnken Design (BBD, k = ${k})`;
      resolutionNote = 'Spherical 3-level RSM design avoiding extreme simultaneous factor corners (±1, ±1, ±1).';
      for (let i = 0; i < k; i++) {
        for (let j = i + 1; j < k; j++) {
          for (const si of [-1, 1]) {
            for (const sj of [-1, 1]) {
              const row = new Array(k).fill(0);
              row[i] = si;
              row[j] = sj;
              basePoints.push({ coded: row, pointType: 'Factorial' });
            }
          }
        }
      }
      const nCent = Math.max(centerPts, 3);
      for (let c = 0; c < nCent; c++) {
        basePoints.push({ coded: new Array(k).fill(0), pointType: 'Centre' });
      }
      break;
    }

    case 'plackett_burman': {
      const N = k <= 7 ? 8 : k <= 11 ? 12 : k <= 15 ? 16 : 20;
      const gen = PB_GENERATORS[N];
      if (k > 19) warnings.push('Plackett–Burman capped at 19 factors (PB-20).');
      designLabel = `Plackett–Burman Screening Design (PB-${N})`;
      resolutionNote = 'Resolution III saturated main-effects screening design. Complex 2FI aliasing — do not fit quadratic models directly.';
      for (let r = 0; r < N - 1; r++) {
        const row: number[] = [];
        for (let j = 0; j < k; j++) {
          const idx = (j - r + (N - 1) * 10) % (N - 1);
          row.push(gen[idx] ?? -1);
        }
        basePoints.push({ coded: row, pointType: 'Screening' });
      }
      basePoints.push({ coded: new Array(k).fill(-1), pointType: 'Screening' });
      for (let c = 0; c < centerPts; c++) {
        basePoints.push({ coded: new Array(k).fill(0), pointType: 'Centre' });
      }
      break;
    }

    case 'taguchi': {
      const arrKey =
        cfg.taguchiArray ?? (k <= 3 ? 'L4' : k <= 4 ? 'L9' : k <= 7 ? 'L8' : 'L16');
      const arr = TAGUCHI_ARRAYS[arrKey];
      const maxLevel = arrKey === 'L9' ? 3 : 2;
      if (k > arr[0].length) {
        warnings.push(`Taguchi ${arrKey} supports up to ${arr[0].length} columns; extra factors set to level 0.`);
      }
      designLabel = `Taguchi Orthogonal Array (${arrKey})`;
      resolutionNote = `Balanced ${maxLevel}-level orthogonal screening array suited for signal-to-noise (S/N) robustness analysis.`;
      basePoints = arr.map((r) => ({
        coded: Array.from({ length: k }, (_, j) => {
          if (j >= r.length) return 0;
          const lv = r[j];
          return maxLevel === 3 ? lv - 2 : lv === 1 ? -1 : 1;
        }),
        pointType: 'Screening',
      }));
      break;
    }

    case 'mixture': {
      const deg = cfg.mixtureDegree ?? 2;
      const q = Math.max(2, Math.min(k, 6));
      if (k < 2) warnings.push('Mixture design requires at least 2 numeric component fractions.');
      designLabel = `Simplex-Lattice Mixture Design {${q}, ${deg}}`;
      resolutionNote = `Constrained component proportions summing to ${cfg.mixtureTotal ?? 100} (use Scheffé canonical polynomials; omit intercept in raw mixture modelling).`;
      const combos: number[][] = [];
      const recurse = (idx: number, rem: number, cur: number[]) => {
        if (idx === q - 1) {
          combos.push([...cur, rem / deg]);
          return;
        }
        for (let v = 0; v <= rem; v++) {
          recurse(idx + 1, rem - v, [...cur, v / deg]);
        }
      };
      recurse(0, deg, []);
      basePoints = combos.map((frac) => {
        const nonZero = frac.filter((x) => x > 1e-9).length;
        const pType = nonZero === 1 ? 'Vertex' : nonZero === q ? 'Centroid' : 'Edge';
        // Pad to k
        const padded = [...frac, ...new Array(Math.max(0, k - q)).fill(0)];
        return { coded: padded, pointType: pType };
      });
      // Add overall centroid if not present
      const hasCent = basePoints.some((p) => p.pointType === 'Centroid');
      if (!hasCent) {
        basePoints.push({
          coded: Array.from({ length: k }, (_, j) => (j < q ? roundClean(1 / q, 4) : 0)),
          pointType: 'Centroid',
        });
      }
      for (let c = 0; c < centerPts; c++) {
        basePoints.push({
          coded: Array.from({ length: k }, (_, j) => (j < q ? roundClean(1 / q, 4) : 0)),
          pointType: 'Centroid',
        });
      }
      break;
    }

    case 'custom':
    default: {
      designLabel = 'Custom User-Defined Design Matrix';
      resolutionNote = 'Editable run table — enter or paste your own factor settings and experimental responses.';
      const rows = Math.max(6, k * 2 + 2);
      for (let i = 0; i < rows; i++) {
        basePoints.push({
          coded: Array.from({ length: k }, (_, j) => (i === rows - 1 ? 0 : ((i + j) % 3) - 1)),
          pointType: 'Custom',
        });
      }
      break;
    }
  }

  // Replicate & cross with categorical factor levels (if any)
  let expanded: { pt: RawPoint; catVals: string[]; rep: number }[] = [];
  const catCombos: string[][] = catFactors.reduce<string[][]>(
    (acc, cf) => {
      const lvls = (cf.levels && cf.levels.length > 0 ? cf.levels : ['Level 1', 'Level 2']);
      const next: string[][] = [];
      for (const a of acc) for (const l of lvls) next.push([...a, l]);
      return next;
    },
    [[]]
  );

  for (let rep = 1; rep <= reps; rep++) {
    for (const cv of catCombos) {
      for (const pt of basePoints) {
        expanded.push({ pt, catVals: cv, rep });
      }
    }
  }

  // Deterministic seeded Fisher–Yates randomisation (within blocks if CCD blocked)
  const rng = mulberry32(cfg.seed || 2026);
  const stdOrder = expanded.map((item, idx) => ({ ...item, stdOrder: idx + 1 }));
  let runOrdered = [...stdOrder];
  if (cfg.randomise) {
    for (let i = runOrdered.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [runOrdered[i], runOrdered[j]] = [runOrdered[j], runOrdered[i]];
    }
  }

  const mixTotal = cfg.mixtureTotal ?? 100;
  const respNames = (cfg.responseNames.length > 0 ? cfg.responseNames : ['Response_1']).map(
    (s) => s.trim() || 'Response'
  );
  const columns = [
    'Std_Order',
    'Run_Order',
    'Block',
    'Point_Type',
    ...numFactors.map((f) => f.name),
    ...catFactors.map((f) => f.name),
    ...respNames,
  ];

  const rows: DatasetRow[] = runOrdered.map((item, idx) => {
    const blockNum =
      item.pt.blockHint && blocks >= 2
        ? Math.min(blocks, item.pt.blockHint)
        : (idx % blocks) + 1;
    const r: DatasetRow = {
      __rowIndex: idx + 1,
      Std_Order: item.stdOrder,
      Run_Order: idx + 1,
      Block: blockNum,
      Point_Type: item.pt.pointType,
    };
    numFactors.forEach((f, j) => {
      const cVal = item.pt.coded[j] ?? 0;
      if (cfg.designType === 'mixture') {
        r[f.name] = roundClean(cVal * mixTotal, 3);
      } else {
        const mid = (f.low + f.high) / 2;
        const half = (f.high - f.low) / 2;
        r[f.name] = roundClean(mid + cVal * half, 4);
      }
    });
    catFactors.forEach((cf, j) => {
      r[cf.name] = item.catVals[j] ?? '';
    });
    respNames.forEach((rn) => {
      r[rn] = null; // Explicitly blank awaiting real experimental measurement! Never fabricated!
    });
    return r;
  });

  const profiles = profileColumns(columns, rows);
  const table: DataTableAsset = {
    id: `doe_${cfg.designType}_${Date.now()}`,
    name: `${designLabel} (${rows.length} runs)`,
    fileName: `${cfg.designType}_design_matrix.csv`,
    provenance: 'raw',
    description: `${designLabel} · ${resolutionNote} Blank response columns await real experimental measurements.`,
    mappedTargets: ['DOE Design Matrix'],
    columns,
    rows,
    profiles,
  };

  return {
    table,
    designLabel,
    resolutionNote,
    alphaValue,
    totalRuns: rows.length,
    centerPointCount: rows.filter((r) => r.Point_Type === 'Centre' || r.Point_Type === 'Centroid').length,
    blockCount: blocks,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 4. Hierarchical Polynomial Term Builder
// ---------------------------------------------------------------------------

function buildTerms(factors: DoeCodingInfo[], order: DoeModelOrder): DoeTermSpec[] {
  const k = factors.length;
  const terms: DoeTermSpec[] = [
    { key: 'Intercept', label: 'Intercept', shortLabel: 'Intercept', kind: 'intercept', powers: [] },
  ];
  // Linear
  for (let i = 0; i < k; i++) {
    terms.push({
      key: factors[i].symbol,
      label: `${factors[i].symbol}: ${factors[i].name}`,
      shortLabel: factors[i].symbol,
      kind: 'linear',
      powers: [i],
    });
  }
  if (order === 'linear') return terms;

  // 2FI
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      terms.push({
        key: `${factors[i].symbol}*${factors[j].symbol}`,
        label: `${factors[i].symbol}×${factors[j].symbol} (${factors[i].name} × ${factors[j].name})`,
        shortLabel: `${factors[i].symbol}${factors[j].symbol}`,
        kind: 'interaction',
        powers: [i, j],
      });
    }
  }
  if (order === '2fi') return terms;

  // Quadratic
  for (let i = 0; i < k; i++) {
    terms.push({
      key: `${factors[i].symbol}^2`,
      label: `${factors[i].symbol}² (${factors[i].name}²)`,
      shortLabel: `${factors[i].symbol}²`,
      kind: 'quadratic',
      powers: [i, i],
    });
  }
  if (order === 'quadratic') return terms;

  // Cubic (pure cubic + x_i^2 x_j + x_i x_j x_l)
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      if (i === j) continue;
      terms.push({
        key: `${factors[i].symbol}^2*${factors[j].symbol}`,
        label: `${factors[i].symbol}²${factors[j].symbol}`,
        shortLabel: `${factors[i].symbol}²${factors[j].symbol}`,
        kind: 'cubic',
        powers: [i, i, j],
      });
    }
  }
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      for (let l = j + 1; l < k; l++) {
        terms.push({
          key: `${factors[i].symbol}*${factors[j].symbol}*${factors[l].symbol}`,
          label: `${factors[i].symbol}${factors[j].symbol}${factors[l].symbol}`,
          shortLabel: `${factors[i].symbol}${factors[j].symbol}${factors[l].symbol}`,
          kind: 'cubic',
          powers: [i, j, l],
        });
      }
    }
  }
  for (let i = 0; i < k; i++) {
    terms.push({
      key: `${factors[i].symbol}^3`,
      label: `${factors[i].symbol}³ (${factors[i].name}³)`,
      shortLabel: `${factors[i].symbol}³`,
      kind: 'cubic',
      powers: [i, i, i],
    });
  }
  return terms;
}

function evalTerm(powers: number[], x: number[]): number {
  let v = 1;
  for (const idx of powers) v *= x[idx];
  return v;
}

/** Drop linearly dependent / aliased columns using pivoted Gram–Schmidt check */
function filterFullRankTerms(
  codedRows: number[][],
  candidates: DoeTermSpec[]
): { kept: DoeTermSpec[]; dropped: string[]; X: number[][] } {
  const n = codedRows.length;
  const kept: DoeTermSpec[] = [];
  const dropped: string[] = [];
  const keptCols: number[][] = [];
  const orthoBasis: number[][] = [];

  for (const term of candidates) {
    const col = codedRows.map((x) => evalTerm(term.powers, x));
    const normOrig = Math.sqrt(col.reduce((a, v) => a + v * v, 0));
    if (normOrig < 1e-10) {
      dropped.push(term.shortLabel);
      continue;
    }
    const rem = [...col];
    for (const q of orthoBasis) {
      const dot = rem.reduce((a, v, i) => a + v * q[i], 0);
      for (let i = 0; i < n; i++) rem[i] -= dot * q[i];
    }
    const normRem = Math.sqrt(rem.reduce((a, v) => a + v * v, 0));
    if (normRem / normOrig < 1e-6 || kept.length >= n - 1) {
      dropped.push(term.shortLabel);
      continue;
    }
    orthoBasis.push(rem.map((v) => v / normRem));
    kept.push(term);
    keptCols.push(col);
  }

  const X: number[][] = Array.from({ length: n }, (_, i) => keptCols.map((c) => c[i]));
  return { kept, dropped, X };
}

/** Convert coded regression coefficients (up to quadratic) to exact uncoded actual factor equation */
function computeActualCoefficients(
  factors: DoeCodingInfo[],
  terms: DoeTermSpec[],
  beta: number[]
): { actualBetas: (number | null)[]; actualEquation: string } {
  const hasCubic = terms.some((t) => t.kind === 'cubic');
  if (hasCubic) {
    return {
      actualBetas: terms.map(() => null),
      actualEquation: 'Cubic actual-unit expansion omitted for readability — evaluate via coded equation with xᵢ = (Xᵢ − X₀ᵢ) / Δᵢ.',
    };
  }
  const c0 = factors.map((f) => f.center);
  const d = factors.map((f) => f.halfRange);

  let b0Act = 0;
  const linAct = new Array<number>(factors.length).fill(0);
  const quadAct = new Array<number>(factors.length).fill(0);
  const interAct = new Map<string, number>();

  terms.forEach((t, idx) => {
    const b = beta[idx];
    if (t.kind === 'intercept') {
      b0Act += b;
    } else if (t.kind === 'linear') {
      const i = t.powers[0];
      // b * (X_i - c_i) / d_i
      linAct[i] += b / d[i];
      b0Act -= (b * c0[i]) / d[i];
    } else if (t.kind === 'quadratic') {
      const i = t.powers[0];
      // b * (X_i^2 - 2 c_i X_i + c_i^2) / d_i^2
      quadAct[i] += b / (d[i] * d[i]);
      linAct[i] -= (2 * b * c0[i]) / (d[i] * d[i]);
      b0Act += (b * c0[i] * c0[i]) / (d[i] * d[i]);
    } else if (t.kind === 'interaction') {
      const [i, j] = t.powers;
      // b * (X_i X_j - c_j X_i - c_i X_j + c_i c_j) / (d_i d_j)
      const scale = b / (d[i] * d[j]);
      const key = `${i}_${j}`;
      interAct.set(key, (interAct.get(key) ?? 0) + scale);
      linAct[i] -= scale * c0[j];
      linAct[j] -= scale * c0[i];
      b0Act += scale * c0[i] * c0[j];
    }
  });

  const actualBetas: (number | null)[] = terms.map((t) => {
    if (t.kind === 'intercept') return b0Act;
    if (t.kind === 'linear') return linAct[t.powers[0]];
    if (t.kind === 'quadratic') return quadAct[t.powers[0]];
    if (t.kind === 'interaction') return interAct.get(`${t.powers[0]}_${t.powers[1]}`) ?? 0;
    return null;
  });

  const fmtC = (v: number) => {
    const a = Math.abs(v);
    if (a === 0) return '0';
    if (a < 0.001 || a >= 10000) return a.toExponential(3);
    return a.toFixed(4).replace(/\.?0+$/, '');
  };

  const parts: string[] = [b0Act < 0 ? `−${fmtC(b0Act)}` : fmtC(b0Act)];
  terms.forEach((t, idx) => {
    if (t.kind === 'intercept') return;
    const val = actualBetas[idx];
    if (val === null || Math.abs(val) < 1e-12) return;
    const sign = val >= 0 ? ' + ' : ' − ';
    let sym = '';
    if (t.kind === 'linear') sym = factors[t.powers[0]].name;
    else if (t.kind === 'quadratic') sym = `${factors[t.powers[0]].name}²`;
    else if (t.kind === 'interaction')
      sym = `${factors[t.powers[0]].name}·${factors[t.powers[1]].name}`;
    parts.push(`${sign}${fmtC(val)}·${sym}`);
  });

  return { actualBetas, actualEquation: parts.join('') };
}

function formatCodedEquation(response: string, terms: DoeTermSpec[], beta: number[]): string {
  const fmtC = (v: number) => {
    const a = Math.abs(v);
    if (a < 0.0005 && a > 0) return a.toExponential(2);
    return a.toFixed(3);
  };
  const pieces = [`${response} = ${beta[0] < 0 ? '−' : ''}${fmtC(beta[0])}`];
  for (let i = 1; i < terms.length; i++) {
    const b = beta[i];
    if (Math.abs(b) < 1e-10) continue;
    pieces.push(`${b >= 0 ? ' + ' : ' − '}${fmtC(b)}·${terms[i].shortLabel}`);
  }
  return pieces.join('');
}

// ---------------------------------------------------------------------------
// 5. Core DOE / RSM Model Fitter + Exact Type-III ANOVA + Lack-of-Fit
// ---------------------------------------------------------------------------

export function fitDoeModel(
  rows: DatasetRow[],
  factorCols: string[],
  responseCol: string,
  order: DoeModelOrder = 'quadratic',
  alpha = 0.05,
  runOrderCol?: string,
  unitsMap?: Record<string, string>
): DoeModelFit | null {
  if (factorCols.length === 0 || !responseCol) return null;

  // Extract complete numeric rows
  const validRows: { row: DatasetRow; xAct: number[]; y: number; runOrder: number }[] = [];
  rows.forEach((r, idx) => {
    const yv = r[responseCol];
    if (typeof yv !== 'number' || !Number.isFinite(yv)) return;
    const xAct: number[] = [];
    for (const fc of factorCols) {
      const fv = r[fc];
      if (typeof fv !== 'number' || !Number.isFinite(fv)) return;
      xAct.push(fv);
    }
    const ro =
      runOrderCol && typeof r[runOrderCol] === 'number' && Number.isFinite(r[runOrderCol] as number)
        ? (r[runOrderCol] as number)
        : r.__rowIndex ?? idx + 1;
    validRows.push({ row: r, xAct, y: yv, runOrder: ro });
  });

  const n = validRows.length;
  if (n < factorCols.length + 2) return null;

  // Build coding info: x_i = (X_i - center) / halfRange
  const factors: DoeCodingInfo[] = factorCols.map((name, j) => {
    const vals = validRows.map((vr) => vr.xAct[j]);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const center = 0.5 * (min + max);
    const halfRange = max > min ? 0.5 * (max - min) : 1;
    const uniqueCount = new Set(vals.map((v) => Number(v.toFixed(6)))).size;
    return {
      name,
      symbol: factorSymbol(j),
      unit: unitsMap?.[name] ?? '',
      min,
      max,
      center,
      halfRange,
      uniqueCount,
    };
  });

  const codedRows = validRows.map((vr) =>
    vr.xAct.map((v, j) => (v - factors[j].center) / factors[j].halfRange)
  );
  const y = validRows.map((vr) => vr.y);

  // Build hierarchical candidate terms and drop aliased/rank-deficient terms
  const candidates = buildTerms(factors, order);
  const { kept: terms, dropped: droppedAliasedTerms, X } = filterFullRankTerms(codedRows, candidates);
  const p = terms.length;
  if (p < 2 || n <= p) return null;

  const Xt = matTranspose(X);
  let xtXInv: number[][];
  try {
    xtXInv = matInverse(matMul(Xt, X));
  } catch {
    return null;
  }
  const beta = matVec(xtXInv, matVec(Xt, y));
  const fitted = matVec(X, beta);
  const residuals = y.map((yi, i) => yi - fitted[i]);

  const yMean = mean(y);
  const sst = y.reduce((a, yi) => a + (yi - yMean) ** 2, 0);
  const sse = residuals.reduce((a, e) => a + e * e, 0);
  const ssr = Math.max(0, sst - sse);

  const dfModel = p - 1;
  const dfResidual = n - p;
  const msModel = dfModel > 0 ? ssr / dfModel : 0;
  const mse = dfResidual > 0 ? sse / dfResidual : 0;
  const rmse = Math.sqrt(Math.max(0, mse));
  const cvPct = Math.abs(yMean) > 1e-12 ? (rmse / Math.abs(yMean)) * 100 : 0;

  const r2 = sst > 1e-14 ? Math.max(0, Math.min(1, ssr / sst)) : 1;
  const adjR2 =
    sst > 1e-14 && dfResidual > 0 ? 1 - ((1 - r2) * (n - 1)) / dfResidual : r2;

  // Leverage h_ii & PRESS / Predicted R²
  const leverage = X.map((xi) => {
    const tmp = matVec(xtXInv, xi);
    return Math.min(0.999999, Math.max(0, xi.reduce((a, v, j) => a + v * tmp[j], 0)));
  });

  let press = 0;
  let hasUnitLev = false;
  for (let i = 0; i < n; i++) {
    const denom = 1 - leverage[i];
    if (denom < 1e-5) {
      hasUnitLev = true;
    } else {
      const pe = residuals[i] / denom;
      press += pe * pe;
    }
  }
  const predR2 =
    !hasUnitLev && sst > 1e-14 ? 1 - press / sst : NaN;

  // Adequate Precision (Design-Expert definition): (max(yHat) - min(yHat)) / sqrt(p * MSE / n)
  const yHatMax = Math.max(...fitted);
  const yHatMin = Math.min(...fitted);
  const avgPredVar = n > 0 ? (p * mse) / n : 0;
  const adequatePrecision =
    avgPredVar > 1e-16 ? (yHatMax - yHatMin) / Math.sqrt(avgPredVar) : 999;

  // AICc & BIC (Gaussian likelihood, k = p + 1 including sigma^2)
  const sigma2Ml = Math.max(1e-18, sse / n);
  const kParam = p + 1;
  const aic = n * Math.log(2 * Math.PI * sigma2Ml) + n + 2 * kParam;
  const aicc = n - kParam - 1 > 0 ? aic + (2 * kParam * (kParam + 1)) / (n - kParam - 1) : NaN;
  const bic = n * Math.log(2 * Math.PI * sigma2Ml) + n + kParam * Math.log(n);

  // Pure Error & Lack of Fit (exact replicate groups across coded X rounded to 4 decimals)
  const repGroups = new Map<string, number[]>();
  codedRows.forEach((cx, i) => {
    const key = cx.map((v) => v.toFixed(4)).join('|');
    const arr = repGroups.get(key) ?? [];
    arr.push(y[i]);
    repGroups.set(key, arr);
  });
  let ssPure = 0;
  let dfPureError = 0;
  for (const vals of repGroups.values()) {
    if (vals.length > 1) {
      const gm = mean(vals);
      for (const v of vals) ssPure += (v - gm) ** 2;
      dfPureError += vals.length - 1;
    }
  }
  const dfLof = Math.max(0, dfResidual - dfPureError);
  const ssLof = Math.max(0, sse - ssPure);
  const msPure = dfPureError > 0 ? ssPure / dfPureError : 0;
  const msLof = dfLof > 0 ? ssLof / dfLof : 0;
  const lofF = dfLof > 0 && dfPureError > 0 && msPure > 1e-16 ? msLof / msPure : null;
  const lofP = lofF !== null ? fSurvival(lofF, dfLof, dfPureError) : null;

  const modelF = dfResidual > 0 && mse > 1e-16 ? msModel / mse : null;
  const modelP = modelF !== null ? fSurvival(modelF, dfModel, dfResidual) : null;

  // VIF for each non-intercept predictor column (via diagonal of correlation matrix inverse)
  const vifs: (number | null)[] = new Array(p).fill(null);
  if (p >= 2) {
    const m = p - 1;
    const cols = Array.from({ length: m }, (_, j) => X.map((row) => row[j + 1]));
    const cMeans = cols.map((c) => mean(c));
    const cSds = cols.map((c) => sd(c) || 1);
    const R: number[][] = Array.from({ length: m }, (_, a) =>
      Array.from({ length: m }, (_, b) => {
        if (a === b) return 1;
        let s = 0;
        for (let i = 0; i < n; i++) {
          s += ((cols[a][i] - cMeans[a]) / cSds[a]) * ((cols[b][i] - cMeans[b]) / cSds[b]);
        }
        return s / Math.max(1, n - 1);
      })
    );
    try {
      const rInv = matInverse(R);
      for (let j = 0; j < m; j++) {
        vifs[j + 1] = Math.max(1, rInv[j][j]);
      }
    } catch {
      // Leave null if singular
    }
  }

  // Exact Type-III SS for 1-df terms: SS_j = beta_j^2 / (X'X)^{-1}_{jj} = t_j^2 * MSE
  const tCrit = dfResidual > 0 ? tCriticalTwoSided(alpha, dfResidual) : 2.0;
  const bonferroniT =
    dfResidual > 0 ? tCriticalTwoSided(alpha / Math.max(1, p - 1), dfResidual) : 3.0;

  const { actualBetas, actualEquation } = computeActualCoefficients(factors, terms, beta);

  const termSS = terms.map((_, j) => {
    if (j === 0) return 0;
    const diag = xtXInv[j][j];
    return diag > 1e-16 ? (beta[j] * beta[j]) / diag : 0;
  });

  const coefficients: DoeCoeffRow[] = terms.map((t, j) => {
    const se = Math.sqrt(Math.max(0, xtXInv[j][j] * mse));
    const tVal = se > 1e-16 ? beta[j] / se : 0;
    const pVal = dfResidual > 0 ? tPValueTwoSided(tVal, dfResidual) : NaN;
    const pct = j > 0 && sst > 1e-14 ? (termSS[j] / sst) * 100 : 0;
    return {
      term: t.label,
      shortLabel: t.shortLabel,
      kind: t.kind,
      codedBeta: beta[j],
      effect: t.kind === 'linear' || t.kind === 'interaction' ? 2 * beta[j] : null,
      se,
      tValue: tVal,
      pValue: pVal,
      ciLow: beta[j] - tCrit * se,
      ciHigh: beta[j] + tCrit * se,
      vif: vifs[j],
      actualBeta: actualBetas[j],
      pctContribution: pct,
      significant: Number.isFinite(pVal) && pVal < alpha,
    };
  });

  // Lenth's PSE, ME, SME (useful especially for unreplicated factorial / PB designs)
  const absEffects = coefficients
    .slice(1)
    .map((c) => Math.abs(c.effect ?? 2 * c.codedBeta));
  let lenthPse: number | null = null;
  let lenthMe: number | null = null;
  let lenthSme: number | null = null;
  if (absEffects.length >= 3) {
    const s0 = 1.5 * medianArr(absEffects);
    const trimmed = absEffects.filter((e) => e < 2.5 * s0);
    lenthPse = trimmed.length > 0 ? 1.5 * medianArr(trimmed) : s0;
    const dfLenth = Math.max(1, absEffects.length / 3);
    lenthMe = tCriticalTwoSided(0.05, dfLenth) * lenthPse;
    const gamma = 1 - Math.pow(1 - 0.05, 1 / absEffects.length);
    lenthSme = tCriticalTwoSided(Math.max(1e-4, gamma), dfLenth) * lenthPse;
  }

  // Assemble Type-III ANOVA table
  const sigBadge = (pv: number | null): DoeAnovaRow['significant'] => {
    if (pv === null || !Number.isFinite(pv)) return 'na';
    if (pv < alpha) return 'significant';
    if (pv < alpha * 2) return 'borderline';
    return 'not_significant';
  };

  const anova: DoeAnovaRow[] = [
    {
      source: `Model (${order.toUpperCase()})`,
      shortLabel: 'Model',
      kind: 'model',
      ss: ssr,
      df: dfModel,
      ms: msModel,
      fValue: modelF,
      pValue: modelP,
      pctContribution: sst > 1e-14 ? (ssr / sst) * 100 : null,
      significant: sigBadge(modelP),
      note: modelP !== null && modelP < alpha ? 'Statistically significant' : 'Not significant at α = ' + alpha,
    },
  ];

  for (let j = 1; j < terms.length; j++) {
    const ssj = termSS[j];
    const fj = mse > 1e-16 && dfResidual > 0 ? ssj / mse : null;
    const pj = fj !== null ? fSurvival(fj, 1, dfResidual) : null;
    anova.push({
      source: terms[j].label,
      shortLabel: terms[j].shortLabel,
      kind: 'term',
      termKind: terms[j].kind,
      ss: ssj,
      df: 1,
      ms: ssj,
      fValue: fj,
      pValue: pj,
      pctContribution: sst > 1e-14 ? (ssj / sst) * 100 : null,
      significant: sigBadge(pj),
    });
  }

  anova.push({
    source: 'Residual',
    shortLabel: 'Residual',
    kind: 'residual',
    ss: sse,
    df: dfResidual,
    ms: mse,
    fValue: null,
    pValue: null,
    pctContribution: sst > 1e-14 ? (sse / sst) * 100 : null,
    significant: 'na',
  });

  if (dfPureError > 0) {
    anova.push({
      source: '  Lack of Fit',
      shortLabel: 'Lack of Fit',
      kind: 'lof',
      ss: ssLof,
      df: dfLof,
      ms: msLof,
      fValue: lofF,
      pValue: lofP,
      pctContribution: sst > 1e-14 ? (ssLof / sst) * 100 : null,
      significant: sigBadge(lofP),
      note:
        lofP === null
          ? 'Insufficient df'
          : lofP >= alpha
          ? 'Not significant (desirable)'
          : 'Significant lack of fit (check higher-order / transform)',
    });
    anova.push({
      source: '  Pure Error',
      shortLabel: 'Pure Error',
      kind: 'pure_error',
      ss: ssPure,
      df: dfPureError,
      ms: msPure,
      fValue: null,
      pValue: null,
      pctContribution: sst > 1e-14 ? (ssPure / sst) * 100 : null,
      significant: 'na',
    });
  }

  anova.push({
    source: 'Cor Total',
    shortLabel: 'Total',
    kind: 'total',
    ss: sst,
    df: n - 1,
    ms: n > 1 ? sst / (n - 1) : 0,
    fValue: null,
    pValue: null,
    pctContribution: 100,
    significant: 'na',
  });

  // Observation-level diagnostics
  const cooksThresh = 4 / n;
  const levThresh = (2 * p) / n;
  const dffitsThresh = 2 * Math.sqrt(p / n);

  const diagnostics: DoeObsDiagnostic[] = validRows.map((vr, i) => {
    const cx = codedRows[i];
    const h = leverage[i];
    const e = residuals[i];
    const oneMinusH = Math.max(1e-6, 1 - h);
    const seRes = rmse * Math.sqrt(oneMinusH);
    const rInt = seRes > 1e-14 ? e / seRes : 0;
    // Externally studentised (R-student)
    let rExt = rInt;
    if (dfResidual > 1) {
      const denom = dfResidual - rInt * rInt;
      if (denom > 1e-6) {
        rExt = rInt * Math.sqrt((dfResidual - 1) / denom);
      } else {
        rExt = Math.sign(rInt) * 10;
      }
    }
    const cooksD = (rInt * rInt * h) / (p * oneMinusH);
    const dffits = rExt * Math.sqrt(h / oneMinusH);
    const seFit = rmse * Math.sqrt(h);
    const sePred = rmse * Math.sqrt(1 + h);
    const isCentre = cx.every((v) => Math.abs(v) < 0.05);
    const isAxial = cx.filter((v) => Math.abs(v) < 0.05).length === factors.length - 1 && !isCentre;
    const isFact = cx.every((v) => Math.abs(Math.abs(v) - 1) < 0.08);
    const pointType = isCentre ? 'centre' : isAxial ? 'axial' : isFact ? 'factorial' : 'custom';

    const flags: string[] = [];
    if (Math.abs(rExt) > 3) flags.push('|R-Stud|>3');
    if (cooksD > Math.max(1, cooksThresh)) flags.push('High Cook D');
    else if (cooksD > cooksThresh) flags.push('Elevated Cook D');
    if (h > levThresh && h < 0.999) flags.push('High Leverage');
    if (Math.abs(dffits) > dffitsThresh) flags.push('High DFFITS');

    return {
      rowIndex: vr.row.__rowIndex ?? i + 1,
      runOrder: vr.runOrder,
      pointType,
      codedX: cx,
      actualX: vr.xAct,
      actual: vr.y,
      predicted: fitted[i],
      residual: e,
      leverage: h,
      internalStudent: rInt,
      externalStudent: rExt,
      cooksD,
      dffits,
      ciLow: fitted[i] - tCrit * seFit,
      ciHigh: fitted[i] + tCrit * seFit,
      piLow: fitted[i] - tCrit * sePred,
      piHigh: fitted[i] + tCrit * sePred,
      flag: flags.length > 0 ? flags.join(', ') : null,
    };
  });

  // Residual normality test (Shapiro–Wilk)
  let residualShapiroW: number | null = null;
  let residualShapiroP: number | null = null;
  if (residuals.length >= 3 && residuals.length <= 500 && rmse > 1e-12) {
    try {
      const sw = shapiroWilk(residuals);
      if (Number.isFinite(sw.W)) {
        residualShapiroW = sw.W;
        residualShapiroP = sw.p;
      }
    } catch {
      // ignore
    }
  }

  // Scientific & Statistical Suitability Warnings
  const warnings: string[] = [];
  if (droppedAliasedTerms.length > 0) {
    warnings.push(
      `Aliased / collinear terms dropped (${droppedAliasedTerms.length}): ${droppedAliasedTerms.slice(0, 8).join(', ')}${droppedAliasedTerms.length > 8 ? '…' : ''}.`
    );
  }
  if (modelP !== null && modelP >= alpha) {
    warnings.push(
      `Overall model is NOT statistically significant (F = ${modelF?.toFixed(2)}, p = ${modelP.toFixed(4)} ≥ ${alpha}). Do not rely on this surface for optimisation.`
    );
  }
  if (lofP !== null && lofP < alpha) {
    warnings.push(
      `Significant Lack of Fit detected (F = ${lofF?.toFixed(2)}, p = ${lofP.toFixed(4)} < ${alpha}). Consider a higher-order model, transformation, or checking outlier replicates.`
    );
  }
  if (dfPureError === 0) {
    warnings.push(
      'No exact replicate runs (e.g., centre points) detected — Lack-of-Fit and Pure Error cannot be separated.'
    );
  }
  if (Number.isFinite(predR2) && adjR2 - predR2 > 0.2) {
    warnings.push(
      `Pred R² (${predR2.toFixed(3)}) is > 0.20 below Adj R² (${adjR2.toFixed(3)}) — possible overfitting, outliers, or inactive terms.`
    );
  }
  if (Number.isFinite(predR2) && predR2 < 0) {
    warnings.push(
      `Negative Pred R² (${predR2.toFixed(3)}) means the overall mean predicts new observations better than this model.`
    );
  }
  if (Number.isFinite(adequatePrecision) && adequatePrecision < 4) {
    warnings.push(
      `Adequate Precision = ${adequatePrecision.toFixed(2)} (< 4.0 threshold) — signal-to-noise ratio is inadequate to navigate the design space.`
    );
  }
  if (residualShapiroP !== null && residualShapiroP < 0.05) {
    warnings.push(
      `Residuals deviate from normality (Shapiro–Wilk W = ${residualShapiroW?.toFixed(3)}, p = ${residualShapiroP.toFixed(4)}).`
    );
  }
  if (dfResidual < 3) {
    warnings.push(
      `Very low residual degrees of freedom (df = ${dfResidual}). Standard errors and F-tests have limited statistical power.`
    );
  }

  const maxVif = Math.max(...vifs.filter((v): v is number => v !== null), 1);
  if (maxVif > 10) {
    warnings.push(`High multicollinearity detected (max VIF = ${maxVif.toFixed(1)} > 10).`);
  }

  // Flag numerically large but statistically non-significant terms
  const largeInsig = coefficients
    .slice(1)
    .filter((c) => !c.significant && c.pctContribution >= 5);
  if (largeInsig.length > 0) {
    warnings.push(
      `Caution: ${largeInsig.map((c) => c.shortLabel).join(', ')} appear numerically sizable (≥5% SS) but are NOT statistically significant at α = ${alpha}.`
    );
  }

  const isSuitable =
    (modelP === null || modelP < alpha) &&
    (lofP === null || lofP >= alpha) &&
    adequatePrecision >= 4 &&
    (!Number.isFinite(predR2) || (predR2 >= 0 && adjR2 - predR2 <= 0.25)) &&
    dfResidual >= 2;

  const predictCoded = (xCoded: number[]) =>
    terms.reduce((acc, t, j) => acc + beta[j] * evalTerm(t.powers, xCoded), 0);

  const predictActual = (xActual: number[]) => {
    const cx = xActual.map((v, j) => (v - factors[j].center) / factors[j].halfRange);
    return predictCoded(cx);
  };

  const predictActualWithIntervals = (xActual: number[], al = alpha) => {
    const cx = xActual.map((v, j) => (v - factors[j].center) / factors[j].halfRange);
    const extrapolated = xActual.some(
      (v, j) => v < factors[j].min - 1e-6 || v > factors[j].max + 1e-6
    );
    const xRow = terms.map((t) => evalTerm(t.powers, cx));
    const pred = xRow.reduce((a, v, j) => a + v * beta[j], 0);
    const tmp = matVec(xtXInv, xRow);
    const lev0 = Math.max(0, xRow.reduce((a, v, j) => a + v * tmp[j], 0));
    const seFit = rmse * Math.sqrt(lev0);
    const sePred = rmse * Math.sqrt(1 + lev0);
    const tc = dfResidual > 0 ? tCriticalTwoSided(al, dfResidual) : 2.0;
    return {
      predicted: pred,
      seFit,
      sePred,
      ciLow: pred - tc * seFit,
      ciHigh: pred + tc * seFit,
      piLow: pred - tc * sePred,
      piHigh: pred + tc * sePred,
      extrapolated,
    };
  };

  return {
    responseCol,
    order,
    alpha,
    n,
    p,
    dfModel,
    dfResidual,
    dfLof,
    dfPureError,
    factors,
    terms,
    droppedAliasedTerms,
    anova,
    coefficients,
    diagnostics,
    grandMean: yMean,
    sse,
    ssr,
    sst,
    mse,
    rmse,
    cvPct,
    r2,
    adjR2,
    press,
    predR2,
    adequatePrecision,
    aicc,
    bic,
    modelF,
    modelP,
    lofF,
    lofP,
    residualShapiroW,
    residualShapiroP,
    lenthPse,
    lenthMe,
    lenthSme,
    tCrit,
    bonferroniT,
    codedEquation: formatCodedEquation(responseCol, terms, beta),
    actualEquation: `${responseCol} = ${actualEquation}`,
    isSuitable,
    warnings,
    codedBetaVec: beta,
    xtXInvCoded: xtXInv,
    predictCoded,
    predictActual,
    predictActualWithIntervals,
  };
}

// ---------------------------------------------------------------------------
// 6. Smart Model Comparison (Linear vs 2FI vs Quadratic vs Cubic)
// ---------------------------------------------------------------------------

export function compareDoeModels(
  rows: DatasetRow[],
  factorCols: string[],
  responseCol: string,
  alpha = 0.05,
  runOrderCol?: string
): { rows: DoeModelComparisonRow[]; suggestedOrder: DoeModelOrder } {
  const orders: { order: DoeModelOrder; label: string }[] = [
    { order: 'linear', label: 'Linear' },
    { order: '2fi', label: 'Two-Factor Interaction (2FI)' },
    { order: 'quadratic', label: 'Quadratic (RSM)' },
    { order: 'cubic', label: 'Cubic' },
  ];

  const fits = orders.map((o) =>
    fitDoeModel(rows, factorCols, responseCol, o.order, alpha, runOrderCol)
  );

  const compRows: DoeModelComparisonRow[] = orders.map((o, idx) => {
    const f = fits[idx];
    if (!f) {
      return {
        order: o.order,
        label: o.label,
        p: 0,
        dfResidual: 0,
        fitable: false,
        reason: 'Insufficient observations or degrees of freedom',
        seqF: null,
        seqP: null,
        lofP: null,
        r2: null,
        adjR2: null,
        predR2: null,
        rmse: null,
        aicc: null,
        adequatePrecision: null,
        aliasedCount: 0,
        status: 'unavailable',
        rationale: 'Too few runs or distinct factor levels to estimate this model.',
      };
    }

    // Sequential extra-sum-of-squares F-test vs previous fit
    let seqF: number | null = null;
    let seqP: number | null = null;
    if (idx === 0) {
      seqF = f.modelF;
      seqP = f.modelP;
    } else {
      const prev = fits[idx - 1];
      if (prev && f.p > prev.p && f.dfResidual > 0 && f.mse > 1e-16) {
        const dSS = Math.max(0, prev.sse - f.sse);
        const dDf = f.p - prev.p;
        seqF = dSS / dDf / f.mse;
        seqP = fSurvival(seqF, dDf, f.dfResidual);
      }
    }

    let status: DoeModelComparisonRow['status'] = 'acceptable';
    let rationale = 'Viable model.';

    if (f.droppedAliasedTerms.length > 0 && (o.order === 'cubic' || f.droppedAliasedTerms.length >= 2)) {
      status = 'aliased';
      rationale = `Aliased (${f.droppedAliasedTerms.length} terms cannot be uniquely estimated by this design).`;
    } else if (f.dfResidual < 2 || (Number.isFinite(f.predR2) && f.adjR2 - f.predR2 > 0.25)) {
      status = 'overfit';
      rationale = 'Low residual df or Pred R² drops sharply below Adj R² — risk of overfitting.';
    } else if (f.lofP !== null && f.lofP < alpha) {
      status = 'underfit';
      rationale = `Significant Lack of Fit (p = ${f.lofP.toFixed(4)}) — systematic curvature remains unmodelled.`;
    } else if (f.modelP !== null && f.modelP >= alpha) {
      status = 'underfit';
      rationale = `Overall model not significant (p = ${f.modelP.toFixed(4)}).`;
    } else {
      rationale = 'Significant fit with acceptable residual structure.';
    }

    return {
      order: o.order,
      label: o.label,
      p: f.p,
      dfResidual: f.dfResidual,
      fitable: true,
      seqF,
      seqP,
      lofP: f.lofP,
      r2: f.r2,
      adjR2: f.adjR2,
      predR2: Number.isFinite(f.predR2) ? f.predR2 : null,
      rmse: f.rmse,
      aicc: Number.isFinite(f.aicc) ? f.aicc : null,
      adequatePrecision: Number.isFinite(f.adequatePrecision) ? f.adequatePrecision : null,
      aliasedCount: f.droppedAliasedTerms.length,
      status,
      rationale,
    };
  });

  // Choose suggested model scientifically: prefer unaliased, non-overfit, highest Pred R² / significant sequential F, never cubic if aliased!
  let bestIdx = -1;
  let bestScore = -Infinity;
  compRows.forEach((cr, idx) => {
    if (!cr.fitable || cr.status === 'aliased') return;
    let score = 0;
    if (cr.predR2 !== null) score += cr.predR2 * 3.0;
    if (cr.adjR2 !== null) score += cr.adjR2 * 1.5;
    if (cr.lofP !== null) score += cr.lofP >= alpha ? 0.5 : -1.0;
    if (cr.seqP !== null && idx > 0) score += cr.seqP < alpha ? 0.35 : -0.3;
    if (cr.dfResidual < 3) score -= 1.2;
    if (cr.status === 'overfit') score -= 1.5;
    if (cr.order === 'cubic') score -= 0.4; // parsimony preference
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  if (bestIdx === -1) {
    bestIdx = compRows.findIndex((c) => c.fitable);
  }
  if (bestIdx >= 0) {
    compRows[bestIdx].status = 'suggested';
    compRows[bestIdx].rationale =
      'Recommended by balance of sequential significance, Pred R², Adj R², parsimony, and lack-of-fit.';
  }

  return {
    rows: compRows,
    suggestedOrder: bestIdx >= 0 ? compRows[bestIdx].order : 'linear',
  };
}

// ---------------------------------------------------------------------------
// 7. Derringer–Suich Multi-Response Desirability Optimiser
// ---------------------------------------------------------------------------

export function individualDesirability(y: number, g: DesirabilityGoal): number {
  const s = Math.max(0.1, g.weightLow || 1);
  const t = Math.max(0.1, g.weightHigh || 1);
  const L = g.lower;
  const U = g.upper;
  if (U <= L) return 1;

  if (g.goal === 'maximize') {
    if (y <= L) return 0;
    if (y >= U) return 1;
    return Math.pow((y - L) / (U - L), s);
  }
  if (g.goal === 'minimize') {
    if (y <= L) return 1;
    if (y >= U) return 0;
    return Math.pow((U - y) / (U - L), t);
  }
  if (g.goal === 'in_range') {
    return y >= L && y <= U ? 1 : 0;
  }
  // target
  const T = g.target !== undefined ? Math.max(L, Math.min(U, g.target)) : 0.5 * (L + U);
  if (y < L || y > U) return 0;
  if (y === T) return 1;
  if (y < T) return T > L ? Math.pow((y - L) / (T - L), s) : 1;
  return U > T ? Math.pow((U - y) / (U - T), t) : 1;
}

export function compositeDesirabilityScore(
  dValues: number[],
  importances: number[]
): number {
  const sumR = importances.reduce((a, r) => a + Math.max(0.1, r), 0);
  if (sumR <= 0 || dValues.length === 0) return 0;
  let logSum = 0;
  for (let i = 0; i < dValues.length; i++) {
    const di = Math.max(0, Math.min(1, dValues[i]));
    if (di <= 1e-12) return 0;
    logSum += Math.max(0.1, importances[i]) * Math.log(di);
  }
  return Math.exp(logSum / sumR);
}

export function optimiseDesirability(
  models: DoeModelFit[],
  goals: DesirabilityGoal[],
  topN = 5,
  customBounds?: Record<string, { min: number; max: number }>
): DesirabilitySolution[] {
  if (models.length === 0 || goals.length === 0) return [];
  const activePairs = goals
    .map((g) => ({ goal: g, model: models.find((m) => m.responseCol === g.responseCol) }))
    .filter((p): p is { goal: DesirabilityGoal; model: DoeModelFit } => Boolean(p.model));
  if (activePairs.length === 0) return [];

  const factors = activePairs[0].model.factors;
  const k = factors.length;
  const lo = factors.map((f) => {
    const cb = customBounds?.[f.name]?.min;
    return cb !== undefined ? Math.max(f.min, cb) : f.min;
  });
  const hi = factors.map((f) => {
    const cb = customBounds?.[f.name]?.max;
    return cb !== undefined ? Math.min(f.max, cb) : f.max;
  });

  const evalPoint = (xAct: number[]) => {
    const ds = activePairs.map(({ goal, model }) =>
      individualDesirability(model.predictActual(xAct), goal)
    );
    const imps = activePairs.map(({ goal }) => goal.importance);
    return compositeDesirabilityScore(ds, imps);
  };

  // Deterministic grid (for k <= 3) + seeded quasi-random sampling strictly inside [lo, hi]
  const rng = mulberry32(4219);
  const candidates: { x: number[]; D: number }[] = [];

  if (k <= 3) {
    const steps = k === 1 ? 40 : k === 2 ? 22 : 11;
    const loop = (dim: number, cur: number[]) => {
      if (dim === k) {
        candidates.push({ x: cur, D: evalPoint(cur) });
        return;
      }
      for (let s = 0; s <= steps; s++) {
        const v = lo[dim] + (s / steps) * (hi[dim] - lo[dim]);
        loop(dim + 1, [...cur, v]);
      }
    };
    loop(0, []);
  }

  for (let i = 0; i < 650; i++) {
    const x = factors.map((_, j) => lo[j] + rng() * (hi[j] - lo[j]));
    candidates.push({ x, D: evalPoint(x) });
  }
  candidates.sort((a, b) => b.D - a.D);

  // Coordinate-ascent local refinement on top diverse starts (clamped inside design space!)
  const seeds = candidates.slice(0, 18);
  const refined: { x: number[]; D: number }[] = seeds.map((s) => {
    const x = [...s.x];
    let bestD = s.D;
    for (let stepFrac = 0.08; stepFrac >= 0.0025; stepFrac *= 0.5) {
      let improved = true;
      let guard = 0;
      while (improved && guard < 12) {
        improved = false;
        guard++;
        for (let j = 0; j < k; j++) {
          const span = hi[j] - lo[j];
          if (span <= 0) continue;
          const delta = span * stepFrac;
          for (const dir of [-1, 1]) {
            const trial = Math.max(lo[j], Math.min(hi[j], x[j] + dir * delta));
            const old = x[j];
            x[j] = trial;
            const dTrial = evalPoint(x);
            if (dTrial > bestD + 1e-7) {
              bestD = dTrial;
              improved = true;
            } else {
              x[j] = old;
            }
          }
        }
      }
    }
    return { x, D: bestD };
  });

  refined.sort((a, b) => b.D - a.D);

  // Pick diverse top-N distinct solutions
  const picked: { x: number[]; D: number }[] = [];
  for (const r of refined) {
    const tooClose = picked.some((p) => {
      const dist = Math.sqrt(
        r.x.reduce((acc, v, j) => {
          const sp = hi[j] - lo[j] || 1;
          return acc + ((v - p.x[j]) / sp) ** 2;
        }, 0)
      );
      return dist < 0.09;
    });
    if (!tooClose) picked.push(r);
    if (picked.length >= topN) break;
  }

  return picked.map((sol, idx) => {
    const actualFactors: Record<string, number> = {};
    const codedFactors: Record<string, number> = {};
    factors.forEach((f, j) => {
      actualFactors[f.name] = roundClean(sol.x[j], 4);
      codedFactors[f.name] = roundClean((sol.x[j] - f.center) / f.halfRange, 4);
    });
    const responses = activePairs.map(({ goal, model }) => {
      const pi = model.predictActualWithIntervals(sol.x);
      return {
        responseCol: goal.responseCol,
        predicted: pi.predicted,
        ciLow: pi.ciLow,
        ciHigh: pi.ciHigh,
        piLow: pi.piLow,
        piHigh: pi.piHigh,
        individualDesirability: individualDesirability(pi.predicted, goal),
        goal: goal.goal,
      };
    });
    return {
      rank: idx + 1,
      actualFactors,
      codedFactors,
      responses,
      compositeDesirability: sol.D,
      confirmationNote:
        'Predicted optimum within experimental design space — experimental verification runs (n ≥ 3) are required to confirm predicted response within 95% PI.',
    };
  });
}

// ---------------------------------------------------------------------------
// 8. Export DOE Model Results to ScientificTableOutput[]
// ---------------------------------------------------------------------------

export function buildDoeScientificTables(
  fit: DoeModelFit,
  comparison?: DoeModelComparisonRow[],
  solutions?: DesirabilitySolution[],
  sourceName = 'Active Dataset'
): ScientificTableOutput[] {
  const fmt = (v: number | null | undefined, d = 4) =>
    v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toFixed(d);
  const fmtPVal = (v: number | null | undefined) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    if (v < 0.0001) return '< 0.0001';
    return v.toFixed(4);
  };

  const tables: ScientificTableOutput[] = [];

  // 1. ANOVA Table
  const highlightAnova: Record<number, 'critical' | 'warning' | 'ok'> = {};
  fit.anova.forEach((r, idx) => {
    if (r.kind === 'lof' && r.significant === 'significant') highlightAnova[idx] = 'warning';
    else if ((r.kind === 'model' || r.kind === 'term') && r.significant === 'significant')
      highlightAnova[idx] = 'ok';
  });

  tables.push({
    id: `doe_anova_${fit.responseCol}_${fit.order}`,
    title: `ANOVA Table for ${fit.responseCol} (${fit.order.toUpperCase()} Model)`,
    subtitle: `Type-III partial sum of squares · Source: ${sourceName} · n = ${fit.n}`,
    provenance: 'calculated',
    isOriginalReproduction: false,
    paperSection: 'Statistical Analysis',
    equationNote: `R² = ${fmt(fit.r2, 4)} | Adj R² = ${fmt(fit.adjR2, 4)} | Pred R² = ${fmt(fit.predR2, 4)} | CV% = ${fmt(fit.cvPct, 2)}% | Adeq Precision = ${fmt(fit.adequatePrecision, 2)}`,
    headers: ['Source', 'Sum of Squares', 'df', 'Mean Square', 'F-value', 'p-value', '% Contrib.', 'Status'],
    numericColIndices: [1, 2, 3, 4, 5, 6],
    highlightRows: highlightAnova,
    rows: fit.anova.map((r) => [
      r.source,
      fmt(r.ss, 4),
      r.df,
      fmt(r.ms, 4),
      fmt(r.fValue, 3),
      fmtPVal(r.pValue),
      r.pctContribution !== null ? `${r.pctContribution.toFixed(2)}%` : '—',
      r.note ??
        (r.significant === 'significant'
          ? 'Significant'
          : r.significant === 'borderline'
          ? 'Borderline'
          : r.significant === 'not_significant'
          ? 'Not sig.'
          : '—'),
    ]),
    footnote: `α = ${fit.alpha}. Coded equation: ${fit.codedEquation}. Residual Shapiro–Wilk W = ${fmt(fit.residualShapiroW, 4)} (p = ${fmtPVal(fit.residualShapiroP)}).`,
  });

  // 2. Regression Coefficients Table (Coded & Actual)
  tables.push({
    id: `doe_coeffs_${fit.responseCol}_${fit.order}`,
    title: `Regression Coefficients for ${fit.responseCol} (Coded & Actual Units)`,
    subtitle: `Factor coding: xᵢ = (Xᵢ − X₀ᵢ) / Δᵢ mapped to [−1, +1] · ${fit.factors.map((f) => `${f.symbol}=${f.name} [${f.min}–${f.max}${f.unit ? ' ' + f.unit : ''}]`).join('; ')}`,
    provenance: 'calculated',
    isOriginalReproduction: false,
    paperSection: 'Results',
    equationNote: fit.actualEquation,
    headers: ['Term', 'Coded β', 'Effect (2β)', 'SE', 't-value', 'p-value', '95% CI Low', '95% CI High', 'VIF', 'Actual β'],
    numericColIndices: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    rows: fit.coefficients.map((c) => [
      c.term,
      fmt(c.codedBeta, 4),
      c.effect !== null ? fmt(c.effect, 4) : '—',
      fmt(c.se, 4),
      fmt(c.tValue, 3),
      fmtPVal(c.pValue),
      fmt(c.ciLow, 4),
      fmt(c.ciHigh, 4),
      c.vif !== null ? fmt(c.vif, 2) : '—',
      c.actualBeta !== null ? fmt(c.actualBeta, 5) : '—',
    ]),
    footnote: `Significant terms (p < ${fit.alpha}) distinguished from numerically large non-significant terms. VIF > 10 indicates severe collinearity.`,
  });

  // 3. Model Summary & Comparison Table
  if (comparison && comparison.length > 0) {
    tables.push({
      id: `doe_compare_${fit.responseCol}`,
      title: `Model Selection Summary for ${fit.responseCol}`,
      subtitle: 'Comparison of Linear, 2FI, Quadratic, and Cubic polynomial models',
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Statistical Analysis',
      headers: ['Model', 'Params (p)', 'Res df', 'Seq p-val', 'LOF p-val', 'R²', 'Adj R²', 'Pred R²', 'RMSE', 'AICc', 'Status'],
      numericColIndices: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      rows: comparison.map((c) => [
        c.label,
        c.fitable ? c.p : '—',
        c.fitable ? c.dfResidual : '—',
        fmtPVal(c.seqP),
        fmtPVal(c.lofP),
        fmt(c.r2, 4),
        fmt(c.adjR2, 4),
        fmt(c.predR2, 4),
        fmt(c.rmse, 4),
        fmt(c.aicc, 2),
        c.status.toUpperCase(),
      ]),
      footnote: 'Selection weighs sequential extra-SS F-test, lack-of-fit p-value, Predicted R² (PRESS), parsimony, and aliasing — not raw R² alone.',
    });
  }

  // 4. Desirability Optimisation Table
  if (solutions && solutions.length > 0) {
    const fNames = Object.keys(solutions[0].actualFactors);
    const rNames = solutions[0].responses.map((r) => r.responseCol);
    tables.push({
      id: `doe_opt_solutions_${Date.now().toString(36)}`,
      title: 'Multi-Response Desirability Optimisation Solutions (Predicted)',
      subtitle: 'Derringer–Suich composite desirability strictly bounded inside the experimental design space',
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: [
        'Rank',
        ...fNames,
        ...rNames.map((rn) => `${rn} (Pred [95% PI])`),
        'Desirability D',
        'Confirmation',
      ],
      numericColIndices: [0, ...fNames.map((_, i) => i + 1), 1 + fNames.length + rNames.length],
      rows: solutions.map((s) => [
        s.rank,
        ...fNames.map((fn) => fmt(s.actualFactors[fn], 3)),
        ...s.responses.map((r) => `${fmt(r.predicted, 2)} [${fmt(r.piLow, 2)}, ${fmt(r.piHigh, 2)}]`),
        fmt(s.compositeDesirability, 4),
        'Predicted (unconfirmed)',
      ]),
      footnote: 'All optima shown are model-predicted values requiring triplicate experimental confirmation runs before acceptance.',
    });
  }

  return tables;
}

/** Normal/half-normal quantile coordinates for DOE effects plots (Blom plotting positions) */
export function computeEffectsProbCoords(fit: DoeModelFit): {
  shortLabel: string;
  term: string;
  effect: number;
  absEffect: number;
  normalZ: number;
  halfNormalZ: number;
  significant: boolean;
}[] {
  const items = fit.coefficients.slice(1).map((c) => ({
    shortLabel: c.shortLabel,
    term: c.term,
    effect: c.effect ?? 2 * c.codedBeta,
    absEffect: Math.abs(c.effect ?? 2 * c.codedBeta),
    significant: c.significant,
  }));
  const m = items.length;
  if (m === 0) return [];

  const bySigned = [...items].sort((a, b) => a.effect - b.effect);
  const byAbs = [...items].sort((a, b) => a.absEffect - b.absEffect);
  const zSignedMap = new Map<string, number>();
  const zHalfMap = new Map<string, number>();

  bySigned.forEach((it, i) => {
    const p = (i + 1 - 0.375) / (m + 0.25);
    zSignedMap.set(it.shortLabel, normInv(Math.max(1e-4, Math.min(1 - 1e-4, p))));
  });
  byAbs.forEach((it, i) => {
    const p = (i + 1 - 0.5) / m;
    zHalfMap.set(it.shortLabel, normInv(Math.max(0.5, Math.min(1 - 1e-4, 0.5 + 0.5 * p))));
  });

  return items.map((it) => ({
    ...it,
    normalZ: zSignedMap.get(it.shortLabel) ?? 0,
    halfNormalZ: zHalfMap.get(it.shortLabel) ?? 0,
  }));
}
