import type { DataStructureKind, DataTableAsset } from '../types';
import { chi2Survival, normInv } from './distributions';
import { fitOlsHc3 } from './regression';

// ---------------------------------------------------------------------------
// 1. Kaplan–Meier Survival Estimator + Greenwood 95% CI + Mantel–Cox Log-Rank
// ---------------------------------------------------------------------------

export interface KmPoint {
  time: number;
  survival: number;
  ciLow: number;
  ciHigh: number;
  atRisk: number;
  events: number;
  censored: number;
}

export interface KmGroupCurve {
  label: string;
  n: number;
  totalEvents: number;
  totalCensored: number;
  medianSurvival: number | null;
  points: KmPoint[];
  censorTicks: { time: number; survival: number }[];
}

export interface KmSurvivalResult {
  groups: KmGroupCurve[];
  maxTime: number;
  logRankChi2: number | null;
  logRankDf: number;
  logRankP: number | null;
  atRiskAt: (groupLabel: string, t: number) => number;
}

export function computeKaplanMeier(
  records: { time: number; event: number; group: string }[],
  alpha = 0.05
): KmSurvivalResult {
  const clean = records.filter(
    (r) => Number.isFinite(r.time) && r.time >= 0 && (r.event === 0 || r.event === 1)
  );
  const groupNames = Array.from(new Set(clean.map((r) => r.group))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  const zCrit = normInv(1 - alpha / 2);
  const maxTime = clean.length > 0 ? Math.max(...clean.map((r) => r.time)) : 1;

  const byGroup = new Map<string, { time: number; event: number }[]>();
  for (const g of groupNames) byGroup.set(g, []);
  for (const r of clean) byGroup.get(r.group)!.push({ time: r.time, event: r.event });

  const groups: KmGroupCurve[] = groupNames.map((label) => {
    const arr = byGroup.get(label)!;
    const n = arr.length;
    const totalEvents = arr.filter((r) => r.event === 1).length;
    const totalCensored = n - totalEvents;

    const times = Array.from(new Set(arr.map((r) => r.time))).sort((a, b) => a - b);
    const points: KmPoint[] = [
      { time: 0, survival: 1, ciLow: 1, ciHigh: 1, atRisk: n, events: 0, censored: 0 },
    ];
    const censorTicks: { time: number; survival: number }[] = [];

    let surv = 1;
    let greenwoodSum = 0;
    let atRisk = n;
    let medianSurvival: number | null = null;

    for (const t of times) {
      const atT = arr.filter((r) => r.time === t);
      const d = atT.filter((r) => r.event === 1).length;
      const c = atT.length - d;

      if (d > 0 && atRisk > 0) {
        surv *= (atRisk - d) / atRisk;
        if (atRisk - d > 0) {
          greenwoodSum += d / (atRisk * (atRisk - d));
        }
        const se = surv * Math.sqrt(greenwoodSum);
        const ciLow = Math.max(0, surv - zCrit * se);
        const ciHigh = Math.min(1, surv + zCrit * se);
        points.push({ time: t, survival: surv, ciLow, ciHigh, atRisk, events: d, censored: c });
        if (medianSurvival === null && surv <= 0.5) {
          medianSurvival = t;
        }
      }
      if (c > 0) {
        censorTicks.push({ time: t, survival: surv });
        if (d === 0) {
          const prev = points[points.length - 1];
          points.push({
            time: t,
            survival: surv,
            ciLow: prev.ciLow,
            ciHigh: prev.ciHigh,
            atRisk,
            events: 0,
            censored: c,
          });
        }
      }
      atRisk -= atT.length;
    }

    return { label, n, totalEvents, totalCensored, medianSurvival, points, censorTicks };
  });

  // Mantel–Cox log-rank test (exact 2-group variance; conservative sum-(O-E)^2/E for k>=3)
  let logRankChi2: number | null = null;
  let logRankP: number | null = null;
  const k = groupNames.length;
  if (k >= 2) {
    const eventTimes = Array.from(
      new Set(clean.filter((r) => r.event === 1).map((r) => r.time))
    ).sort((a, b) => a - b);

    const obs = new Array(k).fill(0);
    const exp = new Array(k).fill(0);
    let var0 = 0;

    for (const t of eventTimes) {
      const nAtRisk = groupNames.map((g) => byGroup.get(g)!.filter((r) => r.time >= t).length);
      const dAtT = groupNames.map(
        (g) => byGroup.get(g)!.filter((r) => r.time === t && r.event === 1).length
      );
      const N = nAtRisk.reduce((a, b) => a + b, 0);
      const D = dAtT.reduce((a, b) => a + b, 0);
      if (N <= 0 || D <= 0) continue;

      for (let i = 0; i < k; i++) {
        obs[i] += dAtT[i];
        exp[i] += (nAtRisk[i] * D) / N;
      }
      if (k === 2 && N > 1) {
        var0 += (nAtRisk[0] * nAtRisk[1] * D * (N - D)) / (N * N * (N - 1));
      }
    }

    if (k === 2 && var0 > 0) {
      logRankChi2 = ((obs[0] - exp[0]) ** 2) / var0;
      logRankP = chi2Survival(logRankChi2, 1);
    } else if (k >= 3) {
      const validE = exp.every((e) => e > 0);
      if (validE) {
        const chi2Val = obs.reduce((acc, o, i) => acc + ((o - exp[i]) ** 2) / exp[i], 0);
        logRankChi2 = chi2Val;
        logRankP = chi2Survival(chi2Val, k - 1);
      }
    }
  }

  const atRiskAt = (groupLabel: string, t: number): number => {
    const arr = byGroup.get(groupLabel);
    if (!arr) return 0;
    return arr.filter((r) => r.time >= t - 1e-12).length;
  };

  return {
    groups,
    maxTime,
    logRankChi2,
    logRankDf: Math.max(0, k - 1),
    logRankP,
    atRiskAt,
  };
}

// ---------------------------------------------------------------------------
// 2. Precision–Recall Curve & Average Precision (Classification / Diagnostics)
// ---------------------------------------------------------------------------

export interface PrResult {
  points: { recall: number; precision: number; thr: number; f1: number }[];
  ap: number;
  prevalence: number;
  bestF1: number;
  bestThr: number;
}

export function computePrecisionRecall(y: number[], scores: number[]): PrResult {
  const pairs = y
    .map((yi, i) => ({ y: yi, s: scores[i] }))
    .filter((p) => (p.y === 0 || p.y === 1) && Number.isFinite(p.s))
    .sort((a, b) => b.s - a.s);

  const n = pairs.length;
  const P = pairs.filter((p) => p.y === 1).length;
  if (n === 0 || P === 0) {
    return { points: [{ recall: 0, precision: 1, thr: Infinity, f1: 0 }], ap: 0, prevalence: 0, bestF1: 0, bestThr: 0 };
  }
  const prevalence = P / n;
  const points: PrResult['points'] = [{ recall: 0, precision: 1, thr: Infinity, f1: 0 }];
  let tp = 0;
  let fp = 0;
  let ap = 0;
  let prevRecall = 0;
  let bestF1 = 0;
  let bestThr = pairs[0].s;

  for (let i = 0; i < n; i++) {
    if (pairs[i].y === 1) tp++;
    else fp++;
    if (i < n - 1 && pairs[i + 1].s === pairs[i].s) continue;
    const recall = tp / P;
    const precision = tp / (tp + fp);
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    ap += (recall - prevRecall) * precision;
    prevRecall = recall;
    points.push({ recall, precision, thr: pairs[i].s, f1 });
    if (f1 > bestF1) {
      bestF1 = f1;
      bestThr = pairs[i].s;
    }
  }
  return { points, ap, prevalence, bestF1, bestThr };
}

// ---------------------------------------------------------------------------
// 3. Quadratic 2D Response Surface Methodology (RSM) & Contour Evaluation
// ---------------------------------------------------------------------------

export interface RsmResult {
  coeffs: [number, number, number, number, number, number]; // b0, bx, by, bxx, byy, bxy (centred/scaled)
  xMean: number;
  xScale: number;
  yMean: number;
  yScale: number;
  r2: number;
  adjR2: number;
  rmse: number;
  n: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  zMin: number;
  zMax: number;
  predict: (x: number, y: number) => number;
  gridMax: { x: number; y: number; z: number };
  gridMin: { x: number; y: number; z: number };
}

export function fitQuadraticRsm(xs: number[], ys: number[], zs: number[]): RsmResult | null {
  const n = Math.min(xs.length, ys.length, zs.length);
  if (n < 6) return null;
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const xSpan = xMax - xMin;
  const ySpan = yMax - yMin;
  if (xSpan === 0 || ySpan === 0) return null;

  const xMean = (xMin + xMax) / 2;
  const xScale = xSpan / 2;
  const yMean = (yMin + yMax) / 2;
  const yScale = ySpan / 2;

  // Check if enough unique levels for quadratic terms; fall back to bilinear if rank-deficient
  const X: number[][] = [];
  for (let i = 0; i < n; i++) {
    const u = (xs[i] - xMean) / xScale;
    const v = (ys[i] - yMean) / yScale;
    X.push([1, u, v, u * u, v * v, u * v]);
  }

  let coeffs: [number, number, number, number, number, number];
  let r2 = 0;
  let adjR2 = 0;
  let rmse = 0;

  try {
    const fit = fitOlsHc3(X, zs.slice(0, n));
    if (fit.beta.some((b) => !Number.isFinite(b))) throw new Error('Singular');
    coeffs = [fit.beta[0], fit.beta[1], fit.beta[2], fit.beta[3], fit.beta[4], fit.beta[5]];
    r2 = fit.r2;
    adjR2 = n > 6 ? 1 - ((1 - r2) * (n - 1)) / (n - 6) : r2;
    rmse = fit.rmse;
  } catch {
    // Graceful bilinear/planar fit when design lacks curvature points (e.g. 2x2)
    try {
      const Xlin = xs.slice(0, n).map((x, i) => [1, (x - xMean) / xScale, (ys[i] - yMean) / yScale]);
      const fit = fitOlsHc3(Xlin, zs.slice(0, n));
      if (fit.beta.some((b) => !Number.isFinite(b))) return null;
      coeffs = [fit.beta[0], fit.beta[1], fit.beta[2], 0, 0, 0];
      r2 = fit.r2;
      adjR2 = n > 3 ? 1 - ((1 - r2) * (n - 1)) / (n - 3) : r2;
      rmse = fit.rmse;
    } catch {
      return null;
    }
  }

  const predict = (x: number, y: number) => {
    const u = (x - xMean) / xScale;
    const v = (y - yMean) / yScale;
    return (
      coeffs[0] +
      coeffs[1] * u +
      coeffs[2] * v +
      coeffs[3] * u * u +
      coeffs[4] * v * v +
      coeffs[5] * u * v
    );
  };

  let gridMax = { x: xMean, y: yMean, z: -Infinity };
  let gridMin = { x: xMean, y: yMean, z: Infinity };
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const x = xMin + (i / steps) * xSpan;
    for (let j = 0; j <= steps; j++) {
      const y = yMin + (j / steps) * ySpan;
      const z = predict(x, y);
      if (z > gridMax.z) gridMax = { x, y, z };
      if (z < gridMin.z) gridMin = { x, y, z };
    }
  }

  return {
    coeffs,
    xMean,
    xScale,
    yMean,
    yScale,
    r2,
    adjR2,
    rmse,
    n,
    xMin,
    xMax,
    yMin,
    yMax,
    zMin: Math.min(gridMin.z, ...zs),
    zMax: Math.max(gridMax.z, ...zs),
    predict,
    gridMax,
    gridMin,
  };
}

// ---------------------------------------------------------------------------
// 4. Deterministic K-Means++ Clustering + Silhouette Score + 2D Convex Hull
// ---------------------------------------------------------------------------

export interface KMeansResult {
  k: number;
  assignments: number[];
  centroids: number[][];
  silhouette: number;
  inertia: number;
}

export function computeKMeans(points: number[][], kInput = 3, maxIter = 40): KMeansResult {
  const n = points.length;
  const d = points[0]?.length ?? 0;
  const k = Math.max(1, Math.min(kInput, n));
  if (n === 0 || d === 0) {
    return { k: 0, assignments: [], centroids: [], silhouette: 0, inertia: 0 };
  }

  // Standardise features to zero mean, unit SD
  const means = Array.from({ length: d }, (_, j) => points.reduce((a, p) => a + p[j], 0) / n);
  const sds = Array.from({ length: d }, (_, j) => {
    const v = points.reduce((a, p) => a + (p[j] - means[j]) ** 2, 0) / Math.max(1, n - 1);
    return Math.sqrt(v) || 1;
  });
  const Z = points.map((p) => p.map((val, j) => (val - means[j]) / sds[j]));

  const distSq = (a: number[], b: number[]) =>
    a.reduce((acc, v, j) => acc + (v - b[j]) ** 2, 0);

  // Deterministic farthest-point k-means++ initialization (no Math.random flakiness!)
  const centroids: number[][] = [];
  // Pick point farthest from global origin as first centroid
  let firstIdx = 0;
  let bestD = -1;
  for (let i = 0; i < n; i++) {
    const ds = Z[i].reduce((a, v) => a + v * v, 0);
    if (ds > bestD) {
      bestD = ds;
      firstIdx = i;
    }
  }
  centroids.push([...Z[firstIdx]]);

  while (centroids.length < k) {
    let pick = 0;
    let maxMinDist = -1;
    for (let i = 0; i < n; i++) {
      const md = Math.min(...centroids.map((c) => distSq(Z[i], c)));
      if (md > maxMinDist) {
        maxMinDist = md;
        pick = i;
      }
    }
    centroids.push([...Z[pick]]);
  }

  const assignments = new Array<number>(n).fill(0);
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < k; c++) {
        const ds = distSq(Z[i], centroids[c]);
        if (ds < bestDist) {
          bestDist = ds;
          bestC = c;
        }
      }
      if (assignments[i] !== bestC) {
        assignments[i] = bestC;
        changed = true;
      }
    }
    if (!changed && iter > 0) break;

    for (let c = 0; c < k; c++) {
      const members = Z.filter((_, i) => assignments[i] === c);
      if (members.length === 0) continue;
      for (let j = 0; j < d; j++) {
        centroids[c][j] = members.reduce((a, m) => a + m[j], 0) / members.length;
      }
    }
  }

  let inertia = 0;
  for (let i = 0; i < n; i++) inertia += distSq(Z[i], centroids[assignments[i]]);

  // Mean silhouette score (when k >= 2 and n > k)
  let silhouette = 0;
  if (k >= 2 && n > k) {
    let sumS = 0;
    for (let i = 0; i < n; i++) {
      const ci = assignments[i];
      let sameSum = 0;
      let sameCnt = 0;
      const otherSums = new Array(k).fill(0);
      const otherCnts = new Array(k).fill(0);
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dd = Math.sqrt(distSq(Z[i], Z[j]));
        const cj = assignments[j];
        if (cj === ci) {
          sameSum += dd;
          sameCnt++;
        } else {
          otherSums[cj] += dd;
          otherCnts[cj]++;
        }
      }
      const a = sameCnt > 0 ? sameSum / sameCnt : 0;
      let b = Infinity;
      for (let c = 0; c < k; c++) {
        if (c !== ci && otherCnts[c] > 0) {
          b = Math.min(b, otherSums[c] / otherCnts[c]);
        }
      }
      if (sameCnt > 0 && Number.isFinite(b) && Math.max(a, b) > 0) {
        sumS += (b - a) / Math.max(a, b);
      }
    }
    silhouette = sumS / n;
  }

  // Return centroids in original scale
  const origCentroids = centroids.map((c) => c.map((v, j) => v * sds[j] + means[j]));
  return { k, assignments, centroids: origCentroids, silhouette, inertia };
}

/** Monotone chain 2D convex hull for clean cluster outlines */
export function convexHull2D(pts: [number, number][]): [number, number][] {
  if (pts.length <= 2) return pts;
  const sorted = [...pts].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return [...lower, ...upper];
}

// ---------------------------------------------------------------------------
// 5. Spectral / Chromatographic Peak Detection
// ---------------------------------------------------------------------------

export interface SpectralPeak {
  index: number;
  x: number;
  y: number;
  prominence: number;
}

export function detectSpectralPeaks(
  xs: number[],
  ys: number[],
  maxPeaks = 8,
  minProminenceFrac = 0.08
): SpectralPeak[] {
  const n = Math.min(xs.length, ys.length);
  if (n < 5) return [];
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  const span = yMax - yMin;
  if (span <= 0) return [];
  const minProm = span * minProminenceFrac;

  const candidates: SpectralPeak[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (ys[i] > ys[i - 1] && ys[i] >= ys[i + 1]) {
      // Find lowest valley to left and right before hitting a higher peak
      let leftMin = ys[i];
      for (let l = i - 1; l >= 0; l--) {
        leftMin = Math.min(leftMin, ys[l]);
        if (ys[l] > ys[i]) break;
      }
      let rightMin = ys[i];
      for (let r = i + 1; r < n; r++) {
        rightMin = Math.min(rightMin, ys[r]);
        if (ys[r] > ys[i]) break;
      }
      const prominence = ys[i] - Math.max(leftMin, rightMin);
      if (prominence >= minProm) {
        candidates.push({ index: i, x: xs[i], y: ys[i], prominence });
      }
    }
  }
  return candidates
    .sort((a, b) => b.prominence - a.prominence)
    .slice(0, maxPeaks)
    .sort((a, b) => a.x - b.x);
}

// ---------------------------------------------------------------------------
// 6. Universal Dataset Structure & Privacy Auto-Detector
// ---------------------------------------------------------------------------

export interface DetectedDatasetSignals {
  structures: DataStructureKind[];
  survivalCols?: { timeCol: string; eventCol: string; groupCol?: string };
  spectralCols?: { xCol: string; yCol: string; reversedX: boolean };
  timeSeriesCols?: { timeCol: string; yCol: string; groupCol?: string; idCol?: string };
  rsmCols?: { xCol: string; yCol: string; zCol: string };
  forestSummaryCols?: { labelCol: string; estCol: string; lowCol: string; highCol: string };
  potentialPiiColumns: string[];
}

export function detectDatasetSignals(table: DataTableAsset): DetectedDatasetSignals {
  const structures = new Set<DataStructureKind>();
  const cols = table.columns;
  const profs = table.profiles;
  const contProfs = profs.filter((p) => p.kind === 'continuous');
  const numFactorProfs = profs.filter(
    (p) =>
      (p.kind === 'continuous' || p.kind === 'ordinal') &&
      p.min !== undefined &&
      p.max !== undefined &&
      p.uniqueCount >= 3
  );
  const binProfs = profs.filter((p) => p.kind === 'binary');
  const catProfs = profs.filter((p) => p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal');

  const tok = (name: string, re: RegExp) => re.test(name.replace(/[_.-]+/g, ' ').trim());

  if (table.summarySpec) {
    structures.add('summary_preaggregated');
  }

  // Potential PII / direct patient identifiers (privacy safeguard)
  const potentialPiiColumns = cols.filter((c) =>
    /^(name|full name|patient name|email|e mail|phone|mobile|ssn|national id|mrn|address|dob|birth date|passport)$/i.test(
      c.replace(/[_.-]+/g, ' ').trim()
    )
  );

  // Survival / time-to-event detection (clinical OR engineering reliability)
  const timeSurv = contProfs.find((p) =>
    tok(p.name, /\b(surv\w*|os time|pfs|follow ?up|time to|months?|days?|weeks?|cycles? to fail|ttf|duration|time)\b/i)
  );
  const eventSurv = binProfs.find((p) =>
    tok(p.name, /\b(event|status|death|dead|died|cens\w*|fail\w*|relapse|recur\w*|outcome)\b/i)
  );
  let survivalCols: DetectedDatasetSignals['survivalCols'];
  if (timeSurv && eventSurv && timeSurv.name !== eventSurv.name && (timeSurv.min ?? -1) >= 0) {
    structures.add('survival_time_to_event');
    const grp = catProfs.find((p) => p.name !== eventSurv.name && p.uniqueCount >= 2 && p.uniqueCount <= 6);
    survivalCols = { timeCol: timeSurv.name, eventCol: eventSurv.name, groupCol: grp?.name };
  }

  // Spectral / chromatographic detection (wavelength, wavenumber, 2theta, retention time, m/z, frequency)
  const specX = contProfs.find((p) =>
    tok(p.name, /\b(wavelength|wavenumber|cm1|raman|shift|ppm|2theta|two theta|ret time|retention|mz|m z|freq\w*|hz|energy ev)\b/i)
  );
  const specY = contProfs.find(
    (p) =>
      p.name !== specX?.name &&
      tok(p.name, /\b(absorb\w*|transmitt\w*|intens\w*|fluoresc\w*|signal|counts|au|mau|reflect\w*|amplitude|psd|gain|db|response)\b/i)
  );
  let spectralCols: DetectedDatasetSignals['spectralCols'];
  if (specX && specY && table.rows.length >= 12) {
    structures.add('spectral_chromatographic');
    spectralCols = {
      xCol: specX.name,
      yCol: specY.name,
      reversedX: tok(specX.name, /\b(wavenumber|cm1|ppm|chemical shift)\b/i),
    };
  }

  // Time-series / longitudinal repeated-measures (strict whole-token match so e.g. "tc" never matches "t")
  const tsX = numFactorProfs.find((p) =>
    tok(p.name, /^(time|t|day|days|week|weeks|month|months|year|years|hour|hours|min|minute|minutes|sec|second|seconds|cycle|cycles|step|epoch|visit)(?:\b|$)/i)
  );
  const idCol = cols.find((c) => tok(c, /^(subject|patient|participant|unit|id|sample id|specimen)( id)?$/i));
  let timeSeriesCols: DetectedDatasetSignals['timeSeriesCols'];
  if (tsX && contProfs.length >= 1 && !survivalCols && !spectralCols) {
    const yC = contProfs.find((p) => p.name !== tsX.name);
    if (yC) {
      structures.add('time_series');
      if (idCol) {
        const idProf = profs.find((p) => p.name === idCol);
        if (idProf && idProf.uniqueCount < idProf.nonMissing) {
          structures.add('longitudinal_repeated');
        }
      }
      const grp = catProfs.find((p) => p.name !== idCol && p.name !== tsX.name && p.uniqueCount >= 2 && p.uniqueCount <= 6);
      timeSeriesCols = { timeCol: tsX.name, yCol: yC.name, groupCol: grp?.name, idCol };
    }
  }

  // Response surface / engineering optimisation (≥3 numeric cols including 3+ level DOE numeric factors)
  let rsmCols: DetectedDatasetSignals['rsmCols'];
  if (numFactorProfs.length >= 3 && contProfs.length >= 1 && table.rows.length >= 9) {
    const isInputRate = (name: string) =>
      tok(name, /\b(feed|flow|scan|heating|cooling|stir\w*|rotat\w*|shear|strain|dose|loading|injection|sweep|sampling|pump) rate\b/i);
    const respSorted = [...contProfs].sort((a, b) => b.uniqueCount - a.uniqueCount);
    const respLike = respSorted.find(
      (p) =>
        !isInputRate(p.name) &&
        tok(
          p.name,
          /\b(yield|recovery|efficiency|strength|stress|hardness|roughness|power|cop|drag|lift|rate|conversion|selectivity|output|response|er|loss|wear|modulus|conductivity)\b/i
        )
    );
    const factorCandidates = numFactorProfs.filter(
      (p) =>
        p.name !== respLike?.name &&
        p.uniqueCount >= 3 &&
        p.uniqueCount <= Math.max(7, Math.floor(table.rows.length * 0.65))
    );
    // Prefer lower unique-count repeated DOE factor columns (e.g. 3×3 factorial levels)
    const sortedFactors = [...factorCandidates].sort((a, b) => a.uniqueCount - b.uniqueCount);
    if (sortedFactors.length >= 2 && respLike) {
      rsmCols = { xCol: sortedFactors[0].name, yCol: sortedFactors[1].name, zCol: respLike.name };
      structures.add('engineering_performance');
    } else if (sortedFactors.length >= 2 && contProfs.length >= 3 && !survivalCols && !cols.some((c) => tok(c, /\b(hb|hdl|ldl|bmi|patient|acne|serum)\b/i))) {
      const z = contProfs.find((p) => p.name !== sortedFactors[0].name && p.name !== sortedFactors[1].name);
      if (z) rsmCols = { xCol: sortedFactors[0].name, yCol: sortedFactors[1].name, zCol: z.name };
    }
  }

  // Pre-aggregated meta-analysis / forest plot table (label, estimate/OR/HR, ci_low, ci_high)
  const estCol = contProfs.find((p) => tok(p.name, /^(or|hr|rr|beta|effect|estimate|smd|mean diff|coef)$/i));
  const lowCol = contProfs.find((p) => tok(p.name, /\b(ci low|lower|lcl|lo 95|min ci)\b/i));
  const highCol = contProfs.find((p) => tok(p.name, /\b(ci high|upper|ucl|hi 95|max ci)\b/i));
  const lblCol = profs.find((p) => p.kind === 'text' || p.kind === 'categorical')?.name;
  let forestSummaryCols: DetectedDatasetSignals['forestSummaryCols'];
  if (estCol && lowCol && highCol && lblCol) {
    forestSummaryCols = { labelCol: lblCol, estCol: estCol.name, lowCol: lowCol.name, highCol: highCol.name };
  }

  // Clinical / patient markers
  if (cols.some((c) => tok(c, /\b(age|sex|gender|bmi|case|control|patient|hb|cholesterol|systolic|glucose|diagnos\w*|stage|tumor|cohort|treatment|arm|biomarker|acne|hdl|ldl)\b/i))) {
    structures.add('clinical_patient');
  }

  // Survey / questionnaire (explicit survey naming or ≥5 low-range ordinal Likert items)
  const ordCount = profs.filter((p) => p.kind === 'ordinal' && (p.max ?? 99) <= 7 && (p.min ?? 0) >= 0).length;
  if (ordCount >= 5 || cols.some((c) => tok(c, /^(q\d+|item \d+|likert|survey|respondent)/i))) {
    structures.add('survey_questionnaire');
  }

  // Simulation / computational (strict token boundaries!)
  if (cols.some((c) => tok(c, /\b(sim\w*|fem|cfd|mesh|iteration|epoch|loss|accuracy|f1|latency|throughput|reynolds|mach|flux|error norm)\b/i))) {
    structures.add('simulation_computational');
  }

  // Multi-group & multivariable
  if (catProfs.some((p) => p.uniqueCount >= 3 && p.uniqueCount <= 12) && contProfs.length >= 1) {
    structures.add('multi_group_experimental');
  }
  if (contProfs.length >= 4) {
    structures.add('multivariable');
  }
  if (structures.size === 0) {
    structures.add('laboratory_experimental');
  }

  return {
    structures: Array.from(structures),
    survivalCols,
    spectralCols,
    timeSeriesCols,
    rsmCols,
    forestSummaryCols,
    potentialPiiColumns,
  };
}
