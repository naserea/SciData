import { chi2Survival, normInv, normPValueTwoSided, tCriticalTwoSided, tPValueTwoSided } from './distributions';
import { mean, sd } from './tests';

export function matTranspose(A: number[][]): number[][] {
  if (A.length === 0) return [];
  const rows = A.length;
  const cols = A[0].length;
  const out: number[][] = Array.from({ length: cols }, () => new Array(rows));
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) out[j][i] = A[i][j];
  }
  return out;
}

export function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const k = A[0].length;
  const n = B[0].length;
  const out: number[][] = Array.from({ length: m }, () => new Array(n).fill(0));
  for (let i = 0; i < m; i++) {
    for (let p = 0; p < k; p++) {
      const aip = A[i][p];
      if (aip === 0) continue;
      for (let j = 0; j < n; j++) out[i][j] += aip * B[p][j];
    }
  }
  return out;
}

export function matVec(A: number[][], v: number[]): number[] {
  return A.map((row) => row.reduce((acc, val, j) => acc + val * v[j], 0));
}

export function matInverse(A: number[][]): number[][] {
  const n = A.length;
  const M = A.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    }
    [M[i], M[piv]] = [M[piv], M[i]];
    const div = M[i][i];
    if (Math.abs(div) < 1e-14) {
      throw new Error('Singular matrix in linear algebra solve (collinear predictors).');
    }
    for (let c = 0; c < 2 * n; c++) M[i][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i];
      for (let c = 0; c < 2 * n; c++) M[r][c] -= f * M[i][c];
    }
  }
  return M.map((row) => row.slice(n));
}

export interface OlsHc3Result {
  n: number;
  p: number;
  df: number;
  beta: number[];
  seClassic: number[];
  seHc3: number[];
  tHc3: number[];
  pHc3: number[];
  ciLow: number[];
  ciHigh: number[];
  r2: number;
  adjR2: number;
  rmse: number;
  fitted: number[];
  residuals: number[];
  leverage: number[];
}

/** Ordinary Least Squares (or weighted OLS) with MacKinnon–White HC3 robust SEs */
export function fitOlsHc3(X: number[][], y: number[], alpha = 0.05, weights?: number[]): OlsHc3Result {
  const n = X.length;
  const p = X[0].length;
  const w = weights ?? new Array<number>(n).fill(1);
  const sw = w.map((wi) => Math.sqrt(Math.max(1e-12, wi)));
  const Xw = X.map((row, i) => row.map((v) => v * sw[i]));
  const yw = y.map((v, i) => v * sw[i]);

  const Xt = matTranspose(Xw);
  const XtXInv = matInverse(matMul(Xt, Xw));
  const beta = matVec(XtXInv, matVec(Xt, yw));
  const fitted = matVec(X, beta);
  const residuals = y.map((yi, i) => yi - fitted[i]);
  const resW = yw.map((yi, i) => yi - fitted[i] * sw[i]);

  const leverage = Xw.map((xi) => {
    const tmp = matVec(XtXInv, xi);
    return xi.reduce((acc, v, j) => acc + v * tmp[j], 0);
  });

  const df = Math.max(1, n - p);
  const sseW = resW.reduce((acc, e) => acc + e * e, 0);
  const mse = sseW / df;
  const seClassic = XtXInv.map((row, j) => Math.sqrt(Math.max(0, row[j] * mse)));

  // HC3 meat = Xw^T diag(e_i^2 / (1 - h_ii)^2) Xw
  const hcW = resW.map((ei, i) => {
    const denom = Math.max(1e-6, 1 - leverage[i]);
    return (ei / denom) ** 2;
  });
  const meat: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++) {
    const wi = hcW[i];
    const xi = Xw[i];
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) meat[a][b] += xi[a] * xi[b] * wi;
    }
  }
  const covHc3 = matMul(matMul(XtXInv, meat), XtXInv);
  const seHc3 = covHc3.map((row, j) => Math.sqrt(Math.max(0, row[j])));
  const tc = tCriticalTwoSided(alpha, df);
  const tHc3 = beta.map((b, j) => (seHc3[j] > 0 ? b / seHc3[j] : 0));
  const pHc3 = tHc3.map((t) => tPValueTwoSided(t, df));
  const ciLow = beta.map((b, j) => b - tc * seHc3[j]);
  const ciHigh = beta.map((b, j) => b + tc * seHc3[j]);

  const yMean = mean(y);
  const sst = y.reduce((acc, yi) => acc + (yi - yMean) ** 2, 0);
  const sse = residuals.reduce((acc, e) => acc + e * e, 0);
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const adjR2 = n > p ? 1 - ((1 - r2) * (n - 1)) / (n - p) : r2;

  return {
    n, p, df, beta, seClassic, seHc3, tHc3, pHc3, ciLow, ciHigh,
    r2, adjR2, rmse: Math.sqrt(sse / df), fitted, residuals, leverage,
  };
}

export interface LogisticResult {
  n: number;
  events: number;
  p: number;
  beta: number[];
  se: number[];
  z: number[];
  pval: number[];
  or: number[];
  orLow: number[];
  orHigh: number[];
  mu: number[];
  ll: number;
  ll0: number;
  lrChi2: number;
  lrDf: number;
  lrP: number;
  nagelkerkeR2: number;
  coxSnellR2: number;
  auc: number;
  brierScore: number;
  hlChi2: number;
  hlDf: number;
  hlP: number;
  vifs: number[]; // length p - 1 (excluding intercept)
  converged: boolean;
}

/** Binary Logistic Regression via Newton–Raphson IRLS (with ridge safety if near-separation) */
export function fitLogistic(
  X: number[][],
  y: number[],
  options: { alpha?: number; hlBins?: number; maxIter?: number; computeVif?: boolean } = {}
): LogisticResult {
  const alpha = options.alpha ?? 0.05;
  const hlBins = options.hlBins ?? 10;
  const maxIter = options.maxIter ?? 60;
  const n = X.length;
  const p = X[0].length;
  let beta = new Array<number>(p).fill(0);
  let converged = false;

  for (let it = 0; it < maxIter; it++) {
    const mu = X.map((xi) => {
      const eta = Math.max(-30, Math.min(30, xi.reduce((a, v, j) => a + v * beta[j], 0)));
      return 1 / (1 + Math.exp(-eta));
    });
    const grad = new Array<number>(p).fill(0);
    const H: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let i = 0; i < n; i++) {
      const diff = y[i] - mu[i];
      const wi = Math.max(1e-12, mu[i] * (1 - mu[i]));
      const xi = X[i];
      for (let a = 0; a < p; a++) {
        grad[a] += xi[a] * diff;
        for (let b = 0; b < p; b++) H[a][b] += xi[a] * xi[b] * wi;
      }
    }
    let Hinv: number[][];
    try {
      Hinv = matInverse(H);
    } catch {
      for (let d = 0; d < p; d++) H[d][d] += 1e-6;
      Hinv = matInverse(H);
    }
    const step = matVec(Hinv, grad);
    const maxStep = Math.max(...step.map((s) => Math.abs(s)));
    // Backtracking damping if huge step
    const scale = maxStep > 5 ? 5 / maxStep : 1;
    beta = beta.map((b, j) => b + step[j] * scale);
    if (maxStep < 1e-10) {
      converged = true;
      break;
    }
  }

  const mu = X.map((xi) => {
    const eta = Math.max(-30, Math.min(30, xi.reduce((a, v, j) => a + v * beta[j], 0)));
    return 1 / (1 + Math.exp(-eta));
  });
  const H: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++) {
    const wi = Math.max(1e-12, mu[i] * (1 - mu[i]));
    const xi = X[i];
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < p; b++) H[a][b] += xi[a] * xi[b] * wi;
    }
  }
  let cov: number[][];
  try {
    cov = matInverse(H);
  } catch {
    for (let d = 0; d < p; d++) H[d][d] += 1e-6;
    cov = matInverse(H);
  }

  const se = cov.map((row, j) => Math.sqrt(Math.max(0, row[j])));
  const z = beta.map((b, j) => (se[j] > 0 ? b / se[j] : 0));
  const pval = z.map((zi) => normPValueTwoSided(zi));
  const zCrit = normInv(1 - alpha / 2);
  const or = beta.map((b) => Math.exp(b));
  const orLow = beta.map((b, j) => Math.exp(b - zCrit * se[j]));
  const orHigh = beta.map((b, j) => Math.exp(b + zCrit * se[j]));

  const events = y.reduce((a, yi) => a + (yi === 1 ? 1 : 0), 0);
  const ll = y.reduce(
    (acc, yi, i) =>
      acc + yi * Math.log(Math.max(1e-15, mu[i])) + (1 - yi) * Math.log(Math.max(1e-15, 1 - mu[i])),
    0
  );
  const p0 = Math.max(1e-12, Math.min(1 - 1e-12, events / n));
  const ll0 = n * (p0 * Math.log(p0) + (1 - p0) * Math.log(1 - p0));
  const lrChi2 = Math.max(0, 2 * (ll - ll0));
  const lrDf = Math.max(1, p - 1);
  const lrP = chi2Survival(lrChi2, lrDf);
  const coxSnellR2 = 1 - Math.exp((2 / n) * (ll0 - ll));
  const nagelkerkeR2 = coxSnellR2 / (1 - Math.exp((2 * ll0) / n));
  const auc = computeRoc(y, mu).auc;
  const brierScore = y.reduce((acc, yi, i) => acc + (yi - mu[i]) ** 2, 0) / n;
  const hl = hosmerLemeshow(y, mu, hlBins);

  const vifs: number[] = [];
  if (options.computeVif !== false && p > 2) {
    for (let j = 1; j < p; j++) {
      const yj = X.map((row) => row[j]);
      const Xj = X.map((row) => [1, ...row.filter((_, k) => k !== 0 && k !== j)]);
      try {
        const res = fitOlsHc3(Xj, yj);
        vifs.push(res.r2 < 0.9999 ? 1 / (1 - res.r2) : Infinity);
      } catch {
        vifs.push(Infinity);
      }
    }
  } else if (p === 2) {
    vifs.push(1);
  }

  return {
    n, events, p, beta, se, z, pval, or, orLow, orHigh, mu,
    ll, ll0, lrChi2, lrDf, lrP, nagelkerkeR2, coxSnellR2,
    auc, brierScore, hlChi2: hl.chi2, hlDf: hl.df, hlP: hl.p, vifs, converged,
  };
}

export function computeRoc(y: number[], scores: number[]): { points: { fpr: number; tpr: number; thr: number }[]; auc: number } {
  const posCount = y.filter((v) => v === 1).length;
  const negCount = y.length - posCount;
  if (posCount === 0 || negCount === 0) {
    return { points: [{ fpr: 0, tpr: 0, thr: 1 }, { fpr: 1, tpr: 1, thr: 0 }], auc: NaN };
  }
  const order = Array.from({ length: y.length }, (_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const points: { fpr: number; tpr: number; thr: number }[] = [{ fpr: 0, tpr: 0, thr: Infinity }];
  let tp = 0;
  let fp = 0;
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (y[i] === 1) tp++;
    else fp++;
    if (k === order.length - 1 || scores[order[k + 1]] !== scores[i]) {
      points.push({ fpr: fp / negCount, tpr: tp / posCount, thr: scores[i] });
    }
  }
  let auc = 0;
  for (let i = 1; i < points.length; i++) {
    auc += (points[i].fpr - points[i - 1].fpr) * ((points[i].tpr + points[i - 1].tpr) / 2);
  }
  return { points, auc };
}

/** Deterministic seeded bootstrap optimism-corrected AUC for internal validation */
export function bootstrapOptimismAuc(
  X: number[][],
  y: number[],
  B = 120,
  seed = 42
): { apparentAuc: number; meanOptimism: number; correctedAuc: number; bins: { obs: number; exp: number; n: number }[] } {
  const base = fitLogistic(X, y, { computeVif: false });
  let s = seed >>> 0;
  const rand = () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const n = X.length;
  let optSum = 0;
  let valid = 0;
  for (let b = 0; b < B; b++) {
    const Xb: number[][] = [];
    const yb: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rand() * n);
      Xb.push(X[idx]);
      yb.push(y[idx]);
    }
    const ev = yb.reduce((a, v) => a + v, 0);
    if (ev < 5 || ev > n - 5) continue;
    const fitB = fitLogistic(Xb, yb, { maxIter: 25, computeVif: false });
    const origScores = X.map((xi) => {
      const eta = Math.max(-30, Math.min(30, xi.reduce((a, v, j) => a + v * fitB.beta[j], 0)));
      return 1 / (1 + Math.exp(-eta));
    });
    const aucOrig = computeRoc(y, origScores).auc;
    if (Number.isFinite(fitB.auc) && Number.isFinite(aucOrig)) {
      optSum += fitB.auc - aucOrig;
      valid++;
    }
  }
  const meanOptimism = valid > 0 ? optSum / valid : 0;
  const bins = calibrationBins(y, base.mu, 6);
  return {
    apparentAuc: base.auc,
    meanOptimism,
    correctedAuc: Math.max(0.5, base.auc - meanOptimism),
    bins,
  };
}

export function calibrationBins(y: number[], mu: number[], g = 6): { obs: number; exp: number; n: number }[] {
  const pairs = mu.map((p, i) => ({ p, y: y[i] })).sort((a, b) => a.p - b.p);
  const n = pairs.length;
  const out: { obs: number; exp: number; n: number }[] = [];
  for (let k = 0; k < g; k++) {
    const lo = Math.round((k * n) / g);
    const hi = Math.round(((k + 1) * n) / g);
    const grp = pairs.slice(lo, hi);
    if (grp.length === 0) continue;
    out.push({
      obs: grp.reduce((a, it) => a + it.y, 0) / grp.length,
      exp: grp.reduce((a, it) => a + it.p, 0) / grp.length,
      n: grp.length,
    });
  }
  return out;
}

export function hosmerLemeshow(y: number[], mu: number[], g = 10): { chi2: number; df: number; p: number } {
  const pairs = mu.map((p, i) => ({ p, y: y[i] })).sort((a, b) => a.p - b.p);
  const n = pairs.length;
  let chi2 = 0;
  let used = 0;
  for (let k = 0; k < g; k++) {
    const lo = Math.round((k * n) / g);
    const hi = Math.round(((k + 1) * n) / g);
    const grp = pairs.slice(lo, hi);
    if (grp.length === 0) continue;
    used++;
    const obs1 = grp.reduce((a, it) => a + it.y, 0);
    const exp1 = grp.reduce((a, it) => a + it.p, 0);
    const obs0 = grp.length - obs1;
    const exp0 = grp.length - exp1;
    if (exp1 > 0) chi2 += (obs1 - exp1) ** 2 / exp1;
    if (exp0 > 0) chi2 += (obs0 - exp0) ** 2 / exp0;
  }
  const df = Math.max(1, used - 2);
  return { chi2, df, p: chi2Survival(chi2, df) };
}

export interface KineticFitResult {
  erMax: number;
  k: number;
  tHalf: number;
  t95: number;
  r2: number;
  rmse: number;
  sse: number;
  points: { t: number; obs: number; pred: number; resid: number }[];
  predict: (t: number) => number;
}

/** Fit pseudo-first-order exponential saturation ER(t) = ER_max * (1 - exp(-k*t)) */
export function fitPseudoFirstOrder(times: number[], values: number[]): KineticFitResult {
  const maxObs = Math.max(...values);
  const maxT = Math.max(...times);
  let bestSse = Infinity;
  let bestE = maxObs;
  let bestK = 2 / Math.max(1, maxT);

  const eLo = maxObs * 0.85;
  const eHi = maxObs * 1.25;
  const kLo = 0.01 / Math.max(1, maxT / 10);
  const kHi = 5 / Math.max(1, maxT / 10);

  // Coarse grid search
  for (let ei = 0; ei <= 80; ei++) {
    const e = eLo + ((eHi - eLo) * ei) / 80;
    for (let ki = 0; ki <= 120; ki++) {
      const k = kLo + ((kHi - kLo) * ki) / 120;
      let sse = 0;
      for (let i = 0; i < times.length; i++) {
        const diff = values[i] - e * (1 - Math.exp(-k * times[i]));
        sse += diff * diff;
      }
      if (sse < bestSse) {
        bestSse = sse;
        bestE = e;
        bestK = k;
      }
    }
  }
  // Multi-scale coordinate refinement
  let stepE = (eHi - eLo) / 40;
  let stepK = (kHi - kLo) / 60;
  for (let round = 0; round < 5; round++) {
    for (let de = -12; de <= 12; de++) {
      for (let dk = -12; dk <= 12; dk++) {
        const e = bestE + de * stepE;
        const k = Math.max(1e-6, bestK + dk * stepK);
        let sse = 0;
        for (let i = 0; i < times.length; i++) {
          const diff = values[i] - e * (1 - Math.exp(-k * times[i]));
          sse += diff * diff;
        }
        if (sse < bestSse) {
          bestSse = sse;
          bestE = e;
          bestK = k;
        }
      }
    }
    stepE *= 0.2;
    stepK *= 0.2;
  }

  const ybar = mean(values);
  const sst = values.reduce((a, y) => a + (y - ybar) ** 2, 0);
  const r2 = sst > 0 ? 1 - bestSse / sst : 1;
  const df = Math.max(1, times.length - 2);
  const predict = (t: number) => bestE * (1 - Math.exp(-bestK * t));
  return {
    erMax: bestE,
    k: bestK,
    tHalf: Math.log(2) / bestK,
    t95: -Math.log(0.05) / bestK,
    r2,
    rmse: Math.sqrt(bestSse / df),
    sse: bestSse,
    points: times.map((t, i) => {
      const pred = predict(t);
      return { t, obs: values[i], pred, resid: values[i] - pred };
    }),
    predict,
  };
}

export interface CalibrationResult {
  slope: number;
  intercept: number;
  seSlope: number;
  seIntercept: number;
  r2: number;
  rmse: number;
  lod33: number;
  loq10: number;
  weighting: 'ols' | 'wls_1x' | 'wls_1x2';
  points: { x: number; y: number; pred: number; resid: number; relErrorPct: number; leverage: number }[];
}

export function fitCalibrationCurve(
  x: number[],
  y: number[],
  weighting: 'ols' | 'wls_1x' | 'wls_1x2' = 'ols'
): CalibrationResult {
  const weights =
    weighting === 'ols'
      ? undefined
      : x.map((xi) => {
          const ax = Math.max(1e-6, Math.abs(xi));
          return weighting === 'wls_1x' ? 1 / ax : 1 / (ax * ax);
        });
  const X = x.map((xi) => [1, xi]);
  const res = fitOlsHc3(X, y, 0.05, weights);
  const intercept = res.beta[0];
  const slope = res.beta[1];
  const sigma = res.rmse;
  return {
    slope,
    intercept,
    seSlope: res.seClassic[1],
    seIntercept: res.seClassic[0],
    r2: res.r2,
    rmse: sigma,
    lod33: slope !== 0 ? (3.3 * sigma) / Math.abs(slope) : NaN,
    loq10: slope !== 0 ? (10 * sigma) / Math.abs(slope) : NaN,
    weighting,
    points: x.map((xi, i) => ({
      x: xi,
      y: y[i],
      pred: res.fitted[i],
      resid: res.residuals[i],
      relErrorPct: y[i] !== 0 ? (res.residuals[i] / y[i]) * 100 : 0,
      leverage: res.leverage[i],
    })),
  };
}

/** Check internal sigma consistency of reported LOD & LOQ under ICH 3.3σ/m and 10σ/m */
export function checkLodLoqConsistency(lod: number, loq: number, slope: number, decimals = 1) {
  const half = 0.5 * Math.pow(10, -decimals);
  const sigmaLod: [number, number] = [((lod - half) * slope) / 3.3, ((lod + half) * slope) / 3.3];
  const sigmaLoq: [number, number] = [((loq - half) * slope) / 10, ((loq + half) * slope) / 10];
  const overlap33 = sigmaLod[1] >= sigmaLoq[0] && sigmaLoq[1] >= sigmaLod[0];
  const sigmaLod3: [number, number] = [((lod - half) * slope) / 3.0, ((lod + half) * slope) / 3.0];
  const overlap30 = sigmaLod3[1] >= sigmaLoq[0] && sigmaLoq[1] >= sigmaLod3[0];
  return {
    ratioObserved: loq / lod,
    ratioTheory33: 10 / 3.3,
    ratioTheory30: 10 / 3.0,
    sigmaLod,
    sigmaLoq,
    sigmaLodPoint: (lod * slope) / 3.3,
    sigmaLoqPoint: (loq * slope) / 10,
    consistentWith33: overlap33,
    consistentWith30: overlap30,
    expectedLoqFromLod33: (10 / 3.3) * lod,
    expectedLodFromLoq33: (3.3 / 10) * loq,
  };
}

export interface PcaResult {
  variables: string[];
  n: number;
  eigenvalues: number[];
  explainedVarPct: number[];
  scores: [number, number][]; // [PC1, PC2] per observation
  loadings: { variable: string; pc1: number; pc2: number }[];
}

/** Standardised PCA via symmetric Jacobi eigendecomposition of the correlation matrix */
export function computePca(matrix: number[][], variables: string[]): PcaResult {
  const n = matrix.length;
  const p = variables.length;
  const means = Array.from({ length: p }, (_, j) => mean(matrix.map((r) => r[j])));
  const sds = Array.from({ length: p }, (_, j) => Math.max(1e-12, sd(matrix.map((r) => r[j]))));
  const Z = matrix.map((r) => r.map((v, j) => (v - means[j]) / sds[j]));

  // Correlation matrix R = Z^T Z / (n - 1)
  const R: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < p; i++) {
    for (let j = i; j < p; j++) {
      let sum = 0;
      for (let k = 0; k < n; k++) sum += Z[k][i] * Z[k][j];
      const val = sum / Math.max(1, n - 1);
      R[i][j] = val;
      R[j][i] = val;
    }
  }

  const { values, vectors } = jacobiEigen(R);
  const order = Array.from({ length: p }, (_, i) => i).sort((a, b) => values[b] - values[a]);
  const eigenvalues = order.map((idx) => Math.max(0, values[idx]));
  const total = eigenvalues.reduce((a, b) => a + b, 0) || 1;
  const explainedVarPct = eigenvalues.map((e) => (e / total) * 100);

  const v1 = vectors.map((row) => row[order[0]]);
  const v2 = vectors.map((row) => row[order[1] ?? order[0]]);

  const scores: [number, number][] = Z.map((zi) => [
    zi.reduce((a, val, j) => a + val * v1[j], 0),
    zi.reduce((a, val, j) => a + val * v2[j], 0),
  ]);

  const loadings = variables.map((variable, j) => ({
    variable,
    pc1: v1[j] * Math.sqrt(eigenvalues[0]),
    pc2: v2[j] * Math.sqrt(eigenvalues[1] ?? 0),
  }));

  return { variables, n, eigenvalues, explainedVarPct, scores, loadings };
}

function jacobiEigen(A: number[][], maxSweeps = 80): { values: number[]; vectors: number[][] } {
  const n = A.length;
  const D = A.map((r) => [...r]);
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(D[i][j]) > maxOff) {
          maxOff = Math.abs(D[i][j]);
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-12) break;
    const theta = (D[q][q] - D[p][p]) / (2 * D[p][q]);
    const t =
      theta >= 0
        ? 1 / (theta + Math.sqrt(1 + theta * theta))
        : -1 / (-theta + Math.sqrt(1 + theta * theta));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    const tau = s / (1 + c);
    const dpq = D[p][q];
    D[p][q] = 0;
    D[q][p] = 0;
    D[p][p] -= t * dpq;
    D[q][q] += t * dpq;
    for (let r = 0; r < n; r++) {
      if (r === p || r === q) continue;
      const drp = D[r][p];
      const drq = D[r][q];
      D[r][p] = drp - s * (drq + tau * drp);
      D[p][r] = D[r][p];
      D[r][q] = drq + s * (drp - tau * drq);
      D[q][r] = D[r][q];
    }
    for (let r = 0; r < n; r++) {
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = vrp - s * (vrq + tau * vrp);
      V[r][q] = vrq + s * (vrp - tau * vrq);
    }
  }
  return { values: D.map((r, i) => r[i]), vectors: V };
}

/** Gaussian KDE with Silverman bandwidth for violin/raincloud/histogram overlays */
export function gaussianKde(xs: number[], gridCount = 48): { x: number; y: number }[] {
  if (xs.length < 2) return [];
  const s = sd(xs);
  const sorted = [...xs].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const pad = Math.max((max - min) * 0.12, s * 0.4, 1e-3);
  const h = Math.max(1e-4, 1.06 * (s || (max - min) / 4 || 1) * Math.pow(xs.length, -0.2));
  const lo = min - pad;
  const hi = max + pad;
  const invNorm = 1 / (xs.length * h * Math.sqrt(2 * Math.PI));
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < gridCount; i++) {
    const gx = lo + ((hi - lo) * i) / (gridCount - 1);
    let sum = 0;
    for (let j = 0; j < xs.length; j++) {
      const u = (gx - xs[j]) / h;
      sum += Math.exp(-0.5 * u * u);
    }
    out.push({ x: gx, y: sum * invNorm });
  }
  return out;
}

/** Tricube-weighted local linear LOESS smoother */
export function loessSmooth(xs: number[], ys: number[], span = 0.7, gridCount = 32): { x: number; y: number }[] {
  const n = xs.length;
  if (n < 5) return [];
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  if (max === min) return [];
  const k = Math.max(3, Math.min(n, Math.round(span * n)));
  const out: { x: number; y: number }[] = [];
  for (let g = 0; g < gridCount; g++) {
    const x0 = min + ((max - min) * g) / (gridCount - 1);
    const dists = xs.map((xi, i) => ({ i, d: Math.abs(xi - x0) })).sort((a, b) => a.d - b.d);
    const dMax = Math.max(1e-9, dists[k - 1].d);
    let sw = 0, swx = 0, swy = 0, swxx = 0, swxy = 0;
    for (let m = 0; m < k; m++) {
      const u = dists[m].d / dMax;
      const w = u >= 1 ? 0 : (1 - u ** 3) ** 3;
      const xi = xs[dists[m].i];
      const yi = ys[dists[m].i];
      sw += w;
      swx += w * xi;
      swy += w * yi;
      swxx += w * xi * xi;
      swxy += w * xi * yi;
    }
    const det = sw * swxx - swx * swx;
    const yHat = Math.abs(det) > 1e-12 ? ((swxx * swy - swx * swxy) + (sw * swxy - swx * swy) * x0) / det : swy / (sw || 1);
    if (Number.isFinite(yHat)) out.push({ x: x0, y: yHat });
  }
  return out;
}
