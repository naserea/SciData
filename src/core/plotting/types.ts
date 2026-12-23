/**
 * Core type definitions for the Comprehensive Scientific Plotting,
 * Multi-Sheet Excel Analysis, EME Optimisation Plotting, and Multi-Panel
 * Figure Composer engines in VeriStat Lab.
 */

export type SciColorScheme =
  | 'grayscale'
  | 'muted_red'
  | 'monochrome'
  | 'scientific_blue'
  | 'custom';

export type SciPlotKind =
  | 'bar'
  | 'horizontal_bar'
  | 'grouped_bar'
  | 'stacked_bar'
  | 'line_markers'
  | 'scatter'
  | 'error_bar'
  | 'dot'
  | 'box'
  | 'violin'
  | 'histogram'
  | 'heatmap_2d'
  | 'interaction'
  | 'contour_2d'
  | 'surface_3d'
  | 'corr_heatmap'
  | 'calibration'
  | 'residuals'
  | 'bland_altman';

export type SciErrorMode = 'sd' | 'sem' | 'ci95' | 'column' | 'none';
export type SciMarkerShape = 'square' | 'circle' | 'triangle' | 'diamond' | 'cross';
export type SciAxisScale = 'linear' | 'log10';
export type SciTickFormat = 'auto' | 'fixed' | 'scientific' | 'percent';
export type SciLegendPos = 'top_right' | 'top_left' | 'bottom_right' | 'bottom_left' | 'bottom' | 'outside_right' | 'none';
export type SciFontFamily = 'times_new_roman' | 'georgia' | 'arial' | 'ibm_plex_sans' | 'ibm_plex_mono';

export interface SciAxisSettings {
  title: string;
  unit: string;
  min: number | null;
  max: number | null;
  tickInterval: number | null;
  tickCount: number;
  precision: number;
  format: SciTickFormat;
  rotationDeg: number;
  scale: SciAxisScale;
  mode: 'auto' | 'numeric' | 'categorical';
  /** For Extraction Recovery (%) — optional 0–100 default, never clips values > 100% */
  useRecoveryDefaultRange: boolean;
}

export type SciLineStyle = 'solid' | 'dashed' | 'dotted';

export interface SciPlotSettings {
  width: number;
  height: number;
  fontFamily: SciFontFamily;
  titleFontSize: number;
  axisTitleFontSize: number;
  tickFontSize: number;
  legendFontSize: number;
  panelLabelFontSize: number;
  dataLabelFontSize: number;
  annotationFontSize: number;
  boldTickLabels: boolean;
  lineWidth: number;
  lineStyle: SciLineStyle;
  axisLineWidth: number;
  tickLineWidth: number;
  tickLength: number;
  markerSize: number;
  markerShape: SciMarkerShape;
  markerFillColor: string;
  markerBorderColor: string;
  markerBorderWidth: number;
  barWidthRatio: number; // 0.25..0.90
  barBorderWidth: number;
  colorScheme: SciColorScheme;
  barFillColor: string;
  categoricalBarFillColor: string;
  barBorderColor: string;
  seriesColors: string[];
  errorBarMode: SciErrorMode;
  errorBarWidth: number;
  errorBarCapSize: number;
  showErrorBars: boolean;
  showGrid: boolean;
  showBorder: boolean;
  fullBoxFrame: boolean; // OriginPro 4-sided frame
  backgroundColor: string;
  legendPosition: SciLegendPos;
  panelLabel: string; // e.g. "A", "B", or ""
  showDataLabels: boolean;
  showIndividualPoints: boolean;
  showTrendLine: boolean;
  trendOrder: 1 | 2;
  showTrendEquation: boolean;
  showScientificNotation: boolean;
  sortNumericX: boolean;
  multilineCategoryLabels: boolean;
  xAxis: SciAxisSettings;
  yAxis: SciAxisSettings;
  title: string;
  /** Optional explicit user-selected custom figure caption */
  caption?: string;
  /** ID of the style preset this figure originated from */
  stylePresetId?: string;
}

export interface SciStylePreset {
  id: string;
  name: string;
  description: string;
  isFactory: boolean;
  createdAt: string;
  updatedAt: string;
  settings: Partial<SciPlotSettings>;
}

export interface SciStyleStore {
  presets: SciStylePreset[];
  defaultPresetId: string;
}

export type ParameterCategory =
  | 'ph'
  | 'electrical'
  | 'time'
  | 'membrane'
  | 'sample_acceptor'
  | 'conditions'
  | 'response'
  | 'calibration'
  | 'custom';

export interface ParameterDefinition {
  id: string;
  label: string;
  category: ParameterCategory;
  defaultUnit: string;
  patterns: string[]; // case-insensitive regex sources
  isResponse: boolean;
  isCategoricalPreferred?: boolean;
  preferredPlot: SciPlotKind;
  isCustom?: boolean;
}

export interface DetectedColumnParameter {
  column: string;
  parameterId: string | null;
  label: string;
  category: ParameterCategory | 'unknown';
  role: 'independent' | 'dependent' | 'group' | 'replicate' | 'error' | 'identifier' | 'unknown';
  unit: string;
  dataKind: 'numeric' | 'categorical' | 'text';
  isCategoricalPreferred: boolean;
  confidence: 'high' | 'medium' | 'low';
}

export interface ReplicatePointSummary {
  xKey: string;
  xLabel: string;
  xNumeric: number | null;
  n: number;
  values: number[];
  mean: number;
  median: number;
  sd: number | null;
  sem: number | null;
  ci95: number | null;
  userError: number | null;
  min: number;
  max: number;
  q1: number;
  q3: number;
  cvPct: number | null;
  outliers: number[];
  hasMissing: number;
  hasGenuineZero: boolean;
  exceeds100: boolean;
}

export interface SciChartRecommendation {
  id: string;
  plotKind: SciPlotKind;
  priority: 'primary' | 'secondary' | 'optional';
  title: string;
  xCol: string;
  yCol: string;
  zCol?: string;
  groupCol?: string;
  replicateCol?: string;
  errorCol?: string;
  rationale: string;
  caveat?: string;
  xUnit: string;
  yUnit: string;
  parameterCategory: ParameterCategory | 'unknown';
  defaultSettings: Partial<SciPlotSettings>;
}

export interface OptimisationSummaryRow {
  conditionLabel: string;
  numericValue: number | null;
  n: number;
  singleOrRawValues: number[];
  meanResponse: number;
  errorValue: number | null;
  errorLabel: string;
  cvPct: number | null;
  isObservedMax: boolean;
  isAbove100: boolean;
}

export interface OptimisationParameterSummary {
  parameterName: string;
  parameterUnit: string;
  responseName: string;
  responseUnit: string;
  rows: OptimisationSummaryRow[];
  hasReplicates: boolean;
  observedMax: { label: string; numericValue: number | null; value: number; error: number | null; n: number } | null;
  statisticallyEstimatedBand: { label: string; values: string[]; criterion: string } | null;
  modelPredictedOptimum: { x: number; yPred: number; r2: number; equation: string; confirmed: false } | null;
  experimentallyValidatedOptimum: string | null;
  trendType: 'peak_then_decline' | 'monotonic_increase' | 'monotonic_decrease' | 'plateau' | 'flat' | 'categorical_variation' | 'insufficient';
  interpretation: string;
  warnings: string[];
}

export interface ColumnDiagnostic {
  name: string;
  inferredType: 'numeric' | 'categorical' | 'binary' | 'text' | 'empty';
  unit: string;
  nValid: number;
  nMissing: number;
  missingPct: number;
  nUnique: number;
  nGenuineZero: number;
  nNegative: number;
  nAbove100: number;
  mean: number | null;
  median: number | null;
  sd: number | null;
  variance: number | null;
  min: number | null;
  max: number | null;
  q1: number | null;
  q3: number | null;
  cvPct: number | null;
  outlierIndices: number[]; // Tukey 1.5×IQR row indices
  outlierValues: number[];
}

export interface AnomalyFlag {
  severity: 'info' | 'warning' | 'critical';
  column: string;
  kind: 'missing' | 'duplicate_rows' | 'outlier' | 'recovery_gt_100' | 'genuine_zero' | 'negative_value' | 'constant_col' | 'no_replicates';
  message: string;
  rowIndices?: number[];
}

export interface SheetAnalysisReport {
  tableId: string;
  sheetName: string;
  fileName: string;
  nRows: number;
  nCols: number;
  duplicateRowPairs: [number, number][];
  duplicateRowCount: number;
  totalMissingCells: number;
  columns: ColumnDiagnostic[];
  numericColumns: string[];
  categoricalColumns: string[];
  detectedParameters: DetectedColumnParameter[];
  pearsonMatrix: { cols: string[]; values: number[][] } | null;
  spearmanMatrix: { cols: string[]; values: number[][] } | null;
  anomalies: AnomalyFlag[];
  recommendations: SciChartRecommendation[];
  hasReplicates: boolean;
  isMultiFactor: boolean;
  isCalibrationLike: boolean;
  isMethodComparisonLike: boolean;
}

export interface SheetCompatibilityCheck {
  sheetAId: string;
  sheetAName: string;
  sheetBId: string;
  sheetBName: string;
  compatible: boolean;
  score: number; // 0..100
  sharedColumns: { colA: string; colB: string; unitA: string; unitB: string; unitMatch: boolean }[];
  unitMismatches: string[];
  warnings: string[];
  responseMatch: { colA: string; colB: string } | null;
  experimentalContextNote: string;
}

export interface WorkbookComparisonReport {
  sheetCount: number;
  commonParameterNames: string[];
  compatibilityChecks: SheetCompatibilityCheck[];
  recoveryComparison: {
    sheetId: string;
    sheetName: string;
    responseCol: string;
    unit: string;
    n: number;
    mean: number | null;
    median: number | null;
    sd: number | null;
    min: number | null;
    max: number | null;
    cvPct: number | null;
  }[];
  membraneComparison: {
    formulation: string;
    sheetsPresent: string[];
    perSheetMean: Record<string, number>;
    perSheetSd: Record<string, number | null>;
    perSheetN: Record<string, number>;
  }[];
  warnings: string[];
  integratedMarkdown: string;
}

export type MultiPanelLayoutPreset = '1x2' | '1x3' | '1x4' | '2x1' | '2x2' | '2x3' | '3x2' | 'custom';

export interface MultiPanelItem {
  id: string;
  label: string; // e.g. "A)", "B)"
  tableId: string;
  plotKind: SciPlotKind;
  xCol: string;
  yCol: string;
  zCol?: string;
  groupCol?: string;
  errorCol?: string;
  settings: Partial<SciPlotSettings>;
  colSpan?: number;
}

export interface MultiPanelFigureConfig {
  id: string;
  title: string;
  caption: string;
  layout: MultiPanelLayoutPreset;
  cols: number;
  rows: number;
  panelWidth: number;
  panelHeight: number;
  gapX: number;
  gapY: number;
  sharedYTitle: string;
  sharedXTitle: string;
  unifiedLegend: boolean;
  labelStyle: 'A)' | '(a)' | 'A' | 'a)';
  fontFamily: SciFontFamily;
  colorScheme: SciColorScheme;
  panels: MultiPanelItem[];
}
