/**
 * Advanced Statistical Engine for Membrane Screening & Comparative Analysis.
 *
 * Implements rigorous parametric, heteroscedastic, and non-parametric methods
 * reusing VeriStat Lab's exact double-precision distribution kernels:
 *  - Brown–Forsythe (median-centered Levene) homogeneity of variances test
 *  - Classic One-Way ANOVA + Tukey–Kramer HSD
 *  - Welch's Heteroscedastic One-Way ANOVA (1951) + Games–Howell post-hoc
 *  - Kruskal–Wallis H test + Dunn's post-hoc (exact pooled tie-adjusted rank variance)
 *  - Pairwise Mann–Whitney U test
 *  - Bonferroni, Holm–Bonferroni, and Benjamini–Hochberg (FDR) corrections
 *  - Piepho-style Compact Letter Display (CLD) for any number of groups
 *  - Assumption-guided recommendation (never blindly applying parametric ANOVA
 *    to non-normal or heteroscedastic membrane screening data)
 */

import {
  fSurvival,
  normPValueTwoSided,
  studentisedRangeCrit,
  tCriticalTwoSided,
  tPValueTwoSided,
} from '../stats/distributions';
import {
  averageRanks,
  describe,
  kruskalWallis,
  mannWhitneyU,
  mean,
  oneWayAnovaRaw,
  variance,
  type DescriptiveStats,
  type OneWayAnovaResult,
} from '../stats/tests';
import type { MultiplicityCorrection } from './types';

/** Full multiplicity adjustment supporting Bonferroni, Holm–Bonferroni, BH-FDR, and none */
export function adjustPValuesFull(
  pvals: number[],
  method: MultiplicityCorrection
): number[] {
  if (method === 'none') return [...pvals];
  const m = pvals.length;
  if (m === 0) return [];
  const adj = new Array<number>(m).fill(NaN);
  const valid = pvals
    .map((p, i) => ({ p, i }))
    .filter((item) => Number.isFinite(item.p))
    .sort((a, b) => a.p - b.p);
  const mv = valid.length;
  if (mv === 0) return adj;

  if (method === 'bonferroni') {
    for (const item of valid) {
      adj[item.i] = Math.min(1, item.p * mv);
    }
    return adj;
  }
  if (method === 'holm') {
    let prev = 0;
    for (let k = 0; k < mv; k++) {
      const val = Math.max(prev, Math.min(1, (mv - k) * valid[k].p));
      adj[valid[k].i] = val;
      prev = val;
    }
    return adj;
  }
  // Benjamini–Hochberg step-up FDR
  let next = 1;
  for (let k = mv - 1; k >= 0; k--) {
    const val = Math.min(next, Math.min(1, (mv / (k + 1)) * valid[k].p));
    adj[valid[k].i] = val;
    next = val;
  }
  return adj;
}

export interface VarianceTestResult {
  method: 'Brown–Forsythe (median)' | 'Levene (mean)';
  F: number;
  df1: number;
  df2: number;
  p: number;
  homoscedastic: boolean;
  varianceRatio: number;
}

/** Brown–Forsythe (median-centered) or classic Levene (mean-centered) variance homogeneity test */
export function brownForsytheTest(
  groups: number[][],
  center: 'median' | 'mean' = 'median',
  alpha = 0.05
): VarianceTestResult | null {
  const valid = groups.filter((g) => g.length >= 2);
  const k = valid.length;
  if (k < 2) return null;
  const N = valid.reduce((a, g) => a + g.length, 0);
  if (N <= k) return null;

  const vars = valid.map((g) => variance(g)).filter((v) => Number.isFinite(v));
  const minV = Math.min(...vars);
  const maxV = Math.max(...vars);
  const varianceRatio = minV > 0 ? maxV / minV : maxV === 0 ? 1 : Infinity;

  const zGroups = valid.map((g) => {
    const d = describe(g);
    const c = center === 'median' ? d.median : d.mean;
    return g.map((x) => Math.abs(x - c));
  });

  const zMeans = zGroups.map((z) => mean(z));
  const zGrand = zGroups.reduce((acc, z) => acc + z.reduce((s, v) => s + v, 0), 0) / N;

  let ssB = 0;
  let ssW = 0;
  for (let i = 0; i < k; i++) {
    ssB += zGroups[i].length * (zMeans[i] - zGrand) ** 2;
    for (const v of zGroups[i]) ssW += (v - zMeans[i]) ** 2;
  }
  const df1 = k - 1;
  const df2 = N - k;
  const msB = ssB / df1;
  const msW = ssW / df2;
  const F = msW > 0 ? msB / msW : ssB === 0 ? 0 : Infinity;
  const p = Number.isFinite(F) ? fSurvival(F, df1, df2) : 0;

  return {
    method: center === 'median' ? 'Brown–Forsythe (median)' : 'Levene (mean)',
    F,
    df1,
    df2,
    p,
    homoscedastic: p >= alpha,
    varianceRatio,
  };
}

export interface WelchAnovaResult {
  k: number;
  N: number;
  F: number;
  df1: number;
  df2: number;
  p: number;
  zeroVarianceWarning?: string;
}

/** Welch's heteroscedastic one-way ANOVA (Welch, 1951, Biometrika 38:330–336) */
export function welchAnova(groups: number[][]): WelchAnovaResult | null {
  const valid = groups.filter((g) => g.length >= 2);
  const k = valid.length;
  if (k < 2) return null;
  const N = valid.reduce((a, g) => a + g.length, 0);

  const ns = valid.map((g) => g.length);
  const ms = valid.map((g) => mean(g));
  const vs = valid.map((g) => variance(g));

  if (vs.some((v) => !Number.isFinite(v) || v <= 0)) {
    // Check if all group means are identical
    const allEqual = ms.every((m) => Math.abs(m - ms[0]) < 1e-12);
    return {
      k,
      N,
      F: allEqual ? 0 : Infinity,
      df1: k - 1,
      df2: N - k,
      p: allEqual ? 1 : 0,
      zeroVarianceWarning:
        'At least one group has zero within-group variance; Welch weight w_i = n_i/s_i² is singular.',
    };
  }

  const ws = ns.map((n, i) => n / vs[i]);
  const wSum = ws.reduce((a, b) => a + b, 0);
  const xBarW = ws.reduce((acc, w, i) => acc + w * ms[i], 0) / wSum;

  const num = ws.reduce((acc, w, i) => acc + w * (ms[i] - xBarW) ** 2, 0) / (k - 1);
  const lamTerm = ws.reduce((acc, w, i) => acc + ((1 - w / wSum) ** 2) / (ns[i] - 1), 0);
  const denom = 1 + (2 * (k - 2) * lamTerm) / (k * k - 1);
  const F = denom > 0 ? num / denom : 0;
  const df1 = k - 1;
  const df2 = lamTerm > 0 ? (k * k - 1) / (3 * lamTerm) : N - k;
  const p = fSurvival(F, df1, df2);

  return { k, N, F, df1, df2, p };
}

export interface GamesHowellPair {
  i: number;
  j: number;
  labelA: string;
  labelB: string;
  diff: number;
  se: number;
  df: number;
  q: number;
  qCrit05: number;
  qCrit01: number;
  t: number;
  rawP: number;
  adjP: number;
  ciLow: number;
  ciHigh: number;
  sig05: boolean;
  sig01: boolean;
  tableClamped: boolean;
}

/**
 * Games–Howell post-hoc test for unequal variances and unequal sample sizes.
 * Uses Welch–Satterthwaite degrees of freedom and studentised range q_crit
 * (plus adjusted Welch t p-values so exact p-values are always available even for k > 12).
 */
export function gamesHowellPostHoc(
  groups: { label: string; values: number[] }[],
  correction: MultiplicityCorrection = 'holm',
  alpha = 0.05
): GamesHowellPair[] {
  const valid = groups.filter((g) => g.values.length >= 2);
  const k = valid.length;
  if (k < 2) return [];

  const ns = valid.map((g) => g.values.length);
  const ms = valid.map((g) => mean(g.values));
  const vs = valid.map((g) => variance(g.values));

  const rawPairs: Omit<GamesHowellPair, 'adjP'>[] = [];
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const diff = ms[i] - ms[j];
      const vi = vs[i] / ns[i];
      const vj = vs[j] / ns[j];
      const seSum = vi + vj;
      const seDiff = Math.sqrt(seSum);
      // Games–Howell uses q = |diff| / sqrt(0.5 * (vi + vj)) = sqrt(2) * |t|
      const seQ = Math.sqrt(0.5 * seSum);
      const dfDen = (vi * vi) / (ns[i] - 1) + (vj * vj) / (ns[j] - 1);
      const df = dfDen > 0 ? (seSum * seSum) / dfDen : ns[i] + ns[j] - 2;

      const t = seDiff > 0 ? diff / seDiff : diff === 0 ? 0 : Math.sign(diff) * Infinity;
      const q = seQ > 0 ? Math.abs(diff) / seQ : diff === 0 ? 0 : Infinity;
      const rawP = Number.isFinite(t) ? tPValueTwoSided(t, df) : diff === 0 ? 1 : 0;
      const qCrit05 = studentisedRangeCrit(k, df, 0.05);
      const qCrit01 = studentisedRangeCrit(k, df, 0.01);
      const tableClamped = k > 12 || df < 4;
      const half = qCrit05 * seQ;

      rawPairs.push({
        i,
        j,
        labelA: valid[i].label,
        labelB: valid[j].label,
        diff,
        se: seDiff,
        df,
        q,
        qCrit05,
        qCrit01,
        t,
        rawP,
        ciLow: diff - half,
        ciHigh: diff + half,
        sig05: Number.isFinite(q) ? q >= qCrit05 : diff !== 0,
        sig01: Number.isFinite(q) ? q >= qCrit01 : diff !== 0,
        tableClamped,
      });
    }
  }

  const adjPs = adjustPValuesFull(
    rawPairs.map((p) => p.rawP),
    correction
  );

  return rawPairs.map((p, idx) => ({
    ...p,
    adjP: adjPs[idx],
    // When k > 12 or df < 4, also guard against clamped q_crit by honouring adjusted alpha
    sig05: p.tableClamped ? adjPs[idx] < alpha : p.sig05,
  }));
}

export interface DunnPair {
  i: number;
  j: number;
  labelA: string;
  labelB: string;
  meanRankA: number;
  meanRankB: number;
  rankDiff: number;
  se: number;
  z: number;
  rawP: number;
  adjP: number;
  significant: boolean;
}

/**
 * Dunn's (1964) non-parametric post-hoc test following Kruskal–Wallis.
 * Uses exact pooled tie-adjusted rank variance:
 *   sigma^2 = [N(N+1)/12 - sum(t^3 - t) / (12(N - 1))] * (1/n_i + 1/n_j)
 */
export function dunnPostHoc(
  groups: { label: string; values: number[] }[],
  correction: MultiplicityCorrection = 'holm',
  alpha = 0.05
): DunnPair[] {
  const valid = groups.filter((g) => g.values.length >= 1);
  const k = valid.length;
  if (k < 2) return [];

  const combined = valid.flatMap((g) => g.values);
  const N = combined.length;
  if (N < 3) return [];

  const { ranks, tieCounts } = averageRanks(combined);
  const tieSum = tieCounts.reduce((acc, t) => acc + (t * t * t - t), 0);
  const baseVar = (N * (N + 1)) / 12 - (N > 1 ? tieSum / (12 * (N - 1)) : 0);

  const meanRanks: number[] = [];
  let pos = 0;
  for (const g of valid) {
    let rSum = 0;
    for (let u = 0; u < g.values.length; u++) rSum += ranks[pos + u];
    meanRanks.push(rSum / g.values.length);
    pos += g.values.length;
  }

  const rawPairs: Omit<DunnPair, 'adjP' | 'significant'>[] = [];
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const rankDiff = meanRanks[i] - meanRanks[j];
      const se = Math.sqrt(Math.max(0, baseVar * (1 / valid[i].values.length + 1 / valid[j].values.length)));
      const z = se > 0 ? rankDiff / se : 0;
      const rawP = se > 0 ? normPValueTwoSided(z) : 1;
      rawPairs.push({
        i,
        j,
        labelA: valid[i].label,
        labelB: valid[j].label,
        meanRankA: meanRanks[i],
        meanRankB: meanRanks[j],
        rankDiff,
        se,
        z,
        rawP,
      });
    }
  }

  const adjPs = adjustPValuesFull(
    rawPairs.map((p) => p.rawP),
    correction
  );

  return rawPairs.map((p, idx) => ({
    ...p,
    adjP: adjPs[idx],
    significant: Number.isFinite(adjPs[idx]) && adjPs[idx] < alpha,
  }));
}

export interface PairwiseMannWhitneyRow {
  i: number;
  j: number;
  labelA: string;
  labelB: string;
  nA: number;
  nB: number;
  medianA: number;
  medianB: number;
  medianDiff: number;
  U1: number;
  Umin: number;
  z: number;
  rawP: number;
  adjP: number;
  significant: boolean;
}

export function pairwiseMannWhitney(
  groups: { label: string; values: number[] }[],
  correction: MultiplicityCorrection = 'holm',
  alpha = 0.05
): PairwiseMannWhitneyRow[] {
  const valid = groups.filter((g) => g.values.length >= 1);
  const k = valid.length;
  if (k < 2) return [];
  const raw: Omit<PairwiseMannWhitneyRow, 'adjP' | 'significant'>[] = [];
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const dA = describe(valid[i].values);
      const dB = describe(valid[j].values);
      const mw = mannWhitneyU(valid[i].values, valid[j].values, true);
      raw.push({
        i,
        j,
        labelA: valid[i].label,
        labelB: valid[j].label,
        nA: valid[i].values.length,
        nB: valid[j].values.length,
        medianA: dA.median,
        medianB: dB.median,
        medianDiff: dA.median - dB.median,
        U1: mw.U1,
        Umin: mw.Umin,
        z: mw.z,
        rawP: mw.p,
      });
    }
  }
  const adjPs = adjustPValuesFull(
    raw.map((r) => r.rawP),
    correction
  );
  return raw.map((r, idx) => ({
    ...r,
    adjP: adjPs[idx],
    significant: Number.isFinite(adjPs[idx]) && adjPs[idx] < alpha,
  }));
}

/** Generate Compact Letter Display (CLD) from group locations and symmetric significance matrix */
export function buildCompactLetterDisplay(
  locations: number[],
  sigMatrix: boolean[][]
): string[] {
  const k = locations.length;
  if (k === 0) return [];
  if (k === 1) return ['a'];
  const order = Array.from({ length: k }, (_, i) => i).sort((a, b) => locations[b] - locations[a]);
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
      for (let c = cliques.length - 1; c >= 0; c--) {
        if (cliques[c].every((x) => clique.includes(x))) cliques.splice(c, 1);
      }
      cliques.push(clique);
    }
  }
  cliques.sort((c1, c2) => {
    const m1 = Math.max(...c1.map((i) => locations[i]));
    const m2 = Math.max(...c2.map((i) => locations[i]));
    return m2 - m1;
  });
  const codeFor = (idx: number): string => {
    const alpha = 'abcdefghijklmnopqrstuvwxyz';
    if (idx < 26) return alpha[idx];
    return alpha[Math.floor(idx / 26) - 1] + alpha[idx % 26];
  };
  const out = new Array<string>(k).fill('');
  cliques.forEach((cl, idx) => {
    const ch = codeFor(idx);
    for (const m of cl) out[m] += ch;
  });
  return out;
}

export interface ScreeningGroupSummary {
  label: string;
  values: number[];
  rowIndices: number[];
  stats: DescriptiveStats;
  cld: string;
  color: string;
  isDes: boolean;
  normalityStatus: 'normal' | 'non_normal' | 'insufficient_n';
}

export type ScreeningMethodMode = 'auto' | 'anova_tukey' | 'welch_gh' | 'kw_dunn' | 'mw_pairwise';

export interface MembraneScreeningResult {
  responseCol: string;
  groupCol: string;
  alpha: number;
  correction: MultiplicityCorrection;
  groups: ScreeningGroupSummary[];
  totalN: number;
  missingCount: number;
  // Assumptions
  allNormal: boolean;
  nonNormalGroups: string[];
  smallNGroups: string[];
  brownForsythe: VarianceTestResult | null;
  // Recommendation
  recommendedMode: Exclude<ScreeningMethodMode, 'auto'>;
  appliedMode: Exclude<ScreeningMethodMode, 'auto'>;
  recommendationReason: string;
  warnings: string[];
  // Omnibus tests
  anova: OneWayAnovaResult | null;
  welch: WelchAnovaResult | null;
  kruskal: { H: number; df: number; p: number } | null;
  // Post-hoc pairwise tables
  tukeyPairs: OneWayAnovaResult['pairs'];
  gamesHowellPairs: GamesHowellPair[];
  dunnPairs: DunnPair[];
  mannWhitneyPairs: PairwiseMannWhitneyRow[];
  // Practical vs statistical highlight
  highestMeanGroup: string;
  highestMean: number;
  lowestRsdGroup: string;
  lowestRsd: number;
  topGroupStatisticallyTiedWith: string[];
}

export function runMembraneScreening(args: {
  groups: { label: string; values: number[]; rowIndices: number[]; color: string; isDes: boolean }[];
  responseCol: string;
  groupCol: string;
  missingCount?: number;
  methodMode?: ScreeningMethodMode;
  correction?: MultiplicityCorrection;
  alpha?: number;
}): MembraneScreeningResult {
  const alpha = args.alpha ?? 0.05;
  const correction: MultiplicityCorrection = args.correction ?? 'holm';
  const methodMode: ScreeningMethodMode = args.methodMode ?? 'auto';
  const warnings: string[] = [];

  const nonEmpty = args.groups.filter((g) => g.values.length > 0);
  const totalN = nonEmpty.reduce((a, g) => a + g.values.length, 0);

  const nonNormalGroups: string[] = [];
  const smallNGroups: string[] = [];
  const statsList = nonEmpty.map((g) => {
    const s = describe(g.values, alpha);
    let normalityStatus: ScreeningGroupSummary['normalityStatus'] = 'insufficient_n';
    if (g.values.length >= 3 && Number.isFinite(s.shapiroP)) {
      normalityStatus = s.shapiroP >= alpha ? 'normal' : 'non_normal';
      if (s.shapiroP < alpha) nonNormalGroups.push(g.label);
    } else {
      smallNGroups.push(g.label);
    }
    return { g, s, normalityStatus };
  });

  const testableGroups = nonEmpty.filter((g) => g.values.length >= 2);
  if (testableGroups.length < nonEmpty.length) {
    const singles = nonEmpty.filter((g) => g.values.length < 2).map((g) => g.label);
    warnings.push(
      `Formulation(s) with n < 2 excluded from variance-based omnibus tests (preserved in descriptive table and plots): ${singles.join(', ')}.`
    );
  }
  if (smallNGroups.length > 0) {
    warnings.push(
      `Shapiro–Wilk normality test requires n ≥ 3 replicates; could not test: ${smallNGroups.join(', ')}.`
    );
  }
  if (testableGroups.length > 12) {
    warnings.push(
      `Comparing k = ${testableGroups.length} formulations exceeds the built-in studentised range table upper limit (k = 12). Games–Howell falls back to adjusted Welch t p-values; Tukey HSD critical q is clamped at k = 12 — verify borderline Tukey pairs with Dunn's or adjusted pairwise tests.`
    );
  }

  const bf = brownForsytheTest(
    testableGroups.map((g) => g.values),
    'median',
    alpha
  );

  const anova =
    testableGroups.length >= 2
      ? oneWayAnovaRaw(testableGroups.map((g) => ({ label: g.label, values: g.values })))
      : null;
  const welch =
    testableGroups.length >= 2 ? welchAnova(testableGroups.map((g) => g.values)) : null;
  if (welch?.zeroVarianceWarning) warnings.push(welch.zeroVarianceWarning);

  const kruskal =
    nonEmpty.length >= 2 ? kruskalWallis(nonEmpty.map((g) => g.values)) : null;

  const gamesHowellPairs =
    testableGroups.length >= 2
      ? gamesHowellPostHoc(
          testableGroups.map((g) => ({ label: g.label, values: g.values })),
          correction,
          alpha
        )
      : [];
  const dunnPairs =
    nonEmpty.length >= 2
      ? dunnPostHoc(
          nonEmpty.map((g) => ({ label: g.label, values: g.values })),
          correction,
          alpha
        )
      : [];
  const mannWhitneyPairs =
    nonEmpty.length >= 2
      ? pairwiseMannWhitney(
          nonEmpty.map((g) => ({ label: g.label, values: g.values })),
          correction,
          alpha
        )
      : [];

  // Assumption-guided recommendation (NEVER blindly force parametric ANOVA)
  const allNormal = nonNormalGroups.length === 0 && smallNGroups.length < nonEmpty.length;
  const homoscedastic = bf ? bf.homoscedastic && bf.varianceRatio <= 4 : false;
  let recommendedMode: Exclude<ScreeningMethodMode, 'auto'>;
  let recommendationReason: string;

  if (testableGroups.length < 2) {
    recommendedMode = 'kw_dunn';
    recommendationReason =
      'Fewer than 2 groups have n ≥ 2 replicates; rank-based descriptive comparison only.';
  } else if (nonNormalGroups.length > 0) {
    recommendedMode = 'kw_dunn';
    recommendationReason = `Shapiro–Wilk rejected normality (p < ${alpha}) in ${nonNormalGroups.length} group(s) (${nonNormalGroups.slice(0, 4).join(', ')}${nonNormalGroups.length > 4 ? '…' : ''}); Kruskal–Wallis + Dunn's test recommended over parametric ANOVA.`;
  } else if (bf && (!bf.homoscedastic || bf.varianceRatio > 4)) {
    recommendedMode = 'welch_gh';
    recommendationReason = `Variances appear heterogeneous (Brown–Forsythe p = ${bf.p.toFixed(4)}, max/min s² = ${Number.isFinite(bf.varianceRatio) ? bf.varianceRatio.toFixed(2) : '∞'}); Welch's ANOVA + Games–Howell recommended.`;
  } else if (smallNGroups.length > 0 && smallNGroups.length === nonEmpty.length) {
    recommendedMode = 'kw_dunn';
    recommendationReason =
      'All groups have n < 3 replicates, so normality cannot be verified; non-parametric Kruskal–Wallis + Dunn test recommended by default.';
  } else {
    recommendedMode = 'anova_tukey';
    recommendationReason =
      'No violation of group normality (Shapiro–Wilk p ≥ 0.05) or variance homogeneity (Brown–Forsythe p ≥ 0.05, s² ratio ≤ 4); One-way ANOVA + Tukey–Kramer HSD is appropriate.';
  }

  const appliedMode: Exclude<ScreeningMethodMode, 'auto'> =
    methodMode === 'auto' ? recommendedMode : methodMode;

  if (methodMode === 'anova_tukey' && (nonNormalGroups.length > 0 || !homoscedastic)) {
    warnings.push(
      'Manual override active: Classic One-way ANOVA selected despite normality or homoscedasticity concern. Inspect Welch / Kruskal–Wallis results alongside.'
    );
  }

  // Build CLD using the applied post-hoc test
  const kAll = nonEmpty.length;
  const sigMatrix: boolean[][] = Array.from({ length: kAll }, () => new Array(kAll).fill(false));
  const labelIdx = new Map(nonEmpty.map((g, i) => [g.label, i]));

  if (appliedMode === 'anova_tukey' && anova) {
    for (const p of anova.pairs) {
      if (p.sig05) {
        const a = labelIdx.get(p.labelA);
        const b = labelIdx.get(p.labelB);
        if (a !== undefined && b !== undefined) {
          sigMatrix[a][b] = true;
          sigMatrix[b][a] = true;
        }
      }
    }
  } else if (appliedMode === 'welch_gh') {
    for (const p of gamesHowellPairs) {
      if (p.sig05) {
        const a = labelIdx.get(p.labelA);
        const b = labelIdx.get(p.labelB);
        if (a !== undefined && b !== undefined) {
          sigMatrix[a][b] = true;
          sigMatrix[b][a] = true;
        }
      }
    }
  } else if (appliedMode === 'kw_dunn') {
    for (const p of dunnPairs) {
      if (p.significant) {
        sigMatrix[p.i][p.j] = true;
        sigMatrix[p.j][p.i] = true;
      }
    }
  } else if (appliedMode === 'mw_pairwise') {
    for (const p of mannWhitneyPairs) {
      if (p.significant) {
        sigMatrix[p.i][p.j] = true;
        sigMatrix[p.j][p.i] = true;
      }
    }
  }

  const locations = statsList.map(({ s }) =>
    appliedMode === 'kw_dunn' || appliedMode === 'mw_pairwise' ? s.median : s.mean
  );
  const clds = kAll >= 2 ? buildCompactLetterDisplay(locations, sigMatrix) : ['a'];

  const summaryGroups: ScreeningGroupSummary[] = statsList.map(({ g, s, normalityStatus }, i) => ({
    label: g.label,
    values: g.values,
    rowIndices: g.rowIndices,
    stats: s,
    cld: clds[i] ?? '',
    color: g.color,
    isDes: g.isDes,
    normalityStatus,
  }));

  const sortedByMean = [...summaryGroups].sort((a, b) => b.stats.mean - a.stats.mean);
  const best = sortedByMean[0];
  const validRsd = summaryGroups.filter((g) => g.stats.n >= 2 && Number.isFinite(g.stats.rsd));
  const bestRsd = [...validRsd].sort((a, b) => a.stats.rsd - b.stats.rsd)[0];

  const topGroupStatisticallyTiedWith: string[] = [];
  if (best) {
    const bi = labelIdx.get(best.label);
    if (bi !== undefined) {
      for (const other of summaryGroups) {
        if (other.label === best.label) continue;
        const oi = labelIdx.get(other.label);
        if (oi !== undefined && !sigMatrix[bi][oi]) {
          topGroupStatisticallyTiedWith.push(other.label);
        }
      }
    }
  }

  return {
    responseCol: args.responseCol,
    groupCol: args.groupCol,
    alpha,
    correction,
    groups: summaryGroups,
    totalN,
    missingCount: args.missingCount ?? 0,
    allNormal,
    nonNormalGroups,
    smallNGroups,
    brownForsythe: bf,
    recommendedMode,
    appliedMode,
    recommendationReason,
    warnings,
    anova,
    welch,
    kruskal,
    tukeyPairs: anova?.pairs ?? [],
    gamesHowellPairs,
    dunnPairs,
    mannWhitneyPairs,
    highestMeanGroup: best?.label ?? '—',
    highestMean: best?.stats.mean ?? NaN,
    lowestRsdGroup: bestRsd?.label ?? '—',
    lowestRsd: bestRsd?.stats.rsd ?? NaN,
    topGroupStatisticallyTiedWith,
  };
}

/** Helper to compute exact t critical value for confidence intervals in plots */
export function ci95HalfWidth(sdVal: number, n: number, alpha = 0.05): number {
  if (!Number.isFinite(sdVal) || n < 2) return 0;
  return tCriticalTwoSided(alpha, n - 1) * (sdVal / Math.sqrt(n));
}
