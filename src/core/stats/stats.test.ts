import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvBytesToTables } from '../ingest/csvParser';
import {
  adjustPValues,
  compareTwoGroups,
  kruskalWallis,
  oneWayAnovaFromSummary,
  spearmanCorr,
  test2x2,
} from './tests';
import {
  checkLodLoqConsistency,
  computePca,
  fitLogistic,
  fitOlsHc3,
  fitPseudoFirstOrder,
} from './regression';
import { auditDataset } from './audit';
import { tCriticalTwoSided } from './distributions';

function approx(actual: number, expected: number, tol = 1e-2, msg?: string) {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg ?? 'Value mismatch'}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

/** Encode an ASCII string replacing `<NDASH>` with MacRoman 0xD0 and `\n` with classic Mac `\r`. */
function encodeMacRomanCr(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('<NDASH>', i)) {
      bytes.push(0xd0);
      i += '<NDASH>'.length - 1;
    } else if (text[i] === '\n') {
      bytes.push(0x0d);
    } else {
      bytes.push(text.charCodeAt(i) & 0x7f);
    }
  }
  return new Uint8Array(bytes);
}

test('Synthetic multi-panel CSV: decodes MacRoman 0xD0 en-dash & classic Mac CR line endings into 2 summary blocks', () => {
  const syntheticSummaryCsv = [
    'Panel A <NDASH> Applied voltage',
    'Applied voltage (V),Extraction recovery (%),SD (n = 3)',
    '10,62.0,2.5',
    '20,78.0,2.0',
    '30,84.0,2.2',
    '40,81.0,2.4',
    '50,55.0,3.0',
    '',
    'Panel B <NDASH> Extraction time',
    'Extraction time (min),Extraction recovery (%),SD (n = 3)',
    '5,40.0,1.8',
    '10,64.0,2.0',
    '15,78.4,1.9',
    '20,87.0,1.6',
    '30,94.2,1.5',
  ].join('\n');

  const bytes = encodeMacRomanCr(syntheticSummaryCsv);
  const tables = parseCsvBytesToTables(bytes, 'synthetic_summary_panels.csv', 'syn_sum');
  assert.equal(tables.length, 2);
  assert.match(tables[0].name, /Panel A – Applied voltage/);
  assert.match(tables[1].name, /Panel B – Extraction time/);
  assert.equal(tables[0].provenance, 'summary');
  assert.equal(tables[0].summarySpec?.n, 3);
  assert.equal(tables[0].rows.length, 5);
  assert.equal(tables[1].rows.length, 5);

  // Panel A one-way ANOVA from summary statistics
  const anovaV = oneWayAnovaFromSummary(
    tables[0].rows.map((r) => `${r['Applied voltage (V)']} V`),
    tables[0].rows.map((r) => Number(r['Extraction recovery (%)'])),
    tables[0].rows.map((r) => Number(r['SD (n = 3)'])),
    tables[0].rows.map(() => 3)
  );
  assert.equal(anovaV.dfBetween, 4);
  assert.equal(anovaV.dfWithin, 10);
  assert.ok(anovaV.F > 50, `Expected high F-stat, got ${anovaV.F}`);
  assert.ok(anovaV.p < 1e-5);
  assert.ok(anovaV.eta2 > 0.9);
  assert.ok(anovaV.pairs.some((p) => p.sig05), 'Expected significant Tukey HSD pairs');

  // Panel B one-way ANOVA + exact pseudo-first-order kinetic curve y = 100*(1 - exp(-0.102*t))
  const anovaT = oneWayAnovaFromSummary(
    tables[1].rows.map((r) => `${r['Extraction time (min)']} min`),
    tables[1].rows.map((r) => Number(r['Extraction recovery (%)'])),
    tables[1].rows.map((r) => Number(r['SD (n = 3)'])),
    tables[1].rows.map(() => 3)
  );
  assert.ok(anovaT.F > 200);
  assert.ok(anovaT.p < 1e-8);

  const kin = fitPseudoFirstOrder(
    tables[1].rows.map((r) => Number(r['Extraction time (min)'])),
    tables[1].rows.map((r) => Number(r['Extraction recovery (%)']))
  );
  approx(kin.erMax, 100.0, 1.5, 'Synthetic kinetic ER_max');
  approx(kin.k, 0.102, 0.01, 'Synthetic kinetic rate k');
  approx(kin.tHalf, Math.log(2) / kin.k, 0.05, 'Synthetic kinetic t1/2');
  assert.ok(kin.r2 > 0.998, `Expected R² > 0.998, got ${kin.r2}`);
});

test('ICH LOD/LOQ internal sigma consistency distinguishes consistent vs disjoint rounding intervals', () => {
  // Consistent pair under 3.3σ/m and 10σ/m (expected LOQ = 1.0 * 10 / 3.3 = 3.03 ≈ 3.0)
  const ok = checkLodLoqConsistency(1.0, 3.0, 2.5, 1);
  assert.equal(ok.consistentWith33, true, '1.0 and 3.0 overlap under 3.3σ/m and 10σ/m');
  approx(ok.expectedLoqFromLod33, 3.03, 0.02);

  // Disjoint pair under 3.3σ/m (1.0 -> [0.95, 1.05] implies σ in [0.72, 0.80]; 3.6 -> [3.55, 3.65] implies σ in [0.89, 0.91])
  const bad = checkLodLoqConsistency(1.0, 3.6, 2.5, 1);
  assert.equal(bad.consistentWith33, false, '1.0 and 3.6 must be disjoint under 3.3σ/m and 10σ/m');
  assert.equal(bad.consistentWith30, false, '1.0 and 3.6 must also be disjoint under 3σ/m and 10σ/m');
});

test('Synthetic cohort CSV: integrity audit, two-group tests, Holm adjustment, 2x2 Haldane OR, OLS HC3, logistic, Spearman, KW & PCA', () => {
  // Deterministic 40-row synthetic dataset with 2 groups (0=Reference, 1=Treatment),
  // 1 intentional exact duplicate pair (rows 1 and 40), and 1 impossible HDL+LDL>TC row (row 2).
  const header = 'group,age,sex,bmi,marker_a,marker_b,TC,TG,HDL,LDL,severity,flag_raw,flag_derived';
  const rows: string[] = [header];
  const baseRows = [
    // group 0 (n=20)
    [0, 30, 0, 22.0, 14.2, 58, 180, 100, 60, 100, 0, 0, 0],
    [0, 32, 1, 23.1, 13.8, 55, 160, 120, 75, 105, 0, 1, 0], // impossible: HDL+LDL = 180 > TC 160; flag mismatch
    [0, 29, 0, 21.5, 14.5, 62, 190, 110, 62, 106, 0, 0, 0],
    [0, 34, 1, 24.0, 13.6, 54, 195, 125, 58, 112, 0, 0, 0],
    [0, 31, 0, 22.4, 14.1, 60, 185, 105, 61, 103, 0, 0, 0],
    [0, 35, 1, 24.6, 13.9, 57, 200, 130, 56, 118, 0, 0, 0],
    [0, 28, 0, 21.8, 14.4, 61, 178, 95, 63, 96, 0, 0, 0],
    [0, 33, 1, 23.5, 13.7, 56, 192, 115, 59, 110, 0, 0, 0],
    [0, 36, 0, 25.0, 14.0, 59, 205, 135, 55, 123, 0, 0, 0],
    [0, 30, 1, 22.2, 14.3, 63, 182, 100, 64, 98, 0, 0, 0],
    [0, 32, 0, 23.0, 13.5, 53, 188, 120, 57, 107, 0, 0, 0],
    [0, 34, 1, 23.8, 14.6, 64, 196, 110, 65, 109, 0, 0, 0],
    [0, 29, 0, 22.1, 14.2, 58, 184, 105, 60, 103, 0, 0, 0],
    [0, 31, 1, 22.9, 13.9, 57, 191, 115, 59, 109, 0, 0, 0],
    [0, 35, 0, 24.4, 14.1, 60, 202, 125, 58, 119, 0, 0, 0],
    [0, 33, 1, 23.2, 13.8, 56, 189, 110, 61, 106, 0, 0, 0],
    [0, 28, 0, 21.6, 14.7, 65, 176, 90, 66, 92, 0, 0, 0],
    [0, 37, 1, 25.2, 13.4, 52, 210, 140, 54, 128, 0, 0, 0],
    [0, 30, 0, 22.7, 14.0, 59, 186, 100, 62, 104, 0, 0, 0],
    [0, 32, 1, 23.4, 14.3, 61, 194, 115, 60, 111, 0, 0, 0],
    // group 1 (n=19 + 1 duplicate of row 1 -> 20)
    [1, 21, 0, 26.2, 12.1, 41, 170, 85, 42, 111, 0, 1, 1],
    [1, 23, 1, 27.0, 12.4, 43, 174, 90, 44, 112, 0, 1, 1],
    [1, 20, 0, 25.8, 12.0, 40, 168, 80, 41, 111, 0, 1, 1],
    [1, 24, 1, 27.5, 12.6, 44, 176, 95, 45, 112, 0, 1, 1],
    [1, 22, 0, 26.5, 12.2, 42, 172, 85, 43, 112, 0, 1, 1],
    [1, 25, 1, 28.0, 11.9, 39, 179, 95, 39, 121, 1, 1, 1],
    [1, 21, 0, 26.9, 12.3, 38, 171, 90, 38, 115, 1, 1, 1],
    [1, 23, 1, 27.3, 11.8, 37, 175, 85, 37, 121, 1, 1, 1],
    [1, 22, 0, 26.7, 12.1, 36, 169, 80, 36, 117, 1, 1, 1],
    [1, 26, 1, 28.4, 11.7, 35, 181, 100, 35, 126, 1, 1, 1],
    [1, 20, 0, 26.1, 12.0, 38, 167, 85, 38, 112, 1, 1, 1],
    [1, 24, 1, 27.8, 11.6, 36, 177, 90, 36, 123, 1, 1, 1],
    [1, 19, 0, 28.8, 11.2, 31, 165, 75, 31, 119, 2, 1, 1],
    [1, 21, 1, 29.2, 11.4, 33, 168, 80, 33, 119, 2, 1, 1],
    [1, 20, 0, 28.5, 11.1, 30, 164, 75, 30, 119, 2, 1, 1],
    [1, 23, 1, 29.6, 11.5, 32, 172, 85, 32, 123, 2, 1, 1],
    [1, 22, 0, 29.0, 11.0, 29, 166, 80, 29, 121, 2, 1, 1],
    [1, 24, 1, 30.1, 11.3, 31, 173, 85, 31, 125, 2, 1, 1],
    [1, 21, 0, 28.7, 11.2, 32, 170, 80, 32, 122, 2, 1, 1],
    // Exact duplicate of row 1 (index 0)
    [0, 30, 0, 22.0, 14.2, 58, 180, 100, 60, 100, 0, 0, 0],
  ];
  for (const r of baseRows) rows.push(r.join(','));

  const bytes = new TextEncoder().encode(rows.join('\n'));
  const tables = parseCsvBytesToTables(bytes, 'synthetic_cohort.csv', 'syn_coh');
  assert.equal(tables.length, 1);
  const tbl = tables[0];
  assert.equal(tbl.rows.length, 40);
  assert.equal(tbl.columns.length, 13);

  // Integrity audit catches exact duplicate [1, 40], impossible Friedewald row [2], and flag mismatch
  const audit = auditDataset(tbl, 'group');
  assert.equal(audit.exactDuplicates.length, 1);
  assert.deepEqual(audit.exactDuplicates[0].rowIndices, [1, 40]);
  assert.ok(audit.friedewald);
  assert.equal(audit.friedewald.impossibleCount, 1);
  assert.deepEqual(audit.friedewald.impossibleRows.map((r) => r.rowIndex), [2]);
  assert.equal(audit.flagMismatches.length, 1);
  assert.equal(audit.flagMismatches[0].mismatchCount, 1);

  // Two-group comparison on deduplicated rows (exclude row 40)
  const cleanRows = tbl.rows.filter((r) => r.__rowIndex !== 40);
  const g1 = cleanRows.filter((r) => r.group === 1);
  const g0 = cleanRows.filter((r) => r.group === 0);
  const numCol = (arr: typeof cleanRows, c: string) =>
    arr.map((r) => r[c]).filter((v): v is number => typeof v === 'number');

  const cmpA = compareTwoGroups(numCol(g1, 'marker_a'), numCol(g0, 'marker_a'));
  assert.ok(cmpA.meanDiff < -2.0, 'Expected marker_a lower in group 1');
  assert.ok(cmpA.hedgesG < -3.0);
  assert.ok(cmpA.welchP < 1e-10);

  // Holm–Bonferroni step-down monotonicity clamping
  const rawP = [0.004, 0.018, 0.025, 0.04, 0.5];
  const holmP = adjustPValues(rawP, 'holm');
  approx(holmP[0], 0.020, 1e-6);
  approx(holmP[1], 0.072, 1e-6);
  approx(holmP[2], 0.075, 1e-6);
  approx(holmP[3], 0.080, 1e-6);
  approx(holmP[4], 0.500, 1e-6);

  // 2×2 Haldane–Anscombe +0.5 correction on zero cell
  const zeroCell = test2x2(8, 12, 0, 20);
  assert.equal(zeroCell.haldaneApplied, true);
  // (8.5 * 20.5) / (12.5 * 0.5) = 27.88
  approx(zeroCell.or, 27.88, 0.02, 'Haldane +0.5 OR');
  assert.ok(zeroCell.fisherP < 0.01);

  const nonZero = test2x2(15, 5, 4, 16);
  assert.equal(nonZero.haldaneApplied, false);
  approx(nonZero.or, 12.0, 1e-6, 'Exact 2×2 OR');

  // OLS with HC3 robust standard errors on known linear specification y = 10 - 2.0*x1 + 0.5*x2 + e
  const olsX = cleanRows.map((r, i) => [1, Number(r.group), Number(r.sex), (i % 5) - 2]);
  const olsY = olsX.map(([, g, s, z], i) => 10 - 2.0 * g + 0.5 * s + 0.3 * z + (i % 3 === 0 ? 0.15 : i % 3 === 1 ? -0.15 : 0));
  const ols = fitOlsHc3(olsX, olsY);
  approx(ols.beta[0], 10.0, 0.1, 'OLS intercept');
  approx(ols.beta[1], -2.0, 0.1, 'OLS group slope');
  approx(ols.beta[2], 0.5, 0.1, 'OLS binary covariate slope');
  assert.ok(ols.pHc3[1] < 1e-6);
  assert.ok(ols.r2 > 0.95);

  // Multivariable logistic regression on separable synthetic dataset (with mild noise)
  const logVars = ['age', 'bmi', 'marker_a', 'HDL'];
  const Xlog = [
    [1, -1.2, 0.8], [1, -0.9, 1.1], [1, -1.5, 0.4], [1, -0.6, 0.9], [1, -0.2, 0.3],
    [1, -0.4, 1.2], [1, 0.1, 0.6], [1, -1.0, -0.1], [1, -0.8, 0.7], [1, -0.3, 0.5],
    [1, 1.1, -0.7], [1, 0.8, -1.0], [1, 1.4, -0.3], [1, 0.5, -0.9], [1, 0.2, -0.4],
    [1, 0.6, -1.2], [1, -0.1, -0.5], [1, 1.0, 0.2], [1, 0.9, -0.6], [1, 0.4, -0.8],
  ];
  const ylog = [1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
  const fit = fitLogistic(Xlog, ylog);
  assert.equal(fit.events, 9);
  assert.ok(fit.auc > 0.85, `Expected AUC > 0.85, got ${fit.auc}`);
  assert.ok(fit.or[1] < 1, 'Negative predictor should yield OR < 1');
  assert.ok(fit.or[2] > 1, 'Positive predictor should yield OR > 1');
  assert.ok(fit.vifs.every((v) => v >= 1 && Number.isFinite(v)));

  // Spearman correlation & Kruskal–Wallis across ordinal severity within group 1
  const sp = spearmanCorr(
    g1.map((r) => Number(r.severity)),
    g1.map((r) => Number(r.HDL))
  );
  assert.ok(sp.rho < -0.85, `Expected strong negative Spearman rho, got ${sp.rho}`);
  const kw = kruskalWallis([0, 1, 2].map((s) => g1.filter((r) => r.severity === s).map((r) => Number(r.HDL))));
  assert.ok(kw.p < 0.001, `Expected significant KW p, got ${kw.p}`);

  // PCA explained variance sum = 100%
  const pca = computePca(
    cleanRows.map((r) => logVars.map((v) => Number(r[v]))),
    logVars
  );
  assert.equal(pca.scores.length, cleanRows.length);
  approx(pca.explainedVarPct.reduce((a, b) => a + b, 0), 100, 0.01, 'PCA variance sums to 100%');
});

test('tCriticalTwoSided handles extreme low df and small alpha without clamping at 100', () => {
  approx(tCriticalTwoSided(0.05, 1), 12.7062047, 1e-5, 't_{0.975, 1}');
  approx(tCriticalTwoSided(0.001, 1), 636.6192487, 1e-3, 't_{0.9995, 1}');
  approx(tCriticalTwoSided(0.0001, 1), 6366.1977, 1e-2, 't_{0.99995, 1}');
  assert.ok(Number.isNaN(tCriticalTwoSided(0, 5)));
  assert.ok(Number.isNaN(tCriticalTwoSided(1, 5)));
  assert.ok(Number.isNaN(tCriticalTwoSided(0.05, 0)));
});

