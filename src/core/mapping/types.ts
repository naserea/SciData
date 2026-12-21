/**
 * Type definitions for the Intelligent Data Mapping, Annotation & Configuration
 * engine powering the Advanced tab and downstream statistical/chart modules.
 */

import type { ChartRendererKind, PaletteName } from '../types';

export type MappingFieldSource = 'auto' | 'user_confirmed' | 'uncertain';

export type SheetLayoutKind =
  | 'columns_as_variables'
  | 'rows_as_groups'
  | 'replicates_in_columns'
  | 'multi_sheet_groups'
  | 'wide_format'
  | 'long_format';

export type MappedDataType = 'numerical' | 'categorical' | 'text' | 'date' | 'identifier';

export type MappedVariableRole =
  | 'independent'
  | 'dependent'
  | 'grouping'
  | 'control'
  | 'replicate'
  | 'identifier'
  | 'time_point'
  | 'concentration'
  | 'covariate'
  | 'metadata'
  | 'excluded';

export type MappedValueKind =
  | 'raw'
  | 'calculated'
  | 'normalised'
  | 'summary_mean'
  | 'summary_sd'
  | 'summary_sem'
  | 'summary_n'
  | 'unknown';

export type OptimisationDirection =
  | 'higher_better'
  | 'lower_better'
  | 'target'
  | 'not_applicable';

export interface ColumnMappingConfig {
  columnKey: string;
  displayName: string;
  dataType: MappedDataType;
  dataTypeSource: MappingFieldSource;
  role: MappedVariableRole;
  roleSource: MappingFieldSource;
  /** Scientific unit — kept empty ('') with unitSource='uncertain' unless explicit or user-entered. */
  unit: string;
  unitSource: MappingFieldSource;
  valueKind: MappedValueKind;
  valueKindSource: MappingFieldSource;
  direction: OptimisationDirection;
  targetValue?: number;
  /** When layout uses replicates in separate columns (e.g. Ctrl_R1, Ctrl_R2), assigns shared group name. */
  replicateGroupName?: string;
  confidence: 'high' | 'medium' | 'low';
  autoNote?: string;
}

export interface RowAnnotationConfig {
  /** Matches DatasetRow.__rowIndex (1-based) */
  rowIndex: number;
  sampleId?: string;
  condition?: string;
  group?: string;
  isControl?: boolean;
  replicateId?: string;
  timePoint?: string;
  concentration?: string;
  metadataNote?: string;
  excluded?: boolean;
  source: MappingFieldSource;
}

export interface GroupIdentityConfig {
  /** Exact raw value present in grouping column or row annotation */
  name: string;
  /** Editable display label used in figures & publication tables */
  displayLabel: string;
  /** Persistent colourblind-safe hex colour preserved across charts */
  color: string;
  isControl: boolean;
  order: number;
  source: MappingFieldSource;
}

export type StatisticalTestChoice =
  | 'auto_guarded'
  | 'welch_t'
  | 'student_t'
  | 'paired_t'
  | 'mann_whitney'
  | 'wilcoxon_signed_rank'
  | 'one_way_anova'
  | 'kruskal_wallis'
  | 'pearson_corr'
  | 'spearman_corr';

export type MissingValueStrategy =
  | 'keep_blank_pairwise'
  | 'complete_case_listwise'
  | 'within_group_mean_sim';

export type OutlierStrategy =
  | 'keep_all'
  | 'flag_only'
  | 'exclude_tukey_1_5'
  | 'exclude_tukey_3_0';

export type MultiplicityCorrection = 'holm' | 'bh' | 'bonferroni' | 'none';

export interface ComparisonConfig {
  id: string;
  name: string;
  /** Dependent / outcome column keys to compare */
  outcomeVariables: string[];
  /** Column key, or '__row_annotation_group__' when grouped via row annotations */
  groupingColumn: string;
  selectedGroups: string[];
  controlGroup?: string;
  comparisonMode: 'all_pairs' | 'vs_control' | 'two_group';
  pairing: 'unpaired' | 'paired' | 'unknown';
  independence: 'independent' | 'repeated' | 'unknown';
  pairIdColumn?: string;
  expectedReplicates?: number | null;
  testChoice: StatisticalTestChoice;
  multiplicity: MultiplicityCorrection;
  alpha: number;
  confidenceLevel: number;
  missingStrategy: MissingValueStrategy;
  outlierStrategy: OutlierStrategy;
  confirmed: boolean;
  sourceSheetIds?: string[];
}

export type MappedChartKind =
  | 'mapped_box'
  | 'mapped_violin'
  | 'mapped_bar'
  | 'mapped_scatter'
  | 'mapped_line';

export interface IntelligentChartConfig {
  id: string;
  title: string;
  subtitle?: string;
  chartType: MappedChartKind;
  xCol: string;
  yCol: string;
  /** Grouping column key, '__row_annotation_group__', or '' for none */
  groupCol: string;
  xUnit: string;
  yUnit: string;
  xScale: 'linear' | 'log10';
  yScale: 'linear' | 'log10';
  errorBarType: 'sd' | 'sem' | 'ci95' | 'none';
  showPoints: boolean;
  showMean: boolean;
  showMedian: boolean;
  showFittedCurve: boolean;
  seriesLabels: Record<string, string>;
  palette: PaletteName;
  confirmed: boolean;
}

export interface WorksheetMappingConfig {
  tableId: string;
  sheetName: string;
  layout: SheetLayoutKind;
  layoutSource: MappingFieldSource;
  headerRowIndex: number;
  metadataRowIndices: number[];
  columns: Record<string, ColumnMappingConfig>;
  rowAnnotations: Record<number, RowAnnotationConfig>;
  groups: GroupIdentityConfig[];
  comparisons: ComparisonConfig[];
  activeComparisonId?: string;
  chartConfig: IntelligentChartConfig;
  updatedAt: string;
  confirmedByUser: boolean;
}

export interface SheetHeaderCandidate {
  rowIndex: number;
  score: number;
  nonEmptyCount: number;
  preview: string;
  reason: string;
}

export interface RawSheetStructureReport {
  totalRows: number;
  maxCols: number;
  recommendedHeaderRow: number;
  headerCandidates: SheetHeaderCandidate[];
  metadataRowIndices: number[];
  unitsRowIndex: number | null;
  blankRowIndices: number[];
  estimatedMeasurementRows: number;
  uncertainHeader: boolean;
  clarificationPrompt?: string;
}

export type ValidationSeverity = 'ok' | 'warning' | 'error';

export type ValidationCategory =
  | 'variables'
  | 'ambiguous_columns'
  | 'units'
  | 'data_types'
  | 'groups'
  | 'replicates_metadata'
  | 'comparisons'
  | 'chart';

export interface MappingValidationItem {
  id: string;
  severity: ValidationSeverity;
  category: ValidationCategory;
  title: string;
  detail: string;
  targetTab: 'structure' | 'columns' | 'rows_groups' | 'comparisons' | 'chart';
  columnKey?: string;
  source?: MappingFieldSource;
}

export interface MappingValidationReport {
  readyForAnalysis: boolean;
  readinessScore: number;
  errorCount: number;
  warningCount: number;
  okCount: number;
  counts: {
    totalColumns: number;
    confirmedColumns: number;
    autoColumns: number;
    uncertainColumns: number;
    missingUnits: number;
    annotatedRows: number;
    excludedRows: number;
    groupCount: number;
    confirmedComparisons: number;
  };
  items: MappingValidationItem[];
}

export interface ChartRecommendationOption {
  chartType: MappedChartKind;
  renderer: ChartRendererKind;
  label: string;
  recommended: boolean;
  suitability: 'high' | 'medium' | 'low';
  rationale: string;
  warning?: string;
}

export interface GuardedComparisonPairResult {
  outcomeKey: string;
  outcomeLabel: string;
  unit: string;
  group1: string;
  group2: string;
  n1: number;
  n2: number;
  summary1: string;
  summary2: string;
  estimateLabel: string;
  estimate: number;
  ciLow: number;
  ciHigh: number;
  effectSizeLabel: string;
  effectSize: number;
  testUsed: string;
  statisticLabel: string;
  rawP: number;
  adjustedP: number;
  significant: boolean;
  assumptionNotes: string[];
}

export interface GuardedComparisonOutcomeOmnibus {
  outcomeKey: string;
  outcomeLabel: string;
  unit: string;
  testUsed: string;
  statisticLabel: string;
  p: number;
  effectLabel: string;
  shapiroMinP?: number;
  groupSummaries: { group: string; n: number; mean: number; sd: number; median: number; iqr: string; flaggedOutliers: number }[];
}

export interface GuardedComparisonReport {
  canRun: boolean;
  blockedReasons: string[];
  warnings: string[];
  assumptionSummary: string[];
  excludedOutlierRows: { column: string; rowIndices: number[] }[];
  imputedCellCount: number;
  omnibus: GuardedComparisonOutcomeOmnibus[];
  pairwise: GuardedComparisonPairResult[];
  effectiveAlpha: number;
  confidenceLevel: number;
  multiplicity: MultiplicityCorrection;
}

export interface MappingTemplate {
  id: string;
  schemaVersion: 1;
  name: string;
  description: string;
  createdAt: string;
  layout: SheetLayoutKind;
  columnSignatures: string[];
  columns: ColumnMappingConfig[];
  groups: GroupIdentityConfig[];
  comparisonDefaults?: Omit<ComparisonConfig, 'id' | 'name' | 'sourceSheetIds'>;
  chartDefaults?: Partial<IntelligentChartConfig>;
}

export interface TemplateCompatibilityReport {
  templateId: string;
  tableId: string;
  tableName: string;
  scorePct: number;
  compatible: boolean;
  matchedColumns: string[];
  missingTemplateColumns: string[];
  extraSheetColumns: string[];
}

export const COMMON_SCIENTIFIC_UNITS = [
  'mg/L',
  'µg/mL',
  'µg/L',
  'ng/mL',
  'g/L',
  'mg/dL',
  'mmol/L',
  'µmol/L',
  'mol/L',
  '%',
  '% w/v',
  '% v/v',
  'ppm',
  'ppb',
  'pH',
  'V',
  'mV',
  'mA',
  'µA',
  'min',
  's',
  'h',
  'days',
  'months',
  'years',
  'nm',
  'µm',
  'mm',
  'cm⁻¹',
  'µL',
  'mL',
  'L',
  'mg',
  'g',
  '°C',
  'K',
  'rpm',
  'kPa',
  'MPa',
  'a.u.',
  'mAU',
  'mAU·s',
  'kg/m²',
  '× (fold)',
  'ratio',
  'count',
  'dimensionless',
] as const;

export const ROW_ANNOTATION_GROUP_KEY = '__row_annotation_group__';
