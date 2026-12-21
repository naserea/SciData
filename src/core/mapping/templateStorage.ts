/**
 * Persistent storage, prototype-pollution-safe JSON import/export, compatibility
 * assessment, and multi-worksheet application for reusable Data Mapping Templates.
 */

import type { DataTableAsset } from '../types';
import type { StorageLike } from '../storage/projectStorage';
import { discoverGroupsForColumn, inferWorksheetMapping } from './dataMappingEngine';
import type {
  ColumnMappingConfig,
  GroupIdentityConfig,
  MappingTemplate,
  TemplateCompatibilityReport,
  WorksheetMappingConfig,
} from './types';

export const MAPPING_TEMPLATES_STORAGE_KEY = 'veristat_mapping_templates_v1';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function normColKey(k: string): string {
  return k.toLowerCase().replace(/[^a-z0-9]+/g, '').trim();
}

export function createTemplateFromMapping(
  mapping: WorksheetMappingConfig,
  name: string,
  description = ''
): MappingTemplate {
  const columns = Object.values(mapping.columns).map((c) => ({ ...c }));
  const activeCmp =
    mapping.comparisons.find((c) => c.id === mapping.activeComparisonId) ?? mapping.comparisons[0];
  let comparisonDefaults: MappingTemplate['comparisonDefaults'];
  if (activeCmp) {
    const { id: _id, name: _name, sourceSheetIds: _s, ...rest } = activeCmp;
    comparisonDefaults = { ...rest, outcomeVariables: [...rest.outcomeVariables], selectedGroups: [...rest.selectedGroups] };
  }
  return {
    id: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    schemaVersion: 1,
    name: name.trim() || `${mapping.sheetName} Template`,
    description: description.trim() || `Saved mapping for ${columns.length} columns (${mapping.layout}).`,
    createdAt: new Date().toISOString(),
    layout: mapping.layout,
    columnSignatures: columns.map((c) => c.columnKey),
    columns,
    groups: mapping.groups.map((g) => ({ ...g })),
    comparisonDefaults,
    chartDefaults: {
      chartType: mapping.chartConfig.chartType,
      xScale: mapping.chartConfig.xScale,
      yScale: mapping.chartConfig.yScale,
      errorBarType: mapping.chartConfig.errorBarType,
      showPoints: mapping.chartConfig.showPoints,
      showMean: mapping.chartConfig.showMean,
      showMedian: mapping.chartConfig.showMedian,
      showFittedCurve: mapping.chartConfig.showFittedCurve,
      palette: mapping.chartConfig.palette,
    },
  };
}

function sanitizeColumnMapping(raw: unknown): ColumnMappingConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.columnKey !== 'string' || !r.columnKey.trim() || FORBIDDEN_KEYS.has(r.columnKey)) {
    return null;
  }
  return {
    columnKey: r.columnKey,
    displayName: typeof r.displayName === 'string' && r.displayName.trim() ? r.displayName : r.columnKey,
    dataType: (['numerical', 'categorical', 'text', 'date', 'identifier'].includes(String(r.dataType))
      ? r.dataType
      : 'text') as ColumnMappingConfig['dataType'],
    dataTypeSource: r.dataTypeSource === 'user_confirmed' ? 'user_confirmed' : 'auto',
    role: (typeof r.role === 'string' ? r.role : 'metadata') as ColumnMappingConfig['role'],
    roleSource: r.roleSource === 'user_confirmed' ? 'user_confirmed' : 'auto',
    unit: typeof r.unit === 'string' ? r.unit.slice(0, 40) : '',
    unitSource: typeof r.unit === 'string' && r.unit.trim() ? 'user_confirmed' : 'uncertain',
    valueKind: (typeof r.valueKind === 'string' ? r.valueKind : 'raw') as ColumnMappingConfig['valueKind'],
    valueKindSource: r.valueKindSource === 'user_confirmed' ? 'user_confirmed' : 'auto',
    direction: (['higher_better', 'lower_better', 'target', 'not_applicable'].includes(String(r.direction))
      ? r.direction
      : 'not_applicable') as ColumnMappingConfig['direction'],
    targetValue: typeof r.targetValue === 'number' && Number.isFinite(r.targetValue) ? r.targetValue : undefined,
    replicateGroupName: typeof r.replicateGroupName === 'string' && r.replicateGroupName.trim() ? r.replicateGroupName.trim() : undefined,
    confidence: r.confidence === 'high' || r.confidence === 'medium' ? r.confidence : 'medium',
    autoNote: typeof r.autoNote === 'string' ? r.autoNote : undefined,
  };
}

function sanitizeGroupIdentity(raw: unknown, idx: number): GroupIdentityConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name.trim() || FORBIDDEN_KEYS.has(r.name)) return null;
  const color = typeof r.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color : '#0072B2';
  return {
    name: r.name,
    displayLabel: typeof r.displayLabel === 'string' && r.displayLabel.trim() ? r.displayLabel : r.name,
    color,
    isControl: r.isControl === true,
    order: typeof r.order === 'number' && Number.isFinite(r.order) ? r.order : idx,
    source: 'user_confirmed',
  };
}

export function validateAndNormalizeTemplate(raw: unknown): MappingTemplate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  if (!Array.isArray(r.columns) || r.columns.length === 0) return null;

  const cols: ColumnMappingConfig[] = [];
  for (const item of r.columns) {
    const clean = sanitizeColumnMapping(item);
    if (clean) cols.push(clean);
  }
  if (cols.length === 0) return null;

  const groups: GroupIdentityConfig[] = Array.isArray(r.groups)
    ? r.groups
        .map((g, i) => sanitizeGroupIdentity(g, i))
        .filter((g): g is GroupIdentityConfig => Boolean(g))
    : [];

  return {
    id:
      typeof r.id === 'string' && r.id.trim()
        ? r.id.trim()
        : `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    schemaVersion: 1,
    name: r.name.trim().slice(0, 120),
    description: typeof r.description === 'string' ? r.description.trim().slice(0, 400) : '',
    createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    layout: (typeof r.layout === 'string' ? r.layout : 'columns_as_variables') as MappingTemplate['layout'],
    columnSignatures: cols.map((c) => c.columnKey),
    columns: cols,
    groups,
    comparisonDefaults:
      r.comparisonDefaults && typeof r.comparisonDefaults === 'object' && !Array.isArray(r.comparisonDefaults)
        ? (r.comparisonDefaults as MappingTemplate['comparisonDefaults'])
        : undefined,
    chartDefaults:
      r.chartDefaults && typeof r.chartDefaults === 'object' && !Array.isArray(r.chartDefaults)
        ? (r.chartDefaults as MappingTemplate['chartDefaults'])
        : undefined,
  };
}

export function loadSavedTemplates(storage?: StorageLike | null): MappingTemplate[] {
  const store = storage !== undefined ? storage : getDefaultStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(MAPPING_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(validateAndNormalizeTemplate)
      .filter((t): t is MappingTemplate => Boolean(t));
  } catch {
    return [];
  }
}

export function saveTemplatesList(templates: MappingTemplate[], storage?: StorageLike | null): void {
  const store = storage !== undefined ? storage : getDefaultStorage();
  if (!store) return;
  try {
    store.setItem(MAPPING_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // Ignore storage quota exceptions gracefully
  }
}

export function serializeTemplateJson(template: MappingTemplate): string {
  return JSON.stringify(template, null, 2);
}

export function parseImportedTemplateJson(jsonText: string): MappingTemplate[] {
  const parsed: unknown = JSON.parse(jsonText);
  const candidates = Array.isArray(parsed) ? parsed : [parsed];
  const valid = candidates
    .map(validateAndNormalizeTemplate)
    .filter((t): t is MappingTemplate => Boolean(t));
  if (valid.length === 0) {
    throw new Error('Invalid mapping template JSON: expected an object with "name" and non-empty "columns" array.');
  }
  return valid;
}

/** Check how cleanly a saved template matches a target worksheet (exact or normalised column name match). */
export function assessTemplateCompatibility(
  template: MappingTemplate,
  targetTable: DataTableAsset
): TemplateCompatibilityReport {
  const targetNormMap = new Map<string, string>();
  for (const c of targetTable.columns) targetNormMap.set(normColKey(c), c);

  const matchedColumns: string[] = [];
  const missingTemplateColumns: string[] = [];
  const matchedTargetSet = new Set<string>();

  for (const tCol of template.columns) {
    const exact = targetTable.columns.includes(tCol.columnKey) ? tCol.columnKey : undefined;
    const fuzzy = exact ?? targetNormMap.get(normColKey(tCol.columnKey));
    if (fuzzy && !matchedTargetSet.has(fuzzy)) {
      matchedColumns.push(fuzzy);
      matchedTargetSet.add(fuzzy);
    } else {
      missingTemplateColumns.push(tCol.columnKey);
    }
  }

  const extraSheetColumns = targetTable.columns.filter((c) => !matchedTargetSet.has(c));
  const denom = Math.max(template.columns.length, targetTable.columns.length, 1);
  const scorePct = Math.round((matchedColumns.length / denom) * 100);

  return {
    templateId: template.id,
    tableId: targetTable.id,
    tableName: targetTable.name,
    scorePct,
    compatible: matchedColumns.length >= 1 && (scorePct >= 40 || matchedColumns.length >= Math.min(3, targetTable.columns.length)),
    matchedColumns,
    missingTemplateColumns,
    extraSheetColumns,
  };
}

/**
 * Apply a saved `MappingTemplate` onto a target `DataTableAsset`, returning an updated
 * `WorksheetMappingConfig` preserving unmatched columns safely as auto/uncertain.
 */
export function applyTemplateToWorksheet(
  template: MappingTemplate,
  targetTable: DataTableAsset,
  projectPalette?: Record<string, GroupIdentityConfig>
): { mapping: WorksheetMappingConfig; matchedCount: number; unmatchedCount: number } {
  const base = inferWorksheetMapping(targetTable, projectPalette);
  const tplExact = new Map<string, ColumnMappingConfig>();
  const tplNorm = new Map<string, ColumnMappingConfig>();
  for (const c of template.columns) {
    tplExact.set(c.columnKey, c);
    tplNorm.set(normColKey(c.columnKey), c);
  }

  let matchedCount = 0;
  let unmatchedCount = 0;
  const colMap: Record<string, ColumnMappingConfig> = { ...base.columns };
  const renameLookup = new Map<string, string>(); // template colKey -> target colKey

  for (const targetCol of targetTable.columns) {
    const src = tplExact.get(targetCol) ?? tplNorm.get(normColKey(targetCol));
    if (src) {
      matchedCount++;
      renameLookup.set(src.columnKey, targetCol);
      colMap[targetCol] = {
        ...src,
        columnKey: targetCol,
        dataTypeSource: 'user_confirmed',
        roleSource: 'user_confirmed',
        unitSource: src.unit.trim() ? 'user_confirmed' : 'uncertain',
        valueKindSource: 'user_confirmed',
        confidence: 'high',
        autoNote: `Applied from template "${template.name}"`,
      };
    } else {
      unmatchedCount++;
    }
  }

  // Merge template group colours & labels
  const mergedPalette: Record<string, GroupIdentityConfig> = { ...(projectPalette ?? {}) };
  for (const g of template.groups) mergedPalette[g.name] = { ...g };

  const mappedGroupingCol =
    (template.comparisonDefaults?.groupingColumn && renameLookup.get(template.comparisonDefaults.groupingColumn)) ||
    Object.values(colMap).find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey ||
    '';

  const groups = mappedGroupingCol
    ? discoverGroupsForColumn(targetTable, mappedGroupingCol, {}, template.groups, mergedPalette)
    : [];

  const nextComparisons = [...base.comparisons];
  if (template.comparisonDefaults && nextComparisons[0]) {
    const td = template.comparisonDefaults;
    const mappedOutcomes = td.outcomeVariables
      .map((k) => renameLookup.get(k))
      .filter((k): k is string => Boolean(k));
    nextComparisons[0] = {
      ...nextComparisons[0],
      groupingColumn: mappedGroupingCol,
      outcomeVariables: mappedOutcomes.length > 0 ? mappedOutcomes : nextComparisons[0].outcomeVariables,
      selectedGroups: groups.map((g) => g.name),
      controlGroup: groups.find((g) => g.isControl)?.name,
      comparisonMode: td.comparisonMode,
      pairing: td.pairing,
      independence: td.independence,
      pairIdColumn: td.pairIdColumn ? renameLookup.get(td.pairIdColumn) : undefined,
      expectedReplicates: td.expectedReplicates,
      testChoice: td.testChoice,
      multiplicity: td.multiplicity,
      alpha: td.alpha,
      confidenceLevel: td.confidenceLevel,
      missingStrategy: td.missingStrategy,
      outlierStrategy: td.outlierStrategy,
      confirmed: false, // Require quick review on new sheet
    };
  }

  const nextChart = {
    ...base.chartConfig,
    ...(template.chartDefaults ?? {}),
    groupCol: mappedGroupingCol,
    xUnit: colMap[base.chartConfig.xCol]?.unit ?? base.chartConfig.xUnit,
    yUnit: colMap[base.chartConfig.yCol]?.unit ?? base.chartConfig.yUnit,
  };

  return {
    mapping: {
      ...base,
      layout: template.layout,
      layoutSource: 'user_confirmed',
      columns: colMap,
      groups,
      comparisons: nextComparisons,
      chartConfig: nextChart,
      updatedAt: new Date().toISOString(),
      confirmedByUser: unmatchedCount === 0 && matchedCount > 0,
    },
    matchedCount,
    unmatchedCount,
  };
}
