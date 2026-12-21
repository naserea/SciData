import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvBytesToTables } from '../ingest/csvParser';
import { buildXlsxWorkbookBytes } from '../ingest/ooxmlXlsx';
import { parseExcelBytesToTables } from '../ingest/excelParser';
import { DEFAULT_SENSITIVITY } from '../benchmarks/benchmarkData';
import type { StorageLike } from '../storage/projectStorage';
import type { StudyProject } from '../types';
import {
  adjustPValuesExtended,
  analyzeRawSheetStructure,
  applyMappingToStudy,
  comparisonReportToScientificTable,
  extractExplicitUnit,
  hodgesLehmannPaired,
  hodgesLehmannTwoSample,
  inferWorksheetMapping,
  mergeSheetsAsGroups,
  pairedTTest,
  recommendMappedChartTypes,
  reparseTableWithHeaderRow,
  runGuardedComparison,
  studentTTest,
  transformReplicatesWideToLong,
  transposeWorksheet,
  validateWorksheetMapping,
  wilcoxonSignedRank,
} from './dataMappingEngine';
import {
  applyTemplateToWorksheet,
  assessTemplateCompatibility,
  createTemplateFromMapping,
  loadSavedTemplates,
  parseImportedTemplateJson,
  saveTemplatesList,
  serializeTemplateJson,
} from './templateStorage';
import { ROW_ANNOTATION_GROUP_KEY } from './types';

function createMemStore(): StorageLike {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i) => Array.from(m.keys())[i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
}

function approx(a: number, b: number, tol = 1e-3, msg?: string) {
  assert.ok(Math.abs(a - b) <= tol, `${msg ?? 'Mismatch'}: expected ${b} ± ${tol}, got ${a}`);
}

test('Raw sheet structure scanner detects metadata rows, header row, dedicated unit row, and reparses non-destructively', async () => {
  const xlsx = await buildXlsxWorkbookBytes([
    {
      name: 'Assay_Raw',
      rows: [
        ['Experiment: Synthetic Enzyme Kinetics Assay'],
        ['Operator: Lab A', 'Date: 2026-05-01'],
        ['Sample_ID', 'Group', 'Time', 'Concentration', 'Signal'],
        ['', '', 'min', 'mg/L', 'a.u.'],
        ['S1', 'Control', 5, 10, 12.4],
        ['S2', 'Control', 10, 10, 18.9],
        ['S3', 'Treated', 5, 10, 24.2],
        ['S4', 'Treated', 10, 10, 39.6],
      ],
    },
  ]);
  const tables = await parseExcelBytesToTables(xlsx, 'assay.xlsx', 'as');
  assert.equal(tables.length, 1);
  assert.ok(tables[0].rawSheetGrid && tables[0].rawSheetGrid.length === 8);

  const report = analyzeRawSheetStructure(tables[0].rawSheetGrid!);
  assert.equal(report.recommendedHeaderRow, 2, 'Row index 2 should be chosen as header');
  assert.deepEqual(report.metadataRowIndices, [0, 1], 'Rows 0 and 1 are metadata');
  assert.equal(report.unitsRowIndex, 3, 'Row index 3 should be detected as units row');
  assert.equal(report.estimatedMeasurementRows, 4);

  const reparsed = reparseTableWithHeaderRow(
    tables[0],
    report.recommendedHeaderRow,
    report.metadataRowIndices,
    report.unitsRowIndex
  );
  assert.equal(reparsed.rows.length, 4);
  assert.deepEqual(reparsed.columns, ['Sample_ID', 'Group', 'Time', 'Concentration', 'Signal']);
  assert.equal(reparsed.mapping?.columns['Time'].unit, 'min');
  assert.equal(reparsed.mapping?.columns['Concentration'].unit, 'mg/L');
  assert.equal(reparsed.mapping?.columns['Signal'].unit, 'a.u.');
});

test('Unit extraction is strictly conservative and never silently guesses missing units', () => {
  const u1 = extractExplicitUnit('Applied Voltage (V)');
  assert.equal(u1.unit, 'V');
  assert.equal(u1.source, 'auto');
  assert.equal(u1.cleanName, 'Applied Voltage');

  const u2 = extractExplicitUnit('Extraction_Recovery_pct');
  assert.equal(u2.unit, '%');
  assert.equal(u2.source, 'auto');

  const u3 = extractExplicitUnit('Donor_pH');
  assert.equal(u3.unit, 'pH');
  assert.equal(u3.source, 'auto');

  // Ambiguous headers without explicit unit MUST stay blank & uncertain!
  const u4 = extractExplicitUnit('Concentration');
  assert.equal(u4.unit, '');
  assert.equal(u4.source, 'uncertain');

  const u5 = extractExplicitUnit('Var_X1');
  assert.equal(u5.unit, '');
  assert.equal(u5.source, 'uncertain');
});

test('Structural transforms: wide replicate columns -> long format, transpose, and multi-sheet group merge', () => {
  const wideCsv = `Time_min,Control_R1,Control_R2,Control_R3,DrugA_R1,DrugA_R2,DrugA_R3
0,10.0,10.4,9.8,10.2,9.9,10.1
15,12.1,11.8,12.5,24.6,25.2,23.9`;
  const wideTbl = parseCsvBytesToTables(new TextEncoder().encode(wideCsv), 'wide.csv', 'w')[0];
  const mp = inferWorksheetMapping(wideTbl);
  assert.equal(mp.layout, 'replicates_in_columns');
  assert.equal(mp.columns['Control_R1'].replicateGroupName, 'Control');
  assert.equal(mp.columns['DrugA_R3'].replicateGroupName, 'DrugA');

  const longTbl = transformReplicatesWideToLong(wideTbl, mp, 'Activity', 'U/mL');
  assert.equal(longTbl.rows.length, 12);
  assert.deepEqual(longTbl.columns, ['Time_min', 'Group', 'Replicate', 'Activity']);
  assert.equal(longTbl.mapping?.columns['Activity'].unit, 'U/mL');
  assert.equal(longTbl.mapping?.columns['Activity'].unitSource, 'user_confirmed');

  // Transpose
  const rowGroupsCsv = `Group,M1,M2,M3
Ctrl,5,6,7
Treat,12,14,13`;
  const rgTbl = parseCsvBytesToTables(new TextEncoder().encode(rowGroupsCsv), 'rg.csv', 'rg')[0];
  const transposed = transposeWorksheet(rgTbl);
  assert.deepEqual(transposed.columns, ['Variable', 'Ctrl', 'Treat']);
  assert.equal(transposed.rows.length, 3);
  assert.equal(transposed.rows[0].Ctrl, 5);
  assert.equal(transposed.rows[0].Treat, 12);

  // Merge separate worksheets as groups
  const sA = parseCsvBytesToTables(new TextEncoder().encode('Conc_mg_L,Yield_pct\n5,60\n10,72'), 'wb.xlsx', 'sa')[0];
  sA.sheetName = 'Control_Sheet';
  const sB = parseCsvBytesToTables(new TextEncoder().encode('Conc_mg_L,Yield_pct\n5,82\n10,94'), 'wb.xlsx', 'sb')[0];
  sB.sheetName = 'Catalyst_Sheet';
  const merged = mergeSheetsAsGroups([sA, sB], { [sA.id]: 'Control', [sB.id]: 'Catalyst' }, 'Combined Assay');
  assert.equal(merged.rows.length, 4);
  assert.equal(merged.columns[0], 'Experimental_Group');
  assert.equal(merged.rows[0].Experimental_Group, 'Control');
  assert.equal(merged.rows[3].Experimental_Group, 'Catalyst');
  assert.equal(merged.mapping?.layout, 'multi_sheet_groups');
});

test('Paired t-test, Wilcoxon signed-rank, Student t-test, and Bonferroni adjustment match exact statistics', () => {
  const pre = [12, 15, 14, 10, 18, 16, 13, 17];
  const post = [16, 20, 18, 14, 22, 19, 17, 22]; // diffs: +4,+5,+4,+4,+4,+3,+4,+5 (mean +4.125)
  const pt = pairedTTest(post, pre, 0.05);
  assert.equal(pt.n, 8);
  approx(pt.meanDiff, 4.125, 1e-6);
  assert.ok(pt.t > 15);
  assert.ok(pt.p < 1e-5);

  // Exact Wilcoxon signed-rank with all 8 positive diffs & no ties -> W- = 0, p = 2 / 2^8 = 1/128 = 0.0078125
  const wx = wilcoxonSignedRank(
    [11, 22, 33, 44, 55, 66, 77, 88],
    [10, 20, 30, 40, 50, 60, 70, 80]
  );
  approx(wx.p, 2 / 256, 1e-9, 'Exact two-sided Wilcoxon p for n=8 all positive');

  const st = studentTTest([10, 11, 12, 13, 14], [20, 21, 22, 23, 24]);
  approx(st.diff, -10, 1e-6);
  assert.equal(st.df, 8);
  assert.ok(st.p < 1e-4);

  const bonf = adjustPValuesExtended([0.01, 0.04, 0.5], 'bonferroni');
  approx(bonf[0], 0.03, 1e-9);
  approx(bonf[1], 0.12, 1e-9);
  approx(bonf[2], 1.0, 1e-9);
});

test('Guarded comparison blocks unconfirmed pairing/independence & missing pair ID, runs cleanly once established', () => {
  const csv = `Subject_ID,Arm,Response_pct
P1,Control,50
P2,Control,52
P3,Control,48
P4,Control,51
P5,Control,49
P6,Control,50
P1,Treated,72
P2,Treated,75
P3,Treated,70
P4,Treated,74
P5,Treated,71
P6,Treated,73`;
  const tbl = parseCsvBytesToTables(new TextEncoder().encode(csv), 'paired.csv', 'pr')[0];
  const mp = inferWorksheetMapping(tbl);

  // Default comparison has pairing='unknown' and independence='unknown' -> MUST block!
  const blocked = runGuardedComparison(tbl, mp, mp.comparisons[0], DEFAULT_SENSITIVITY);
  assert.equal(blocked.canRun, false);
  assert.ok(blocked.blockedReasons.length >= 2);

  // Set paired without pairIdColumn -> MUST still block!
  const missingPairId = {
    ...mp.comparisons[0],
    pairing: 'paired' as const,
    independence: 'repeated' as const,
    testChoice: 'paired_t' as const,
  };
  const blocked2 = runGuardedComparison(tbl, mp, missingPairId, DEFAULT_SENSITIVITY);
  assert.equal(blocked2.canRun, false);
  assert.ok(blocked2.blockedReasons.some((r) => /Identifier/i.test(r)));

  // Supply pairIdColumn -> runs exact paired t-test on 6 matched subjects!
  const validPaired = {
    ...missingPairId,
    pairIdColumn: 'Subject_ID',
    confirmed: true,
  };
  const res = runGuardedComparison(tbl, mp, validPaired, DEFAULT_SENSITIVITY);
  assert.equal(res.canRun, true);
  assert.equal(res.pairwise.length, 1);
  assert.equal(res.pairwise[0].n1, 6);
  assert.equal(res.pairwise[0].testUsed, 'Paired t-test');
  assert.ok(res.pairwise[0].rawP < 1e-5);
  assert.equal(res.pairwise[0].significant, true);

  const pubTbl = comparisonReportToScientificTable(res, validPaired, tbl.name);
  assert.equal(pubTbl.rows.length, 1);
  assert.ok(pubTbl.headers.length === 9);
});

test('Row-annotation group assignment & Tukey outlier masking work without mutating raw source rows', () => {
  const csv = `Sample,Value_mg_L
S1,10.1
S2,10.3
S3,9.9
S4,10.2
S5,95.0
S6,20.1
S7,20.4
S8,19.8
S9,20.2
S10,20.0`;
  const tbl = parseCsvBytesToTables(new TextEncoder().encode(csv), 'ann.csv', 'an')[0];
  const mp = inferWorksheetMapping(tbl);
  for (let i = 1; i <= 5; i++) {
    mp.rowAnnotations[i] = { rowIndex: i, group: 'Blank', isControl: true, source: 'user_confirmed' };
  }
  for (let i = 6; i <= 10; i++) {
    mp.rowAnnotations[i] = { rowIndex: i, group: 'Spiked', isControl: false, source: 'user_confirmed' };
  }
  const cmp = {
    ...mp.comparisons[0],
    groupingColumn: ROW_ANNOTATION_GROUP_KEY,
    selectedGroups: ['Blank', 'Spiked'],
    controlGroup: 'Blank',
    outcomeVariables: ['Value_mg_L'],
    pairing: 'unpaired' as const,
    independence: 'independent' as const,
    outlierStrategy: 'exclude_tukey_1_5' as const,
  };
  const res = runGuardedComparison(tbl, mp, cmp, DEFAULT_SENSITIVITY);
  assert.equal(res.canRun, true);
  assert.equal(res.excludedOutlierRows.length, 1);
  assert.deepEqual(res.excludedOutlierRows[0].rowIndices, [5]);
  // Verify raw source row 5 is untouched!
  assert.equal(tbl.rows[4].Value_mg_L, 95.0);
});

test('Validation report flags missing units, log10 <= 0 errors, and distinguishes auto vs confirmed fields', () => {
  const csv = `Group,MysteryCol,ZeroCol_mg_L
A,10,0
A,12,5
B,20,8
B,22,11`;
  const tbl = parseCsvBytesToTables(new TextEncoder().encode(csv), 'val.csv', 'vl')[0];
  const mp = inferWorksheetMapping(tbl);
  mp.chartConfig.yCol = 'ZeroCol_mg_L';
  mp.chartConfig.yScale = 'log10';

  const val = validateWorksheetMapping(tbl, mp);
  assert.equal(val.readyForAnalysis, false, 'Log10 with zero value should produce a blocking error');
  assert.ok(val.items.some((i) => i.category === 'units' && i.columnKey === 'MysteryCol'));
  assert.ok(val.items.some((i) => i.id === 'chart_logy' && i.severity === 'error'));

  const recs = recommendMappedChartTypes(tbl, mp);
  assert.ok(recs.some((r) => r.recommended));
});

test('Mapping templates save, export/import safely (resisting prototype pollution), assess compatibility, and apply across sheets', () => {
  const csv1 = `Batch,Voltage_V,Recovery_pct
Ctrl,20,55
Treat,40,88`;
  const csv2 = `batch,voltage_v,recovery_pct,Extra_Note
Ctrl,20,57,ok
Treat,40,91,ok`;
  const t1 = parseCsvBytesToTables(new TextEncoder().encode(csv1), 's1.csv', 's1')[0];
  const t2 = parseCsvBytesToTables(new TextEncoder().encode(csv2), 's2.csv', 's2')[0];

  const mp1 = inferWorksheetMapping(t1);
  mp1.columns['Recovery_pct'].displayName = 'Analyte Extraction Recovery';
  mp1.columns['Recovery_pct'].unit = '%';
  mp1.columns['Recovery_pct'].roleSource = 'user_confirmed';
  mp1.groups[0].color = '#D55E00';
  mp1.groups[0].displayLabel = 'Blank Control';
  mp1.groups[0].isControl = true;

  const tpl = createTemplateFromMapping(mp1, 'Standard EME Screening', 'Reusable EME column & colour map');
  const store = createMemStore();
  saveTemplatesList([tpl], store);
  const reloaded = loadSavedTemplates(store);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].name, 'Standard EME Screening');

  // JSON round-trip + prototype pollution resistance
  const json = serializeTemplateJson(tpl);
  const parsed = parseImportedTemplateJson(json);
  assert.equal(parsed[0].columns.length, 3);
  const polluted = JSON.stringify({
    name: 'Evil',
    columns: [
      { columnKey: '__proto__', displayName: 'bad', dataType: 'text', role: 'metadata', unit: '' },
      { columnKey: 'Voltage_V', displayName: 'Voltage', dataType: 'numerical', role: 'independent', unit: 'V' },
    ],
  });
  const clean = parseImportedTemplateJson(polluted);
  assert.equal(clean[0].columns.length, 1);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  // Compatibility & fuzzy case-insensitive apply to sheet 2
  const compat = assessTemplateCompatibility(tpl, t2);
  assert.equal(compat.compatible, true);
  assert.equal(compat.matchedColumns.length, 3);
  assert.equal(compat.scorePct, 75);

  const applied = applyTemplateToWorksheet(tpl, t2);
  assert.equal(applied.matchedCount, 3);
  assert.equal(applied.unmatchedCount, 1);
  assert.equal(applied.mapping.columns['recovery_pct'].displayName, 'Analyte Extraction Recovery');
  assert.equal(applied.mapping.groups.find((g) => g.name === 'Ctrl')?.color, '#D55E00');

  // Downstream StudyProject sync updates roleConfig & persistent groupPalette
  const dummyStudy = {
    id: 'st1',
    shortTitle: 'Demo',
    isBenchmark: false,
    createdAt: '',
    metadata: {
      title: 'Demo', authors: '', affiliation: '', discipline: 'Analytical Chemistry', studyDesign: '', abstract: '',
      keywords: [], objectives: [], instruments: [], independentVars: [], dependentVars: [], controlledVars: [],
      groups: [], statisticalMethods: [], equations: [], placeholdersFound: [], source: 'manual',
    },
    tables: [t1],
    activeTableId: t1.id,
    missingSlots: [],
    referenceFigures: [],
    discrepancies: [],
    roleConfig: { covariateCols: [], outcomeCols: [] },
  } as StudyProject;
  const synced = applyMappingToStudy(dummyStudy, t1.id, mp1);
  assert.equal(synced.roleConfig.groupCol, 'Batch');
  assert.ok(synced.roleConfig.outcomeCols.includes('Recovery_pct'));
  assert.equal(synced.groupPalette?.['Ctrl']?.color, '#D55E00');
});

test('Wilcoxon signed-rank computes all-pairs medianDiff with zeros and snaps IEEE-754 subtraction ties', () => {
  const wz = wilcoxonSignedRank(
    [10, 10, 10, 10, 12, 14, 16],
    [10, 10, 10, 10, 10, 10, 10]
  );
  assert.equal(wz.n, 3, 'Only 3 non-zero differences are ranked');
  assert.equal(wz.medianDiff, 0, 'All-pairs median difference of [0,0,0,0,2,4,6] must be 0');

  // 43.1 - 40.2 (2.8999999999999986) vs 12.9 - 10.0 (2.9000000000000004) are mathematically tied at 2.9
  const wFloat = wilcoxonSignedRank(
    [43.1, 12.9, 11, 12, 14, 15, 16, 17],
    [40.2, 10.0, 10, 10, 10, 10, 10, 10]
  );
  const wExact = wilcoxonSignedRank(
    [2.9, 2.9, 11, 12, 14, 15, 16, 17],
    [0, 0, 10, 10, 10, 10, 10, 10]
  );
  approx(wFloat.p, wExact.p, 1e-12, 'Float subtraction tie must match exact tie p-value');
  approx(wFloat.wPlus, wExact.wPlus, 1e-12);
});

test('Distribution-free Hodges–Lehmann CIs replace parametric CIs on non-parametric guarded comparisons', () => {
  // Exact boundary check: n1=3, n2=3 cannot achieve two-sided 95% CI (min p = 2/20 = 0.10)
  const tiny = hodgesLehmannTwoSample([1, 2, 3], [4, 5, 6], 0.05);
  assert.equal(tiny.method, 'unavailable');
  assert.ok(Number.isNaN(tiny.ciLow) && Number.isNaN(tiny.ciHigh));

  // n1=4, n2=4 achieves exact 95% CI (2/70 = 0.0286 <= 0.05): [min diff, max diff] = [-7, -1]
  const exact4 = hodgesLehmannTwoSample([1, 2, 3, 4], [5, 6, 7, 8], 0.05);
  assert.equal(exact4.method, 'exact');
  assert.equal(exact4.estimate, -4);
  assert.equal(exact4.ciLow, -7);
  assert.equal(exact4.ciHigh, -1);

  // Paired Wilcoxon exact boundary: m=5 cannot reach 95% CI (2/32 = 0.0625); m=6 can (2/64 = 0.03125)
  const p5 = hodgesLehmannPaired([1, 2, 3, 4, 5], 0.05);
  assert.equal(p5.method, 'unavailable');
  const p6 = hodgesLehmannPaired([1, 2, 3, 4, 5, 6], 0.05);
  assert.equal(p6.method, 'exact');
  assert.equal(p6.ciLow, 1);
  assert.equal(p6.ciHigh, 6);
  approx(p6.estimate, 3.5, 1e-12);

  // Skewed outlier dataset: auto-guarded Mann-Whitney must produce robust HL CI containing estimate
  const csv = [
    'Arm,Value',
    'Ctrl,1.0', 'Ctrl,1.1', 'Ctrl,1.2', 'Ctrl,1.3', 'Ctrl,1.4', 'Ctrl,1.5', 'Ctrl,1.6', 'Ctrl,1.7', 'Ctrl,1.8', 'Ctrl,500.0',
    'Treat,2.0', 'Treat,2.1', 'Treat,2.2', 'Treat,2.3', 'Treat,2.4', 'Treat,2.5', 'Treat,2.6', 'Treat,2.7', 'Treat,2.8', 'Treat,2.9',
  ].join('\n');
  const tbl = parseCsvBytesToTables(new TextEncoder().encode(csv), 'skew.csv', 'sk')[0];
  const mp = inferWorksheetMapping(tbl);
  const res = runGuardedComparison(
    tbl,
    mp,
    {
      ...mp.comparisons[0],
      pairing: 'unpaired',
      independence: 'independent',
      testChoice: 'auto_guarded',
      confirmed: true,
    },
    DEFAULT_SENSITIVITY
  );
  assert.equal(res.canRun, true);
  const r0 = res.pairwise[0];
  assert.equal(r0.testUsed, 'Mann–Whitney U');
  assert.equal(r0.estimateLabel, 'Hodges–Lehmann Δ');
  assert.ok(r0.ciLow <= r0.estimate && r0.estimate <= r0.ciHigh, 'Estimate must lie inside its CI');
  // Must NOT be distorted by the single 500.0 outlier like Welch's parametric CI (> +100)!
  assert.ok(r0.ciHigh < 5, `Robust HL upper CI should resist single outlier, got ${r0.ciHigh}`);
});

test('Paired guarded comparison averages duplicate pairIdColumn observations and warns transparently', () => {
  const csv = [
    'Subject,Time,Score',
    'S1,Pre,10',
    'S1,Pre,14',
    'S2,Pre,20',
    'S3,Pre,30',
    'S4,Pre,40',
    'S1,Post,20',
    'S1,Post,24',
    'S2,Post,25',
    'S3,Post,35',
    'S4,Post,45',
  ].join('\n');
  const tbl = parseCsvBytesToTables(new TextEncoder().encode(csv), 'dup_pair.csv', 'dp')[0];
  const mp = inferWorksheetMapping(tbl);
  const res = runGuardedComparison(
    tbl,
    mp,
    {
      ...mp.comparisons[0],
      groupingColumn: 'Time',
      selectedGroups: ['Pre', 'Post'],
      pairing: 'paired',
      independence: 'repeated',
      pairIdColumn: 'Subject',
      testChoice: 'paired_t',
      confirmed: true,
    },
    DEFAULT_SENSITIVITY
  );
  assert.equal(res.canRun, true);
  assert.equal(res.pairwise.length, 1);
  // S1 Pre avg = 12, Post avg = 22 -> diff = -10; S2..S4 diffs = -5 each -> mean = -25/4 = -6.25
  approx(res.pairwise[0].estimate, -6.25, 1e-9, 'Duplicate pair IDs averaged instead of overwritten');
  assert.ok(res.warnings.some((w) => /Duplicate "Subject"/i.test(w)), 'Warning emitted for duplicate pair IDs');
});

test('extractExplicitUnit distinguishes SI molarity (_mM/_uM/_nM/_pM) from length (_mm/_um/_nm) and zero-variance t-tests do not return p=1 for constant shift', () => {
  assert.equal(extractExplicitUnit('Analyte_uM').unit, 'µM');
  assert.equal(extractExplicitUnit('Pore_um').unit, 'µm');
  assert.equal(extractExplicitUnit('Buffer_mM').unit, 'mM');
  assert.equal(extractExplicitUnit('Length_mm').unit, 'mm');
  assert.equal(extractExplicitUnit('Conc_nM').unit, 'nM');
  assert.equal(extractExplicitUnit('Wavelength_nm').unit, 'nm');
  assert.equal(extractExplicitUnit('Trace_pM').unit, 'pM');

  const ptShift = pairedTTest([20, 30, 40], [10, 20, 30]);
  assert.equal(ptShift.t, Infinity);
  assert.equal(ptShift.p, 0);
  const ptZero = pairedTTest([10, 20, 30], [10, 20, 30]);
  assert.equal(ptZero.t, 0);
  assert.equal(ptZero.p, 1);

  const stShift = studentTTest([15, 15, 15], [5, 5, 5]);
  assert.equal(stShift.t, Infinity);
  assert.equal(stShift.p, 0);

  // reparseTableWithHeaderRow must also propagate dedicated unit row to chartConfig.yUnit
  const grid = [
    ['Title banner', '', ''],
    ['Group', 'Recovery', 'Conc'],
    ['', '%', 'µM'],
    ['Ctrl', '42', '1.2'],
    ['Treat', '85', '3.4'],
  ];
  const rawTbl = parseCsvBytesToTables(new TextEncoder().encode('Title banner\nGroup'), 'unit_sync.csv', 'us')[0];
  rawTbl.rawSheetGrid = grid;
  const reparsed = reparseTableWithHeaderRow(rawTbl, 1, [0], 2);
  const yCol = reparsed.mapping?.chartConfig.yCol;
  assert.ok(yCol && reparsed.mapping?.columns[yCol]?.unit);
  assert.equal(reparsed.mapping?.chartConfig.yUnit, reparsed.mapping?.columns[yCol].unit);
});


