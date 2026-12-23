/**
 * Comprehensive Multi-Sheet Excel Analysis & Workbook Comparison Engine.
 *
 * Responsibilities:
 * 1. Independent Sheet Analysis Engine:
 *    - Observation/variable counts, column types, missing values, exact duplicates
 *    - Descriptive stats (mean, median, SD, variance, min, max, Q1, Q3, CV%)
 *    - Pearson & Spearman correlation matrices
 *    - Tukey IQR outlier flags & experimental anomalies (Recovery > 100%, genuine zeros,
 *      negative values, constant columns, single-measurement conditions)
 *    - Preserves all raw rows (ZERO silent removals!)
 *    - Exports independent worksheet scientific reports (Markdown)
 *
 * 2. Workbook Comparison & Integrated Analysis Engine:
 *    - Checks cross-sheet variable, unit, response, and context compatibility
 *    - Refuses to blindly merge incompatible measurements
 *    - Produces comparative recovery summaries, membrane formulation matrices,
 *      and integrated multi-sheet Markdown reports.
 */

import { mean, pearsonR, sd, spearmanCorr } from '../stats/tests';
import { quantileType7 } from '../ingest/csvParser';
import type { DataTableAsset } from '../types';
import {
  cleanAxisBaseTitle,
  detectColumnsParameters,
  extractUnitFromHeader,
  parseFiniteNumber,
  recommendScientificPlots,
} from './parameterEngine';
import type {
  AnomalyFlag,
  ColumnDiagnostic,
  ParameterDefinition,
  SheetAnalysisReport,
  SheetCompatibilityCheck,
  WorkbookComparisonReport,
} from './types';

function computeCorrelationMatrix(
  table: DataTableAsset,
  numCols: string[],
  method: 'pearson' | 'spearman'
): { cols: string[]; values: number[][] } | null {
  if (numCols.length < 2) return null;
  const cols = numCols.slice(0, 12);
  const matrix: number[][] = cols.map(() => cols.map(() => NaN));

  for (let i = 0; i < cols.length; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < cols.length; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const r of table.rows) {
        const x = parseFiniteNumber(r[cols[i]]);
        const y = parseFiniteNumber(r[cols[j]]);
        if (x !== null && y !== null) {
          xs.push(x);
          ys.push(y);
        }
      }
      if (xs.length >= 3) {
        const val = method === 'pearson' ? pearsonR(xs, ys) : xs.length >= 4 ? spearmanCorr(xs, ys).rho : NaN;
        matrix[i][j] = Number.isFinite(val) ? val : NaN;
        matrix[j][i] = matrix[i][j];
      }
    }
  }
  return { cols, values: matrix };
}

export function analyseWorksheetIndependently(
  table: DataTableAsset,
  customParams: ParameterDefinition[] = []
): SheetAnalysisReport {
  const detected = detectColumnsParameters(table, customParams);
  const anomalies: AnomalyFlag[] = [];
  const columns: ColumnDiagnostic[] = [];
  let totalMissingCells = 0;

  for (const col of table.columns) {
    const det = detected.find((d) => d.column === col);
    const prof = table.profiles.find((p) => p.name === col);
    const nums: { idx: number; val: number }[] = [];
    const nonEmptyStrs: string[] = [];
    let nMissing = 0;

    for (const r of table.rows) {
      const raw = r[col];
      if (raw === null || raw === undefined || String(raw).trim() === '') {
        nMissing++;
        continue;
      }
      nonEmptyStrs.push(String(raw).trim());
      const num = parseFiniteNumber(raw);
      if (num !== null) nums.push({ idx: r.__rowIndex, val: num });
    }
    totalMissingCells += nMissing;

    const inferredType: ColumnDiagnostic['inferredType'] =
      nonEmptyStrs.length === 0
        ? 'empty'
        : nums.length >= nonEmptyStrs.length * 0.85 && nums.length > 0
        ? new Set(nums.map((x) => x.val)).size <= 2
          ? 'binary'
          : 'numeric'
        : new Set(nonEmptyStrs).size <= 2
        ? 'binary'
        : new Set(nonEmptyStrs).size <= Math.max(20, table.rows.length * 0.5)
        ? 'categorical'
        : 'text';

    const vals = nums.map((x) => x.val);
    const sorted = [...vals].sort((a, b) => a - b);
    const isNum = inferredType === 'numeric' || (inferredType === 'binary' && nums.length === nonEmptyStrs.length);
    const m = isNum && vals.length > 0 ? mean(vals) : null;
    const med = isNum && sorted.length > 0 ? quantileType7(sorted, 0.5) : null;
    const q1 = isNum && sorted.length > 0 ? quantileType7(sorted, 0.25) : null;
    const q3 = isNum && sorted.length > 0 ? quantileType7(sorted, 0.75) : null;
    const s = isNum && vals.length >= 2 ? sd(vals) : null;
    const variance = s !== null ? s * s : null;
    const cvPct = s !== null && m !== null && Math.abs(m) > 1e-12 ? (s / Math.abs(m)) * 100 : null;
    const nGenuineZero = isNum ? vals.filter((v) => v === 0).length : 0;
    const nNegative = isNum ? vals.filter((v) => v < 0).length : 0;
    const isRecoveryLike = /recov|er\b|%/i.test(col + ' ' + (det?.unit ?? ''));
    const nAbove100 = isNum && isRecoveryLike ? vals.filter((v) => v > 100).length : 0;

    let outlierIndices: number[] = [];
    let outlierValues: number[] = [];
    if (isNum && vals.length >= 4 && q1 !== null && q3 !== null) {
      const iqr = q3 - q1;
      const lo = q1 - 1.5 * iqr;
      const hi = q3 + 1.5 * iqr;
      const flagged = nums.filter((x) => x.val < lo || x.val > hi);
      outlierIndices = flagged.map((f) => f.idx);
      outlierValues = flagged.map((f) => f.val);
    }

    const unit = det?.unit || extractUnitFromHeader(col, '');

    columns.push({
      name: col,
      inferredType,
      unit,
      nValid: nonEmptyStrs.length,
      nMissing,
      missingPct: table.rows.length > 0 ? (nMissing / table.rows.length) * 100 : 0,
      nUnique: new Set(nonEmptyStrs).size,
      nGenuineZero,
      nNegative,
      nAbove100,
      mean: m,
      median: med,
      sd: s,
      variance,
      min: sorted.length > 0 && isNum ? sorted[0] : null,
      max: sorted.length > 0 && isNum ? sorted[sorted.length - 1] : null,
      q1,
      q3,
      cvPct,
      outlierIndices,
      outlierValues,
    });

    if (nMissing > 0) {
      anomalies.push({
        severity: nMissing / Math.max(1, table.rows.length) > 0.2 ? 'warning' : 'info',
        column: col,
        kind: 'missing',
        message: `${nMissing} missing value(s) (${((nMissing / Math.max(1, table.rows.length)) * 100).toFixed(1)}%) — retained verbatim.`,
      });
    }
    if (outlierIndices.length > 0) {
      anomalies.push({
        severity: 'warning',
        column: col,
        kind: 'outlier',
        message: `${outlierIndices.length} potential outlier(s) detected by Tukey 1.5×IQR rule (rows ${outlierIndices.slice(0, 6).join(', ')}). Not removed automatically.`,
        rowIndices: outlierIndices,
      });
    }
    if (nAbove100 > 0) {
      anomalies.push({
        severity: 'warning',
        column: col,
        kind: 'recovery_gt_100',
        message: `${nAbove100} value(s) exceed 100% — preserved verbatim; check matrix enhancement or calibration scaling.`,
      });
    }
    if (nGenuineZero > 0 && isNum) {
      anomalies.push({
        severity: 'info',
        column: col,
        kind: 'genuine_zero',
        message: `${nGenuineZero} genuine zero value(s) detected and preserved (distinct from missing cells).`,
      });
    }
    if (nNegative > 0 && /recov|conc|vol|time|volt|ef\b|area|absorb/i.test(col)) {
      anomalies.push({
        severity: 'warning',
        column: col,
        kind: 'negative_value',
        message: `${nNegative} negative measurement(s) detected in typically non-negative variable "${col}".`,
      });
    }
    if (prof && isNum && prof.uniqueCount <= 1 && vals.length > 1) {
      anomalies.push({
        severity: 'info',
        column: col,
        kind: 'constant_col',
        message: `Column "${col}" is constant (zero variance) across all ${vals.length} rows.`,
      });
    }
  }

  // Exact duplicate rows check (ignoring __rowIndex)
  const seen = new Map<string, number>();
  const duplicateRowPairs: [number, number][] = [];
  for (const r of table.rows) {
    const sig = JSON.stringify(table.columns.map((c) => r[c] ?? null));
    if (seen.has(sig)) {
      duplicateRowPairs.push([seen.get(sig)!, r.__rowIndex]);
    } else {
      seen.set(sig, r.__rowIndex);
    }
  }
  if (duplicateRowPairs.length > 0) {
    anomalies.push({
      severity: 'info',
      column: '(all columns)',
      kind: 'duplicate_rows',
      message: `${duplicateRowPairs.length} exact duplicate row pair(s) found (e.g. rows ${duplicateRowPairs[0][0]} & ${duplicateRowPairs[0][1]}). Preserved unless excluded by user.`,
    });
  }

  const numericColumns = columns
    .filter((c) => c.inferredType === 'numeric' || (c.inferredType === 'binary' && c.mean !== null))
    .map((c) => c.name);
  const categoricalColumns = columns
    .filter((c) => c.inferredType === 'categorical' || (c.inferredType === 'binary' && c.mean === null))
    .map((c) => c.name);

  const pearsonMatrix = computeCorrelationMatrix(table, numericColumns, 'pearson');
  const spearmanMatrix = computeCorrelationMatrix(table, numericColumns, 'spearman');
  const recommendations = recommendScientificPlots(table, customParams);

  const indepNumeric = detected.filter(
    (d) =>
      d.dataKind === 'numeric' &&
      !d.isCategoricalPreferred &&
      (d.role === 'independent' || d.role === 'unknown')
  );
  const isMultiFactor = indepNumeric.length >= 2;
  const isCalibrationLike =
    detected.some((d) => d.parameterId === 'sample_conc') &&
    detected.some((d) => d.parameterId === 'peak_area');
  const isMethodComparisonLike = recommendations.some((r) => r.plotKind === 'bland_altman');

  // Determine whether replicates exist across any primary independent parameter
  let hasReplicates = false;
  const primaryIndep = detected.find((d) => d.role === 'independent');
  if (primaryIndep) {
    const counts = new Map<string, number>();
    for (const r of table.rows) {
      const k = String(r[primaryIndep.column] ?? '').trim();
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    hasReplicates = Array.from(counts.values()).some((v) => v >= 2);
  }
  if (!hasReplicates && table.rows.length > 0 && primaryIndep) {
    anomalies.push({
      severity: 'info',
      column: primaryIndep.column,
      kind: 'no_replicates',
      message: `No repeated experimental conditions detected for "${primaryIndep.column}" (n = 1 per level); error bars will not be fabricated.`,
    });
  }

  return {
    tableId: table.id,
    sheetName: table.name,
    fileName: table.fileName,
    nRows: table.rows.length,
    nCols: table.columns.length,
    duplicateRowPairs,
    duplicateRowCount: duplicateRowPairs.length,
    totalMissingCells,
    columns,
    numericColumns,
    categoricalColumns,
    detectedParameters: detected,
    pearsonMatrix,
    spearmanMatrix,
    anomalies,
    recommendations,
    hasReplicates,
    isMultiFactor,
    isCalibrationLike,
    isMethodComparisonLike,
  };
}

export function formatWorksheetReportMarkdown(report: SheetAnalysisReport): string {
  const lines: string[] = [
    `# Independent Worksheet Analysis: ${report.sheetName}`,
    '',
    `- **Source File:** ${report.fileName}`,
    `- **Observations (Rows):** ${report.nRows}`,
    `- **Variables (Columns):** ${report.nCols} (${report.numericColumns.length} numeric, ${report.categoricalColumns.length} categorical)`,
    `- **Missing Cells:** ${report.totalMissingCells}`,
    `- **Exact Duplicate Pairs:** ${report.duplicateRowCount}`,
    `- **Replicates Detected:** ${report.hasReplicates ? 'Yes' : 'No (n = 1 per level — error bars omitted)'}`,
    `- **Data Integrity:** No outliers, missing values, zeros, or values > 100% were automatically removed.`,
    '',
    '## Descriptive Statistics',
    '',
    '| Variable | Type | Unit | n | Missing | Mean | Median | SD | Variance | Min | Max | CV% |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  const f = (v: number | null, d = 3) => (v !== null && Number.isFinite(v) ? v.toFixed(d) : '—');
  for (const c of report.columns) {
    lines.push(
      `| ${c.name} | ${c.inferredType} | ${c.unit || '—'} | ${c.nValid} | ${c.nMissing} | ${f(c.mean)} | ${f(c.median)} | ${f(c.sd)} | ${f(c.variance)} | ${f(c.min)} | ${f(c.max)} | ${f(c.cvPct, 2)} |`
    );
  }

  if (report.anomalies.length > 0) {
    lines.push('', '## Data Quality & Experimental Anomaly Flags', '');
    for (const a of report.anomalies) {
      lines.push(`- **[${a.severity.toUpperCase()}] ${a.column}:** ${a.message}`);
    }
  }

  if (report.recommendations.length > 0) {
    lines.push('', '## Recommended Scientific Visualisations', '');
    for (const rec of report.recommendations.slice(0, 12)) {
      lines.push(`- **${rec.title}** (*${rec.priority}* · \`${rec.plotKind}\`): ${rec.rationale}`);
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 2. Workbook Comparison & Integrated Analysis Engine
// ---------------------------------------------------------------------------

function normalizeColToken(s: string): string {
  return cleanAxisBaseTitle(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizeUnit(u: string): string {
  return u.toLowerCase().replace(/\s+/g, '').replace('ug/', 'µg/').replace('ul', 'µl').replace('um', 'µm');
}

export function compareWorkbookSheets(
  tables: DataTableAsset[],
  customParams: ParameterDefinition[] = [],
  manualMapping?: Record<string, Record<string, string>> // optional tableId -> canonical -> colName
): WorkbookComparisonReport {
  const reports = tables.map((t) => analyseWorksheetIndependently(t, customParams));
  const warnings: string[] = [];

  if (tables.length < 2) {
    warnings.push('Workbook contains only 1 worksheet — cross-sheet comparison requires at least 2 worksheets.');
  }

  // Pairwise compatibility checks
  const compatibilityChecks: SheetCompatibilityCheck[] = [];
  for (let i = 0; i < reports.length; i++) {
    for (let j = i + 1; j < reports.length; j++) {
      const a = reports[i];
      const b = reports[j];
      const shared: SheetCompatibilityCheck['sharedColumns'] = [];
      const unitMismatches: string[] = [];
      const pairWarns: string[] = [];

      for (const ca of a.columns) {
        const mappedA = manualMapping?.[a.tableId]?.[ca.name] ?? ca.name;
        const normA = normalizeColToken(mappedA);
        const matchB = b.columns.find((cb) => {
          const mappedB = manualMapping?.[b.tableId]?.[cb.name] ?? cb.name;
          return normalizeColToken(mappedB) === normA;
        });
        if (!matchB) continue;
        // Verify data type compatibility too!
        if (ca.inferredType !== matchB.inferredType && !(ca.mean !== null && matchB.mean !== null)) {
          pairWarns.push(`Column "${ca.name}" (${ca.inferredType}) in "${a.sheetName}" differs in type from "${matchB.name}" (${matchB.inferredType}) in "${b.sheetName}".`);
          continue;
        }
        const uA = normalizeUnit(ca.unit);
        const uB = normalizeUnit(matchB.unit);
        const unitMatch = !uA || !uB || uA === uB;
        if (!unitMatch) {
          unitMismatches.push(`"${ca.name}" uses "${ca.unit}" in ${a.sheetName} vs. "${matchB.unit}" in ${b.sheetName}.`);
        }
        shared.push({ colA: ca.name, colB: matchB.name, unitA: ca.unit, unitB: matchB.unit, unitMatch });
      }

      const recA = a.detectedParameters.find((d) => d.parameterId === 'recovery' && d.dataKind === 'numeric');
      const recB = b.detectedParameters.find((d) => d.parameterId === 'recovery' && d.dataKind === 'numeric');
      const responseMatch = recA && recB ? { colA: recA.column, colB: recB.column } : null;

      const minCols = Math.max(1, Math.min(a.nCols, b.nCols));
      const score = Math.round(Math.min(100, (shared.length / minCols) * 100));
      const compatible = shared.length >= 1 && unitMismatches.length === 0 && (responseMatch !== null || shared.length >= 2);

      if (unitMismatches.length > 0) {
        pairWarns.push('Do NOT merge values directly until unit differences are reconciled.');
      }
      if (!responseMatch) {
        pairWarns.push('No common Extraction Recovery response variable automatically matched between these sheets.');
      }

      compatibilityChecks.push({
        sheetAId: a.tableId,
        sheetAName: a.sheetName,
        sheetBId: b.tableId,
        sheetBName: b.sheetName,
        compatible,
        score,
        sharedColumns: shared,
        unitMismatches,
        warnings: pairWarns,
        responseMatch,
        experimentalContextNote:
          a.sheetName === b.sheetName
            ? 'Same sheet name'
            : compatible
            ? `Compatible (${shared.length} shared column(s), consistent units)`
            : 'Review compatibility warnings / use manual column mapping before combining.',
      });
    }
  }

  // Common parameter names across 2+ worksheets
  const paramCounts = new Map<string, number>();
  for (const r of reports) {
    const seenInSheet = new Set<string>();
    for (const d of r.detectedParameters) {
      if (d.parameterId && !seenInSheet.has(d.label)) {
        seenInSheet.add(d.label);
        paramCounts.set(d.label, (paramCounts.get(d.label) ?? 0) + 1);
      }
    }
  }
  const commonParameterNames = Array.from(paramCounts.entries())
    .filter(([, cnt]) => cnt >= 2)
    .map(([name]) => name);

  // Recovery comparison across worksheets (keeping each sheet's own unit explicit!)
  const recoveryComparison: WorkbookComparisonReport['recoveryComparison'] = [];
  for (const r of reports) {
    const recDef =
      r.detectedParameters.find((d) => d.parameterId === 'recovery' && d.dataKind === 'numeric') ??
      r.detectedParameters.find((d) => d.role === 'dependent' && d.dataKind === 'numeric');
    if (!recDef) continue;
    const diag = r.columns.find((c) => c.name === recDef.column);
    if (!diag) continue;
    recoveryComparison.push({
      sheetId: r.tableId,
      sheetName: r.sheetName,
      responseCol: recDef.column,
      unit: diag.unit || recDef.unit,
      n: diag.nValid,
      mean: diag.mean,
      median: diag.median,
      sd: diag.sd,
      min: diag.min,
      max: diag.max,
      cvPct: diag.cvPct,
    });
  }

  // Membrane formulation comparison across worksheets
  const memMap = new Map<
    string,
    { sheets: Set<string>; perSheetMean: Record<string, number>; perSheetSd: Record<string, number | null>; perSheetN: Record<string, number> }
  >();
  for (let idx = 0; idx < tables.length; idx++) {
    const t = tables[idx];
    const rep = reports[idx];
    const memCol = rep.detectedParameters.find(
      (d) =>
        (d.parameterId === 'mem_comp' || d.parameterId === 'ag_pa_ratio' || d.parameterId === 'des_system') &&
        d.dataKind !== 'numeric'
    );
    const respCol =
      rep.detectedParameters.find((d) => d.parameterId === 'recovery' && d.dataKind === 'numeric') ??
      rep.detectedParameters.find((d) => d.role === 'dependent' && d.dataKind === 'numeric');
    if (!memCol || !respCol) continue;

    const grp = new Map<string, number[]>();
    for (const row of t.rows) {
      const mName = String(row[memCol.column] ?? '').trim();
      const y = parseFiniteNumber(row[respCol.column]);
      if (!mName || y === null) continue;
      const arr = grp.get(mName) ?? [];
      arr.push(y);
      grp.set(mName, arr);
    }
    for (const [formName, vals] of grp.entries()) {
      const entry = memMap.get(formName) ?? {
        sheets: new Set<string>(),
        perSheetMean: {},
        perSheetSd: {},
        perSheetN: {},
      };
      entry.sheets.add(t.name);
      entry.perSheetMean[t.name] = mean(vals);
      entry.perSheetSd[t.name] = vals.length >= 2 ? sd(vals) : null;
      entry.perSheetN[t.name] = vals.length;
      memMap.set(formName, entry);
    }
  }

  const membraneComparison = Array.from(memMap.entries()).map(([formulation, v]) => ({
    formulation,
    sheetsPresent: Array.from(v.sheets),
    perSheetMean: v.perSheetMean,
    perSheetSd: v.perSheetSd,
    perSheetN: v.perSheetN,
  }));

  // Integrated report markdown
  const md: string[] = [
    '# Workbook Comparison & Integrated Scientific Analysis',
    '',
    `- **Worksheets Analysed:** ${tables.length}`,
    `- **Common Detected Parameters (≥2 sheets):** ${commonParameterNames.length > 0 ? commonParameterNames.join(', ') : 'None automatically matched'}`,
    `- **Compatibility Policy:** Unrelated or unit-mismatched columns are flagged and never merged silently.`,
    '',
    '## Response / Extraction Recovery Comparison Across Worksheets',
    '',
    '| Worksheet | Response Variable | Unit | n | Mean | Median | SD | Min | Max | CV% |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  const f = (v: number | null, d = 2) => (v !== null && Number.isFinite(v) ? v.toFixed(d) : '—');
  for (const rc of recoveryComparison) {
    md.push(
      `| ${rc.sheetName} | ${rc.responseCol} | ${rc.unit || '—'} | ${rc.n} | ${f(rc.mean)} | ${f(rc.median)} | ${f(rc.sd)} | ${f(rc.min)} | ${f(rc.max)} | ${f(rc.cvPct)} |`
    );
  }
  if (compatibilityChecks.length > 0) {
    md.push('', '## Cross-Sheet Compatibility Audit', '');
    for (const cc of compatibilityChecks) {
      md.push(
        `- **${cc.sheetAName} ↔ ${cc.sheetBName}:** ${cc.compatible ? 'COMPATIBLE' : 'CHECK REQUIRED'} (score ${cc.score}%) — ${cc.experimentalContextNote}${cc.unitMismatches.length ? ` | Unit mismatches: ${cc.unitMismatches.join('; ')}` : ''}`
      );
    }
  }

  return {
    sheetCount: tables.length,
    commonParameterNames,
    compatibilityChecks,
    recoveryComparison,
    membraneComparison,
    warnings,
    integratedMarkdown: md.join('\n'),
  };
}
