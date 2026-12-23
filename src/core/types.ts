import type { GroupIdentityConfig, WorksheetMappingConfig } from './mapping/types';
import type { MembraneWorkspaceState } from './membrane/types';

export type DataProvenance =
  | 'raw'          // Original participant/replicate experimental measurements
  | 'summary'      // Pre-aggregated published summary (mean ± SD, n)
  | 'extracted'    // Directly extracted verbatim from published scientific paper
  | 'calculated'   // Independently recalculated from source dataset
  | 'digitised'    // Extracted visually from a published raster figure
  | 'estimated'    // Estimated or approximated value (explicitly flagged)
  | 'simulated'    // Sensitivity analysis / simulated imputation
  | 'missing';     // Awaiting upload / unavailable

export type CellProvenance =
  | 'extracted'
  | 'recalculated'
  | 'digitised'
  | 'estimated'
  | 'missing';

export type ReconstructedTableKind =
  | 'anova'
  | 'design_matrix'
  | 'factor_effects'
  | 'regression_coefficients'
  | 'analytical_validation'
  | 'recovery_precision'
  | 'calibration'
  | 'descriptive_stats'
  | 'optimisation'
  | 'general';

export interface ReconstructedTableAsset {
  id: string;
  refLabel: string;
  title: string;
  tableKind: ReconstructedTableKind;
  section: string;
  unitsNote: string;
  sampleSizeNote: string;
  equationNote?: string;
  provenance: CellProvenance;
  rowProvenance: CellProvenance[];
  headers: string[];
  rows: string[][];
  footnote: string;
  missingInformation: string[];
  suggestedChartKind?: ChartRendererKind;
  sufficientForChart: boolean;
  linkedWorksheetId?: string;
}

export interface PaperReconstructionClaim {
  section: string;
  statement: string;
  metric: string;
  valueText: string;
  sampleSize?: string;
  pValue?: string;
  unit?: string;
  provenance: CellProvenance;
}

export interface PaperReconstructionResult {
  reconstructedAt: string;
  sourceLabel: string;
  model: string;
  detectedFactors: { name: string; unit: string; levelsOrRange: string; role: string }[];
  detectedResponses: { name: string; unit: string; reportedOptimum?: string }[];
  reportedEquations: { label: string; equation: string; r2?: string; basis: 'coded' | 'actual' | 'unspecified' }[];
  statisticalClaims: PaperReconstructionClaim[];
  tables: ReconstructedTableAsset[];
  missingInformation: { item: string; affectedTarget: string; reason: string; severity: 'critical' | 'major' | 'minor' }[];
  suggestedFigureSequence: {
    order: number;
    title: string;
    sourceTableRef: string;
    chartType: string;
    renderer: ChartRendererKind;
    sufficientData: boolean;
    interpretation: string;
    missingNote?: string;
  }[];
}

export interface SequentialFigureItem {
  id: string;
  figureNumber: number;
  title: string;
  caption: string;
  interpretation: string;
  sectionGroup: string;
  sourceLabel: string;
  analysisLabel: string;
  spec: RecommendedChartSpec;
  styleOverrides?: Partial<ChartStyleConfig>;
  paramsOverrides?: Record<string, string | string[] | number | boolean | undefined>;
}

export type ColumnKind = 'continuous' | 'ordinal' | 'binary' | 'categorical' | 'text' | 'empty';

export type Discipline =
  | 'Analytical Chemistry'
  | 'Chemistry & Analytical Chemistry'
  | 'Chemical Engineering'
  | 'Mechanical Engineering'
  | 'Electrical & Computer Engineering'
  | 'Materials & Nanotechnology'
  | 'Materials Science & Nanotechnology'
  | 'Biomedical Engineering'
  | 'Clinical & Biomedical'
  | 'Medicine & Clinical Research'
  | 'Pharmaceutical Sciences'
  | 'Dermatology & Pharmaceutical Sciences'
  | 'Biology & Ecology'
  | 'Biology & Biotechnology'
  | 'Environmental Science'
  | 'Physics'
  | 'Agriculture & Food Science'
  | 'Social, Survey & Quantitative Sciences'
  | 'General Experimental';

export type PaperSectionName =
  | 'Abstract'
  | 'Introduction'
  | 'Materials and Methods'
  | 'Experimental Design'
  | 'Statistical Analysis'
  | 'Results'
  | 'Discussion'
  | 'Conclusion'
  | 'Supplementary Materials'
  | 'Tables and Figure Captions';

export type DataStructureKind =
  | 'laboratory_experimental'
  | 'clinical_patient'
  | 'engineering_performance'
  | 'time_series'
  | 'survey_questionnaire'
  | 'simulation_computational'
  | 'multi_group_experimental'
  | 'longitudinal_repeated'
  | 'multivariable'
  | 'spectral_chromatographic'
  | 'survival_time_to_event'
  | 'summary_preaggregated';

export interface SectionSegment {
  section: PaperSectionName;
  heading: string;
  text: string;
  wordCount: number;
  numericTokenCount: number;
  pValueCount: number;
  hasQuantitativeContent: boolean;
}

export interface AiWorkflowStep {
  id: string;
  stage: string;
  title: string;
  detail: string;
  inputs?: string;
  outputs?: string;
}

export interface AiDesignGroup {
  name: string;
  role: string;
  nOrCondition: string;
  factorLevels: string;
}

export interface AiVariableInfo {
  name: string;
  role: 'independent' | 'dependent' | 'controlled' | 'covariate' | 'time' | 'event' | 'id_or_block';
  dataType: 'continuous' | 'categorical' | 'ordinal' | 'binary' | 'time_series' | 'text';
  unit: string;
  matchedColumn: string;
  datasetName: string;
}

export interface AiMethodInfo {
  method: string;
  section: string;
  purpose: string;
  appropriatenessNote: string;
  recommendedAlternative?: string;
}

export interface AiSectionInsight {
  section: PaperSectionName;
  hasQuantitativeContent: boolean;
  summary: string;
  keyQuantitativeClaims: string[];
  mathematicalRelationships: string[];
  suggestedVisualFocus: string;
}

export interface AiFigureRecommendation {
  id: string;
  refLabel: string;
  title: string;
  section: PaperSectionName;
  isOriginal: boolean;
  status: 'reproducible_raw' | 'reproducible_summary' | 'digitised_estimate' | 'awaiting_data' | 'conceptual_schematic';
  renderer: ChartRendererKind;
  graphTypeLabel: string;
  tableId: string;
  xCol: string;
  yCol: string;
  zCol: string;
  groupCol: string;
  fillCol: string;
  timeCol: string;
  eventCol: string;
  cols: string[];
  statisticalMethod: string;
  whyUseful: string;
  expectedInterpretation: string;
  missingVariables: string[];
}

export interface AiTableRecommendation {
  id: string;
  refLabel: string;
  title: string;
  section: PaperSectionName;
  tableType: string;
  columnsUsed: string[];
  status: 'reproducible' | 'partial' | 'awaiting_data';
  description: string;
  missingVariables: string[];
}

export interface AiLimitationItem {
  title: string;
  section: string;
  affectedOutputs: string;
  missingVariables: string[];
  impact: string;
  severity: 'critical' | 'major' | 'minor';
}

export interface AiLiteratureComparison {
  label: string;
  metric: string;
  currentValue: number;
  comparatorValue: number;
  unit: string;
  sourceNote: string;
}

export interface AiSummaryMetric {
  label: string;
  value: string;
  detail: string;
  direction: 'increase' | 'decrease' | 'neutral' | 'optimal';
}

export interface AiPaperAnalysisResult {
  analyzedAt: string;
  model: string;
  analyzedSections: PaperSectionName[];
  detectedDiscipline: string;
  subDiscipline: string;
  disciplineConfidence: 'high' | 'medium' | 'low';
  disciplineRationale: string;
  detectedDataStructures: DataStructureKind[];
  observationIndependence: 'independent' | 'repeated_longitudinal' | 'mixed' | 'summary_only' | 'unknown';
  privacyNotice: string;
  researchObjectives: string[];
  experimentalMethodology: {
    summary: string;
    designType: string;
    apparatusOrSoftware: string[];
    workflowSteps: AiWorkflowStep[];
    experimentalDesignGroups: AiDesignGroup[];
  };
  identifiedVariables: AiVariableInfo[];
  statisticalMethodsIdentified: AiMethodInfo[];
  sectionAnalyses: AiSectionInsight[];
  originalFiguresToReproduce: AiFigureRecommendation[];
  additionalRecommendedFigures: AiFigureRecommendation[];
  reconstructableTables: AiTableRecommendation[];
  missingDataAndLimitations: AiLimitationItem[];
  literatureComparisons: AiLiteratureComparison[];
  executiveQuantitativeSummary: AiSummaryMetric[];
  validationNotes: string[];
}

export interface DatasetRow {
  __rowIndex: number; // 1-based original row index (preserved under filtering)
  [key: string]: string | number | null;
}

export interface ColumnProfile {
  name: string;
  kind: ColumnKind;
  unit?: string;
  label?: string;
  nonMissing: number;
  missing: number;
  missingPct: number;
  uniqueCount: number;
  min?: number;
  max?: number;
  mean?: number;
  sd?: number;
  median?: number;
  q1?: number;
  q3?: number;
  skewness?: number;
  shapiroW?: number;
  shapiroP?: number;
  sampleValues: string[];
  hasNonAscii?: boolean;
}

export interface DataTableAsset {
  id: string;
  name: string;
  fileName: string;
  sheetName?: string;
  provenance: DataProvenance;
  description: string;
  encodingNote?: string;
  lineEndingNote?: string;
  mappedTargets: string[]; // e.g., ["Table 1", "Fig 1"]
  columns: string[];
  rows: DatasetRow[];
  profiles: ColumnProfile[];
  /** Optional summary-table role (for pre-aggregated mean±SD tables) */
  summarySpec?: {
    xCol: string;
    meanCol: string;
    sdCol: string;
    n: number;
    xLabel: string;
    yLabel: string;
    unit?: string;
    panelTitle: string;
    isTimeSeries?: boolean;
  };
  /** Optional bounded raw cell grid captured at import for header/metadata row selection & re-parsing */
  rawSheetGrid?: string[][];
  detectedHeaderRowIndex?: number;
  metadataRowIndices?: number[];
  /** Explicit user/auto scientific column, row, group, comparison & chart mapping (Advanced tab) */
  mapping?: WorksheetMappingConfig;
}

export interface MissingDataSlot {
  id: string;
  title: string;
  targetRefs: string[]; // e.g., ["Fig 4A–C", "Section 3.3"]
  expectedType: 'excel_csv' | 'spss_csv' | 'raw_spectra' | 'calibration';
  expectedColumns: string[];
  reason: string;
  digitisedFallbackImage?: string;
  fulfilledByTableId?: string;
}

export interface ReferenceFigureAsset {
  id: string;
  label: string;
  title: string;
  url: string;
  width?: number;
  height?: number;
  dpi?: number;
  statusNote?: string;
  warning?: string;
}

export interface PaperEquation {
  id: string;
  label: string;
  formula: string;
  variables: string;
  reportedValue?: string;
}

export interface ExtractedPaperMetadata {
  title: string;
  authors: string;
  affiliation: string;
  discipline: Discipline;
  studyDesign: string;
  ethicsOrGrant?: string;
  abstract: string;
  keywords: string[];
  objectives: string[];
  instruments: string[];
  independentVars: string[];
  dependentVars: string[];
  controlledVars: string[];
  groups: string[];
  statisticalMethods: string[];
  equations: PaperEquation[];
  placeholdersFound: string[];
  pdfUrl?: string;
  pageCount?: number;
  rawExtractedText?: string;
  sections?: SectionSegment[];
  detectedTableCaptions?: string[];
  detectedFigureCaptions?: string[];
  source: 'benchmark_verified' | 'pdf_parsed' | 'manual';
}

export interface DiscrepancyRecord {
  id: string;
  severity: 'critical' | 'major' | 'minor' | 'exact' | 'missing';
  location: string;
  item: string;
  published: string;
  recalculated: string;
  delta: string;
  provenance: DataProvenance;
  explanation: string;
}

export interface SensitivityOptions {
  excludeRowIndices: number[]; // non-destructive row exclusions (e.g. duplicate rows)
  ageMax?: number | null;      // optional age restriction (e.g. <= 29)
  simulateWithinGroupMeanImpute: boolean;
  yatesCorrection: boolean;
  multiplicityMethod: 'holm' | 'bh' | 'none';
  alpha: number;
  hlBins: number;
}

export interface StudyProject {
  id: string;
  shortTitle: string;
  isBenchmark: boolean;
  benchmarkKey?: string;
  createdAt: string;
  metadata: ExtractedPaperMetadata;
  tables: DataTableAsset[];
  activeTableId: string;
  missingSlots: MissingDataSlot[];
  referenceFigures: ReferenceFigureAsset[];
  discrepancies: DiscrepancyRecord[];
  /** Latest AI-powered full/section paper analysis from Gemini */
  aiAnalysis?: AiPaperAnalysisResult;
  /** Reconstructed published tables & numerical claims extracted from PDF/text */
  reconstructedPaper?: PaperReconstructionResult;
  /** Editable reconstructed tables added by user or AI */
  reconstructedTables?: ReconstructedTableAsset[];
  /** Custom publication tables generated by DOE/RSM, EME, or Analytical Validation */
  generatedTables?: ScientificTableOutput[];
  /** Custom charts added from DOE/RSM, EME, or Analytical Validation */
  customCharts?: RecommendedChartSpec[];
  /** Automatically sequenced & user-editable figure list (Generate All Relevant Figures) */
  sequentialFigures?: SequentialFigureItem[];
  /** Default variable mapping for generic analysis */
  roleConfig: {
    groupCol?: string;
    caseValue?: string;
    severityCol?: string;
    sexCol?: string;
    ageCol?: string;
    covariateCols: string[];
    outcomeCols: string[];
  };
  /** Persistent colour & label identity for experimental groups across charts and sheets */
  groupPalette?: Record<string, GroupIdentityConfig>;
  /** Persistent Membrane Library & EME Membrane Optimisation workspace configuration */
  membraneWorkspace?: MembraneWorkspaceState;
}

export type JournalPreset = 'origin_pro' | 'nature' | 'acs' | 'lancet' | 'elsevier' | 'minimal';
export type PaletteName =
  | 'sci_grayscale'
  | 'sci_muted_red'
  | 'sci_mono'
  | 'sci_blue'
  | 'sci_custom'
  | 'okabe_ito'
  | 'npg'
  | 'acs'
  | 'lancet'
  | 'mono';
export type ChartFont = 'sans' | 'serif' | 'mono';

export interface ChartStyleConfig {
  title: string;
  subtitle: string;
  xLabel: string;
  yLabel: string;
  caption: string;
  preset: JournalPreset;
  palette: PaletteName;
  font: ChartFont;
  fontSize: number; // base pt/px (10..15)
  width: number;
  height: number;
  showGrid: boolean;
  showPoints: boolean;
  showAnnotations: boolean;
  showRefLine: boolean;
  errorBarMode: 'sd' | 'sem' | 'ci95';
  yLogScale: boolean;
  showLegend: boolean;
}

export type ChartCategory =
  | 'original'
  | 'methodology'
  | 'distribution'
  | 'correlation'
  | 'multivariable'
  | 'optimisation'
  | 'survival_roc'
  | 'spectral_time'
  | 'diagnostic'
  | 'summary'
  | 'awaiting';

export type ChartRendererKind =
  | 'generic_boxplot'
  | 'generic_violin'
  | 'generic_histogram'
  | 'generic_qq'
  | 'generic_scatter'
  | 'generic_bar_error'
  | 'generic_stacked_bar'
  | 'generic_corr_heatmap'
  | 'generic_missingness'
  | 'generic_pca'
  | 'generic_bland_altman'
  | 'generic_anova_tukey'
  | 'generic_line_kinetic'
  | 'generic_calibration'
  | 'diagram_workflow'
  | 'diagram_exp_design'
  | 'adv_kaplan_meier'
  | 'adv_roc_pr'
  | 'adv_contour_rsm'
  | 'adv_kmeans_cluster'
  | 'adv_forest_generic'
  | 'adv_spectrum'
  | 'adv_time_series'
  | 'adv_grouped_bar'
  | 'adv_graphical_summary'
  | 'doe_rsm_3d'
  | 'doe_contour_2d'
  | 'doe_overlay_contour'
  | 'doe_desirability'
  | 'doe_main_effects'
  | 'doe_interaction'
  | 'doe_pareto'
  | 'doe_normal_effects'
  | 'doe_half_normal'
  | 'doe_contribution'
  | 'doe_coefficients'
  | 'doe_perturbation'
  | 'doe_cube'
  | 'doe_pred_vs_actual'
  | 'doe_diag_res_pred'
  | 'doe_diag_res_run'
  | 'doe_diag_normal_res'
  | 'doe_diag_res_hist'
  | 'doe_diag_studentised'
  | 'doe_diag_cooks'
  | 'doe_diag_leverage'
  | 'doe_diag_dffits'
  | 'doe_design_space'
  | 'doe_run_order'
  | 'chem_calibration_suite'
  | 'chem_pls_vip'
  | 'eme_multi_analyte'
  | 'mapped_box'
  | 'mapped_violin'
  | 'mapped_bar'
  | 'mapped_scatter'
  | 'mapped_line'
  | 'awaiting_placeholder';

export interface RecommendedChartSpec {
  id: string;
  renderer: ChartRendererKind;
  category: ChartCategory;
  paperSection?: PaperSectionName;
  originSource?: 'benchmark' | 'heuristic' | 'ai_gemini';
  title: string;
  graphTypeLabel: string;
  variablesText: string;
  calculationsText: string;
  scientificPurpose: string;
  expectedInterpretation: string;
  availability: 'available' | 'partial_digitised' | 'awaiting_data';
  provenance: DataProvenance;
  isOriginalReproduction: boolean;
  originalRef?: string;
  missingSlotId?: string;
  missingVariables?: string[];
  referenceImageUrl?: string;
  tableId?: string;
  defaultParams?: Record<string, string | string[] | number | boolean>;
  defaultStyle: Partial<ChartStyleConfig>;
}

export interface ScientificTableOutput {
  id: string;
  title: string;
  subtitle?: string;
  footnote: string;
  provenance: DataProvenance;
  isOriginalReproduction: boolean;
  originalRef?: string;
  paperSection?: PaperSectionName;
  equationNote?: string;
  headers: string[];
  rows: (string | number)[][];
  numericColIndices: number[];
  highlightRows?: Record<number, 'critical' | 'warning' | 'ok'>;
  missingSlotId?: string;
}

export type ActiveNavSection =
  | 'new_project'
  | 'import_paper'
  | 'import_data'
  | 'overview'
  | 'ai_analysis'
  | 'analytical_chem'
  | 'eme_opt'
  | 'doe_rsm'
  | 'data'
  | 'advanced'
  | 'statistics'
  | 'figures'
  | 'tables'
  | 'report'
  | 'export'
  | 'developer';
