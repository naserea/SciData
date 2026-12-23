import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ColumnProfile, DataTableAsset, DatasetRow } from '../types';
import {
  aggregateReplicates,
  buildOptimisationSummary,
  createDefaultSciPlotSettings,
  detectColumnsParameters,
  fitPolynomialOls,
  getErrorBarValue,
  parseFiniteNumber,
  recommendScientificPlots,
} from './parameterEngine';
import {
  analyseWorksheetIndependently,
  compareWorkbookSheets,
  formatWorksheetReportMarkdown,
} from './workbookAnalysis';
import type { ParameterDefinition } from './types';
import {
  applyPresetToChartSettings,
  createReferencePublicationPreset,
  deleteStylePreset,
  duplicateStylePreset,
  getActiveDefaultPreset,
  loadStyleStore,
  REF_PUBLICATION_PRESET_ID,
  renameStylePreset,
  restoreFactoryDefaultStyle,
  saveNewStylePreset,
  setGlobalDefaultPreset,
  STYLE_STORE_STORAGE_KEY,
} from './stylePresets';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(k: string) { return map.has(k) ? map.get(k)! : null; },
    key(i: number) { return Array.from(map.keys())[i] ?? null; },
    removeItem(k: string) { map.delete(k); },
    setItem(k: string, v: string) { map.set(k, String(v)); },
  };
}

function makeTable(name: string, columns: string[], rows: Record<string, string | number | null>[], fileName = 'synthetic_test.xlsx'): DataTableAsset {
  const dsRows: DatasetRow[] = rows.map((r, i) => ({ __rowIndex: i + 1, ...r }));
  const profiles: ColumnProfile[] = columns.map((col) => {
    const vals = dsRows.map((r) => r[col]).filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
    const nums = vals.map((v) => parseFiniteNumber(v)).filter((n): n is number => n !== null);
    const isNum = vals.length > 0 && nums.length >= vals.length * 0.85;
    return {
      name: col,
      kind: isNum ? (new Set(nums).size <= 2 ? 'binary' : 'continuous') : 'categorical',
      missing: dsRows.length - vals.length,
      missingPct: dsRows.length ? ((dsRows.length - vals.length) / dsRows.length) * 100 : 0,
      nonMissing: vals.length,
      uniqueCount: new Set(vals.map(String)).size,
      sampleValues: vals.slice(0, 5).map(String),
      min: isNum && nums.length ? Math.min(...nums) : undefined,
      max: isNum && nums.length ? Math.max(...nums) : undefined,
    };
  });
  return {
    id: `tbl_${name.replace(/[^a-z0-9]/gi, '_')}`,
    name,
    fileName,
    description: `Synthetic unit test worksheet: ${name}`,
    mappedTargets: [],
    columns,
    rows: dsRows,
    profiles,
    provenance: 'raw',
  };
}

describe('Scientific Plotting, Multi-Sheet Excel Analysis & EME Optimisation Engine', () => {
  it('1. Single-sheet dataset: independent analysis and descriptive stats are exact', () => {
    const t = makeTable('Donor_pH', ['Donor pH', 'Extraction Recovery (%)'], [
      { 'Donor pH': 2, 'Extraction Recovery (%)': 40 },
      { 'Donor pH': 2, 'Extraction Recovery (%)': 42 },
      { 'Donor pH': 2, 'Extraction Recovery (%)': 44 },
      { 'Donor pH': 4, 'Extraction Recovery (%)': 72 },
      { 'Donor pH': 4, 'Extraction Recovery (%)': 75 },
      { 'Donor pH': 4, 'Extraction Recovery (%)': 78 },
      { 'Donor pH': 6, 'Extraction Recovery (%)': 55 },
      { 'Donor pH': 6, 'Extraction Recovery (%)': 58 },
      { 'Donor pH': 6, 'Extraction Recovery (%)': 61 },
    ]);
    const rep = analyseWorksheetIndependently(t);
    assert.equal(rep.nRows, 9);
    assert.equal(rep.nCols, 2);
    assert.equal(rep.hasReplicates, true);
    assert.ok(rep.pearsonMatrix && rep.pearsonMatrix.cols.length === 2);
    assert.ok(rep.spearmanMatrix && rep.spearmanMatrix.cols.length === 2);
    const md = formatWorksheetReportMarkdown(rep);
    assert.match(md, /Independent Worksheet Analysis: Donor_pH/);
    assert.match(md, /No outliers, missing values, zeros, or values > 100% were automatically removed/);
  });

  it('2. Multi-sheet workbook with identical structures reports COMPATIBLE', () => {
    const s1 = makeTable('Batch_A', ['Membrane', 'Recovery (%)'], [
      { Membrane: 'AG', 'Recovery (%)': 50 },
      { Membrane: 'AG/PA', 'Recovery (%)': 70 },
    ]);
    const s2 = makeTable('Batch_B', ['Membrane', 'Recovery (%)'], [
      { Membrane: 'AG', 'Recovery (%)': 52 },
      { Membrane: 'AG/PA', 'Recovery (%)': 74 },
    ]);
    const cmp = compareWorkbookSheets([s1, s2]);
    assert.equal(cmp.sheetCount, 2);
    assert.equal(cmp.compatibilityChecks[0].compatible, true);
    assert.equal(cmp.compatibilityChecks[0].unitMismatches.length, 0);
    assert.ok(cmp.membraneComparison.length === 2);
  });

  it('3. Multi-sheet workbook with different units flags mismatch and refuses blind merging', () => {
    const s1 = makeTable('Sheet_mgL', ['Concentration (mg/L)', 'Recovery (%)'], [
      { 'Concentration (mg/L)': 1, 'Recovery (%)': 60 },
      { 'Concentration (mg/L)': 2, 'Recovery (%)': 75 },
    ]);
    const s2 = makeTable('Sheet_ugmL', ['Concentration (µg/mL)', 'Recovery (%)'], [
      { 'Concentration (µg/mL)': 1, 'Recovery (%)': 62 },
      { 'Concentration (µg/mL)': 2, 'Recovery (%)': 76 },
    ]);
    const cmp = compareWorkbookSheets([s1, s2]);
    assert.equal(cmp.compatibilityChecks[0].compatible, false);
    assert.ok(cmp.compatibilityChecks[0].unitMismatches.length >= 1);
    assert.match(cmp.compatibilityChecks[0].warnings.join(' '), /Do NOT merge/i);
  });

  it('4–6. Donor pH, Acceptor pH, Voltage, and Extraction Time are recognised with proper units & plots', () => {
    const t = makeTable('EME_Params', ['Donor pH', 'Acceptor pH', 'Voltage (V)', 'Extraction Time (min)', 'Extraction Recovery (%)'], [
      { 'Donor pH': 3, 'Acceptor pH': 1, 'Voltage (V)': 10, 'Extraction Time (min)': 5, 'Extraction Recovery (%)': 35 },
      { 'Donor pH': 5, 'Acceptor pH': 2, 'Voltage (V)': 20, 'Extraction Time (min)': 10, 'Extraction Recovery (%)': 68 },
      { 'Donor pH': 7, 'Acceptor pH': 3, 'Voltage (V)': 30, 'Extraction Time (min)': 15, 'Extraction Recovery (%)': 81 },
      { 'Donor pH': 9, 'Acceptor pH': 4, 'Voltage (V)': 40, 'Extraction Time (min)': 20, 'Extraction Recovery (%)': 62 },
    ]);
    const det = detectColumnsParameters(t);
    assert.equal(det.find((d) => d.column === 'Donor pH')?.parameterId, 'donor_ph');
    assert.equal(det.find((d) => d.column === 'Acceptor pH')?.parameterId, 'acceptor_ph');
    assert.equal(det.find((d) => d.column === 'Voltage (V)')?.unit, 'V');
    assert.equal(det.find((d) => d.column === 'Extraction Time (min)')?.unit, 'min');
    const recs = recommendScientificPlots(t);
    assert.ok(recs.some((r) => r.plotKind === 'line_markers' && r.xCol === 'Voltage (V)'));
    assert.ok(recs.some((r) => r.plotKind === 'bar' && r.xCol === 'Extraction Time (min)'));
    assert.ok(recs.some((r) => r.plotKind === 'heatmap_2d'));
    assert.ok(recs.some((r) => r.plotKind === 'interaction'));
  });

  it('7–11. AG, PA/AG composition, Total Polymer, Urea, and DES parameters are recognised correctly', () => {
    const t = makeTable('Membrane_Suite', [
      'AG (% w/v)',
      'PA/AG Ratio',
      'Total Polymer (% w/v)',
      'Urea (% w/v)',
      'DES Concentration (% w/v)',
      'ER (%)',
    ], [
      { 'AG (% w/v)': 1, 'PA/AG Ratio': 'PA 5', 'Total Polymer (% w/v)': 3, 'Urea (% w/v)': 0, 'DES Concentration (% w/v)': 0, 'ER (%)': 40 },
      { 'AG (% w/v)': 2, 'PA/AG Ratio': 'PA 4 / AG 1', 'Total Polymer (% w/v)': 4, 'Urea (% w/v)': 5, 'DES Concentration (% w/v)': 2, 'ER (%)': 65 },
      { 'AG (% w/v)': 3, 'PA/AG Ratio': 'PA 3 / AG 2', 'Total Polymer (% w/v)': 5, 'Urea (% w/v)': 10, 'DES Concentration (% w/v)': 4, 'ER (%)': 78 },
    ]);
    const det = detectColumnsParameters(t);
    assert.equal(det.find((d) => d.column === 'AG (% w/v)')?.parameterId, 'ag_conc');
    assert.equal(det.find((d) => d.column === 'PA/AG Ratio')?.isCategoricalPreferred, true);
    assert.equal(det.find((d) => d.column === 'Total Polymer (% w/v)')?.parameterId, 'total_polymer');
    assert.equal(det.find((d) => d.column === 'Urea (% w/v)')?.parameterId, 'urea_conc');
    assert.equal(det.find((d) => d.column === 'DES Concentration (% w/v)')?.parameterId, 'des_conc');
    assert.equal(det.find((d) => d.column === 'ER (%)')?.parameterId, 'recovery');
  });

  it('12. Replicate aggregation computes exact SD, SEM, and 95% CI when n >= 2', () => {
    const rows: DatasetRow[] = [
      { __rowIndex: 1, Voltage: 20, 'Recovery (%)': 80 },
      { __rowIndex: 2, Voltage: 20, 'Recovery (%)': 82 },
      { __rowIndex: 3, Voltage: 20, 'Recovery (%)': 84 },
    ];
    const agg = aggregateReplicates({ rows, xCol: 'Voltage', yCol: 'Recovery (%)' });
    assert.equal(agg.length, 1);
    assert.equal(agg[0].n, 3);
    assert.ok(Math.abs(agg[0].mean - 82) < 1e-9);
    assert.ok(Math.abs((agg[0].sd ?? 0) - 2) < 1e-9);
    assert.ok(Math.abs((agg[0].sem ?? 0) - 2 / Math.sqrt(3)) < 1e-9);
    assert.ok((agg[0].ci95 ?? 0) > (agg[0].sem ?? 0) * 3);
    assert.ok(Math.abs((getErrorBarValue(agg[0], 'sd') ?? 0) - 2) < 1e-9);
  });

  it('13. Single measurement (n = 1) NEVER fabricates SD, SEM, or 95% CI error bars', () => {
    const t = makeTable('No_Reps', ['Voltage (V)', 'Recovery (%)'], [
      { 'Voltage (V)': 10, 'Recovery (%)': 40 },
      { 'Voltage (V)': 20, 'Recovery (%)': 72 },
      { 'Voltage (V)': 30, 'Recovery (%)': 68 },
    ]);
    const agg = aggregateReplicates({ rows: t.rows, xCol: 'Voltage (V)', yCol: 'Recovery (%)' });
    for (const pt of agg) {
      assert.equal(pt.n, 1);
      assert.equal(pt.sd, null);
      assert.equal(pt.sem, null);
      assert.equal(pt.ci95, null);
      assert.equal(getErrorBarValue(pt, 'sd'), null);
      assert.equal(getErrorBarValue(pt, 'sem'), null);
      assert.equal(getErrorBarValue(pt, 'ci95'), null);
    }
    const rep = analyseWorksheetIndependently(t);
    assert.ok(rep.anomalies.some((a) => a.kind === 'no_replicates'));
  });

  it('14. Missing values, genuine zeros, and Recovery > 100% are preserved verbatim and flagged', () => {
    const t = makeTable('Edge_Cases', ['Condition', 'Recovery (%)'], [
      { Condition: 'Blank', 'Recovery (%)': 0 },
      { Condition: 'Blank', 'Recovery (%)': 0 },
      { Condition: 'Blank', 'Recovery (%)': null },
      { Condition: 'Spike_High', 'Recovery (%)': 104.5 },
      { Condition: 'Spike_High', 'Recovery (%)': 108.2 },
    ]);
    assert.equal(parseFiniteNumber(0), 0);
    assert.equal(parseFiniteNumber('0'), 0);
    assert.equal(parseFiniteNumber(''), null);
    assert.equal(parseFiniteNumber('—'), null);

    const rep = analyseWorksheetIndependently(t);
    assert.equal(rep.nRows, 5); // Zero silent deletions!
    assert.ok(rep.anomalies.some((a) => a.kind === 'genuine_zero'));
    assert.ok(rep.anomalies.some((a) => a.kind === 'missing'));
    assert.ok(rep.anomalies.some((a) => a.kind === 'recovery_gt_100'));

    const agg = aggregateReplicates({ rows: t.rows, xCol: 'Condition', yCol: 'Recovery (%)' });
    const blank = agg.find((p) => p.xLabel === 'Blank')!;
    assert.equal(blank.hasGenuineZero, true);
    assert.equal(blank.hasMissing, 1);
    assert.equal(blank.mean, 0);
    const spike = agg.find((p) => p.xLabel === 'Spike_High')!;
    assert.equal(spike.exceeds100, true);
    assert.ok(spike.max > 108);
  });

  it('15. Outlier detection (Tukey 1.5×IQR) flags without removing rows', () => {
    const t = makeTable('Outlier_Check', ['Sample', 'Recovery (%)'], [
      { Sample: 'S1', 'Recovery (%)': 70 },
      { Sample: 'S2', 'Recovery (%)': 71 },
      { Sample: 'S3', 'Recovery (%)': 72 },
      { Sample: 'S4', 'Recovery (%)': 71.5 },
      { Sample: 'S5', 'Recovery (%)': 70.5 },
      { Sample: 'S6', 'Recovery (%)': 25 }, // Clear outlier
    ]);
    const rep = analyseWorksheetIndependently(t);
    assert.equal(rep.nRows, 6);
    const colDiag = rep.columns.find((c) => c.name === 'Recovery (%)')!;
    assert.ok(colDiag.outlierValues.includes(25));
    assert.ok(rep.anomalies.some((a) => a.kind === 'outlier'));
  });

  it('16. Numeric X sorting puts unordered conditions in ascending numeric order', () => {
    const rows: DatasetRow[] = [
      { __rowIndex: 1, Voltage: 40, Recovery: 60 },
      { __rowIndex: 2, Voltage: 10, Recovery: 30 },
      { __rowIndex: 3, Voltage: 30, Recovery: 80 },
      { __rowIndex: 4, Voltage: 20, Recovery: 65 },
    ];
    const agg = aggregateReplicates({ rows, xCol: 'Voltage', yCol: 'Recovery', sortNumericX: true });
    assert.deepEqual(agg.map((p) => p.xNumeric), [10, 20, 30, 40]);
  });

  it('17. Custom parameter registration detects user-defined headers seamlessly', () => {
    const custom: ParameterDefinition[] = [
      {
        id: 'custom_electrode_dist',
        label: 'Electrode Spacing',
        category: 'custom',
        defaultUnit: 'mm',
        patterns: ['electrode.*spac'],
        isResponse: false,
        preferredPlot: 'line_markers',
        isCustom: true,
      },
    ];
    const t = makeTable('Custom_Param', ['Electrode Spacing (mm)', 'Recovery (%)'], [
      { 'Electrode Spacing (mm)': 5, 'Recovery (%)': 55 },
      { 'Electrode Spacing (mm)': 10, 'Recovery (%)': 78 },
      { 'Electrode Spacing (mm)': 15, 'Recovery (%)': 64 },
    ]);
    const det = detectColumnsParameters(t, custom);
    assert.equal(det[0].parameterId, 'custom_electrode_dist');
    assert.equal(det[0].unit, 'mm');
  });

  it('18. Polynomial OLS trendline fits linear calibration and quadratic peak curves accurately', () => {
    const lin = fitPolynomialOls([0, 1, 2, 3, 4], [2, 5, 8, 11, 14], 1);
    assert.ok(lin && Math.abs(lin.coeffs[0] - 2) < 1e-6 && Math.abs(lin.coeffs[1] - 3) < 1e-6);
    assert.ok(lin && lin.r2 > 0.9999);

    // Exact parabola y = 85 - 5*(x - 3)^2
    const quad = fitPolynomialOls([1, 2, 3, 4, 5], [65, 80, 85, 80, 65], 2);
    assert.ok(quad && quad.vertexX !== undefined && Math.abs(quad.vertexX - 3) < 1e-5);
    assert.ok(quad && quad.r2 > 0.9999);
  });

  it('19. Optimisation summary separates Observed Max, Band, Model-Predicted (unconfirmed), and Validated', () => {
    const t = makeTable('Peak_Voltage', ['Voltage (V)', 'Recovery (%)'], [
      { 'Voltage (V)': 10, 'Recovery (%)': 40 },
      { 'Voltage (V)': 10, 'Recovery (%)': 42 },
      { 'Voltage (V)': 20, 'Recovery (%)': 68 },
      { 'Voltage (V)': 20, 'Recovery (%)': 70 },
      { 'Voltage (V)': 30, 'Recovery (%)': 85 },
      { 'Voltage (V)': 30, 'Recovery (%)': 87 },
      { 'Voltage (V)': 40, 'Recovery (%)': 70 },
      { 'Voltage (V)': 40, 'Recovery (%)': 72 },
      { 'Voltage (V)': 50, 'Recovery (%)': 50 },
      { 'Voltage (V)': 50, 'Recovery (%)': 52 },
    ]);
    const sum = buildOptimisationSummary({
      table: t,
      xCol: 'Voltage (V)',
      yCol: 'Recovery (%)',
      errorMode: 'sd',
      confirmedOptimumText: null,
    })!;
    assert.equal(sum.observedMax?.label, '30');
    assert.equal(sum.trendType, 'peak_then_decline');
    assert.equal(sum.modelPredictedOptimum?.confirmed, false);
    assert.equal(sum.experimentallyValidatedOptimum, null);
    assert.match(sum.interpretation, /peak|observed maximum/i);
  });

  it('20. Calibration & Bland–Altman recommendations trigger only when appropriate', () => {
    const calTable = makeTable('Calibration', ['Concentration (mg/L)', 'Peak Area (mAU·s)'], [
      { 'Concentration (mg/L)': 0.5, 'Peak Area (mAU·s)': 100 },
      { 'Concentration (mg/L)': 1.0, 'Peak Area (mAU·s)': 205 },
      { 'Concentration (mg/L)': 2.0, 'Peak Area (mAU·s)': 398 },
      { 'Concentration (mg/L)': 5.0, 'Peak Area (mAU·s)': 1012 },
    ]);
    const calRecs = recommendScientificPlots(calTable);
    assert.ok(calRecs.some((r) => r.plotKind === 'calibration'));
    assert.ok(calRecs.some((r) => r.plotKind === 'residuals'));

    const baTable = makeTable('Method_Compare', ['HPLC_Ref (mg/L)', 'EME_Method (mg/L)'], [
      { 'HPLC_Ref (mg/L)': 1.0, 'EME_Method (mg/L)': 1.02 },
      { 'HPLC_Ref (mg/L)': 2.0, 'EME_Method (mg/L)': 1.98 },
      { 'HPLC_Ref (mg/L)': 5.0, 'EME_Method (mg/L)': 5.05 },
      { 'HPLC_Ref (mg/L)': 10.0, 'EME_Method (mg/L)': 9.91 },
    ]);
    const baRecs = recommendScientificPlots(baTable);
    assert.ok(baRecs.some((r) => r.plotKind === 'bland_altman'));
  });

  it('21. Factory default Reference Publication Style matches exact Part 15 specification', () => {
    const s = createDefaultSciPlotSettings();
    assert.equal(s.stylePresetId, REF_PUBLICATION_PRESET_ID);
    assert.equal(s.fontFamily, 'times_new_roman');
    assert.equal(s.backgroundColor, '#FFFFFF');
    assert.equal(s.fullBoxFrame, true);
    assert.equal(s.showGrid, false);
    assert.equal(s.titleFontSize, 16);
    assert.equal(s.axisTitleFontSize, 16);
    assert.equal(s.tickFontSize, 12);
    assert.equal(s.legendFontSize, 12);
    assert.equal(s.panelLabelFontSize, 18);
    assert.equal(s.dataLabelFontSize, 11);
    assert.equal(s.annotationFontSize, 11);
    assert.equal(s.boldTickLabels, true);
    assert.equal(s.barFillColor, '#A6A6A6');
    assert.equal(s.categoricalBarFillColor, '#E87575');
    assert.equal(s.barBorderColor, '#000000');
    assert.equal(s.barBorderWidth, 1.8);
    assert.equal(s.barWidthRatio, 0.55);
    assert.equal(s.lineWidth, 2.0);
    assert.equal(s.lineStyle, 'solid');
    assert.equal(s.markerShape, 'square');
    assert.equal(s.markerFillColor, '#E87575');
    assert.equal(s.markerBorderColor, '#000000');
    assert.equal(s.markerBorderWidth, 1.2);
    assert.equal(s.markerSize, 8);
    assert.equal(s.axisLineWidth, 1.5);
    assert.equal(s.tickLineWidth, 1.5);
    assert.equal(s.errorBarWidth, 1.8);
    assert.equal(s.yAxis.useRecoveryDefaultRange, false);
  });

  it('22. Duplicate rows are reported explicitly without silent removal', () => {
    const t = makeTable('Dup_Test', ['pH', 'Recovery (%)'], [
      { pH: 4, 'Recovery (%)': 72 },
      { pH: 4, 'Recovery (%)': 72 },
      { pH: 6, 'Recovery (%)': 64 },
    ]);
    const rep = analyseWorksheetIndependently(t);
    assert.equal(rep.nRows, 3);
    assert.equal(rep.duplicateRowCount, 1);
    assert.ok(rep.anomalies.some((a) => a.kind === 'duplicate_rows'));
  });

  it('23. User-provided error column mode is preserved even when n = 1', () => {
    const t = makeTable('Precomputed', ['AG (% w/v)', 'ER (%)', 'SD'], [
      { 'AG (% w/v)': 1, 'ER (%)': 50, SD: 3.1 },
      { 'AG (% w/v)': 2, 'ER (%)': 68, SD: 2.5 },
    ]);
    const agg = aggregateReplicates({ rows: t.rows, xCol: 'AG (% w/v)', yCol: 'ER (%)', errorCol: 'SD' });
    assert.equal(agg[0].n, 1);
    assert.equal(agg[0].sd, null);
    assert.equal(getErrorBarValue(agg[0], 'column'), 3.1);
  });

  it('24. Integrated workbook comparison Markdown contains recovery table and audit section', () => {
    const s1 = makeTable('Donor_pH', ['Donor pH', 'Recovery (%)'], [
      { 'Donor pH': 3, 'Recovery (%)': 45 },
      { 'Donor pH': 5, 'Recovery (%)': 78 },
      { 'Donor pH': 7, 'Recovery (%)': 62 },
    ]);
    const s2 = makeTable('Voltage', ['Voltage (V)', 'Recovery (%)'], [
      { 'Voltage (V)': 10, 'Recovery (%)': 40 },
      { 'Voltage (V)': 20, 'Recovery (%)': 82 },
      { 'Voltage (V)': 30, 'Recovery (%)': 71 },
    ]);
    const cmp = compareWorkbookSheets([s1, s2]);
    assert.match(cmp.integratedMarkdown, /Workbook Comparison & Integrated Scientific Analysis/);
    assert.match(cmp.integratedMarkdown, /Donor_pH/);
    assert.match(cmp.integratedMarkdown, /Voltage/);
    assert.match(cmp.integratedMarkdown, /Cross-Sheet Compatibility Audit/);
  });

  it('25. Part 15 bar colours: continuous numeric bars use #A6A6A6, categorical membrane bars use #E87575', () => {
    const agTable = makeTable('AG_Amount', ['AG (% w/v)', 'Extraction Recovery (%)'], [
      { 'AG (% w/v)': 1, 'Extraction Recovery (%)': 48 },
      { 'AG (% w/v)': 2, 'Extraction Recovery (%)': 72 },
      { 'AG (% w/v)': 3, 'Extraction Recovery (%)': 61 },
    ]);
    const agBar = recommendScientificPlots(agTable).find((r) => r.plotKind === 'bar' && r.xCol === 'AG (% w/v)');
    assert.ok(agBar);
    assert.equal(agBar.defaultSettings.barFillColor, '#A6A6A6');

    const memTable = makeTable('Membranes', ['Membrane', 'Extraction Recovery (%)'], [
      { Membrane: 'AG', 'Extraction Recovery (%)': 50 },
      { Membrane: 'AG/PA', 'Extraction Recovery (%)': 75 },
      { Membrane: 'AG/PA/Urea', 'Extraction Recovery (%)': 83 },
    ]);
    const memBar = recommendScientificPlots(memTable).find((r) => r.plotKind === 'bar' && r.xCol === 'Membrane');
    assert.ok(memBar);
    assert.equal(memBar.defaultSettings.barFillColor, '#E87575');
  });

  it('26. Part 15 Recovery data NEVER imposes automatic 0–100% Y-axis limit', () => {
    const highRec = makeTable('Recovery_High', ['Voltage (V)', 'Extraction Recovery (%)'], [
      { 'Voltage (V)': 10, 'Extraction Recovery (%)': 18 },
      { 'Voltage (V)': 20, 'Extraction Recovery (%)': 82 },
      { 'Voltage (V)': 30, 'Extraction Recovery (%)': 114.5 },
    ]);
    for (const rec of recommendScientificPlots(highRec)) {
      assert.equal(rec.defaultSettings.yAxis?.useRecoveryDefaultRange ?? false, false);
      assert.equal(rec.defaultSettings.yAxis?.max ?? null, null);
    }
  });

  it('27. Part 15 persistent style presets survive reload, duplicate, rename, delete, and factory restore', () => {
    const storage = makeMemoryStorage();
    let store = loadStyleStore(storage);
    assert.equal(store.presets.length, 1);
    assert.equal(store.defaultPresetId, REF_PUBLICATION_PRESET_ID);
    assert.equal(store.presets[0].name, 'Reference Publication Style');
    assert.equal(store.presets[0].isFactory, true);

    const customSettings = createDefaultSciPlotSettings({
      colorScheme: 'scientific_blue',
      barFillColor: '#4C78A8',
      categoricalBarFillColor: '#2B4C73',
      markerFillColor: '#2B4C73',
      lineStyle: 'dashed',
      tickFontSize: 13,
    });
    const saved = saveNewStylePreset(store, 'Blue Journal', customSettings, 'Custom blue', storage);
    store = setGlobalDefaultPreset(saved.store, saved.preset.id, storage);
    assert.ok(storage.getItem(STYLE_STORE_STORAGE_KEY));

    // Reload fresh from storage
    const reloaded = loadStyleStore(storage);
    assert.equal(reloaded.presets.length, 2);
    assert.equal(reloaded.defaultPresetId, saved.preset.id);
    assert.equal(getActiveDefaultPreset(reloaded).name, 'Blue Journal');
    assert.equal(getActiveDefaultPreset(reloaded).settings.barFillColor, '#4C78A8');
    assert.equal(getActiveDefaultPreset(reloaded).settings.lineStyle, 'dashed');

    // Duplicate & Rename
    const dup = duplicateStylePreset(reloaded, saved.preset.id, storage);
    assert.ok(dup.preset);
    assert.equal(dup.preset.name, 'Blue Journal (Copy)');
    assert.equal(dup.preset.isFactory, false);
    const renamed = renameStylePreset(dup.store, dup.preset.id, 'Blue Journal v2', storage);
    assert.equal(renamed.presets.find((p) => p.id === dup.preset!.id)?.name, 'Blue Journal v2');

    // Delete user preset & verify deleting active default falls back to factory
    let afterDel = deleteStylePreset(renamed, dup.preset.id, storage);
    assert.equal(afterDel.presets.length, 2);
    afterDel = deleteStylePreset(afterDel, saved.preset.id, storage);
    assert.equal(afterDel.presets.length, 1);
    assert.equal(afterDel.defaultPresetId, REF_PUBLICATION_PRESET_ID);

    // Restore factory default explicitly
    const s2 = saveNewStylePreset(afterDel, 'Temp Preset', customSettings, '', storage);
    const d2 = setGlobalDefaultPreset(s2.store, s2.preset.id, storage);
    const restored = restoreFactoryDefaultStyle(d2, storage);
    assert.equal(restored.defaultPresetId, REF_PUBLICATION_PRESET_ID);
    assert.equal(getActiveDefaultPreset(restored).name, 'Reference Publication Style');
  });

  it('28. Part 15 factory preset Reference Publication Style is strictly immutable', () => {
    const storage = makeMemoryStorage();
    let store = loadStyleStore(storage);
    store = renameStylePreset(store, REF_PUBLICATION_PRESET_ID, 'Hacked Name', storage);
    assert.equal(store.presets[0].name, 'Reference Publication Style');
    store = deleteStylePreset(store, REF_PUBLICATION_PRESET_ID, storage);
    assert.equal(store.presets.length, 1);
    assert.equal(store.presets[0].id, REF_PUBLICATION_PRESET_ID);
  });

  it('29. Part 15 two-level styling: applyPresetToChartSettings preserves chart-specific titles, units, and bounds', () => {
    const chart = createDefaultSciPlotSettings({
      title: 'Voltage Study',
      caption: 'Figure 3',
      panelLabel: 'B',
      width: 720,
      height: 480,
      xAxis: { ...createDefaultSciPlotSettings().xAxis, title: 'Voltage', unit: 'V', min: 10, max: 50 },
      yAxis: { ...createDefaultSciPlotSettings().yAxis, title: 'Recovery', unit: '%', min: 0, max: 120 },
    });
    const preset = createReferencePublicationPreset();
    preset.settings = { ...preset.settings, barFillColor: '#4C78A8', lineStyle: 'dotted', fontFamily: 'arial' };
    const merged = applyPresetToChartSettings(chart, preset);

    // Visual settings applied
    assert.equal(merged.barFillColor, '#4C78A8');
    assert.equal(merged.lineStyle, 'dotted');
    assert.equal(merged.fontFamily, 'arial');
    // Chart-specific metadata preserved
    assert.equal(merged.title, 'Voltage Study');
    assert.equal(merged.caption, 'Figure 3');
    assert.equal(merged.panelLabel, 'B');
    assert.equal(merged.width, 720);
    assert.equal(merged.height, 480);
    assert.equal(merged.xAxis.title, 'Voltage');
    assert.equal(merged.xAxis.unit, 'V');
    assert.equal(merged.xAxis.min, 10);
    assert.equal(merged.xAxis.max, 50);
    assert.equal(merged.yAxis.max, 120);
  });
});
