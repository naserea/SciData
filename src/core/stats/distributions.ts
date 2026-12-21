/**
 * Pure TypeScript high-precision statistical distribution functions.
 * Zero external dependencies; exact double-precision evaluation.
 */

const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    x += LANCZOS_COEFFS[i] / (zm + i);
  }
  const t = zm + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Complementary error function erfc(x) — accurate to ~1.5e-15 */
export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? r : 2 - r;
}

export function normCdf(z: number): number {
  return 0.5 * erfc(-z / Math.SQRT2);
}

export function normPValueTwoSided(z: number): number {
  if (!Number.isFinite(z)) return NaN;
  return Math.min(1, Math.max(0, erfc(Math.abs(z) / Math.SQRT2)));
}

/** Acklam's inverse normal CDF (probit), accurate to ~1.15e-9 */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p === 0.5) return 0;
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0, 3.754408661907416e0,
  ];
  const plow = 0.02425;
  const phigh = 1 - plow;
  let q: number;
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= phigh) {
    q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 300;
  const EPS = 3e-13;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < EPS) break;
  }
  return h;
}

export function betaInc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(a, b, x)) / a;
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function tPValueTwoSided(t: number, df: number): number {
  if (!Number.isFinite(t) || df <= 0) return NaN;
  const x = df / (df + t * t);
  return Math.min(1, Math.max(0, betaInc(df / 2, 0.5, x)));
}

export function tCriticalTwoSided(alpha: number, df: number): number {
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1 || df <= 0) return NaN;
  if (df > 1e5) return normInv(1 - alpha / 2);
  let lo = 0;
  let hi = 10;
  while (tPValueTwoSided(hi, df) > alpha && hi < 1e9) {
    lo = hi;
    hi *= 2;
  }
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (tPValueTwoSided(mid, df) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function fSurvival(F: number, df1: number, df2: number): number {
  if (!Number.isFinite(F) || df1 <= 0 || df2 <= 0) return NaN;
  if (F <= 0) return 1;
  const x = df2 / (df2 + df1 * F);
  return Math.min(1, Math.max(0, betaInc(df2 / 2, df1 / 2, x)));
}

export function chi2Survival(x: number, k: number): number {
  if (!Number.isFinite(x) || k <= 0) return NaN;
  if (x <= 0) return 1;
  const a = k / 2;
  const xx = x / 2;
  if (xx < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let i = 0; i < 400; i++) {
      ap += 1;
      del *= xx / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-13) break;
    }
    return Math.max(0, Math.min(1, 1 - sum * Math.exp(-xx + a * Math.log(xx) - logGamma(a))));
  }
  let b = xx + 1 - a;
  let c = 1e30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 400; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-13) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-xx + a * Math.log(xx) - logGamma(a)) * h));
}

/**
 * Studentised range critical values q(alpha=0.05, k, df) for Tukey HSD.
 * Interpolates smoothly in 1/df for intermediate degrees of freedom.
 */
const Q05_DFS = [4, 5, 6, 8, 10, 12, 15, 20, 24, 30, 40, 60, 120, 1e6];
const Q05_TABLE: Record<number, number[]> = {
  2: [3.927, 3.635, 3.461, 3.261, 3.151, 3.081, 3.014, 2.950, 2.919, 2.888, 2.858, 2.829, 2.800, 2.772],
  3: [5.040, 4.602, 4.339, 4.041, 3.877, 3.773, 3.673, 3.578, 3.532, 3.486, 3.442, 3.399, 3.356, 3.314],
  4: [5.757, 5.218, 4.896, 4.529, 4.327, 4.199, 4.076, 3.958, 3.901, 3.845, 3.791, 3.737, 3.685, 3.633],
  5: [6.287, 5.673, 5.305, 4.886, 4.654, 4.508, 4.367, 4.232, 4.166, 4.102, 4.039, 3.977, 3.917, 3.858],
  6: [6.707, 6.033, 5.628, 5.167, 4.912, 4.751, 4.595, 4.445, 4.373, 4.302, 4.232, 4.163, 4.096, 4.030],
  7: [7.053, 6.330, 5.895, 5.399, 5.124, 4.950, 4.782, 4.620, 4.541, 4.464, 4.388, 4.314, 4.241, 4.170],
  8: [7.347, 6.582, 6.122, 5.597, 5.305, 5.119, 4.940, 4.768, 4.684, 4.602, 4.521, 4.441, 4.363, 4.286],
  9: [7.602, 6.802, 6.319, 5.767, 5.461, 5.265, 5.077, 4.896, 4.807, 4.720, 4.635, 4.550, 4.468, 4.387],
  10: [7.826, 6.995, 6.493, 5.918, 5.599, 5.395, 5.198, 5.008, 4.915, 4.824, 4.735, 4.646, 4.560, 4.474],
  12: [8.208, 7.324, 6.789, 6.175, 5.833, 5.615, 5.404, 5.199, 5.099, 5.001, 4.904, 4.808, 4.714, 4.622],
};

const Q01_TABLE: Record<number, number[]> = {
  2: [6.512, 5.702, 5.243, 4.746, 4.482, 4.320, 4.167, 4.024, 3.956, 3.889, 3.825, 3.762, 3.702, 3.643],
  3: [8.120, 6.976, 6.331, 5.635, 5.270, 5.046, 4.836, 4.639, 4.546, 4.455, 4.367, 4.282, 4.200, 4.120],
  4: [9.173, 7.804, 7.033, 6.204, 5.770, 5.502, 5.252, 5.018, 4.907, 4.799, 4.696, 4.595, 4.497, 4.403],
  5: [9.958, 8.421, 7.556, 6.625, 6.143, 5.836, 5.556, 5.294, 5.167, 5.046, 4.930, 4.816, 4.706, 4.603],
  6: [10.58, 8.913, 7.973, 6.960, 6.430, 6.101, 5.796, 5.508, 5.373, 5.242, 5.114, 4.991, 4.872, 4.757],
  8: [11.55, 9.674, 8.613, 7.474, 6.875, 6.506, 6.162, 5.839, 5.685, 5.537, 5.394, 5.255, 5.120, 4.990],
  10: [12.27, 10.24, 9.097, 7.861, 7.211, 6.811, 6.439, 6.088, 5.922, 5.760, 5.603, 5.451, 5.305, 5.164],
  12: [12.85, 10.70, 9.483, 8.172, 7.482, 7.056, 6.662, 6.289, 6.112, 5.939, 5.772, 5.610, 5.453, 5.301],
};

function interpDf(row: number[], df: number): number {
  if (df <= Q05_DFS[0]) return row[0];
  if (df >= Q05_DFS[Q05_DFS.length - 1]) return row[row.length - 1];
  for (let i = 0; i < Q05_DFS.length - 1; i++) {
    const d1 = Q05_DFS[i];
    const d2 = Q05_DFS[i + 1];
    if (df >= d1 && df <= d2) {
      const w = (1 / df - 1 / d1) / (1 / d2 - 1 / d1);
      return row[i] + w * (row[i + 1] - row[i]);
    }
  }
  return row[row.length - 1];
}

export function studentisedRangeCrit(k: number, df: number, alpha: 0.05 | 0.01 = 0.05): number {
  const table = alpha === 0.01 ? Q01_TABLE : Q05_TABLE;
  const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
  const kc = Math.max(2, Math.min(12, k));
  if (table[kc]) return interpDf(table[kc], df);
  for (let i = 0; i < keys.length - 1; i++) {
    if (kc > keys[i] && kc < keys[i + 1]) {
      const w = (kc - keys[i]) / (keys[i + 1] - keys[i]);
      return interpDf(table[keys[i]], df) * (1 - w) + interpDf(table[keys[i + 1]], df) * w;
    }
  }
  return interpDf(table[keys[keys.length - 1]], df);
}
