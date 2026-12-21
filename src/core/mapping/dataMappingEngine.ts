/**
 * Pure scientific Data Mapping, Structure Recognition, Structural Transformation,
 * Assumption-Guarded Comparison, Chart Recommendation, and Validation engine.
 *
 * Scientific Integrity Principles:
 * - Never silently guesses scientific units, experimental conditions, or pairing/independence.
 * - Clearly distinguishes automatic detection ('auto'), user confirmation ('user_confirmed'),
 *   and ambiguous fields requiring user clarification ('uncertain').
 * - Never mutates raw source DatasetRow arrays.
 * - Blocks invalid statistical comparisons when pairing, independence, sample sizes,
 *   or group definitions are unestablished, explaining clearly what information is required.
 */

import type {
  DataTableAsset,
  DatasetRow,
  ScientificTableOutput,
  SensitivityOptions,
  StudyProject,
} from '../types';
import {
  buildRowsFromStrings,
  detectSummarySpec,
  profileColumns,
  quantileType7,
} from '../ingest/csvParser';
import {
  adjustPValues,
  averageRanks,
  compareTwoGroups,
  describe,
  kruskalWallis,
  mean,
  oneWayAnovaRaw,
  pearsonCorr,
  sd,
  shapiroWilk,
  spearmanCorr,
} from '../stats/tests';
import { normInv, normPValueTwoSided, tCriticalTwoSided, tPValueTwoSided } from '../stats/distributions';
import { formatP, PALETTES } from '../viz/palettes';
import {
  ROW_ANNOTATION_GROUP_KEY,
  type ChartRecommendationOption,
  type ColumnMappingConfig,
  type ComparisonConfig,
  type GroupIdentityConfig,
  type GuardedComparisonOutcomeOmnibus,
  type GuardedComparisonPairResult,
  type GuardedComparisonReport,
  type IntelligentChartConfig,
  type MappedChartKind,
  type MappedDataType,
  type MappedValueKind,
  type MappedVariableRole,
  type MappingFieldSource,
  type MappingValidationItem,
  type MappingValidationReport,
  type MultiplicityCorrection,
  type OptimisationDirection,
  type RawSheetStructureReport,
  type RowAnnotationConfig,
  type SheetHeaderCandidate,
  type SheetLayoutKind,
  type WorksheetMappingConfig,
} from './types';

const DEFAULT_GROUP_COLORS = PALETTES.okabe_ito.colors;

const CONTROL_PATTERN = /^(ctrl|control|blank|baseline|vehicle|untreated|ref|reference|sham|placebo|water|neat|standard|std|0)$/i;
const DATE_PATTERN = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{2}:\d{2})?$|^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/;
const NUMERIC_STR_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const REPLICATE_COL_PATTERN = /^(.+?)[_\s-]+(?:r|rep|replicate|trial|run)[\s_-]*(\d+)$/i;

const UNIT_TOKEN_SET = new Set([
  'mg/l', 'µg/ml', 'ug/ml', 'µg/l', 'ug/l', 'ng/ml', 'ng/l', 'g/l', 'mg/dl',
  'mmol/l', 'µmol/l', 'umol/l', 'mol/l', 'm', 'mm', 'µm', 'um', 'nm', 'cm', 'cm-1', 'cm⁻¹',
  '%', '% w/v', '% v/v', 'w/v', 'v/v', 'ppm', 'ppb', 'ph',
  'v', 'mv', 'kv', 'ma', 'µa', 'ua', 'a',
  'min', 's', 'sec', 'h', 'hr', 'hrs', 'day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years',
  'µl', 'ul', 'ml', 'l', 'mg', 'g', 'kg', '°c', 'c', 'k', 'rpm', 'hz', 'khz', 'kpa', 'mpa', 'bar',
  'a.u.', 'au', 'mau', 'mau·s', 'mau*s', 'mau.s', 'kg/m2', 'kg/m²', 'm/min', 'mm/rev',
]);

const SUFFIX_UNIT_MAP: [RegExp, string][] = [
  [/_mg_l$/i, 'mg/L'],
  [/_ug_ml$/i, 'µg/mL'],
  [/_ug_l$/i, 'µg/L'],
  [/_ng_ml$/i, 'ng/mL'],
  [/_mg_dl$/i, 'mg/dL'],
  [/_mmol_l$/i, 'mmol/L'],
  [/_pct$/i, '%'],
  [/_percent$/i, '%'],
  [/_min$/i, 'min'],
  [/_sec$/i, 's'],
  [/_hr$/i, 'h'],
  [/_hours?$/i, 'h'],
  [/_days?$/i, 'days'],
  [/_months?$/i, 'months'],
  [/_years?$/i, 'years'],
  [/_ul$/i, 'µL'],
  [/_ml$/i, 'mL'],
  [/_ma$/i, 'mA'],
  [/_ua$/i, 'µA'],
  [/_mv$/i, 'mV'],
  [/_v$/i, 'V'],
  [/_pM$/, 'pM'],
  [/_nM$/, 'nM'],
  [/_[uµ]M$/, 'µM'],
  [/_mM$/, 'mM'],
  [/_nm$/, 'nm'],
  [/_[uµ]m$/, 'µm'],
  [/_mm$/, 'mm'],
  [/_cm1$/i, 'cm⁻¹'],
  [/_rpm$/i, 'rpm'],
  [/_mau_s$/i, 'mAU·s'],
  [/_mau$/i, 'mAU'],
  [/_au$/i, 'a.u.'],
  [/_m_min$/i, 'm/min'],
  [/_mm_rev$/i, 'mm/rev'],
  [/_degc$|_celsius$/i, '°C'],
];

function isNumericToken(raw: string): boolean {
  const s = raw.trim().replace(/,/g, '');
  if (!s) return false;
  return NUMERIC_STR_PATTERN.test(s) && Number.isFinite(Number(s));
}

function isUnitRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false;
  let unitHits = 0;
  for (const raw of nonEmpty) {
    const stripped = raw.replace(/^[[(]|[\])]$/g, '').trim().toLowerCase();
    if (UNIT_TOKEN_SET.has(stripped)) unitHits++;
  }
  return unitHits >= Math.max(2, Math.ceil(nonEmpty.length * 0.5));
}

/**
 * Inspect raw spreadsheet cells (`string[][]`) to locate candidate header rows,
 * metadata rows, optional dedicated unit rows, blank rows, and ambiguity flags.
 */
export function analyzeRawSheetStructure(grid: string[][]): RawSheetStructureReport {
  const totalRows = grid.length;
  const maxCols = grid.reduce((m, r) => Math.max(m, r.length), 0);
  const blankRowIndices: number[] = [];
  const headerCandidates: SheetHeaderCandidate[] = [];

  const scanLimit = Math.min(totalRows, 25);
  for (let r = 0; r < totalRows; r++) {
    const row = grid[r] ?? [];
    const nonEmpty = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (nonEmpty.length === 0) {
      blankRowIndices.push(r);
      continue;
    }
    if (r >= scanLimit) continue;

    const numericCount = nonEmpty.filter(isNumericToken).length;
    const textCount = nonEmpty.length - numericCount;
    const uniqueRatio = new Set(nonEmpty.map((s) => s.toLowerCase())).size / nonEmpty.length;
    const looksLikeUnits = isUnitRow(row);
    const nextRow = grid[r + 1] ?? [];
    const nextNonEmpty = nextRow.map((c) => String(c ?? '').trim()).filter(Boolean);
    const nextNumericRatio =
      nextNonEmpty.length > 0 ? nextNonEmpty.filter(isNumericToken).length / nextNonEmpty.length : 0;
    const nextIsUnits = isUnitRow(nextRow);

    let score = 0;
    const reasons: string[] = [];

    if (nonEmpty.length >= 2) {
      score += Math.min(35, nonEmpty.length * 4);
      reasons.push(`${nonEmpty.length} populated cells`);
    } else {
      score -= 25;
      reasons.push('single cell (likely title/note)');
    }

    if (textCount === nonEmpty.length && !looksLikeUnits) {
      score += 30;
      reasons.push('all text labels');
    } else if (numericCount > textCount) {
      score -= 30;
      reasons.push('mostly numeric (looks like data)');
    }

    if (looksLikeUnits) {
      score -= 35;
      reasons.push('looks like units row');
    }

    if (uniqueRatio === 1 && nonEmpty.length >= 2) {
      score += 15;
      reasons.push('unique labels');
    } else if (uniqueRatio < 0.7) {
      score -= 15;
      reasons.push('repeated labels');
    }

    if (nextNumericRatio >= 0.4 && nextNonEmpty.length >= 2) {
      score += 20;
      reasons.push('followed by numeric data');
    } else if (nextIsUnits) {
      score += 18;
      reasons.push('followed by units row');
    }

    // Prefer earlier rows slightly when tied
    score -= r * 0.5;

    headerCandidates.push({
      rowIndex: r,
      score: Math.round(score * 10) / 10,
      nonEmptyCount: nonEmpty.length,
      preview: nonEmpty.slice(0, 6).join(' | ') + (nonEmpty.length > 6 ? ` (+${nonEmpty.length - 6})` : ''),
      reason: reasons.join(', '),
    });
  }

  headerCandidates.sort((a, b) => b.score - a.score);
  const best = headerCandidates[0];
  const second = headerCandidates[1];
  const recommendedHeaderRow = best ? best.rowIndex : 0;

  const metadataRowIndices: number[] = [];
  for (let r = 0; r < recommendedHeaderRow; r++) {
    const nonEmpty = (grid[r] ?? []).some((c) => String(c ?? '').trim() !== '');
    if (nonEmpty) metadataRowIndices.push(r);
  }

  let unitsRowIndex: number | null = null;
  if (recommendedHeaderRow + 1 < totalRows && isUnitRow(grid[recommendedHeaderRow + 1] ?? [])) {
    unitsRowIndex = recommendedHeaderRow + 1;
  }

  const dataStart = (unitsRowIndex !== null ? unitsRowIndex : recommendedHeaderRow) + 1;
  let estimatedMeasurementRows = 0;
  for (let r = dataStart; r < totalRows; r++) {
    if ((grid[r] ?? []).some((c) => String(c ?? '').trim() !== '')) {
      estimatedMeasurementRows++;
    }
  }

  const bestCells = (grid[recommendedHeaderRow] ?? []).map((c) => String(c ?? '').trim()).filter(Boolean);
  const hasGenericOrNumericHeader =
    bestCells.length === 0 ||
    bestCells.some((c) => /^(col|column|unnamed|var|field)[_\s]*\d*$/i.test(c) || isNumericToken(c));
  const closeRunnerUp = Boolean(best && second && best.score - second.score < 12 && second.score > 20);
  const uncertainHeader = hasGenericOrNumericHeader || closeRunnerUp || !best || best.score < 35;

  let clarificationPrompt: string | undefined;
  if (hasGenericOrNumericHeader) {
    clarificationPrompt =
      'Detected generic or numeric header labels. Confirm which row contains the true column headers before running analysis.';
  } else if (closeRunnerUp && second) {
    clarificationPrompt = `Header detection is close between Row ${recommendedHeaderRow + 1} and Row ${second.rowIndex + 1}. Please confirm the true header row and any metadata rows above it.`;
  } else if (metadataRowIndices.length > 0) {
    clarificationPrompt = `Detected ${metadataRowIndices.length} metadata/title row(s) above Row ${recommendedHeaderRow + 1}. Confirm header row selection to ensure metadata is excluded from measurements.`;
  }

  return {
    totalRows,
    maxCols,
    recommendedHeaderRow,
    headerCandidates: headerCandidates.slice(0, 6),
    metadataRowIndices,
    unitsRowIndex,
    blankRowIndices,
    estimatedMeasurementRows,
    uncertainHeader,
    clarificationPrompt,
  };
}

/**
 * Rebuild a DataTableAsset non-destructively from its captured `rawSheetGrid`
 * using a user-selected header row index and optional excluded metadata / units rows.
 */
export function reparseTableWithHeaderRow(
  table: DataTableAsset,
  headerRowIndex: number,
  metadataRowIndices: number[] = [],
  unitsRowIndex: number | null = null
): DataTableAsset {
  const grid = table.rawSheetGrid ?? [table.columns, ...table.rows.map((r) => table.columns.map((c) => String(r[c] ?? '')))];
  if (headerRowIndex < 0 || headerRowIndex >= grid.length) {
    return table;
  }
  const rawHeaderRow = grid[headerRowIndex] ?? [];
  const width = Math.max(
    rawHeaderRow.length,
    ...grid.slice(headerRowIndex + 1).map((r) => r.length)
  );
  const seen = new Map<string, number>();
  const headers: string[] = [];
  for (let c = 0; c < width; c++) {
    const rawName = String(rawHeaderRow[c] ?? '').trim() || `Column_${c + 1}`;
    const cnt = seen.get(rawName) ?? 0;
    seen.set(rawName, cnt + 1);
    headers.push(cnt === 0 ? rawName : `${rawName}_${cnt + 1}`);
  }

  const skipSet = new Set<number>(metadataRowIndices);
  skipSet.add(headerRowIndex);
  if (unitsRowIndex !== null && unitsRowIndex >= 0) skipSet.add(unitsRowIndex);

  const dataRows: string[][] = [];
  for (let r = headerRowIndex + 1; r < grid.length; r++) {
    if (skipSet.has(r)) continue;
    const row = grid[r] ?? [];
    if (row.every((cell) => String(cell ?? '').trim() === '')) continue;
    dataRows.push(row);
  }

  const rows = buildRowsFromStrings(headers, dataRows);
  const profiles = profileColumns(headers, rows);
  const summarySpec = detectSummarySpec(table.sheetName ?? table.name, headers);

  const nextTable: DataTableAsset = {
    ...table,
    columns: headers,
    rows,
    profiles,
    summarySpec,
    detectedHeaderRowIndex: headerRowIndex,
    metadataRowIndices: Array.from(new Set(metadataRowIndices)).sort((a, b) => a - b),
    rawSheetGrid: grid,
    description: `${table.sheetName ?? table.name} (${rows.length} rows × ${headers.length} columns; header row ${headerRowIndex + 1}).`,
  };

  // Seed fresh mapping, importing explicit units from the units row if specified!
  const freshMapping = inferWorksheetMapping(nextTable);
  freshMapping.headerRowIndex = headerRowIndex;
  freshMapping.metadataRowIndices = nextTable.metadataRowIndices ?? [];
  if (unitsRowIndex !== null && grid[unitsRowIndex]) {
    const uRow = grid[unitsRowIndex];
    headers.forEach((h, idx) => {
      const uVal = String(uRow[idx] ?? '').trim().replace(/^[[(]|[\])]$/g, '');
      if (uVal && freshMapping.columns[h]) {
        freshMapping.columns[h].unit = uVal;
        freshMapping.columns[h].unitSource = 'auto';
        freshMapping.columns[h].autoNote = `Unit read from row ${unitsRowIndex + 1}`;
      }
    });
    if (freshMapping.chartConfig.xCol && freshMapping.columns[freshMapping.chartConfig.xCol]) {
      freshMapping.chartConfig.xUnit = freshMapping.columns[freshMapping.chartConfig.xCol].unit;
    }
    if (freshMapping.chartConfig.yCol && freshMapping.columns[freshMapping.chartConfig.yCol]) {
      freshMapping.chartConfig.yUnit = freshMapping.columns[freshMapping.chartConfig.yCol].unit;
    }
  }
  nextTable.mapping = freshMapping;
  return nextTable;
}

/**
 * Extract a scientific unit ONLY when explicitly written in the column header.
 * Returns empty string with source='uncertain' when not explicitly stated — NEVER guesses.
 */
export function extractExplicitUnit(header: string): {
  cleanName: string;
  unit: string;
  source: MappingFieldSource;
} {
  const trimmed = header.trim();
  // Check parenthetical or bracketed explicit unit: e.g. "Applied Voltage (V)" or "Conc [mg/L]"
  const parenMatch = trimmed.match(/^(.*?)\s*[([]([^()[\]]{1,18})[\])]\s*$/);
  if (parenMatch) {
    const base = parenMatch[1].trim();
    const candidate = parenMatch[2].trim();
    if (!/^n\s*=\s*\d+$/i.test(candidate)) {
      const lower = candidate.toLowerCase();
      if (UNIT_TOKEN_SET.has(lower) || /[/·°µ%]/.test(candidate)) {
        return { cleanName: base || trimmed, unit: candidate, source: 'auto' };
      }
    }
  }
  // Check explicit standardised suffix: e.g. "Applied_Voltage_V", "Extraction_Recovery_pct"
  for (const [re, unit] of SUFFIX_UNIT_MAP) {
    if (re.test(trimmed)) {
      const clean = trimmed.replace(re, '').replace(/[_]+/g, ' ').trim();
      return { cleanName: clean || trimmed, unit, source: 'auto' };
    }
  }
  // Exact pH header (dimensionless pH scale)
  if (/(^|[_\s-])ph($|[_\s-])/i.test(trimmed)) {
    return { cleanName: trimmed.replace(/[_]+/g, ' ').trim(), unit: 'pH', source: 'auto' };
  }
  // No explicit unit found — do NOT guess!
  return {
    cleanName: trimmed.replace(/[_]+/g, ' ').trim(),
    unit: '',
    source: 'uncertain',
  };
}

function normalizeDisplayName(raw: string): string {
  return raw.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function detectColumnDataType(
  col: string,
  table: DataTableAsset
): { dataType: MappedDataType; source: MappingFieldSource; confidence: 'high' | 'medium' | 'low' } {
  const profile = table.profiles.find((p) => p.name === col);
  const rawVals = table.rows
    .map((r) => r[col])
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '');

  if (rawVals.length === 0) {
    return { dataType: 'text', source: 'uncertain', confidence: 'low' };
  }

  // Date check
  const dateHits = rawVals.filter((v) => typeof v === 'string' && DATE_PATTERN.test(v.trim())).length;
  if (dateHits / rawVals.length >= 0.8) {
    return { dataType: 'date', source: 'auto', confidence: 'high' };
  }

  // Identifier name pattern
  if (/^(id|sample[_\s-]?id|subject[_\s-]?id|patient[_\s-]?id|code|std[_\s-]?order|run[_\s-]?order|specimen)$/i.test(col.trim())) {
    return { dataType: 'identifier', source: 'auto', confidence: 'high' };
  }

  if (profile) {
    if (profile.kind === 'continuous') {
      return { dataType: 'numerical', source: 'auto', confidence: 'high' };
    }
    if (profile.kind === 'binary') {
      const allNumeric = rawVals.length > 0 && rawVals.every((v) => typeof v === 'number' && Number.isFinite(v));
      if (allNumeric) {
        const uniqNums = new Set(rawVals as number[]);
        const isZeroOne = uniqNums.size <= 2 && Array.from(uniqNums).every((n) => n === 0 || n === 1);
        if (!isZeroOne) {
          return { dataType: 'numerical', source: 'auto', confidence: 'medium' };
        }
      }
      return { dataType: 'categorical', source: 'auto', confidence: 'medium' };
    }
    if (profile.kind === 'ordinal') {
      return { dataType: 'numerical', source: 'uncertain', confidence: 'medium' };
    }
    if (profile.kind === 'categorical') {
      return { dataType: 'categorical', source: 'auto', confidence: 'high' };
    }
  }

  return { dataType: 'text', source: 'uncertain', confidence: 'low' };
}

function detectColumnValueKind(col: string): { valueKind: MappedValueKind; source: MappingFieldSource } {
  const c = col.toLowerCase();
  if (/\b(sd|std\.?\s*dev|stdev)\b|±/.test(c)) return { valueKind: 'summary_sd', source: 'auto' };
  if (/\b(sem|std\.?\s*err)\b/.test(c)) return { valueKind: 'summary_sem', source: 'auto' };
  if (/\b(mean|avg|average)\b/.test(c)) return { valueKind: 'summary_mean', source: 'auto' };
  if (/^(n|count|replicates_n)$/i.test(c)) return { valueKind: 'summary_n', source: 'auto' };
  if (/(norm|normalis|normaliz|relative|ratio|fold|selectivity|z[_\s-]?score|log)/.test(c)) {
    return { valueKind: 'normalised', source: 'auto' };
  }
  if (/(recovery|enrichment|ef\b|rsd|cv\b|efficiency|yield|bmi|error|residual|predicted)/.test(c)) {
    return { valueKind: 'calculated', source: 'auto' };
  }
  return { valueKind: 'raw', source: 'auto' };
}

function detectColumnRole(
  col: string,
  dataType: MappedDataType,
  valueKind: MappedValueKind,
  uniqueCount: number,
  rowCount: number
): {
  role: MappedVariableRole;
  source: MappingFieldSource;
  direction: OptimisationDirection;
  confidence: 'high' | 'medium' | 'low';
  replicateGroupName?: string;
  note?: string;
} {
  const trimmed = col.trim();
  const c = trimmed.toLowerCase();

  // Check replicate-in-column pattern (e.g. Control_R1, Treat_Rep2)
  const repMatch = trimmed.match(REPLICATE_COL_PATTERN);
  if (repMatch && dataType === 'numerical') {
    return {
      role: 'dependent',
      source: 'auto',
      direction: 'not_applicable',
      confidence: 'medium',
      replicateGroupName: repMatch[1].replace(/[_]+/g, ' ').trim(),
      note: `Detected wide replicate column belonging to group "${repMatch[1]}"`,
    };
  }

  if (dataType === 'identifier' || /^(std[_\s-]?order|run[_\s-]?order|order|index)$/i.test(c)) {
    return { role: 'identifier', source: 'auto', direction: 'not_applicable', confidence: 'high' };
  }
  if (/^(rep|replicate|repeat|trial|injection|duplicate)$/i.test(c)) {
    return { role: 'replicate', source: 'auto', direction: 'not_applicable', confidence: 'high' };
  }
  if (/(note|comment|remark|desc|metadata|operator|date|lab|batch[_\s-]?note)/.test(c) || dataType === 'date') {
    return { role: 'metadata', source: 'auto', direction: 'not_applicable', confidence: 'medium' };
  }
  if (/(control|ctrl|blank|reference|ref[_\s-]?group)/.test(c) && dataType === 'categorical') {
    return { role: 'control', source: 'auto', direction: 'not_applicable', confidence: 'medium' };
  }
  if (
    /(group|treatment|arm|cohort|condition|formulation|membrane|material|species|strain|class|category|point[_\s-]?type|block|mode|batch|type|case|stage|status|sex|gender|diet)/i.test(
      c
    )
  ) {
    if (uniqueCount <= 1 && rowCount >= 2) {
      return {
        role: 'metadata',
        source: 'auto',
        direction: 'not_applicable',
        confidence: 'medium',
        note: 'Single constant value across all rows — mapped as metadata rather than grouping factor',
      };
    }
    if (uniqueCount >= 2 && (dataType === 'categorical' || uniqueCount <= 10)) {
      return { role: 'grouping', source: 'auto', direction: 'not_applicable', confidence: 'high' };
    }
  }
  if (/(time|duration|min|hour|day|month|followup|cycle)/i.test(c) && dataType === 'numerical') {
    return { role: 'time_point', source: 'auto', direction: 'not_applicable', confidence: 'medium' };
  }
  if (/(conc|concentration|dose|dosage|spike|molarity|dilution)/i.test(c) && dataType === 'numerical') {
    return { role: 'concentration', source: 'auto', direction: 'not_applicable', confidence: 'medium' };
  }
  if (/(voltage|ph\b|temp|temperature|speed|rpm|stir|feed|depth|thickness|agarose|polymer|des[_\s-]|salt|ionic|volume|wavenumber|wavelength)/i.test(c) && dataType === 'numerical') {
    return { role: 'independent', source: 'auto', direction: 'not_applicable', confidence: 'high' };
  }
  if (/(recovery|enrichment|yield|efficiency|purity|selectivity|response|signal|absorbance|intensity|area|height|activity|viability|score|strength|hardness)/i.test(c) && dataType === 'numerical') {
    return { role: 'dependent', source: 'auto', direction: 'higher_better', confidence: 'high' };
  }
  if (/(rsd|cv\b|roughness|error|loss|lod|loq|current|leakage|toxicity|mortality|drift|bias|noise)/i.test(c) && dataType === 'numerical') {
    return { role: 'dependent', source: 'auto', direction: 'lower_better', confidence: 'high' };
  }
  if (valueKind === 'summary_sd' || valueKind === 'summary_sem' || valueKind === 'summary_n') {
    return { role: 'metadata', source: 'auto', direction: 'not_applicable', confidence: 'medium', note: 'Summary dispersion / count column' };
  }
  if (/(age|bmi|weight|height|baseline|covar)/i.test(c) && dataType === 'numerical') {
    return { role: 'covariate', source: 'auto', direction: 'not_applicable', confidence: 'medium' };
  }

  // Fallback for unrecognised generic names (e.g., Col_1, VarA, X1, Measurement) -> explicitly flag 'uncertain'
  if (dataType === 'categorical' && uniqueCount >= 2 && uniqueCount <= Math.max(8, Math.floor(rowCount * 0.5))) {
    return {
      role: 'grouping',
      source: 'uncertain',
      direction: 'not_applicable',
      confidence: 'low',
      note: 'Low-cardinality categorical column — confirm if grouping variable or metadata',
    };
  }
  if (dataType === 'numerical') {
    return {
      role: 'dependent',
      source: 'uncertain',
      direction: 'not_applicable',
      confidence: 'low',
      note: 'Ambiguous numeric column — confirm whether independent factor, dependent outcome, or covariate',
    };
  }
  return {
    role: 'metadata',
    source: 'uncertain',
    direction: 'not_applicable',
    confidence: 'low',
    note: 'Text column with unclear scientific role — review and assign manually',
  };
}

/**
 * Discover and synchronise persistent experimental group identities (colour, label, control flag)
 * for a grouping column or row-annotation group assignment.
 */
export function discoverGroupsForColumn(
  table: DataTableAsset,
  groupingColumn: string,
  rowAnnotations: Record<number, RowAnnotationConfig>,
  existingGroups: GroupIdentityConfig[] = [],
  projectPalette?: Record<string, GroupIdentityConfig>
): GroupIdentityConfig[] {
  const existingMap = new Map<string, GroupIdentityConfig>();
  for (const g of existingGroups) existingMap.set(g.name, g);

  const orderedNames: string[] = [];
  const seen = new Set<string>();
  for (const r of table.rows) {
    const ann = rowAnnotations[r.__rowIndex];
    if (ann?.excluded) continue;
    let rawVal: string | null = null;
    if (groupingColumn === ROW_ANNOTATION_GROUP_KEY) {
      rawVal = ann?.group?.trim() || null;
    } else if (groupingColumn && table.columns.includes(groupingColumn)) {
      const v = r[groupingColumn];
      if (v !== null && v !== undefined && String(v).trim() !== '') {
        rawVal = String(v).trim();
      }
    }
    if (rawVal && !seen.has(rawVal)) {
      seen.add(rawVal);
      orderedNames.push(rawVal);
    }
  }

  return orderedNames.slice(0, 30).map((name, idx) => {
    const prev = existingMap.get(name);
    const shared = projectPalette?.[name];
    const autoControl = CONTROL_PATTERN.test(name);
    const annHasControl = table.rows.some(
      (r) =>
        rowAnnotations[r.__rowIndex]?.isControl &&
        (groupingColumn === ROW_ANNOTATION_GROUP_KEY
          ? rowAnnotations[r.__rowIndex]?.group?.trim() === name
          : String(r[groupingColumn] ?? '').trim() === name)
    );
    if (prev) {
      return {
        ...prev,
        isControl: prev.source === 'user_confirmed' ? prev.isControl : prev.isControl || annHasControl,
        order: prev.order ?? idx,
      };
    }
    if (shared) {
      return {
        ...shared,
        name,
        order: idx,
      };
    }
    return {
      name,
      displayLabel: name,
      color: DEFAULT_GROUP_COLORS[idx % DEFAULT_GROUP_COLORS.length],
      isControl: autoControl || annHasControl,
      order: idx,
      source: autoControl ? 'auto' : 'uncertain',
    };
  });
}

/**
 * Conservatively infer an initial `WorksheetMappingConfig` from a parsed `DataTableAsset`.
 * Explicitly marks uncertain units, roles, pairing, and independence so the app never silently assumes.
 */
export function inferWorksheetMapping(
  table: DataTableAsset,
  projectPalette?: Record<string, GroupIdentityConfig>
): WorksheetMappingConfig {
  const columns: Record<string, ColumnMappingConfig> = {};
  let wideReplicateCount = 0;

  for (const col of table.columns) {
    const profile = table.profiles.find((p) => p.name === col);
    const { cleanName, unit, source: unitSource } = extractExplicitUnit(col);
    const { dataType, source: dataTypeSource, confidence: dtConf } = detectColumnDataType(col, table);
    const { valueKind, source: valueKindSource } = detectColumnValueKind(col);
    const roleInfo = detectColumnRole(
      col,
      dataType,
      valueKind,
      profile?.uniqueCount ?? 0,
      table.rows.length
    );

    if (roleInfo.replicateGroupName) wideReplicateCount++;

    const confidence: 'high' | 'medium' | 'low' =
      roleInfo.confidence === 'low' || dtConf === 'low'
        ? 'low'
        : roleInfo.confidence === 'high' && dtConf === 'high'
        ? 'high'
        : 'medium';

    const unitNeeded =
      dataType === 'numerical' &&
      !['identifier', 'replicate', 'grouping', 'control', 'excluded', 'metadata'].includes(roleInfo.role);

    columns[col] = {
      columnKey: col,
      displayName: normalizeDisplayName(cleanName),
      dataType,
      dataTypeSource,
      role: roleInfo.role,
      roleSource: roleInfo.source,
      unit,
      unitSource: unit ? unitSource : unitNeeded ? 'uncertain' : 'auto',
      valueKind,
      valueKindSource,
      direction: roleInfo.direction,
      replicateGroupName: roleInfo.replicateGroupName,
      confidence,
      autoNote: roleInfo.note,
    };
  }

  let layout: SheetLayoutKind = 'columns_as_variables';
  let layoutSource: MappingFieldSource = 'auto';
  if (wideReplicateCount >= 2) {
    layout = 'replicates_in_columns';
    layoutSource = 'auto';
  } else if (table.columns.length > Math.max(8, table.rows.length * 2) && table.rows.length <= 12) {
    layout = 'rows_as_groups';
    layoutSource = 'uncertain';
  }

  const colList = Object.values(columns);
  const groupingCol =
    colList.find((c) => c.role === 'grouping' && c.confidence === 'high')?.columnKey ??
    colList.find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey ??
    '';
  const dependentCols = colList.filter((c) => c.role === 'dependent' && c.dataType === 'numerical').map((c) => c.columnKey);
  const xCandidate =
    colList.find((c) => c.role === 'time_point' || c.role === 'concentration')?.columnKey ??
    colList.find((c) => c.role === 'independent' && c.dataType === 'numerical')?.columnKey ??
    groupingCol ??
    table.columns[0] ??
    '';
  const yCandidate =
    dependentCols[0] ??
    colList.find((c) => c.dataType === 'numerical' && c.columnKey !== xCandidate)?.columnKey ??
    table.columns[0] ??
    '';

  const groups = groupingCol
    ? discoverGroupsForColumn(table, groupingCol, {}, [], projectPalette)
    : [];
  const controlGroup = groups.find((g) => g.isControl)?.name;

  // Notice: pairing & independence default to 'unknown' when auto-inferred so the user explicitly confirms!
  const defaultComparison: ComparisonConfig = {
    id: `cmp_${table.id}_1`,
    name: 'Primary Group Comparison',
    outcomeVariables: dependentCols.slice(0, 4),
    groupingColumn: groupingCol,
    selectedGroups: groups.map((g) => g.name),
    controlGroup,
    comparisonMode: groups.length === 2 ? 'two_group' : controlGroup ? 'vs_control' : 'all_pairs',
    pairing: 'unknown',
    independence: 'unknown',
    expectedReplicates: null,
    testChoice: 'auto_guarded',
    multiplicity: 'holm',
    alpha: 0.05,
    confidenceLevel: 0.95,
    missingStrategy: 'keep_blank_pairwise',
    outlierStrategy: 'flag_only',
    confirmed: false,
  };

  const xRole = columns[xCandidate]?.role;
  const initialChartType: MappedChartKind =
    xRole === 'time_point' || xRole === 'concentration'
      ? 'mapped_line'
      : groupingCol && groups.length >= 2 && table.rows.length >= 8
      ? 'mapped_box'
      : groupingCol && groups.length >= 2
      ? 'mapped_bar'
      : 'mapped_scatter';

  const seriesLabels: Record<string, string> = {};
  for (const g of groups) seriesLabels[g.name] = g.displayLabel;

  const chartConfig: IntelligentChartConfig = {
    id: `chart_${table.id}_1`,
    title: yCandidate
      ? `${columns[yCandidate]?.displayName ?? yCandidate}${groupingCol ? ` by ${columns[groupingCol]?.displayName ?? groupingCol}` : ''}`
      : table.name,
    subtitle: `${table.sheetName ?? table.name} · Configured scientific plot`,
    chartType: initialChartType,
    xCol: xCandidate,
    yCol: yCandidate,
    groupCol: groupingCol,
    xUnit: columns[xCandidate]?.unit ?? '',
    yUnit: columns[yCandidate]?.unit ?? '',
    xScale: 'linear',
    yScale: 'linear',
    errorBarType: 'sd',
    showPoints: true,
    showMean: true,
    showMedian: (initialChartType as MappedChartKind) === 'mapped_box' || (initialChartType as MappedChartKind) === 'mapped_violin',
    showFittedCurve: initialChartType === 'mapped_scatter',
    seriesLabels,
    palette: 'okabe_ito',
    confirmed: false,
  };

  return {
    tableId: table.id,
    sheetName: table.sheetName ?? table.name,
    layout,
    layoutSource,
    headerRowIndex: table.detectedHeaderRowIndex ?? 0,
    metadataRowIndices: table.metadataRowIndices ?? [],
    columns,
    rowAnnotations: {},
    groups,
    comparisons: [defaultComparison],
    activeComparisonId: defaultComparison.id,
    chartConfig,
    updatedAt: new Date().toISOString(),
    confirmedByUser: false,
  };
}

/** Ensure a worksheet always returns a valid WorksheetMappingConfig (without mutating `table`). */
export function resolveWorksheetMapping(
  table: DataTableAsset,
  projectPalette?: Record<string, GroupIdentityConfig>
): WorksheetMappingConfig {
  if (table.mapping && table.mapping.columns) {
    // Backfill any newly added columns cleanly
    const missingCols = table.columns.filter((c) => !table.mapping!.columns[c]);
    if (missingCols.length === 0) return table.mapping;
    const inferred = inferWorksheetMapping(table, projectPalette);
    const mergedCols = { ...table.mapping.columns };
    for (const c of missingCols) mergedCols[c] = inferred.columns[c];
    return { ...table.mapping, columns: mergedCols };
  }
  return inferWorksheetMapping(table, projectPalette);
}

// ============================================================================
// STRUCTURAL TRANSFORMATIONS (Wide Replicates -> Long, Transpose, Multi-Sheet)
// ============================================================================

/**
 * Unpivot wide replicate columns (columns carrying `replicateGroupName`) into a
 * clean long-format DataTableAsset (`Group`, `Replicate`, optional retained ID/metadata cols, `<outcomeName>`).
 */
export function transformReplicatesWideToLong(
  table: DataTableAsset,
  mapping: WorksheetMappingConfig,
  outcomeName = 'Measured_Value',
  unit = ''
): DataTableAsset {
  const repCols = table.columns
    .map((c) => mapping.columns[c])
    .filter((cfg): cfg is ColumnMappingConfig => Boolean(cfg && cfg.replicateGroupName && cfg.replicateGroupName.trim()));

  if (repCols.length < 2) {
    throw new Error('Assign a Replicate Group name to at least two columns before unpivoting to long format.');
  }

  const keepCols = table.columns.filter((c) => {
    const cfg = mapping.columns[c];
    return cfg && !cfg.replicateGroupName && cfg.role !== 'excluded' && (cfg.role === 'identifier' || cfg.role === 'time_point' || cfg.role === 'concentration' || cfg.role === 'independent' || cfg.role === 'metadata');
  });

  const cleanOutcome = outcomeName.trim() || 'Measured_Value';
  const headers = [...keepCols, 'Group', 'Replicate', cleanOutcome];
  const outRows: DatasetRow[] = [];
  let rowIdx = 1;
  const repCounterPerRowGroup = new Map<string, number>();

  for (const r of table.rows) {
    if (mapping.rowAnnotations[r.__rowIndex]?.excluded) continue;
    for (const cfg of repCols) {
      const grp = cfg.replicateGroupName!.trim();
      const key = `${r.__rowIndex}|${grp}`;
      const nextRep = (repCounterPerRowGroup.get(key) ?? 0) + 1;
      repCounterPerRowGroup.set(key, nextRep);
      const val = r[cfg.columnKey];
      const newRow: DatasetRow = { __rowIndex: rowIdx++ };
      for (const kc of keepCols) newRow[kc] = r[kc] ?? null;
      newRow['Group'] = grp;
      newRow['Replicate'] = `R${nextRep}`;
      newRow[cleanOutcome] = typeof val === 'number' && Number.isFinite(val) ? val : val === '' || val === undefined ? null : val;
      outRows.push(newRow);
    }
  }

  const profiles = profileColumns(headers, outRows);
  const newTable: DataTableAsset = {
    id: `${table.id}_long_${Date.now().toString(36)}`,
    name: `${table.name} (Long Format)`,
    fileName: table.fileName,
    sheetName: `${table.sheetName ?? table.name}_Long`,
    provenance: table.provenance,
    description: `Unpivoted long-format worksheet from "${table.name}" (${repCols.length} replicate columns → ${outRows.length} observations).`,
    mappedTargets: [],
    columns: headers,
    rows: outRows,
    profiles,
  };

  const nextMap = inferWorksheetMapping(newTable);
  nextMap.layout = 'long_format';
  nextMap.layoutSource = 'user_confirmed';
  nextMap.columns['Group'].role = 'grouping';
  nextMap.columns['Group'].roleSource = 'user_confirmed';
  nextMap.columns['Replicate'].role = 'replicate';
  nextMap.columns['Replicate'].roleSource = 'user_confirmed';
  nextMap.columns[cleanOutcome].role = 'dependent';
  nextMap.columns[cleanOutcome].roleSource = 'user_confirmed';
  if (unit.trim()) {
    nextMap.columns[cleanOutcome].unit = unit.trim();
    nextMap.columns[cleanOutcome].unitSource = 'user_confirmed';
  }
  newTable.mapping = nextMap;
  return newTable;
}

/**
 * Transpose a worksheet where experimental groups or variables are arranged in rows.
 */
export function transposeWorksheet(table: DataTableAsset): DataTableAsset {
  if (table.columns.length === 0 || table.rows.length === 0) {
    throw new Error('Cannot transpose an empty worksheet.');
  }
  const firstCol = table.columns[0];
  const seen = new Map<string, number>();
  const rowLabels = table.rows.map((r, i) => {
    const base = String(r[firstCol] ?? '').trim() || `Row_${i + 1}`;
    const c = seen.get(base) ?? 0;
    seen.set(base, c + 1);
    return c === 0 ? base : `${base}_${c + 1}`;
  });
  const headers = ['Variable', ...rowLabels];
  const dataRows: string[][] = [];
  for (let cIdx = 1; cIdx < table.columns.length; cIdx++) {
    const colKey = table.columns[cIdx];
    dataRows.push([colKey, ...table.rows.map((r) => (r[colKey] === null || r[colKey] === undefined ? '' : String(r[colKey])))]);
  }
  const rows = buildRowsFromStrings(headers, dataRows);
  const profiles = profileColumns(headers, rows);
  const transposed: DataTableAsset = {
    id: `${table.id}_transposed_${Date.now().toString(36)}`,
    name: `${table.name} (Transposed)`,
    fileName: table.fileName,
    sheetName: `${table.sheetName ?? table.name}_T`,
    provenance: table.provenance,
    description: `Transposed from "${table.name}" (${rows.length} rows × ${headers.length} columns).`,
    mappedTargets: [],
    columns: headers,
    rows,
    profiles,
  };
  transposed.mapping = inferWorksheetMapping(transposed);
  return transposed;
}

/**
 * Combine multiple worksheets representing separate experimental groups into one
 * long-format analysis-ready DataTableAsset with an explicit `Experimental_Group` column.
 */
export function mergeSheetsAsGroups(
  tables: DataTableAsset[],
  groupLabels: Record<string, string> = {},
  mergedName = 'Merged Multi-Sheet Groups'
): DataTableAsset {
  if (tables.length < 2) {
    throw new Error('Select at least two worksheets to merge as experimental groups.');
  }
  const unionCols: string[] = [];
  const colSeen = new Set<string>();
  for (const t of tables) {
    for (const c of t.columns) {
      if (!colSeen.has(c)) {
        colSeen.add(c);
        unionCols.push(c);
      }
    }
  }
  const groupColName = unionCols.includes('Experimental_Group') ? 'Source_Sheet_Group' : 'Experimental_Group';
  const headers = [groupColName, ...unionCols];
  const outRows: DatasetRow[] = [];
  let idx = 1;
  for (const t of tables) {
    const label = (groupLabels[t.id] ?? t.sheetName ?? t.name).trim() || t.name;
    for (const r of t.rows) {
      if (t.mapping?.rowAnnotations[r.__rowIndex]?.excluded) continue;
      const nr: DatasetRow = { __rowIndex: idx++, [groupColName]: label };
      for (const c of unionCols) {
        nr[c] = c in r ? r[c] : null;
      }
      outRows.push(nr);
    }
  }
  const profiles = profileColumns(headers, outRows);
  const merged: DataTableAsset = {
    id: `merged_${Date.now().toString(36)}`,
    name: mergedName.trim() || 'Merged Multi-Sheet Groups',
    fileName: tables[0].fileName,
    sheetName: 'Merged_Groups',
    provenance: 'raw',
    description: `Combined ${tables.length} worksheets (${tables.map((t) => groupLabels[t.id] ?? t.name).join(', ')}) → ${outRows.length} rows.`,
    mappedTargets: [],
    columns: headers,
    rows: outRows,
    profiles,
  };
  const mp = inferWorksheetMapping(merged);
  mp.layout = 'multi_sheet_groups';
  mp.layoutSource = 'user_confirmed';
  mp.columns[groupColName].role = 'grouping';
  mp.columns[groupColName].roleSource = 'user_confirmed';
  // Copy confirmed units/display names from first sheet mapping where available
  for (const t of tables) {
    if (!t.mapping) continue;
    for (const c of unionCols) {
      const src = t.mapping.columns[c];
      if (src && mp.columns[c] && src.unit && !mp.columns[c].unit) {
        mp.columns[c].unit = src.unit;
        mp.columns[c].unitSource = src.unitSource;
      }
      if (src && mp.columns[c] && src.roleSource === 'user_confirmed') {
        mp.columns[c].role = src.role;
        mp.columns[c].roleSource = 'user_confirmed';
        mp.columns[c].displayName = src.displayName;
        mp.columns[c].direction = src.direction;
      }
    }
  }
  merged.mapping = mp;
  return merged;
}

// ============================================================================
// ADDITIONAL EXACT STATISTICAL TESTS (Paired t, Student t, Wilcoxon Signed-Rank)
// ============================================================================

export function adjustPValuesExtended(pvals: number[], method: MultiplicityCorrection): number[] {
  if (method === 'bonferroni') {
    const m = pvals.filter((p) => Number.isFinite(p)).length;
    return pvals.map((p) => (Number.isFinite(p) ? Math.min(1, p * Math.max(1, m)) : NaN));
  }
  return adjustPValues(pvals, method);
}

/** Pooled equal-variance Student's independent t-test */
export function studentTTest(x1: number[], x2: number[], alpha = 0.05) {
  const n1 = x1.length;
  const n2 = x2.length;
  const m1 = mean(x1);
  const m2 = mean(x2);
  const s1 = sd(x1);
  const s2 = sd(x2);
  const df = n1 + n2 - 2;
  if (df <= 0) {
    return { diff: m1 - m2, t: NaN, df: 0, p: NaN, ciLow: NaN, ciHigh: NaN, hedgesG: NaN, varRatio: NaN };
  }
  const sp2 = ((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df;
  const sp = Math.sqrt(Math.max(0, sp2));
  const se = sp * Math.sqrt(1 / n1 + 1 / n2);
  const diff = m1 - m2;
  const t = se > 0 ? diff / se : diff === 0 ? 0 : Math.sign(diff) * Infinity;
  const p = se > 0 ? tPValueTwoSided(t, df) : diff === 0 ? 1 : 0;
  const tCrit = tCriticalTwoSided(alpha, df);
  const j = df > 1 ? 1 - 3 / (4 * df - 1) : 1;
  const hedgesG = sp > 0 ? (diff / sp) * j : diff === 0 ? 0 : Math.sign(diff) * Infinity;
  const minS2 = Math.min(s1 * s1, s2 * s2);
  const maxS2 = Math.max(s1 * s1, s2 * s2);
  const varRatio = minS2 > 0 ? maxS2 / minS2 : maxS2 === 0 ? 1 : Infinity;
  return { diff, t, df, p, ciLow: diff - tCrit * se, ciHigh: diff + tCrit * se, hedgesG, varRatio };
}

/** Exact paired-samples Student's t-test on matched pairs (x1[i] - x2[i]) */
export function pairedTTest(x1: number[], x2: number[], alpha = 0.05) {
  const n = Math.min(x1.length, x2.length);
  const diffs: number[] = [];
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(x1[i]) && Number.isFinite(x2[i])) diffs.push(x1[i] - x2[i]);
  }
  const k = diffs.length;
  if (k < 2) {
    return { n: k, meanDiff: NaN, sdDiff: NaN, t: NaN, df: 0, p: NaN, ciLow: NaN, ciHigh: NaN, cohensDz: NaN };
  }
  const md = mean(diffs);
  const sdd = sd(diffs);
  const se = sdd / Math.sqrt(k);
  const df = k - 1;
  const t = se > 0 ? md / se : md === 0 ? 0 : Math.sign(md) * Infinity;
  const p = se > 0 ? tPValueTwoSided(t, df) : md === 0 ? 1 : 0;
  const tCrit = tCriticalTwoSided(alpha, df);
  const cohensDz = sdd > 0 ? md / sdd : md === 0 ? 0 : Math.sign(md) * Infinity;
  return { n: k, meanDiff: md, sdDiff: sdd, t, df, p, ciLow: md - tCrit * se, ciHigh: md + tCrit * se, cohensDz };
}

/**
 * Snap near-equal non-negative values separated only by IEEE-754 subtraction noise
 * (relative tolerance 1e-12) to a shared canonical value so rank-based tests treat
 * mathematically identical differences (e.g. 43.1 - 40.2 vs 12.9 - 10.0) as ties.
 */
function snapFloatTies(vals: number[], relTol = 1e-12): number[] {
  const n = vals.length;
  if (n <= 1) return [...vals];
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => vals[a] - vals[b]);
  const out = new Array<number>(n);
  let anchor = vals[order[0]];
  out[order[0]] = anchor;
  for (let k = 1; k < n; k++) {
    const v = vals[order[k]];
    const scale = Math.max(1e-15, Math.abs(anchor), Math.abs(v));
    if (Math.abs(v - anchor) <= relTol * scale) {
      out[order[k]] = anchor;
    } else {
      anchor = v;
      out[order[k]] = v;
    }
  }
  return out;
}

/**
 * Distribution-free two-sample Hodges–Lehmann location shift (median of all x_i - y_j)
 * and exact (n1+n2 <= 30, n1*n2 <= 400) or continuity-corrected normal-approx (1 - alpha) CI.
 * Returns NaN CI bounds when sample size is too small to attain coverage >= (1 - alpha)
 * or when n1*n2 exceeds the exact pairwise array cap (25,000).
 */
export function hodgesLehmannTwoSample(
  x1: number[],
  x2: number[],
  alpha = 0.05
): { estimate: number; ciLow: number; ciHigh: number; method: 'exact' | 'normal' | 'unavailable' } {
  const a = x1.filter((v) => Number.isFinite(v));
  const b = x2.filter((v) => Number.isFinite(v));
  const n1 = a.length;
  const n2 = b.length;
  if (n1 === 0 || n2 === 0) return { estimate: NaN, ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
  const N = n1 * n2;
  if (N > 25000) {
    const s1 = [...a].sort((u, v) => u - v);
    const s2 = [...b].sort((u, v) => u - v);
    return {
      estimate: quantileType7(s1, 0.5) - quantileType7(s2, 0.5),
      ciLow: NaN,
      ciHigh: NaN,
      method: 'unavailable',
    };
  }
  const diffs = new Array<number>(N);
  let p = 0;
  for (let i = 0; i < n1; i++) {
    for (let j = 0; j < n2; j++) diffs[p++] = a[i] - b[j];
  }
  diffs.sort((u, v) => u - v);
  const estimate = quantileType7(diffs, 0.5);

  if (n1 + n2 <= 30 && N <= 400) {
    // Exact Mann–Whitney U null distribution counts via subset-sum DP
    const dp: Float64Array[] = Array.from({ length: n1 + 1 }, () => new Float64Array(N + 1));
    dp[0][0] = 1;
    const totalN = n1 + n2;
    for (let r = 1; r <= totalN; r++) {
      const cMax = Math.min(r, n1);
      for (let c = cMax; c >= 1; c--) {
        const shift = r - c;
        const cur = dp[c];
        const prev = dp[c - 1];
        for (let u = N; u >= shift; u--) cur[u] += prev[u - shift];
      }
    }
    const dist = dp[n1];
    let totalWays = 0;
    for (let u = 0; u <= N; u++) totalWays += dist[u];
    let cum = 0;
    let cRank = 0;
    for (let u = 0; u < Math.floor(N / 2); u++) {
      cum += dist[u];
      if ((2 * cum) / totalWays <= alpha + 1e-12) {
        cRank = u + 1;
      } else {
        break;
      }
    }
    if (cRank < 1) return { estimate, ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
    return { estimate, ciLow: diffs[cRank - 1], ciHigh: diffs[N - cRank], method: 'exact' };
  }

  const mu = N / 2;
  const sigma = Math.sqrt((N * (n1 + n2 + 1)) / 12);
  const z = normInv(1 - alpha / 2);
  const cRank = Math.floor(0.5 + mu - z * sigma);
  if (cRank < 1 || cRank > Math.floor(N / 2)) {
    return { estimate, ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
  }
  return { estimate, ciLow: diffs[cRank - 1], ciHigh: diffs[N - cRank], method: 'normal' };
}

/**
 * Distribution-free paired Hodges–Lehmann pseudomedian (median of Walsh averages (d_i + d_j)/2, i <= j)
 * and exact (m <= 20) or continuity-corrected normal-approx (1 - alpha) CI.
 */
export function hodgesLehmannPaired(
  diffsInput: number[],
  alpha = 0.05
): { estimate: number; ciLow: number; ciHigh: number; method: 'exact' | 'normal' | 'unavailable' } {
  const all = diffsInput.filter((d) => Number.isFinite(d));
  const m = all.length;
  if (m === 0) return { estimate: NaN, ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
  if (m > 220) {
    const s = [...all].sort((u, v) => u - v);
    return { estimate: quantileType7(s, 0.5), ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
  }
  const M = (m * (m + 1)) / 2;
  const walsh = new Array<number>(M);
  let p = 0;
  for (let i = 0; i < m; i++) {
    for (let j = i; j < m; j++) walsh[p++] = 0.5 * (all[i] + all[j]);
  }
  walsh.sort((u, v) => u - v);
  const estimate = quantileType7(walsh, 0.5);

  if (m <= 20) {
    const dp = new Float64Array(M + 1);
    dp[0] = 1;
    for (let r = 1; r <= m; r++) {
      for (let s = M; s >= r; s--) dp[s] += dp[s - r];
    }
    const total = Math.pow(2, m);
    let cum = 0;
    let cRank = 0;
    for (let s = 0; s < Math.floor(M / 2); s++) {
      cum += dp[s];
      if ((2 * cum) / total <= alpha + 1e-12) {
        cRank = s + 1;
      } else {
        break;
      }
    }
    if (cRank < 1) return { estimate, ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
    return { estimate, ciLow: walsh[cRank - 1], ciHigh: walsh[M - cRank], method: 'exact' };
  }

  const mu = M / 2;
  const sigma = Math.sqrt((m * (m + 1) * (2 * m + 1)) / 24);
  const z = normInv(1 - alpha / 2);
  const cRank = Math.floor(0.5 + mu - z * sigma);
  if (cRank < 1 || cRank > Math.floor(M / 2)) {
    return { estimate, ciLow: NaN, ciHigh: NaN, method: 'unavailable' };
  }
  return { estimate, ciLow: walsh[cRank - 1], ciHigh: walsh[M - cRank], method: 'normal' };
}

/** Wilcoxon signed-rank test (exact distribution for non-zero n <= 16 without ties, normal approx with tie correction otherwise) */
export function wilcoxonSignedRank(x1: number[], x2: number[]) {
  const n = Math.min(x1.length, x2.length);
  const allDiffs: number[] = [];
  const nonZero: number[] = [];
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(x1[i]) && Number.isFinite(x2[i])) {
      const d = x1[i] - x2[i];
      allDiffs.push(d);
      if (Math.abs(d) > 1e-12) nonZero.push(d);
    }
  }
  const sortedAll = [...allDiffs].sort((a, b) => a - b);
  const medianDiff = sortedAll.length > 0 ? quantileType7(sortedAll, 0.5) : 0;
  const m = nonZero.length;
  if (m === 0) return { n: 0, wPlus: 0, wMinus: 0, z: 0, p: 1, r: 0, medianDiff };

  const absVals = snapFloatTies(nonZero.map((d) => Math.abs(d)));
  const { ranks, tieCounts } = averageRanks(absVals);
  let wPlus = 0;
  let wMinus = 0;
  for (let i = 0; i < m; i++) {
    if (nonZero[i] > 0) wPlus += ranks[i];
    else wMinus += ranks[i];
  }
  const wMin = Math.min(wPlus, wMinus);

  // Exact enumeration when m <= 16 and no ties
  const hasTies = tieCounts.some((c) => c > 1);
  if (m <= 16 && !hasTies) {
    const total = 1 << m;
    const maxW = (m * (m + 1)) / 2;
    const dp = new Float64Array(maxW + 1);
    dp[0] = 1;
    for (let r = 1; r <= m; r++) {
      for (let s = maxW; s >= r; s--) dp[s] += dp[s - r];
    }
    let tail = 0;
    const target = Math.floor(wMin + 1e-9);
    for (let s = 0; s <= target; s++) tail += dp[s];
    const p = Math.min(1, (2 * tail) / total);
    const meanW = (m * (m + 1)) / 4;
    const sdW = Math.sqrt((m * (m + 1) * (2 * m + 1)) / 24);
    const z = sdW > 0 ? (wPlus - meanW) / sdW : 0;
    return { n: m, wPlus, wMinus, z, p, r: Math.abs(z) / Math.sqrt(m), medianDiff };
  }

  const meanW = (m * (m + 1)) / 4;
  let tieTerm = 0;
  for (const t of tieCounts) tieTerm += t * t * t - t;
  const varW = (m * (m + 1) * (2 * m + 1) - tieTerm / 2) / 24;
  const sdW = Math.sqrt(Math.max(1e-12, varW));
  const diffW = Math.abs(wPlus - meanW);
  const z = (Math.max(0, diffW - 0.5) / sdW) * (wPlus >= meanW ? 1 : -1);
  const p = normPValueTwoSided(z);
  return { n: m, wPlus, wMinus, z, p, r: Math.abs(z) / Math.sqrt(m), medianDiff };
}

// ============================================================================
// EFFECTIVE DATASET MATERIALISATION & ASSUMPTION-GUARDED COMPARISONS
// ============================================================================

export function getRowGroupValue(
  row: DatasetRow,
  groupingColumn: string,
  rowAnnotations: Record<number, RowAnnotationConfig>
): string | null {
  if (!groupingColumn) return null;
  if (groupingColumn === ROW_ANNOTATION_GROUP_KEY) {
    const g = rowAnnotations[row.__rowIndex]?.group?.trim();
    return g ? g : null;
  }
  const v = row[groupingColumn];
  if (v === null || v === undefined || String(v).trim() === '') return null;
  return String(v).trim();
}

export function buildMappedDatasetView(
  table: DataTableAsset,
  mapping: WorksheetMappingConfig,
  sens: SensitivityOptions,
  options?: {
    groupingColumn?: string;
    outcomeCols?: string[];
    missingStrategy?: ComparisonConfig['missingStrategy'];
    outlierStrategy?: ComparisonConfig['outlierStrategy'];
  }
): {
  rows: DatasetRow[];
  excludedOutlierRows: { column: string; rowIndices: number[] }[];
  flaggedOutliersByColGroup: Map<string, number>;
  imputedCellCount: number;
} {
  const excl = new Set(sens.excludeRowIndices);
  let rows: DatasetRow[] = table.rows
    .filter((r) => !excl.has(r.__rowIndex) && !mapping.rowAnnotations[r.__rowIndex]?.excluded)
    .map((r) => ({ ...r }));

  const gCol = options?.groupingColumn ?? '';
  const outcomes = options?.outcomeCols ?? [];
  const missingStrategy = options?.missingStrategy ?? 'keep_blank_pairwise';
  const outlierStrategy = options?.outlierStrategy ?? 'keep_all';
  let imputedCellCount = 0;

  // Missing-value handling
  if (missingStrategy === 'complete_case_listwise' && outcomes.length > 0) {
    rows = rows.filter((r) =>
      outcomes.every((c) => typeof r[c] === 'number' && Number.isFinite(r[c] as number))
    );
  } else if (missingStrategy === 'within_group_mean_sim' && gCol && outcomes.length > 0) {
    const means = new Map<string, number>();
    const groupKeys = Array.from(
      new Set(rows.map((r) => getRowGroupValue(r, gCol, mapping.rowAnnotations)).filter((v): v is string => Boolean(v)))
    );
    for (const gk of groupKeys) {
      const gRows = rows.filter((r) => getRowGroupValue(r, gCol, mapping.rowAnnotations) === gk);
      for (const c of outcomes) {
        const vals = gRows.map((r) => r[c]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (vals.length > 0) means.set(`${gk}|${c}`, mean(vals));
      }
    }
    for (const r of rows) {
      const gk = getRowGroupValue(r, gCol, mapping.rowAnnotations);
      if (!gk) continue;
      for (const c of outcomes) {
        if (r[c] === null || r[c] === undefined || r[c] === '') {
          const mv = means.get(`${gk}|${c}`);
          if (mv !== undefined) {
            r[c] = mv;
            imputedCellCount++;
          }
        }
      }
    }
  }

  // Tukey outlier detection & optional exclusion
  const excludedOutlierRows: { column: string; rowIndices: number[] }[] = [];
  const flaggedOutliersByColGroup = new Map<string, number>();

  if (outlierStrategy !== 'keep_all' && outcomes.length > 0) {
    const mult = outlierStrategy === 'exclude_tukey_3_0' ? 3.0 : 1.5;
    for (const c of outcomes) {
      const excludedForCol: number[] = [];
      const groupKeys = gCol
        ? Array.from(
            new Set(rows.map((r) => getRowGroupValue(r, gCol, mapping.rowAnnotations)).filter((v): v is string => Boolean(v)))
          )
        : ['__all__'];

      for (const gk of groupKeys) {
        const sub = gCol
          ? rows.filter((r) => getRowGroupValue(r, gCol, mapping.rowAnnotations) === gk)
          : rows;
        const vals = sub
          .map((r) => r[c])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
          .sort((a, b) => a - b);
        if (vals.length < 4) continue;
        const q1 = quantileType7(vals, 0.25);
        const q3 = quantileType7(vals, 0.75);
        const iqr = q3 - q1;
        if (iqr <= 0) continue;
        const lo = q1 - mult * iqr;
        const hi = q3 + mult * iqr;
        let flagged = 0;
        for (const r of sub) {
          const v = r[c];
          if (typeof v === 'number' && Number.isFinite(v) && (v < lo || v > hi)) {
            flagged++;
            if (outlierStrategy === 'exclude_tukey_1_5' || outlierStrategy === 'exclude_tukey_3_0') {
              r[c] = null; // Non-destructive cell mask on cloned view row
              excludedForCol.push(r.__rowIndex);
            }
          }
        }
        flaggedOutliersByColGroup.set(`${c}|${gk}`, flagged);
      }
      if (excludedForCol.length > 0) {
        excludedOutlierRows.push({ column: c, rowIndices: excludedForCol.sort((a, b) => a - b) });
      }
    }
  }

  return { rows, excludedOutlierRows, flaggedOutliersByColGroup, imputedCellCount };
}

function fmtNum(v: number, d = 2): string {
  if (Number.isFinite(v)) return v.toFixed(d);
  if (v === Infinity) return '∞';
  if (v === -Infinity) return '-∞';
  return '—';
}

/**
 * Execute an assumption-guarded scientific comparison using the user's explicit
 * mapping & comparison configuration. Never runs blindly when required assumptions
 * (pairing, independence, valid groups, matched pair IDs) are unestablished.
 */
export function runGuardedComparison(
  table: DataTableAsset,
  mapping: WorksheetMappingConfig,
  comparison: ComparisonConfig,
  sens: SensitivityOptions
): GuardedComparisonReport {
  const blockedReasons: string[] = [];
  const warnings: string[] = [];
  const assumptionSummary: string[] = [];
  const alpha = comparison.alpha > 0 && comparison.alpha < 1 ? comparison.alpha : 0.05;
  const confLevel = comparison.confidenceLevel || Math.round((1 - alpha) * 100) / 100;
  const ciAlpha = Math.max(0.0001, Math.min(0.5, 1 - confLevel));

  const isCorr = comparison.testChoice === 'pearson_corr' || comparison.testChoice === 'spearman_corr';

  // Gate 1: Outcome variables
  const validOutcomes = comparison.outcomeVariables.filter(
    (c) => table.columns.includes(c) && mapping.columns[c]?.dataType === 'numerical'
  );
  if (isCorr) {
    if (validOutcomes.length < 2) {
      blockedReasons.push('Select at least 2 numerical variables to run correlation analysis.');
    }
  } else if (validOutcomes.length === 0) {
    blockedReasons.push('Select at least 1 numerical dependent variable to compare.');
  }

  // Gate 2: Pairing & independence must be explicitly declared (never guessed!)
  if (!isCorr) {
    if (comparison.pairing === 'unknown') {
      blockedReasons.push(
        'Specify whether comparisons are Paired (matched subjects/samples) or Unpaired before running statistical tests.'
      );
    }
    if (comparison.independence === 'unknown') {
      blockedReasons.push(
        'Specify whether observations are Independent or Repeated measurements before running statistical tests.'
      );
    }
  }

  // Gate 3: Grouping variable & group count
  const hasGroupSource =
    comparison.groupingColumn === ROW_ANNOTATION_GROUP_KEY ||
    (Boolean(comparison.groupingColumn) && table.columns.includes(comparison.groupingColumn));
  if (!isCorr && !hasGroupSource) {
    blockedReasons.push(
      'Select a valid Grouping Column (or annotate row groups under "Rows & Groups") before comparing groups.'
    );
  }
  const activeGroups = comparison.selectedGroups.filter((g) => g.trim().length > 0);
  if (!isCorr && activeGroups.length < 2) {
    blockedReasons.push('Select at least 2 experimental groups to compare.');
  }
  if (!isCorr && comparison.comparisonMode === 'vs_control' && (!comparison.controlGroup || !activeGroups.includes(comparison.controlGroup))) {
    blockedReasons.push('Select a Control / Reference group included among the compared groups for "Each vs Control" comparisons.');
  }

  // Gate 4: Paired test requirements
  const requiresPairId =
    !isCorr &&
    (comparison.pairing === 'paired' ||
      comparison.testChoice === 'paired_t' ||
      comparison.testChoice === 'wilcoxon_signed_rank');
  if (requiresPairId) {
    if (comparison.pairing === 'unpaired') {
      blockedReasons.push(
        `Selected test (${comparison.testChoice}) requires paired data, but design is marked Unpaired. Update pairing or switch test.`
      );
    }
    if (!comparison.pairIdColumn || !table.columns.includes(comparison.pairIdColumn)) {
      blockedReasons.push(
        'Paired comparison requires a Subject / Pair Identifier column so observations are matched unambiguously (row order is never assumed).'
      );
    }
  }

  // Gate 5: Repeated measures across >= 3 groups warning
  if (!isCorr && comparison.independence === 'repeated' && activeGroups.length >= 3 && (comparison.testChoice === 'one_way_anova' || comparison.testChoice === 'kruskal_wallis')) {
    blockedReasons.push(
      `Standard ${comparison.testChoice === 'one_way_anova' ? 'one-way ANOVA' : 'Kruskal–Wallis'} assumes independent groups, which is invalid for repeated measurements across ${activeGroups.length} levels. Use pairwise paired tests with multiplicity correction or confirm independence.`
    );
  }

  // Gate 6: Check if summary table is mistakenly analysed as raw
  const hasSummaryOutcome = validOutcomes.some((c) =>
    ['summary_mean', 'summary_sd', 'summary_sem'].includes(mapping.columns[c]?.valueKind ?? '')
  );
  if (hasSummaryOutcome) {
    warnings.push(
      'One or more selected variables are tagged as pre-aggregated summary statistics. Verify replicate counts (n) and use summary-based ANOVA where appropriate.'
    );
  }

  if (comparison.missingStrategy === 'within_group_mean_sim') {
    warnings.push(
      'Simulated within-group mean imputation [SIM] is active — artificially reduces variance and should be used only for sensitivity checks.'
    );
  }

  // Missing units warning (transparent, non-blocking)
  const missingUnitCols = validOutcomes.filter((c) => !mapping.columns[c]?.unit?.trim());
  if (missingUnitCols.length > 0) {
    warnings.push(
      `Units not yet specified for: ${missingUnitCols.map((c) => mapping.columns[c]?.displayName ?? c).join(', ')}. Define units in Column Mapping for publication-ready tables.`
    );
  }

  if (blockedReasons.length > 0) {
    return {
      canRun: false,
      blockedReasons,
      warnings,
      assumptionSummary,
      excludedOutlierRows: [],
      imputedCellCount: 0,
      omnibus: [],
      pairwise: [],
      effectiveAlpha: alpha,
      confidenceLevel: confLevel,
      multiplicity: comparison.multiplicity,
    };
  }

  const { rows, excludedOutlierRows, flaggedOutliersByColGroup, imputedCellCount } = buildMappedDatasetView(
    table,
    mapping,
    sens,
    {
      groupingColumn: comparison.groupingColumn,
      outcomeCols: validOutcomes,
      missingStrategy: comparison.missingStrategy,
      outlierStrategy: comparison.outlierStrategy,
    }
  );

  const labelForGroup = (raw: string) =>
    mapping.groups.find((g) => g.name === raw)?.displayLabel ?? raw;

  const omnibus: GuardedComparisonOutcomeOmnibus[] = [];
  const pairwise: GuardedComparisonPairResult[] = [];

  // Correlation mode
  if (isCorr) {
    assumptionSummary.push(
      comparison.testChoice === 'pearson_corr'
        ? 'Pearson r assesses linear association assuming approximate bivariate normality and no extreme leverage points.'
        : 'Spearman ρ assesses monotonic rank association (robust to non-normality and monotone transformations).'
    );
    for (let i = 0; i < validOutcomes.length; i++) {
      for (let j = i + 1; j < validOutcomes.length; j++) {
        const c1 = validOutcomes[i];
        const c2 = validOutcomes[j];
        const xs: number[] = [];
        const ys: number[] = [];
        for (const r of rows) {
          const v1 = r[c1];
          const v2 = r[c2];
          if (typeof v1 === 'number' && Number.isFinite(v1) && typeof v2 === 'number' && Number.isFinite(v2)) {
            xs.push(v1);
            ys.push(v2);
          }
        }
        if (xs.length < 4) {
          warnings.push(`Skipped correlation (${c1} vs ${c2}): only ${xs.length} complete pairs (need ≥ 4).`);
          continue;
        }
        const notes: string[] = [];
        if (comparison.testChoice === 'pearson_corr') {
          const pr = pearsonCorr(xs, ys);
          const sw1 = xs.length >= 3 ? shapiroWilk(xs).p : NaN;
          const sw2 = ys.length >= 3 ? shapiroWilk(ys).p : NaN;
          if ((Number.isFinite(sw1) && sw1 < 0.05) || (Number.isFinite(sw2) && sw2 < 0.05)) {
            notes.push('Shapiro–Wilk p < 0.05; consider Spearman ρ');
          }
          const z = Math.abs(pr.r) < 0.999999 ? Math.atanh(pr.r) : 0;
          const se = xs.length > 3 ? 1 / Math.sqrt(xs.length - 3) : NaN;
          const zCrit = tCriticalTwoSided(ciAlpha, 1e6);
          pairwise.push({
            outcomeKey: `${c1}|${c2}`,
            outcomeLabel: `${mapping.columns[c1]?.displayName ?? c1} vs ${mapping.columns[c2]?.displayName ?? c2}`,
            unit: [mapping.columns[c1]?.unit, mapping.columns[c2]?.unit].filter(Boolean).join(' / '),
            group1: mapping.columns[c1]?.displayName ?? c1,
            group2: mapping.columns[c2]?.displayName ?? c2,
            n1: xs.length,
            n2: ys.length,
            summary1: `${fmtNum(mean(xs))} ± ${fmtNum(sd(xs))}`,
            summary2: `${fmtNum(mean(ys))} ± ${fmtNum(sd(ys))}`,
            estimateLabel: 'r',
            estimate: pr.r,
            ciLow: Number.isFinite(se) ? Math.tanh(z - zCrit * se) : NaN,
            ciHigh: Number.isFinite(se) ? Math.tanh(z + zCrit * se) : NaN,
            effectSizeLabel: 'R²',
            effectSize: pr.r * pr.r,
            testUsed: 'Pearson correlation',
            statisticLabel: `r = ${fmtNum(pr.r, 3)} (n=${xs.length})`,
            rawP: pr.p,
            adjustedP: pr.p,
            significant: false,
            assumptionNotes: notes,
          });
        } else {
          const sp = spearmanCorr(xs, ys, ciAlpha);
          pairwise.push({
            outcomeKey: `${c1}|${c2}`,
            outcomeLabel: `${mapping.columns[c1]?.displayName ?? c1} vs ${mapping.columns[c2]?.displayName ?? c2}`,
            unit: [mapping.columns[c1]?.unit, mapping.columns[c2]?.unit].filter(Boolean).join(' / '),
            group1: mapping.columns[c1]?.displayName ?? c1,
            group2: mapping.columns[c2]?.displayName ?? c2,
            n1: xs.length,
            n2: ys.length,
            summary1: `${fmtNum(describe(xs).median)} (IQR)`,
            summary2: `${fmtNum(describe(ys).median)} (IQR)`,
            estimateLabel: 'ρ',
            estimate: sp.rho,
            ciLow: sp.ciLow,
            ciHigh: sp.ciHigh,
            effectSizeLabel: 'ρ²',
            effectSize: sp.rho * sp.rho,
            testUsed: 'Spearman rank correlation',
            statisticLabel: `ρ = ${fmtNum(sp.rho, 3)} (n=${xs.length})`,
            rawP: sp.p,
            adjustedP: sp.p,
            significant: false,
            assumptionNotes: notes,
          });
        }
      }
    }
  } else {
    // Group comparisons
    assumptionSummary.push(
      `Design confirmed: ${comparison.pairing === 'paired' ? 'Paired / matched' : 'Unpaired'}, ${
        comparison.independence === 'repeated' ? 'Repeated measurements' : 'Independent observations'
      }.`
    );
    assumptionSummary.push(
      `Significance α = ${alpha}, Confidence level = ${Math.round(confLevel * 100)}%, Multiplicity = ${comparison.multiplicity.toUpperCase()}.`
    );

    // Build target group pairs
    const targetPairs: [string, string][] = [];
    if (comparison.comparisonMode === 'two_group') {
      targetPairs.push([activeGroups[0], activeGroups[1]]);
    } else if (comparison.comparisonMode === 'vs_control' && comparison.controlGroup) {
      for (const g of activeGroups) {
        if (g !== comparison.controlGroup) targetPairs.push([g, comparison.controlGroup]);
      }
    } else {
      for (let i = 0; i < activeGroups.length; i++) {
        for (let j = i + 1; j < activeGroups.length; j++) {
          targetPairs.push([activeGroups[i], activeGroups[j]]);
        }
      }
    }

    for (const outcome of validOutcomes) {
      const colCfg = mapping.columns[outcome];
      const outLabel = colCfg?.displayName ?? outcome;
      const outUnit = colCfg?.unit ?? '';

      const groupBuckets = activeGroups.map((g) => {
        const subRows = rows.filter((r) => getRowGroupValue(r, comparison.groupingColumn, mapping.rowAnnotations) === g);
        const vals = subRows.map((r) => r[outcome]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        const d = describe(vals, ciAlpha);
        if (comparison.expectedReplicates && vals.length < comparison.expectedReplicates) {
          warnings.push(
            `${outLabel} — group "${labelForGroup(g)}" has n = ${vals.length} (fewer than expected ${comparison.expectedReplicates} replicates).`
          );
        }
        return {
          rawName: g,
          label: labelForGroup(g),
          subRows,
          vals,
          desc: d,
          flaggedOutliers: flaggedOutliersByColGroup.get(`${outcome}|${g}`) ?? 0,
        };
      });

      const validBuckets = groupBuckets.filter((b) => b.vals.length >= 2);
      const shapiroPs = validBuckets
        .filter((b) => b.vals.length >= 3)
        .map((b) => b.desc.shapiroP)
        .filter((p) => Number.isFinite(p));
      const minShapiroP = shapiroPs.length > 0 ? Math.min(...shapiroPs) : undefined;

      // Omnibus test for >=3 independent groups
      if (activeGroups.length >= 3 && comparison.independence === 'independent' && validBuckets.length >= 3) {
        const useKw =
          comparison.testChoice === 'kruskal_wallis' ||
          (comparison.testChoice === 'auto_guarded' && minShapiroP !== undefined && minShapiroP < 0.05);
        if (useKw) {
          const kw = kruskalWallis(validBuckets.map((b) => b.vals));
          omnibus.push({
            outcomeKey: outcome,
            outcomeLabel: outLabel,
            unit: outUnit,
            testUsed: 'Kruskal–Wallis H',
            statisticLabel: `H(${kw.df}) = ${fmtNum(kw.H, 3)}`,
            p: kw.p,
            effectLabel: 'Non-parametric omnibus',
            shapiroMinP: minShapiroP,
            groupSummaries: groupBuckets.map((b) => ({
              group: b.label,
              n: b.vals.length,
              mean: b.desc.mean,
              sd: b.desc.sd,
              median: b.desc.median,
              iqr: `${fmtNum(b.desc.q1)}–${fmtNum(b.desc.q3)}`,
              flaggedOutliers: b.flaggedOutliers,
            })),
          });
        } else {
          const an = oneWayAnovaRaw(validBuckets.map((b) => ({ label: b.label, values: b.vals })));
          omnibus.push({
            outcomeKey: outcome,
            outcomeLabel: outLabel,
            unit: outUnit,
            testUsed: 'One-way ANOVA',
            statisticLabel: `F(${an.dfBetween}, ${an.dfWithin}) = ${fmtNum(an.F, 3)}`,
            p: an.p,
            effectLabel: `η² = ${fmtNum(an.eta2, 3)}`,
            shapiroMinP: minShapiroP,
            groupSummaries: groupBuckets.map((b) => ({
              group: b.label,
              n: b.vals.length,
              mean: b.desc.mean,
              sd: b.desc.sd,
              median: b.desc.median,
              iqr: `${fmtNum(b.desc.q1)}–${fmtNum(b.desc.q3)}`,
              flaggedOutliers: b.flaggedOutliers,
            })),
          });
        }
      }

      // Pairwise comparisons
      for (const [g1Raw, g2Raw] of targetPairs) {
        const b1 = groupBuckets.find((b) => b.rawName === g1Raw);
        const b2 = groupBuckets.find((b) => b.rawName === g2Raw);
        if (!b1 || !b2) continue;

        const notes: string[] = [];
        if (comparison.pairing === 'paired' && comparison.pairIdColumn) {
          const pidCol = comparison.pairIdColumn;
          const bucket1 = new Map<string, number[]>();
          const bucket2 = new Map<string, number[]>();
          for (const r of b1.subRows) {
            const id = String(r[pidCol] ?? '').trim();
            const v = r[outcome];
            if (id && typeof v === 'number' && Number.isFinite(v)) {
              const arr = bucket1.get(id) ?? [];
              arr.push(v);
              bucket1.set(id, arr);
            }
          }
          for (const r of b2.subRows) {
            const id = String(r[pidCol] ?? '').trim();
            const v = r[outcome];
            if (id && typeof v === 'number' && Number.isFinite(v)) {
              const arr = bucket2.get(id) ?? [];
              arr.push(v);
              bucket2.set(id, arr);
            }
          }
          const dupIds1 = Array.from(bucket1.entries()).filter(([, arr]) => arr.length > 1).map(([id]) => id);
          const dupIds2 = Array.from(bucket2.entries()).filter(([, arr]) => arr.length > 1).map(([id]) => id);
          if (dupIds1.length > 0 || dupIds2.length > 0) {
            const sampleIds = Array.from(new Set([...dupIds1, ...dupIds2])).slice(0, 5).join(', ');
            const dupMsg = `Duplicate "${pidCol}" entries collapsed by arithmetic mean for ${outLabel} (${b1.label}: ${dupIds1.length}, ${b2.label}: ${dupIds2.length}; e.g. ${sampleIds}).`;
            warnings.push(dupMsg);
            notes.push(`Duplicate pair IDs averaged (${sampleIds})`);
          }
          const matchedX1: number[] = [];
          const matchedX2: number[] = [];
          for (const [id, arr1] of bucket1.entries()) {
            const arr2 = bucket2.get(id);
            if (arr2) {
              matchedX1.push(mean(arr1));
              matchedX2.push(mean(arr2));
            }
          }
          if (matchedX1.length < 2) {
            warnings.push(
              `Skipped paired comparison ${outLabel} (${b1.label} vs ${b2.label}): only ${matchedX1.length} matched pair(s) by "${pidCol}".`
            );
            continue;
          }
          const diffs = matchedX1.map((v, i) => v - matchedX2[i]);
          const swDiff = diffs.length >= 3 ? shapiroWilk(diffs).p : NaN;
          const useWilcoxon =
            comparison.testChoice === 'wilcoxon_signed_rank' ||
            (comparison.testChoice === 'auto_guarded' && Number.isFinite(swDiff) && swDiff < 0.05);
          if (Number.isFinite(swDiff) && swDiff < 0.05 && !useWilcoxon) {
            notes.push(`Paired differences Shapiro–Wilk p = ${formatP(swDiff)}; consider Wilcoxon signed-rank`);
          }
          const pt = pairedTTest(matchedX1, matchedX2, ciAlpha);
          if (useWilcoxon) {
            const wx = wilcoxonSignedRank(matchedX1, matchedX2);
            const hl = hodgesLehmannPaired(diffs, ciAlpha);
            if (hl.method === 'unavailable') {
              notes.push(`Distribution-free ${Math.round(confLevel * 100)}% CI unavailable for n = ${matchedX1.length} pairs`);
            }
            pairwise.push({
              outcomeKey: outcome,
              outcomeLabel: outLabel,
              unit: outUnit,
              group1: b1.label,
              group2: b2.label,
              n1: matchedX1.length,
              n2: matchedX2.length,
              summary1: `${fmtNum(describe(matchedX1).median)} (${fmtNum(describe(matchedX1).q1)}–${fmtNum(describe(matchedX1).q3)})`,
              summary2: `${fmtNum(describe(matchedX2).median)} (${fmtNum(describe(matchedX2).q1)}–${fmtNum(describe(matchedX2).q3)})`,
              estimateLabel: 'Hodges–Lehmann Δ',
              estimate: hl.estimate,
              ciLow: hl.ciLow,
              ciHigh: hl.ciHigh,
              effectSizeLabel: 'r',
              effectSize: wx.r,
              testUsed: 'Wilcoxon signed-rank',
              statisticLabel: `W+ = ${fmtNum(wx.wPlus, 1)} (pairs=${matchedX1.length})`,
              rawP: wx.p,
              adjustedP: wx.p,
              significant: false,
              assumptionNotes: notes,
            });
          } else {
            pairwise.push({
              outcomeKey: outcome,
              outcomeLabel: outLabel,
              unit: outUnit,
              group1: b1.label,
              group2: b2.label,
              n1: pt.n,
              n2: pt.n,
              summary1: `${fmtNum(mean(matchedX1))} ± ${fmtNum(sd(matchedX1))}`,
              summary2: `${fmtNum(mean(matchedX2))} ± ${fmtNum(sd(matchedX2))}`,
              estimateLabel: 'Mean Δ',
              estimate: pt.meanDiff,
              ciLow: pt.ciLow,
              ciHigh: pt.ciHigh,
              effectSizeLabel: "Cohen's dz",
              effectSize: pt.cohensDz,
              testUsed: 'Paired t-test',
              statisticLabel: `t(${pt.df}) = ${fmtNum(pt.t, 3)}`,
              rawP: pt.p,
              adjustedP: pt.p,
              significant: false,
              assumptionNotes: notes,
            });
          }
          continue;
        }

        // Unpaired two-group comparison
        if (b1.vals.length < 2 || b2.vals.length < 2) {
          warnings.push(
            `Skipped ${outLabel} (${b1.label} n=${b1.vals.length} vs ${b2.label} n=${b2.vals.length}): need n ≥ 2 per group.`
          );
          continue;
        }
        const cmp = compareTwoGroups(b1.vals, b2.vals, ciAlpha);
        const bothNormal =
          (b1.vals.length < 3 || cmp.desc1.shapiroP > 0.05) &&
          (b2.vals.length < 3 || cmp.desc2.shapiroP > 0.05);
        if (b1.vals.length < 3 || b2.vals.length < 3) {
          notes.push('n < 3 in at least one group: normality cannot be tested reliably');
        }

        if (comparison.testChoice === 'student_t') {
          const st = studentTTest(b1.vals, b2.vals, ciAlpha);
          if (st.varRatio > 4) {
            notes.push(`Variance ratio = ${fmtNum(st.varRatio, 1)} (>4); Welch's t is recommended`);
          }
          if (!bothNormal) notes.push('Shapiro–Wilk p ≤ 0.05; consider Mann–Whitney U');
          pairwise.push({
            outcomeKey: outcome,
            outcomeLabel: outLabel,
            unit: outUnit,
            group1: b1.label,
            group2: b2.label,
            n1: b1.vals.length,
            n2: b2.vals.length,
            summary1: `${fmtNum(cmp.desc1.mean)} ± ${fmtNum(cmp.desc1.sd)}`,
            summary2: `${fmtNum(cmp.desc2.mean)} ± ${fmtNum(cmp.desc2.sd)}`,
            estimateLabel: 'Mean diff',
            estimate: st.diff,
            ciLow: st.ciLow,
            ciHigh: st.ciHigh,
            effectSizeLabel: "Hedges' g",
            effectSize: st.hedgesG,
            testUsed: "Student's t (pooled)",
            statisticLabel: `t(${st.df}) = ${fmtNum(st.t, 3)}`,
            rawP: st.p,
            adjustedP: st.p,
            significant: false,
            assumptionNotes: notes,
          });
        } else if (
          comparison.testChoice === 'mann_whitney' ||
          comparison.testChoice === 'kruskal_wallis' ||
          (comparison.testChoice === 'auto_guarded' && !bothNormal)
        ) {
          if (comparison.testChoice === 'auto_guarded' && !bothNormal) {
            notes.push('Auto-selected Mann–Whitney U due to non-normal group distribution (Shapiro–Wilk p ≤ 0.05)');
          }
          const hl = hodgesLehmannTwoSample(b1.vals, b2.vals, ciAlpha);
          if (hl.method === 'unavailable') {
            notes.push(`Distribution-free ${Math.round(confLevel * 100)}% CI unavailable for n = (${b1.vals.length}, ${b2.vals.length})`);
          }
          pairwise.push({
            outcomeKey: outcome,
            outcomeLabel: outLabel,
            unit: outUnit,
            group1: b1.label,
            group2: b2.label,
            n1: b1.vals.length,
            n2: b2.vals.length,
            summary1: `${fmtNum(cmp.desc1.median)} (${fmtNum(cmp.desc1.q1)}–${fmtNum(cmp.desc1.q3)})`,
            summary2: `${fmtNum(cmp.desc2.median)} (${fmtNum(cmp.desc2.q1)}–${fmtNum(cmp.desc2.q3)})`,
            estimateLabel: 'Hodges–Lehmann Δ',
            estimate: hl.estimate,
            ciLow: hl.ciLow,
            ciHigh: hl.ciHigh,
            effectSizeLabel: 'Rank-biserial r',
            effectSize: (2 * cmp.mannWhitneyU1) / Math.max(1, b1.vals.length * b2.vals.length) - 1,
            testUsed: 'Mann–Whitney U',
            statisticLabel: `U = ${fmtNum(cmp.mannWhitneyU1, 1)}`,
            rawP: cmp.mannWhitneyP,
            adjustedP: cmp.mannWhitneyP,
            significant: false,
            assumptionNotes: notes,
          });
        } else {
          if (!bothNormal) notes.push('Shapiro–Wilk p ≤ 0.05; consider Mann–Whitney U');
          pairwise.push({
            outcomeKey: outcome,
            outcomeLabel: outLabel,
            unit: outUnit,
            group1: b1.label,
            group2: b2.label,
            n1: b1.vals.length,
            n2: b2.vals.length,
            summary1: `${fmtNum(cmp.desc1.mean)} ± ${fmtNum(cmp.desc1.sd)}`,
            summary2: `${fmtNum(cmp.desc2.mean)} ± ${fmtNum(cmp.desc2.sd)}`,
            estimateLabel: 'Mean diff',
            estimate: cmp.meanDiff,
            ciLow: cmp.ciLow,
            ciHigh: cmp.ciHigh,
            effectSizeLabel: "Hedges' g",
            effectSize: cmp.hedgesG,
            testUsed: "Welch's t-test",
            statisticLabel: `t(${fmtNum(cmp.welchDf, 1)}) = ${fmtNum(cmp.welchT, 3)}`,
            rawP: cmp.welchP,
            adjustedP: cmp.welchP,
            significant: false,
            assumptionNotes: notes,
          });
        }
      }
    }
  }

  // Apply multiplicity adjustment across all pairwise p-values
  const adj = adjustPValuesExtended(
    pairwise.map((p) => p.rawP),
    comparison.multiplicity
  );
  for (let i = 0; i < pairwise.length; i++) {
    pairwise[i].adjustedP = adj[i];
    pairwise[i].significant = Number.isFinite(adj[i]) && adj[i] < alpha;
  }

  return {
    canRun: true,
    blockedReasons: [],
    warnings,
    assumptionSummary,
    excludedOutlierRows,
    imputedCellCount,
    omnibus,
    pairwise,
    effectiveAlpha: alpha,
    confidenceLevel: confLevel,
    multiplicity: comparison.multiplicity,
  };
}

/** Convert a verified comparison report into a publication-ready ScientificTableOutput. */
export function comparisonReportToScientificTable(
  report: GuardedComparisonReport,
  comparison: ComparisonConfig,
  tableName: string
): ScientificTableOutput {
  const ciPct = Math.round(report.confidenceLevel * 100);
  return {
    id: `mapped_cmp_${comparison.id}_${Date.now().toString(36)}`,
    title: `${comparison.name} — ${tableName}`,
    subtitle: `${comparison.pairing === 'paired' ? 'Paired' : 'Unpaired'} · ${
      comparison.independence === 'repeated' ? 'Repeated' : 'Independent'
    } · ${report.multiplicity.toUpperCase()} adjusted (α = ${report.effectiveAlpha})`,
    provenance: comparison.missingStrategy === 'within_group_mean_sim' ? 'simulated' : 'calculated',
    isOriginalReproduction: false,
    paperSection: 'Results',
    headers: [
      'Variable (Unit)',
      'Comparison',
      'Group 1 (n)',
      'Group 2 (n)',
      `Diff / Est (${ciPct}% CI)`,
      'Effect Size',
      'Test & Statistic',
      'Raw p',
      `Adj. p (${report.multiplicity.toUpperCase()})`,
    ],
    numericColIndices: [4, 5, 7, 8],
    rows: report.pairwise.map((r) => [
      r.unit ? `${r.outcomeLabel} (${r.unit})` : r.outcomeLabel,
      `${r.group1} vs ${r.group2}`,
      `${r.summary1} (n=${r.n1})`,
      `${r.summary2} (n=${r.n2})`,
      Number.isFinite(r.ciLow) && Number.isFinite(r.ciHigh)
        ? `${fmtNum(r.estimate, 3)} [${fmtNum(r.ciLow, 3)}, ${fmtNum(r.ciHigh, 3)}]`
        : `${fmtNum(r.estimate, 3)} [—]`,
      `${r.effectSizeLabel} = ${fmtNum(r.effectSize, 2)}`,
      `${r.testUsed}; ${r.statisticLabel}`,
      formatP(r.rawP),
      `${formatP(r.adjustedP)}${r.significant ? ' *' : ''}`,
    ]),
    footnote: [
      ...report.assumptionSummary,
      report.excludedOutlierRows.length > 0
        ? `Outlier filter (${comparison.outlierStrategy}) masked rows: ${report.excludedOutlierRows
            .map((e) => `${e.column}: R${e.rowIndices.join(',R')}`)
            .join('; ')}.`
        : '',
      report.imputedCellCount > 0 ? `Includes ${report.imputedCellCount} simulated imputed cell(s) [SIM].` : '',
      '* indicates adjusted p < α.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}

// ============================================================================
// INTELLIGENT CHART RECOMMENDATIONS
// ============================================================================

export function recommendMappedChartTypes(
  table: DataTableAsset,
  mapping: WorksheetMappingConfig
): ChartRecommendationOption[] {
  const cfg = mapping.chartConfig;
  const xCfg = mapping.columns[cfg.xCol];
  const yCfg = mapping.columns[cfg.yCol];
  const hasGroup =
    Boolean(cfg.groupCol) &&
    (cfg.groupCol === ROW_ANNOTATION_GROUP_KEY || table.columns.includes(cfg.groupCol));
  const xNumeric = xCfg?.dataType === 'numerical';
  const xOrderedSeries = xCfg?.role === 'time_point' || xCfg?.role === 'concentration';
  const yNumeric = yCfg?.dataType === 'numerical';
  const n = table.rows.length;

  const opts: ChartRecommendationOption[] = [
    {
      chartType: 'mapped_box',
      renderer: 'mapped_box',
      label: 'Box Plot + Individual Points',
      recommended: hasGroup && !xOrderedSeries && n >= 6 && yNumeric,
      suitability: hasGroup && yNumeric ? (n >= 6 ? 'high' : 'medium') : 'low',
      rationale: 'Displays median, IQR, Tukey whiskers, outliers, and optional individual replicates + mean diamond without hiding skewness.',
      warning: !hasGroup ? 'Select a grouping variable to compare distributions across groups.' : undefined,
    },
    {
      chartType: 'mapped_violin',
      renderer: 'mapped_violin',
      label: 'Violin / KDE Density Plot',
      recommended: hasGroup && !xOrderedSeries && n >= 18 && yNumeric,
      suitability: hasGroup && yNumeric ? (n >= 16 ? 'high' : 'medium') : 'low',
      rationale: 'Reveals multimodality and full distribution shape across experimental groups when replicate count is adequate (n ≥ 8/group).',
      warning: n < 12 ? 'Small sample size — box plot or dot/bar plot is clearer than KDE density.' : undefined,
    },
    {
      chartType: 'mapped_bar',
      renderer: 'mapped_bar',
      label: 'Bar Chart with Error Bars',
      recommended: hasGroup && !xOrderedSeries && n < 6 && yNumeric,
      suitability: hasGroup && yNumeric ? 'high' : 'low',
      rationale: 'Shows group means/medians with SD, SEM, or 95% CI error bars and overlaid individual replicates.',
      warning: cfg.yScale === 'log10' ? 'Bars start from a non-zero baseline on log10 axes; prefer box/scatter/line plots for log scale.' : undefined,
    },
    {
      chartType: 'mapped_line',
      renderer: 'mapped_line',
      label: 'Line Profile (Trend ± Error Bars)',
      recommended: xOrderedSeries && xNumeric && yNumeric,
      suitability: xNumeric && yNumeric ? (xOrderedSeries ? 'high' : 'medium') : 'low',
      rationale: 'Ideal for kinetic time-courses, dose/concentration curves, or ordered factor sweeps across groups with SD/SEM/CI ribbons.',
      warning: !xNumeric ? 'Assign a numerical X-axis variable (e.g. time, concentration, voltage).' : undefined,
    },
    {
      chartType: 'mapped_scatter',
      renderer: 'mapped_scatter',
      label: 'Scatter + Fitted Trendline',
      recommended: !hasGroup && xNumeric && yNumeric,
      suitability: xNumeric && yNumeric ? 'high' : 'low',
      rationale: 'Shows bivariate relationships between two continuous measurements with group colour coding and optional OLS fitted line.',
      warning: !xNumeric || !yNumeric ? 'Requires numerical X and Y variables.' : undefined,
    },
  ];

  // Guarantee at least one recommendation is flagged
  if (!opts.some((o) => o.recommended)) {
    const firstHigh = opts.find((o) => o.suitability === 'high') ?? opts[0];
    firstHigh.recommended = true;
  }
  return opts;
}

// ============================================================================
// PRE-ANALYSIS VALIDATION & INTERPRETATION REPORT
// ============================================================================

export function validateWorksheetMapping(
  table: DataTableAsset,
  mapping: WorksheetMappingConfig
): MappingValidationReport {
  const items: MappingValidationItem[] = [];
  const colList = table.columns.map((c) => mapping.columns[c]).filter(Boolean);

  let confirmedColumns = 0;
  let autoColumns = 0;
  let uncertainColumns = 0;
  let missingUnits = 0;

  // 1. Column identification & ambiguity
  for (const col of colList) {
    if (col.role === 'excluded') continue;
    const allConfirmed = col.roleSource === 'user_confirmed' && col.dataTypeSource === 'user_confirmed';
    const anyUncertain = col.roleSource === 'uncertain' || col.dataTypeSource === 'uncertain';
    if (allConfirmed) confirmedColumns++;
    else if (anyUncertain) uncertainColumns++;
    else autoColumns++;

    if (col.roleSource === 'uncertain' || col.confidence === 'low') {
      items.push({
        id: `amb_${col.columnKey}`,
        severity: 'warning',
        category: 'ambiguous_columns',
        title: `Ambiguous column role: "${col.columnKey}"`,
        detail: col.autoNote ?? `Currently mapped as ${col.role} (${col.dataType}). Confirm its scientific meaning explicitly.`,
        targetTab: 'columns',
        columnKey: col.columnKey,
        source: col.roleSource,
      });
    }

    // 2. Units check (never guessed)
    const needsUnit =
      col.dataType === 'numerical' &&
      !['identifier', 'replicate', 'grouping', 'control', 'metadata', 'excluded'].includes(col.role);
    if (needsUnit && !col.unit.trim()) {
      missingUnits++;
      items.push({
        id: `unit_${col.columnKey}`,
        severity: 'warning',
        category: 'units',
        title: `Missing measurement unit: "${col.displayName}"`,
        detail: 'Unit could not be extracted unambiguously from the header. Enter the exact unit (e.g. mg/L, %, min, V) or "dimensionless".',
        targetTab: 'columns',
        columnKey: col.columnKey,
        source: 'uncertain',
      });
    }

    // 3. Potentially incorrect data types
    const nonEmptyVals = table.rows
      .map((r) => r[col.columnKey])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
    const numericCount = nonEmptyVals.filter((v) => typeof v === 'number' || isNumericToken(String(v))).length;
    if (col.dataType === 'numerical' && nonEmptyVals.length > 0 && numericCount / nonEmptyVals.length < 0.7) {
      items.push({
        id: `dtype_num_${col.columnKey}`,
        severity: 'error',
        category: 'data_types',
        title: `Non-numeric values in numerical column "${col.displayName}"`,
        detail: `Only ${numericCount}/${nonEmptyVals.length} entries parse as finite numbers. Reclassify as categorical/text or inspect raw entries.`,
        targetTab: 'columns',
        columnKey: col.columnKey,
        source: col.dataTypeSource,
      });
    } else if (col.dataType === 'text' && nonEmptyVals.length >= 3 && numericCount === nonEmptyVals.length) {
      items.push({
        id: `dtype_txt_${col.columnKey}`,
        severity: 'warning',
        category: 'data_types',
        title: `Numeric values stored as text in "${col.displayName}"`,
        detail: `All ${nonEmptyVals.length} populated values are numeric — consider changing data type to Numerical or Identifier.`,
        targetTab: 'columns',
        columnKey: col.columnKey,
        source: col.dataTypeSource,
      });
    }
  }

  // Identified variables summary item
  const dependents = colList.filter((c) => c.role === 'dependent' && c.dataType === 'numerical');
  const independents = colList.filter((c) =>
    ['independent', 'time_point', 'concentration', 'grouping', 'control'].includes(c.role)
  );
  if (dependents.length > 0) {
    items.unshift({
      id: 'vars_ok',
      severity: 'ok',
      category: 'variables',
      title: `Identified ${dependents.length} dependent & ${independents.length} independent/grouping variable(s)`,
      detail: `Outcomes: ${dependents.map((d) => (d.unit ? `${d.displayName} (${d.unit})` : d.displayName)).join(', ')}.`,
      targetTab: 'columns',
      source: confirmedColumns === colList.length ? 'user_confirmed' : 'auto',
    });
  } else {
    items.unshift({
      id: 'vars_missing_dep',
      severity: 'error',
      category: 'variables',
      title: 'No numerical dependent (outcome) variable assigned',
      detail: 'Assign at least one numerical column the role "Dependent / Outcome" in Column Mapping.',
      targetTab: 'columns',
    });
  }

  // 4. Wide replicates layout hint
  if (mapping.layout === 'replicates_in_columns') {
    const repGrouped = colList.filter((c) => Boolean(c.replicateGroupName?.trim()));
    items.push({
      id: 'layout_wide_rep',
      severity: repGrouped.length >= 2 ? 'ok' : 'warning',
      category: 'replicates_metadata',
      title:
        repGrouped.length >= 2
          ? `Wide replicate layout ready (${repGrouped.length} replicate columns assigned)`
          : 'Wide replicate layout needs Replicate Group names',
      detail:
        repGrouped.length >= 2
          ? 'Use "Unpivot Wide Replicates → Long Sheet" in Structure & Sheets to create a long-format analysis table.'
          : 'Assign matching Replicate Group labels in Column Mapping before unpivoting.',
      targetTab: repGrouped.length >= 2 ? 'structure' : 'columns',
    });
  }

  // 5. Groups & replicates
  const annotatedRows = Object.values(mapping.rowAnnotations).filter(
    (a) => a.group || a.condition || a.sampleId || a.replicateId || a.timePoint || a.concentration || a.metadataNote || a.isControl
  ).length;
  const excludedRows = Object.values(mapping.rowAnnotations).filter((a) => a.excluded).length;

  if (mapping.groups.length === 1) {
    items.push({
      id: 'grp_single',
      severity: 'warning',
      category: 'groups',
      title: 'Only 1 experimental group detected',
      detail: 'Between-group hypothesis testing requires at least 2 groups. Assign additional groups via a grouping column or row annotations.',
      targetTab: 'rows_groups',
    });
  } else if (mapping.groups.length >= 2) {
    const ctrlCount = mapping.groups.filter((g) => g.isControl).length;
    items.push({
      id: 'grp_ok',
      severity: 'ok',
      category: 'groups',
      title: `${mapping.groups.length} experimental groups configured (${ctrlCount} marked as control/reference)`,
      detail: mapping.groups.map((g) => `${g.displayLabel}${g.isControl ? ' [CTRL]' : ''}`).join(' · '),
      targetTab: 'rows_groups',
      source: mapping.groups.every((g) => g.source === 'user_confirmed') ? 'user_confirmed' : 'auto',
    });
  }

  // 6. Missing values in active rows
  const activeRows = table.rows.filter((r) => !mapping.rowAnnotations[r.__rowIndex]?.excluded);
  const colsWithMissing = dependents.filter((d) =>
    activeRows.some((r) => r[d.columnKey] === null || r[d.columnKey] === undefined || r[d.columnKey] === '')
  );
  if (colsWithMissing.length > 0) {
    items.push({
      id: 'rep_missing',
      severity: 'warning',
      category: 'replicates_metadata',
      title: `Missing values present in ${colsWithMissing.length} outcome column(s)`,
      detail: `Blank cells stay missing (never coerced to zero): ${colsWithMissing.map((c) => c.displayName).join(', ')}. Configure handling under Comparisons.`,
      targetTab: 'comparisons',
    });
  }

  // 7. Comparison configuration validation
  let confirmedComparisons = 0;
  for (const cmp of mapping.comparisons) {
    if (cmp.confirmed) confirmedComparisons++;
    const isCorr = cmp.testChoice === 'pearson_corr' || cmp.testChoice === 'spearman_corr';
    if (!isCorr && (cmp.pairing === 'unknown' || cmp.independence === 'unknown')) {
      items.push({
        id: `cmp_assump_${cmp.id}`,
        severity: 'warning',
        category: 'comparisons',
        title: `Comparison "${cmp.name}": pairing/independence not yet confirmed`,
        detail: 'Specify Paired vs Unpaired and Independent vs Repeated measurements before running statistical tests.',
        targetTab: 'comparisons',
        source: 'uncertain',
      });
    }
    if (!isCorr && cmp.pairing === 'paired' && !cmp.pairIdColumn) {
      items.push({
        id: `cmp_pair_${cmp.id}`,
        severity: 'error',
        category: 'comparisons',
        title: `Comparison "${cmp.name}": missing Pair/Subject ID column`,
        detail: 'Paired analyses require an explicit identifier column to match observations reliably.',
        targetTab: 'comparisons',
      });
    }
    if (!isCorr && cmp.comparisonMode === 'vs_control' && !cmp.controlGroup) {
      items.push({
        id: `cmp_ctrl_${cmp.id}`,
        severity: 'error',
        category: 'comparisons',
        title: `Comparison "${cmp.name}": control group not selected`,
        detail: 'Choose a control/reference group or switch comparison mode to All Pairs.',
        targetTab: 'comparisons',
      });
    }
  }

  // 8. Chart scale validity (guard log10 <= 0)
  const cc = mapping.chartConfig;
  if (cc.yScale === 'log10' && cc.yCol && table.columns.includes(cc.yCol)) {
    const nonPos = activeRows.filter((r) => typeof r[cc.yCol] === 'number' && (r[cc.yCol] as number) <= 0).length;
    if (nonPos > 0) {
      items.push({
        id: 'chart_logy',
        severity: 'error',
        category: 'chart',
        title: `Log10 Y-axis incompatible with ${nonPos} non-positive value(s)`,
        detail: `"${cc.yCol}" contains zero or negative measurements. Switch Y-axis back to Linear scale or exclude non-positive entries.`,
        targetTab: 'chart',
      });
    }
  }
  if (cc.xScale === 'log10' && cc.xCol && table.columns.includes(cc.xCol)) {
    const nonPos = activeRows.filter((r) => typeof r[cc.xCol] === 'number' && (r[cc.xCol] as number) <= 0).length;
    if (nonPos > 0) {
      items.push({
        id: 'chart_logx',
        severity: 'error',
        category: 'chart',
        title: `Log10 X-axis incompatible with ${nonPos} non-positive value(s)`,
        detail: `"${cc.xCol}" contains zero or negative measurements. Switch X-axis back to Linear scale.`,
        targetTab: 'chart',
      });
    }
  }

  const errorCount = items.filter((i) => i.severity === 'error').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;
  const okCount = items.filter((i) => i.severity === 'ok').length;
  const rawScore = 100 - errorCount * 24 - warningCount * 7;
  const readinessScore = Math.max(0, Math.min(100, rawScore));

  return {
    readyForAnalysis: errorCount === 0,
    readinessScore,
    errorCount,
    warningCount,
    okCount,
    counts: {
      totalColumns: colList.filter((c) => c.role !== 'excluded').length,
      confirmedColumns,
      autoColumns,
      uncertainColumns,
      missingUnits,
      annotatedRows,
      excludedRows,
      groupCount: mapping.groups.length,
      confirmedComparisons,
    },
    items,
  };
}

// ============================================================================
// DOWNSTREAM SYNCHRONISATION HELPERS (roleConfig, units, group colours)
// ============================================================================

/** Return "Display Name (unit)" when a mapping exists, otherwise the raw column key. */
export function getColumnDisplayLabel(table: DataTableAsset | undefined, colKey: string): string {
  const cfg = table?.mapping?.columns?.[colKey];
  if (!cfg) return colKey;
  const name = cfg.displayName?.trim() || colKey;
  return cfg.unit?.trim() ? `${name} (${cfg.unit.trim()})` : name;
}

/** Return persistent group colour & display-label lookup merged from project palette + worksheet mapping. */
export function getGroupIdentityMap(
  study: StudyProject | undefined,
  table: DataTableAsset | undefined
): Record<string, GroupIdentityConfig> {
  const out: Record<string, GroupIdentityConfig> = {};
  if (study?.groupPalette) {
    for (const [k, v] of Object.entries(study.groupPalette)) out[k] = v;
  }
  if (table?.mapping?.groups) {
    for (const g of table.mapping.groups) out[g.name] = g;
  }
  return out;
}

/**
 * Apply an updated `WorksheetMappingConfig` onto a `StudyProject`, syncing
 * `roleConfig` (when active sheet), persistent `groupPalette`, and metadata variables.
 */
export function applyMappingToStudy(
  study: StudyProject,
  tableId: string,
  mapping: WorksheetMappingConfig
): StudyProject {
  const updatedMapping: WorksheetMappingConfig = {
    ...mapping,
    updatedAt: new Date().toISOString(),
  };

  const nextPalette: Record<string, GroupIdentityConfig> = { ...(study.groupPalette ?? {}) };
  for (const g of updatedMapping.groups) {
    nextPalette[g.name] = { ...g };
  }

  const nextTables = study.tables.map((t) =>
    t.id === tableId ? { ...t, mapping: updatedMapping } : t
  );

  const isActive = study.activeTableId === tableId || study.tables[0]?.id === tableId;
  if (!isActive) {
    return { ...study, tables: nextTables, groupPalette: nextPalette };
  }

  const cols = Object.values(updatedMapping.columns).filter((c) => c.role !== 'excluded');
  const groupCol =
    cols.find((c) => c.role === 'grouping' && c.roleSource === 'user_confirmed')?.columnKey ??
    cols.find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey ??
    study.roleConfig.groupCol;
  const outcomeCols = cols
    .filter((c) => c.role === 'dependent' && c.dataType === 'numerical')
    .map((c) => c.columnKey);
  const covariateCols = cols
    .filter((c) => c.role === 'covariate' && c.dataType === 'numerical')
    .map((c) => c.columnKey);
  const independentLabels = cols
    .filter((c) => ['independent', 'time_point', 'concentration', 'grouping'].includes(c.role))
    .map((c) => (c.unit ? `${c.displayName} (${c.unit})` : c.displayName));
  const dependentLabels = cols
    .filter((c) => c.role === 'dependent')
    .map((c) => (c.unit ? `${c.displayName} (${c.unit})` : c.displayName));

  return {
    ...study,
    tables: nextTables,
    groupPalette: nextPalette,
    roleConfig: {
      ...study.roleConfig,
      groupCol,
      outcomeCols: outcomeCols.length > 0 ? outcomeCols : study.roleConfig.outcomeCols,
      covariateCols,
    },
    metadata: {
      ...study.metadata,
      independentVars: independentLabels.length > 0 ? independentLabels : study.metadata.independentVars,
      dependentVars: dependentLabels.length > 0 ? dependentLabels : study.metadata.dependentVars,
      groups:
        updatedMapping.groups.length > 0
          ? updatedMapping.groups.map((g) => `${g.displayLabel}${g.isControl ? ' (Control)' : ''}`)
          : study.metadata.groups,
    },
  };
}
