import {
  chi2Survival,
  fSurvival,
  logGamma,
  normCdf,
  normInv,
  normPValueTwoSided,
  studentisedRangeCrit,
  tCriticalTwoSided,
  tPValueTwoSided,
} from './distributions';
import { quantileType7 } from '../ingest/csvParser';

export function mean(xs: number[]): number {
  if (xs.length === 0) return NaN;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function variance(xs: number[], ddof = 1): number {
  if (xs.length <= ddof) return NaN;
  const m = mean(xs);
  return xs.reduce((acc, x) => acc + (x - m) ** 2, 0) / (xs.length - ddof);
}

export function sd(xs: number[], ddof = 1): number {
  const v = variance(xs, ddof);
  return Number.isFinite(v) ? Math.sqrt(Math.max(0, v)) : NaN;
}

export function skewness(xs: number[]): number {
  const n = xs.length;
  if (n < 3) return NaN;
  const m = mean(xs);
  const s = sd(xs);
  if (s === 0) return 0;
  return (n / ((n - 1) * (n - 2))) * xs.reduce((acc, x) => acc + ((x - m) / s) ** 3, 0);
}

export function excessKurtosis(xs: number[]): number {
  const n = xs.length;
  if (n < 4) return NaN;
  const m = mean(xs);
  const s = sd(xs);
  if (s === 0) return 0;
  const s4 = xs.reduce((acc, x) => acc + ((x - m) / s) ** 4, 0);
  return ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * s4 - (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
}

export interface DescriptiveStats {
  n: number;
  mean: number;
  sd: number;
  sem: number;
  rsd: number;
  ci95Low: number;
  ci95High: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  iqr: number;
  max: number;
  skewness: number;
  kurtosis: number;
  shapiroW: number;
  shapiroP: number;
}

export function describe(xs: number[], alpha = 0.05): DescriptiveStats {
  const n = xs.length;
  if (n === 0) {
    return {
      n: 0, mean: NaN, sd: NaN, sem: NaN, rsd: NaN,
      ci95Low: NaN, ci95High: NaN, min: NaN, q1: NaN,
      median: NaN, q3: NaN, iqr: NaN, max: NaN,
      skewness: NaN, kurtosis: NaN, shapiroW: NaN, shapiroP: NaN,
    };
  }
  const s = [...xs].sort((a, b) => a - b);
  const m = mean(s);
  const std = n > 1 ? sd(s) : 0;
  const sem = std / Math.sqrt(n);
  const tc = n > 1 ? tCriticalTwoSided(alpha, n - 1) : 0;
  const q1 = quantileType7(s, 0.25);
  const med = quantileType7(s, 0.5);
  const q3 = quantileType7(s, 0.75);
  const sw = shapiroWilk(s);
  return {
    n,
    mean: m,
    sd: std,
    sem,
    rsd: m !== 0 ? (std / Math.abs(m)) * 100 : NaN,
    ci95Low: m - tc * sem,
    ci95High: m + tc * sem,
    min: s[0],
    q1,
    median: med,
    q3,
    iqr: q3 - q1,
    max: s[n - 1],
    skewness: skewness(s),
    kurtosis: excessKurtosis(s),
    shapiroW: sw.W,
    shapiroP: sw.p,
  };
}

/**
 * Shapiro–Wilk normality test (Royston 1995 AS R94 approximation, 3 <= n <= 5000).
 */
export function shapiroWilk(raw: number[]): { W: number; p: number } {
  const n = raw.length;
  if (n < 3) return { W: NaN, p: NaN };
  const x = [...raw].sort((a, b) => a - b);
  const range = x[n - 1] - x[0];
  if (range === 0) return { W: 1, p: 1 };

  const m: number[] = [];
  for (let i = 1; i <= n; i++) {
    m.push(normInv((i - 0.375) / (n + 0.25)));
  }
  const mSumSq = m.reduce((acc, v) => acc + v * v, 0);
  const u = 1 / Math.sqrt(n);

  const poly = (c: number[], v: number) => c.reduce((acc, ci) => acc * v + ci, 0);
  const a = new Array<number>(n).fill(0);

  const c1 = [-2.706056, 4.434685, -2.071190, -0.147981, 0.221157, m[n - 1] / Math.sqrt(mSumSq)];
  const c2 = [-3.582633, 5.682633, -1.752461, -0.293762, 0.042981, m[n - 2] / Math.sqrt(mSumSq)];

  if (n === 3) {
    a[0] = -Math.SQRT1_2;
    a[2] = Math.SQRT1_2;
  } else {
    a[n - 1] = poly(c1, u);
    a[0] = -a[n - 1];
    let phi: number;
    let start = 1;
    if (n >= 6) {
      a[n - 2] = poly(c2, u);
      a[1] = -a[n - 2];
      phi =
        (mSumSq - 2 * m[n - 1] ** 2 - 2 * m[n - 2] ** 2) /
        (1 - 2 * a[n - 1] ** 2 - 2 * a[n - 2] ** 2);
      start = 2;
    } else {
      phi = (mSumSq - 2 * m[n - 1] ** 2) / (1 - 2 * a[n - 1] ** 2);
    }
    const sqrtPhi = Math.sqrt(Math.max(1e-12, phi));
    for (let i = start; i < n - start; i++) {
      a[i] = m[i] / sqrtPhi;
    }
  }

  const xm = mean(x);
  const ss = x.reduce((acc, v) => acc + (v - xm) ** 2, 0);
  const num = x.reduce((acc, v, i) => acc + a[i] * v, 0);
  const W = Math.min(1, Math.max(0, (num * num) / ss));

  let p: number;
  if (n === 3) {
    const sqrth = Math.SQRT1_2;
    const th = 0.75;
    p = Math.max(0, Math.min(1, (6 / Math.PI) * (Math.asin(Math.sqrt(W)) - Math.asin(Math.sqrt(th)))));
    void sqrth;
  } else if (n <= 11) {
    const gamma = 0.459 * n - 2.273;
    const y = -Math.log(Math.max(1e-15, gamma - Math.log(Math.max(1e-15, 1 - W))));
    const mu = poly([-0.0006714, 0.025054, -0.39978, 0.5440], n);
    const sig = Math.exp(poly([-0.0020322, 0.062767, -0.77857, 1.3822], n));
    p = 1 - normCdf((y - mu) / sig);
  } else {
    const ln = Math.log(n);
    const y = Math.log(Math.max(1e-15, 1 - W));
    const mu = poly([0.0038915, -0.083751, -0.31082, -1.5861], ln);
    const sig = Math.exp(poly([0.0030302, -0.082676, -0.4803], ln));
    p = 1 - normCdf((y - mu) / sig);
  }
  return { W, p: Math.min(1, Math.max(0, p)) };
}

/** Average ranks with tie tracking */
export function averageRanks(vals: number[]): { ranks: number[]; tieCounts: number[] } {
  const n = vals.length;
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => vals[a] - vals[b]);
  const r = new Array<number>(n);
  const tieCounts: number[] = [];
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && vals[idx[j + 1]] === vals[idx[i]]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]] = avg;
    if (j > i) tieCounts.push(j - i + 1);
    i = j + 1;
  }
  return { ranks: r, tieCounts };
}

export interface TwoGroupComparison {
  n1: number;
  n2: number;
  desc1: DescriptiveStats;
  desc2: DescriptiveStats;
  meanDiff: number;
  ciLow: number;
  ciHigh: number;
  welchT: number;
  welchDf: number;
  welchP: number;
  studentT: number;
  studentP: number;
  mannWhitneyU1: number;
  mannWhitneyUMin: number;
  mannWhitneyP: number;
  hedgesG: number;
  hedgesGLow: number;
  hedgesGHigh: number;
  bothNormal: boolean;
  recommendedTest: 'Welch t' | 'Mann–Whitney U';
  primaryP: number;
  adjustedP?: number;
}

export function compareTwoGroups(x1: number[], x2: number[], alpha = 0.05): TwoGroupComparison {
  const d1 = describe(x1, alpha);
  const d2 = describe(x2, alpha);
  const n1 = x1.length;
  const n2 = x2.length;
  const v1 = variance(x1);
  const v2 = variance(x2);
  const seW = Math.sqrt(v1 / n1 + v2 / n2);
  const diff = d1.mean - d2.mean;
  const welchT = seW > 0 ? diff / seW : diff === 0 ? 0 : Math.sign(diff) * Infinity;
  const welchDf =
    seW > 0
      ? (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1))
      : n1 + n2 - 2;
  const welchP = seW > 0 ? tPValueTwoSided(welchT, welchDf) : diff === 0 ? 1 : 0;
  const tc = tCriticalTwoSided(alpha, welchDf);

  const sp = Math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2));
  const seS = sp * Math.sqrt(1 / n1 + 1 / n2);
  const studentT = seS > 0 ? diff / seS : diff === 0 ? 0 : Math.sign(diff) * Infinity;
  const studentP = seS > 0 ? tPValueTwoSided(studentT, n1 + n2 - 2) : diff === 0 ? 1 : 0;

  const J = 1 - 3 / (4 * (n1 + n2 - 2) - 1);
  const g = sp > 0 ? (J * diff) / sp : diff === 0 ? 0 : Math.sign(diff) * Infinity;
  const seG = Math.sqrt((n1 + n2) / (n1 * n2) + (g * g) / (2 * (n1 + n2)));
  const zCrit = normInv(1 - alpha / 2);

  const mw = mannWhitneyU(x1, x2, true);
  const bothNormal = d1.shapiroP > 0.05 && d2.shapiroP > 0.05;
  const recommendedTest = bothNormal ? 'Welch t' : 'Mann–Whitney U';

  return {
    n1,
    n2,
    desc1: d1,
    desc2: d2,
    meanDiff: diff,
    ciLow: diff - tc * seW,
    ciHigh: diff + tc * seW,
    welchT,
    welchDf,
    welchP,
    studentT,
    studentP,
    mannWhitneyU1: mw.U1,
    mannWhitneyUMin: mw.Umin,
    mannWhitneyP: mw.p,
    hedgesG: g,
    hedgesGLow: g - zCrit * seG,
    hedgesGHigh: g + zCrit * seG,
    bothNormal,
    recommendedTest,
    primaryP: bothNormal ? welchP : mw.p,
  };
}

export function mannWhitneyU(x: number[], y: number[], continuity = true): { U1: number; Umin: number; z: number; p: number } {
  const n1 = x.length;
  const n2 = y.length;
  if (n1 === 0 || n2 === 0) return { U1: NaN, Umin: NaN, z: NaN, p: NaN };
  const comb = [...x, ...y];
  const { ranks, tieCounts } = averageRanks(comb);
  let R1 = 0;
  for (let i = 0; i < n1; i++) R1 += ranks[i];
  const U1 = R1 - (n1 * (n1 + 1)) / 2;
  const U2 = n1 * n2 - U1;
  const N = n1 + n2;
  const tieTerm = tieCounts.reduce((acc, t) => acc + t ** 3 - t, 0);
  const mu = (n1 * n2) / 2;
  const denom = N * (N - 1);
  const sigma = Math.sqrt(((n1 * n2) / 12) * (N + 1 - (denom > 0 ? tieTerm / denom : 0)));
  if (sigma === 0) return { U1, Umin: Math.min(U1, U2), z: 0, p: 1 };
  const num = Math.max(0, Math.abs(U1 - mu) - (continuity ? 0.5 : 0));
  const z = num / sigma;
  return { U1, Umin: Math.min(U1, U2), z, p: normPValueTwoSided(z) };
}

export function kruskalWallis(groups: number[][]): { H: number; df: number; p: number } {
  const valid = groups.filter((g) => g.length > 0);
  if (valid.length < 2) return { H: NaN, df: 0, p: NaN };
  const comb = valid.flat();
  const N = comb.length;
  const { ranks, tieCounts } = averageRanks(comb);
  let pos = 0;
  let sumR2 = 0;
  for (const g of valid) {
    let Ri = 0;
    for (let i = 0; i < g.length; i++) Ri += ranks[pos + i];
    sumR2 += (Ri * Ri) / g.length;
    pos += g.length;
  }
  const H = (12 / (N * (N + 1))) * sumR2 - 3 * (N + 1);
  const tieCorr = 1 - tieCounts.reduce((acc, t) => acc + t ** 3 - t, 0) / (N ** 3 - N);
  const Hc = tieCorr > 0 ? H / tieCorr : H;
  const df = valid.length - 1;
  return { H: Hc, df, p: chi2Survival(Hc, df) };
}

export function spearmanCorr(
  x: number[],
  y: number[],
  alpha = 0.05
): { rho: number; p: number; ciLow: number; ciHigh: number; n: number } {
  const n = Math.min(x.length, y.length);
  if (n < 4) return { rho: NaN, p: NaN, ciLow: NaN, ciHigh: NaN, n };
  const rx = averageRanks(x.slice(0, n)).ranks;
  const ry = averageRanks(y.slice(0, n)).ranks;
  const r = pearsonR(rx, ry);
  const clamped = Math.max(-0.9999999, Math.min(0.9999999, r));
  const t = clamped * Math.sqrt((n - 2) / Math.max(1e-15, 1 - clamped * clamped));
  const p = tPValueTwoSided(t, n - 2);
  // Bonett–Wright 95% CI
  const z = 0.5 * Math.log((1 + clamped) / (1 - clamped));
  const seBw = Math.sqrt((1 + (clamped * clamped) / 2) / (n - 3));
  const zCrit = normInv(1 - alpha / 2);
  return {
    rho: r,
    p,
    ciLow: Math.tanh(z - zCrit * seBw),
    ciHigh: Math.tanh(z + zCrit * seBw),
    n,
  };
}

export function pearsonR(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return NaN;
  const mx = mean(x.slice(0, n));
  const my = mean(y.slice(0, n));
  let cov = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    cov += dx * dy;
    sx += dx * dx;
    sy += dy * dy;
  }
  const den = Math.sqrt(sx * sy);
  return den > 0 ? cov / den : 0;
}

export function pearsonCorr(x: number[], y: number[]): { r: number; p: number; n: number } {
  const n = Math.min(x.length, y.length);
  if (n < 3) return { r: NaN, p: NaN, n };
  const r = pearsonR(x, y);
  const c = Math.max(-0.9999999, Math.min(0.9999999, r));
  const t = c * Math.sqrt((n - 2) / Math.max(1e-15, 1 - c * c));
  return { r, p: tPValueTwoSided(t, n - 2), n };
}

/** Multiplicity adjustments: Holm–Bonferroni step-down & Benjamini–Hochberg FDR */
export function adjustPValues(pvals: number[], method: 'holm' | 'bh' | 'none'): number[] {
  if (method === 'none') return [...pvals];
  const m = pvals.length;
  if (m === 0) return [];
  const adj = new Array<number>(m).fill(NaN);
  const valid = pvals
    .map((p, i) => ({ p, i }))
    .filter((item) => Number.isFinite(item.p))
    .sort((a, b) => a.p - b.p);
  const mv = valid.length;
  if (method === 'holm') {
    let prev = 0;
    for (let k = 0; k < mv; k++) {
      const val = Math.max(prev, Math.min(1, (mv - k) * valid[k].p));
      adj[valid[k].i] = val;
      prev = val;
    }
  } else {
    let next = 1;
    for (let k = mv - 1; k >= 0; k--) {
      const val = Math.min(next, Math.min(1, (mv / (k + 1)) * valid[k].p));
      adj[valid[k].i] = val;
      next = val;
    }
  }
  return adj;
}

/** Exact two-sided Fisher test for 2x2 table [[a, b], [c, d]] */
export function fisherExact2x2(a: number, b: number, c: number, d: number): number {
  const n = a + b + c + d;
  if (n === 0) return 1;
  const hyper = (k: number) =>
    Math.exp(
      logGamma(a + b + 1) +
        logGamma(c + d + 1) +
        logGamma(a + c + 1) +
        logGamma(b + d + 1) -
        logGamma(n + 1) -
        logGamma(k + 1) -
        logGamma(a + b - k + 1) -
        logGamma(a + c - k + 1) -
        logGamma(d - a + k + 1)
    );
  const pObs = hyper(a);
  const lo = Math.max(0, a - d);
  const hi = Math.min(a + b, a + c);
  let p = 0;
  for (let k = lo; k <= hi; k++) {
    const pk = hyper(k);
    if (pk <= pObs + 1e-12) p += pk;
  }
  return Math.min(1, p);
}

export interface Contingency2x2Result {
  a: number;
  b: number;
  c: number;
  d: number;
  n1: number;
  n2: number;
  pct1: number;
  pct2: number;
  or: number;
  orLow: number;
  orHigh: number;
  haldaneApplied: boolean;
  minExpected: number;
  chi2: number;
  chi2P: number;
  chi2YatesP: number;
  fisherP: number;
  recommendedTest: 'Fisher' | 'χ²';
  primaryP: number;
}

export function test2x2(
  a: number,
  b: number,
  c: number,
  d: number,
  yates = false,
  alpha = 0.05
): Contingency2x2Result {
  const n1 = a + b;
  const n2 = c + d;
  const n = n1 + n2;
  const haldaneApplied = a === 0 || b === 0 || c === 0 || d === 0;
  const aa = haldaneApplied ? a + 0.5 : a;
  const bb = haldaneApplied ? b + 0.5 : b;
  const cc = haldaneApplied ? c + 0.5 : c;
  const dd = haldaneApplied ? d + 0.5 : d;
  const or = (aa * dd) / (bb * cc);
  const se = Math.sqrt(1 / aa + 1 / bb + 1 / cc + 1 / dd);
  const zCrit = normInv(1 - alpha / 2);

  const r1 = a + b;
  const r2 = c + d;
  const c1 = a + c;
  const c2 = b + d;
  const minExpected = n > 0 ? Math.min(r1 * c1, r1 * c2, r2 * c1, r2 * c2) / n : 0;

  const den = r1 * r2 * c1 * c2;
  const rawNum = Math.abs(a * d - b * c);
  const chi2Raw = den > 0 ? (n * rawNum * rawNum) / den : 0;
  const yNum = Math.max(0, rawNum - n / 2);
  const chi2Y = den > 0 ? (n * yNum * yNum) / den : 0;
  const chi2P = chi2Survival(chi2Raw, 1);
  const chi2YatesP = chi2Survival(chi2Y, 1);
  const fisherP = fisherExact2x2(a, b, c, d);
  const recommendedTest = minExpected < 5 ? 'Fisher' : 'χ²';

  return {
    a, b, c, d, n1, n2,
    pct1: n1 > 0 ? (a / n1) * 100 : NaN,
    pct2: n2 > 0 ? (c / n2) * 100 : NaN,
    or,
    orLow: Math.exp(Math.log(or) - zCrit * se),
    orHigh: Math.exp(Math.log(or) + zCrit * se),
    haldaneApplied,
    minExpected,
    chi2: yates ? chi2Y : chi2Raw,
    chi2P,
    chi2YatesP,
    fisherP,
    recommendedTest,
    primaryP: recommendedTest === 'Fisher' ? fisherP : yates ? chi2YatesP : chi2P,
  };
}

export function chi2RxC(matrix: number[][]): { chi2: number; df: number; p: number; minExpected: number } {
  const r = matrix.length;
  const c = matrix[0]?.length ?? 0;
  const rowSums = matrix.map((row) => row.reduce((a, b) => a + b, 0));
  const colSums = Array.from({ length: c }, (_, j) => matrix.reduce((a, row) => a + row[j], 0));
  const N = rowSums.reduce((a, b) => a + b, 0);
  if (N === 0) return { chi2: 0, df: (r - 1) * (c - 1), p: 1, minExpected: 0 };
  let x2 = 0;
  let minE = Infinity;
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) {
      const e = (rowSums[i] * colSums[j]) / N;
      if (e < minE) minE = e;
      if (e > 0) x2 += (matrix[i][j] - e) ** 2 / e;
    }
  }
  const df = (r - 1) * (c - 1);
  return { chi2: x2, df, p: chi2Survival(x2, df), minExpected: minE };
}

export interface TukeyPair {
  i: number;
  j: number;
  labelA: string;
  labelB: string;
  diff: number; // meanA - meanB
  ciLow: number;
  ciHigh: number;
  se: number;
  q: number;
  sig05: boolean;
  sig01: boolean;
}

export interface AnovaSummaryGroup {
  label: string;
  n: number;
  mean: number;
  sd: number;
  sem: number;
  rsd: number;
  ci95Low: number;
  ci95High: number;
  cld: string;
}

export interface OneWayAnovaResult {
  k: number;
  N: number;
  dfBetween: number;
  dfWithin: number;
  ssBetween: number;
  ssWithin: number;
  msBetween: number;
  msWithin: number;
  F: number;
  p: number;
  eta2: number;
  omega2: number;
  qCrit05: number;
  qCrit01: number;
  groups: AnovaSummaryGroup[];
  pairs: TukeyPair[];
}

/** One-way ANOVA + Tukey–Kramer HSD + Compact Letter Display from summary (mean, sd, n) */
export function oneWayAnovaFromSummary(
  labels: string[],
  means: number[],
  sds: number[],
  ns: number[]
): OneWayAnovaResult {
  const k = labels.length;
  const N = ns.reduce((a, b) => a + b, 0);
  const grandMean = means.reduce((acc, m, i) => acc + m * ns[i], 0) / N;
  const ssBetween = means.reduce((acc, m, i) => acc + ns[i] * (m - grandMean) ** 2, 0);
  const ssWithin = sds.reduce((acc, s, i) => acc + (ns[i] - 1) * s * s, 0);
  const dfBetween = k - 1;
  const dfWithin = N - k;
  const msBetween = ssBetween / dfBetween;
  const msWithin = ssWithin / dfWithin;
  const F = msWithin > 0 ? msBetween / msWithin : 0;
  const p = fSurvival(F, dfBetween, dfWithin);
  const ssTotal = ssBetween + ssWithin;
  const eta2 = ssTotal > 0 ? ssBetween / ssTotal : 0;
  const omega2 = ssTotal + msWithin > 0 ? Math.max(0, (ssBetween - dfBetween * msWithin) / (ssTotal + msWithin)) : 0;

  const qCrit05 = studentisedRangeCrit(k, dfWithin, 0.05);
  const qCrit01 = studentisedRangeCrit(k, dfWithin, 0.01);

  const pairs: TukeyPair[] = [];
  const sigMatrix: boolean[][] = Array.from({ length: k }, () => new Array(k).fill(false));
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const diff = means[i] - means[j];
      // Tukey–Kramer SE (reduces to sqrt(MSw/n) for balanced designs)
      const se = Math.sqrt(0.5 * msWithin * (1 / ns[i] + 1 / ns[j]));
      const q = se > 0 ? Math.abs(diff) / se : 0;
      const half = qCrit05 * se;
      const sig05 = q >= qCrit05;
      const sig01 = q >= qCrit01;
      if (sig05) {
        sigMatrix[i][j] = true;
        sigMatrix[j][i] = true;
      }
      pairs.push({
        i, j,
        labelA: labels[i],
        labelB: labels[j],
        diff,
        ciLow: diff - half,
        ciHigh: diff + half,
        se,
        q,
        sig05,
        sig01,
      });
    }
  }

  // Compute Compact Letter Display (Piepho-style greedy cliques sorted by descending mean)
  const clds = computeCld(means, sigMatrix);
  const groups: AnovaSummaryGroup[] = labels.map((label, i) => {
    const sem = sds[i] / Math.sqrt(ns[i]);
    const tc = ns[i] > 1 ? tCriticalTwoSided(0.05, ns[i] - 1) : 0;
    return {
      label,
      n: ns[i],
      mean: means[i],
      sd: sds[i],
      sem,
      rsd: means[i] !== 0 ? (sds[i] / Math.abs(means[i])) * 100 : NaN,
      ci95Low: means[i] - tc * sem,
      ci95High: means[i] + tc * sem,
      cld: clds[i],
    };
  });

  return {
    k, N, dfBetween, dfWithin, ssBetween, ssWithin, msBetween, msWithin,
    F, p, eta2, omega2, qCrit05, qCrit01, groups, pairs,
  };
}

export function oneWayAnovaRaw(groups: { label: string; values: number[] }[]): OneWayAnovaResult {
  const valid = groups.filter((g) => g.values.length >= 2);
  return oneWayAnovaFromSummary(
    valid.map((g) => g.label),
    valid.map((g) => mean(g.values)),
    valid.map((g) => sd(g.values)),
    valid.map((g) => g.values.length)
  );
}

function computeCld(means: number[], sigMatrix: boolean[][]): string[] {
  const k = means.length;
  const order = Array.from({ length: k }, (_, i) => i).sort((a, b) => means[b] - means[a]);
  const cliques: number[][] = [];
  for (let a = 0; a < k; a++) {
    const start = order[a];
    const clique = [start];
    for (let b = 0; b < k; b++) {
      if (a === b) continue;
      const cand = order[b];
      if (clique.every((m) => !sigMatrix[m][cand])) {
        clique.push(cand);
      }
    }
    clique.sort((x, y) => x - y);
    const isSubset = cliques.some((c) => clique.every((x) => c.includes(x)));
    if (!isSubset) {
      // Remove any previously saved clique that is a strict subset of this one
      for (let c = cliques.length - 1; c >= 0; c--) {
        if (cliques[c].every((x) => clique.includes(x))) cliques.splice(c, 1);
      }
      cliques.push(clique);
    }
  }
  cliques.sort((c1, c2) => {
    const m1 = Math.max(...c1.map((i) => means[i]));
    const m2 = Math.max(...c2.map((i) => means[i]));
    return m2 - m1;
  });
  const letters = 'abcdefghijkl';
  const out = new Array<string>(k).fill('');
  cliques.forEach((cl, idx) => {
    const ch = letters[idx] ?? String(idx + 1);
    for (const m of cl) out[m] += ch;
  });
  return out;
}
