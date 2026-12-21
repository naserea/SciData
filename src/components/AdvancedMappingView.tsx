/**
 * Advanced Tab — Intelligent Data Mapping, Annotation & Configuration Centre.
 *
 * Lets researchers inspect raw Excel/CSV structure, confirm header & metadata rows,
 * explicitly map every column (variable name, data type, scientific role, unit,
 * value kind, optimisation direction, replicate group), annotate rows & row groups,
 * assign persistent experimental group colours & control identities, configure
 * assumption-guarded statistical comparisons, build & save unit-aware scientific
 * charts, review pre-analysis validation reports, and save/reuse/import/export
 * mapping templates across compatible worksheets.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BarChart3,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Columns3,
  CopyCheck,
  Download,
  FileSpreadsheet,
  GitCompare,
  Layers,
  LineChart,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  TableProperties,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ActiveNavSection,
  DataTableAsset,
  RecommendedChartSpec,
  ScientificTableOutput,
  SensitivityOptions,
  StudyProject,
} from '../core/types';
import { defaultChartStyle, formatP, PALETTES } from '../core/viz/palettes';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../core/export/exporters';
import {
  analyzeRawSheetStructure,
  comparisonReportToScientificTable,
  discoverGroupsForColumn,
  inferWorksheetMapping,
  mergeSheetsAsGroups,
  recommendMappedChartTypes,
  reparseTableWithHeaderRow,
  resolveWorksheetMapping,
  runGuardedComparison,
  transformReplicatesWideToLong,
  transposeWorksheet,
  validateWorksheetMapping,
} from '../core/mapping/dataMappingEngine';
import {
  applyTemplateToWorksheet,
  assessTemplateCompatibility,
  createTemplateFromMapping,
  loadSavedTemplates,
  parseImportedTemplateJson,
  saveTemplatesList,
  serializeTemplateJson,
} from '../core/mapping/templateStorage';
import {
  COMMON_SCIENTIFIC_UNITS,
  ROW_ANNOTATION_GROUP_KEY,
  type ColumnMappingConfig,
  type ComparisonConfig,
  type GroupIdentityConfig,
  type IntelligentChartConfig,
  type MappedChartKind,
  type MappedDataType,
  type MappedValueKind,
  type MappedVariableRole,
  type MappingFieldSource,
  type MappingTemplate,
  type MissingValueStrategy,
  type MultiplicityCorrection,
  type OptimisationDirection,
  type OutlierStrategy,
  type RowAnnotationConfig,
  type SheetLayoutKind,
  type StatisticalTestChoice,
  type WorksheetMappingConfig,
} from '../core/mapping/types';
import { MappedChartSvg } from './charts/MappedChartSvg';
import { useI18n } from '../core/i18n/I18nContext';

type SubTabId = 'structure' | 'columns' | 'rows_groups' | 'comparisons' | 'chart' | 'validation';

interface AdvancedMappingViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  onSelectTable: (tableId: string) => void;
  onSaveMapping: (tableId: string, mapping: WorksheetMappingConfig, silent?: boolean) => void;
  onReplaceTable: (updatedTable: DataTableAsset) => void;
  onAddWorksheet: (newTable: DataTableAsset) => void;
  onSaveGeneratedTables: (tables: ScientificTableOutput[]) => void;
  onSaveCustomChart: (spec: RecommendedChartSpec) => void;
  onOpenImport: () => void;
  onNavigate: (sec: ActiveNavSection) => void;
  onNotify: (msg: string) => void;
}

const SWATCH_COLORS = PALETTES.okabe_ito.colors;
const ROW_PAGE_SIZE = 25;

const LAYOUT_OPTIONS: { id: SheetLayoutKind; label: string; desc: string }[] = [
  { id: 'columns_as_variables', label: 'Variables in columns', desc: 'Standard matrix: 1 column per variable, 1 row per observation.' },
  { id: 'long_format', label: 'Long (tidy) format', desc: 'Explicit Group & Replicate columns with stacked measurements.' },
  { id: 'wide_format', label: 'Wide format', desc: 'Repeated conditions or time points spread across multiple columns.' },
  { id: 'replicates_in_columns', label: 'Replicates in separate columns', desc: 'Columns like Ctrl_R1, Ctrl_R2, Treat_R1 — unpivot to long format.' },
  { id: 'rows_as_groups', label: 'Experimental groups in rows', desc: 'Groups/variables arranged horizontally across columns (transpose).' },
  { id: 'multi_sheet_groups', label: 'Groups in separate worksheets', desc: 'Each Excel worksheet represents one experimental group.' },
];

const ROLE_OPTIONS: { id: MappedVariableRole; label: string }[] = [
  { id: 'dependent', label: 'Dependent / Outcome' },
  { id: 'independent', label: 'Independent / Factor' },
  { id: 'grouping', label: 'Grouping Variable' },
  { id: 'control', label: 'Control / Reference Col' },
  { id: 'replicate', label: 'Replicate ID' },
  { id: 'identifier', label: 'Sample / Subject ID' },
  { id: 'time_point', label: 'Time Point' },
  { id: 'concentration', label: 'Concentration / Dose' },
  { id: 'covariate', label: 'Covariate' },
  { id: 'metadata', label: 'Metadata / Note' },
  { id: 'excluded', label: 'Excluded from Analysis' },
];

const VALUE_KIND_OPTIONS: { id: MappedValueKind; label: string }[] = [
  { id: 'raw', label: 'Raw measurement' },
  { id: 'calculated', label: 'Calculated value' },
  { id: 'normalised', label: 'Normalised / Ratio' },
  { id: 'summary_mean', label: 'Summary: Mean' },
  { id: 'summary_sd', label: 'Summary: SD' },
  { id: 'summary_sem', label: 'Summary: SEM' },
  { id: 'summary_n', label: 'Summary: Count (n)' },
  { id: 'unknown', label: 'Unspecified' },
];

const DIRECTION_OPTIONS: { id: OptimisationDirection; label: string }[] = [
  { id: 'not_applicable', label: 'N/A' },
  { id: 'higher_better', label: 'Higher is better ↑' },
  { id: 'lower_better', label: 'Lower is better ↓' },
  { id: 'target', label: 'Target value ◎' },
];

const TEST_OPTIONS: { id: StatisticalTestChoice; label: string }[] = [
  { id: 'auto_guarded', label: 'Auto (Assumption-Guarded)' },
  { id: 'welch_t', label: "Welch's independent t-test" },
  { id: 'student_t', label: "Student's pooled t-test" },
  { id: 'mann_whitney', label: 'Mann–Whitney U (rank-sum)' },
  { id: 'paired_t', label: 'Paired-samples t-test' },
  { id: 'wilcoxon_signed_rank', label: 'Wilcoxon signed-rank' },
  { id: 'one_way_anova', label: 'One-way ANOVA + pairwise' },
  { id: 'kruskal_wallis', label: 'Kruskal–Wallis H + pairwise' },
  { id: 'pearson_corr', label: 'Pearson correlation (r)' },
  { id: 'spearman_corr', label: 'Spearman rank correlation (ρ)' },
];

function sourceTag(source: MappingFieldSource): { label: string; cls: string } {
  if (source === 'user_confirmed') {
    return { label: 'CONFIRMED', cls: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
  }
  if (source === 'uncertain') {
    return { label: 'REVIEW', cls: 'text-amber-800 bg-amber-50 border-amber-300' };
  }
  return { label: 'AUTO', cls: 'text-slate-600 bg-slate-100 border-slate-200' };
}

function parseRowRangeSpec(spec: string, maxRow: number): number[] {
  const out = new Set<number>();
  for (const rawPart of spec.split(/[,;\s]+/)) {
    const part = rawPart.trim();
    if (!part) continue;
    const range = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const a = Math.max(1, parseInt(range[1], 10));
      const b = Math.min(maxRow, parseInt(range[2], 10));
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
    } else if (/^\d+$/.test(part)) {
      const v = parseInt(part, 10);
      if (v >= 1 && v <= maxRow) out.add(v);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

export const AdvancedMappingView: React.FC<AdvancedMappingViewProps> = ({
  study,
  sens,
  onSelectTable,
  onSaveMapping,
  onReplaceTable,
  onAddWorksheet,
  onSaveGeneratedTables,
  onSaveCustomChart,
  onOpenImport,
  onNavigate,
  onNotify,
}) => {
  const { tx } = useI18n();
  const [subTab, setSubTab] = useState<SubTabId>('columns');
  const [colFilter, setColFilter] = useState<'all' | 'review' | 'missing_unit'>('all');
  const [colSearch, setColSearch] = useState('');

  // Structure tab state
  const [selHeaderRow, setSelHeaderRow] = useState<number>(0);
  const [selMetaRows, setSelMetaRows] = useState<number[]>([]);
  const [selUnitsRow, setSelUnitsRow] = useState<number | null>(null);
  const [unpivotOutcome, setUnpivotOutcome] = useState('Measured_Value');
  const [unpivotUnit, setUnpivotUnit] = useState('');
  const [mergeSheetIds, setMergeSheetIds] = useState<string[]>([]);
  const [mergeGroupLabels, setMergeGroupLabels] = useState<Record<string, string>>({});
  const [mergeName, setMergeName] = useState('Merged Multi-Sheet Groups');

  // Row annotation bulk editor state
  const [rowPage, setRowPage] = useState(0);
  const [selectedRowIds, setSelectedRowIds] = useState<number[]>([]);
  const [rowRangeText, setRowRangeText] = useState('');
  const [bulkGroup, setBulkGroup] = useState('');
  const [bulkCondition, setBulkCondition] = useState('');
  const [bulkControl, setBulkControl] = useState<'unchanged' | 'yes' | 'no'>('unchanged');
  const [bulkReplicate, setBulkReplicate] = useState('');
  const [bulkTime, setBulkTime] = useState('');
  const [bulkConc, setBulkConc] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [bulkExclude, setBulkExclude] = useState<'unchanged' | 'exclude' | 'include'>('unchanged');

  // Template state
  const [templates, setTemplates] = useState<MappingTemplate[]>(() => loadSavedTemplates());
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [selectedTplId, setSelectedTplId] = useState<string>('');
  const [batchTargetIds, setBatchTargetIds] = useState<string[]>([]);
  const tplFileInputRef = useRef<HTMLInputElement | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);

  const activeTable = useMemo(
    () => study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0] ?? null,
    [study.tables, study.activeTableId]
  );

  // Local reactive draft synced cleanly on sheet switch & persisted on every user commit
  const [draft, setDraft] = useState<WorksheetMappingConfig | null>(() =>
    activeTable ? resolveWorksheetMapping(activeTable, study.groupPalette) : null
  );

  useEffect(() => {
    if (!activeTable) {
      setDraft(null);
      return;
    }
    const resolved = resolveWorksheetMapping(activeTable, study.groupPalette);
    setDraft(resolved);
    setSelHeaderRow(activeTable.detectedHeaderRowIndex ?? resolved.headerRowIndex ?? 0);
    setSelMetaRows(activeTable.metadataRowIndices ?? resolved.metadataRowIndices ?? []);
    if (activeTable.rawSheetGrid) {
      const scan = analyzeRawSheetStructure(activeTable.rawSheetGrid);
      setSelUnitsRow(scan.unitsRowIndex);
    } else {
      setSelUnitsRow(null);
    }
    setSelectedRowIds([]);
    setRowPage(0);
    setBatchTargetIds([activeTable.id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTable?.id, study.id]);

  // Keep merge sheet selections initialised when multiple sheets exist
  useEffect(() => {
    if (study.tables.length >= 2 && mergeSheetIds.length === 0) {
      setMergeSheetIds(study.tables.slice(0, 4).map((t) => t.id));
      const labels: Record<string, string> = {};
      for (const t of study.tables) labels[t.id] = t.sheetName ?? t.name;
      setMergeGroupLabels(labels);
    }
  }, [study.tables, mergeSheetIds.length]);

  const commitDraft = (next: WorksheetMappingConfig, silent = true) => {
    setDraft(next);
    if (activeTable) {
      onSaveMapping(activeTable.id, next, silent);
    }
  };

  const rawGrid = useMemo(() => {
    if (!activeTable) return [];
    if (activeTable.rawSheetGrid && activeTable.rawSheetGrid.length > 0) return activeTable.rawSheetGrid;
    return [
      activeTable.columns,
      ...activeTable.rows.slice(0, 40).map((r) =>
        activeTable.columns.map((c) => (r[c] === null || r[c] === undefined ? '' : String(r[c])))
      ),
    ];
  }, [activeTable]);

  const structureReport = useMemo(
    () => (rawGrid.length > 0 ? analyzeRawSheetStructure(rawGrid) : null),
    [rawGrid]
  );

  const validation = useMemo(
    () => (activeTable && draft ? validateWorksheetMapping(activeTable, draft) : null),
    [activeTable, draft]
  );

  const activeComparison = useMemo(() => {
    if (!draft) return null;
    return draft.comparisons.find((c) => c.id === draft.activeComparisonId) ?? draft.comparisons[0] ?? null;
  }, [draft]);

  const comparisonReport = useMemo(() => {
    if (!activeTable || !draft || !activeComparison) return null;
    return runGuardedComparison(activeTable, draft, activeComparison, sens);
  }, [activeTable, draft, activeComparison, sens]);

  const chartRecs = useMemo(
    () => (activeTable && draft ? recommendMappedChartTypes(activeTable, draft) : []),
    [activeTable, draft]
  );

  const liveChartStyle = useMemo(() => {
    if (!draft) return defaultChartStyle();
    return defaultChartStyle({
      title: draft.chartConfig.title,
      subtitle: draft.chartConfig.subtitle,
      palette: draft.chartConfig.palette,
      width: 880,
      height: 460,
      showGrid: true,
      showPoints: draft.chartConfig.showPoints,
      ...(draft.chartConfig.errorBarType !== 'none'
        ? { errorBarMode: draft.chartConfig.errorBarType }
        : {}),
    });
  }, [draft]);

  if (!activeTable || !draft || !validation) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-10 text-center space-y-3 max-w-2xl mx-auto mt-6">
        <TableProperties className="w-8 h-8 text-blue-700 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">
          {tx(
            'Advanced — Intelligent Data Mapping & Configuration',
            'پیشرفته — نگاشت هوشمند داده، حاشیه‌نویسی و پیکربندی'
          )}
        </h1>
        <p className="text-xs text-slate-600 leading-relaxed max-w-lg mx-auto">
          {tx(
            'Upload an Excel workbook (.xlsx / .ods) or CSV file to inspect all worksheets, explicitly define column variables, scientific units, row conditions, experimental/control groups, statistical comparisons, and chart settings.',
            'یک فایل اکسل (.xlsx / .ods) یا CSV بارگذاری کنید تا تمام کاربرگ‌ها بررسی شوند و متغیرهای ستونی، واحدهای علمی، شرایط ردیف‌ها، گروه‌های آزمایشی/کنترل، مقایسه‌های آماری و تنظیمات نمودار را به‌دقت تعریف کنید.'
          )}
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-4 py-2 rounded-md"
        >
          <Upload className="w-3.5 h-3.5" />
          {tx('Upload Excel Workbook or CSV', 'بارگذاری فایل اکسل یا CSV')}
        </button>
      </div>
    );
  }

  // Helpers to mutate draft safely
  const updateColumn = (colKey: string, patch: Partial<ColumnMappingConfig>) => {
    const prev = draft.columns[colKey];
    if (!prev) return;
    const nextCol: ColumnMappingConfig = { ...prev, ...patch };
    const nextCols = { ...draft.columns, [colKey]: nextCol };
    let nextGroups = draft.groups;
    let nextChart = { ...draft.chartConfig };
    const nextComparisons = [...draft.comparisons];

    // Sync chart axis units automatically when user updates column unit
    if (patch.unit !== undefined) {
      if (nextChart.xCol === colKey) nextChart.xUnit = patch.unit;
      if (nextChart.yCol === colKey) nextChart.yUnit = patch.unit;
    }

    // If column newly promoted to grouping, refresh group list
    if (patch.role === 'grouping' || patch.role === 'control') {
      nextGroups = discoverGroupsForColumn(
        activeTable,
        colKey,
        draft.rowAnnotations,
        draft.groups,
        study.groupPalette
      );
      if (nextComparisons[0] && !nextComparisons[0].groupingColumn) {
        nextComparisons[0] = {
          ...nextComparisons[0],
          groupingColumn: colKey,
          selectedGroups: nextGroups.map((g) => g.name),
          controlGroup: nextGroups.find((g) => g.isControl)?.name,
        };
      }
      if (!nextChart.groupCol) nextChart.groupCol = colKey;
    }

    commitDraft({
      ...draft,
      columns: nextCols,
      groups: nextGroups,
      comparisons: nextComparisons,
      chartConfig: nextChart,
    });
  };

  const confirmAllColumns = () => {
    const nextCols: Record<string, ColumnMappingConfig> = {};
    for (const [k, c] of Object.entries(draft.columns)) {
      nextCols[k] = {
        ...c,
        dataTypeSource: 'user_confirmed',
        roleSource: 'user_confirmed',
        valueKindSource: 'user_confirmed',
        unitSource: c.unit.trim() ? 'user_confirmed' : c.unitSource,
        confidence: 'high',
      };
    }
    const nextGroups = draft.groups.map((g) => ({ ...g, source: 'user_confirmed' as const }));
    commitDraft(
      {
        ...draft,
        layoutSource: 'user_confirmed',
        columns: nextCols,
        groups: nextGroups,
        confirmedByUser: true,
      },
      false
    );
    onNotify(tx(`Saved and confirmed mapping for "${activeTable.name}".`, `نگاشت کاربرگ «${activeTable.name}» تأیید و ذخیره شد.`));
  };

  const handleResetMapping = () => {
    const fresh = inferWorksheetMapping(activeTable, study.groupPalette);
    commitDraft(fresh, false);
    onNotify(tx('Reset mapping to conservative automatic detection.', 'نگاشت به تشخیص خودکار محافظه‌کارانه بازنشانی شد.'));
  };

  const activeGroupingCol =
    activeComparison?.groupingColumn ||
    Object.values(draft.columns).find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey ||
    '';

  const handleSwitchGroupingSource = (newSource: string) => {
    const discovered = discoverGroupsForColumn(
      activeTable,
      newSource,
      draft.rowAnnotations,
      draft.groups,
      study.groupPalette
    );
    const nextSeriesLabels = { ...draft.chartConfig.seriesLabels };
    for (const g of discovered) {
      if (!nextSeriesLabels[g.name]) nextSeriesLabels[g.name] = g.displayLabel;
    }
    const nextComparisons = draft.comparisons.map((cmp) =>
      cmp.id === activeComparison?.id
        ? {
            ...cmp,
            groupingColumn: newSource,
            selectedGroups: discovered.map((g) => g.name),
            controlGroup: discovered.find((g) => g.isControl)?.name,
          }
        : cmp
    );
    commitDraft({
      ...draft,
      groups: discovered,
      comparisons: nextComparisons,
      chartConfig: {
        ...draft.chartConfig,
        groupCol: newSource,
        seriesLabels: nextSeriesLabels,
      },
    });
  };

  const updateGroup = (groupName: string, patch: Partial<GroupIdentityConfig>) => {
    const nextGroups = draft.groups.map((g) =>
      g.name === groupName ? { ...g, ...patch, source: 'user_confirmed' as const } : g
    );
    const nextSeriesLabels = { ...draft.chartConfig.seriesLabels };
    if (patch.displayLabel !== undefined) nextSeriesLabels[groupName] = patch.displayLabel;
    const ctrl = nextGroups.find((g) => g.isControl)?.name;
    const nextComparisons =
      patch.isControl !== undefined
        ? draft.comparisons.map((c) => ({ ...c, controlGroup: ctrl }))
        : draft.comparisons;
    commitDraft({
      ...draft,
      groups: nextGroups,
      comparisons: nextComparisons,
      chartConfig: { ...draft.chartConfig, seriesLabels: nextSeriesLabels },
    });
  };

  const moveGroup = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.groups.length) return;
    const arr = [...draft.groups];
    const [item] = arr.splice(idx, 1);
    arr.splice(target, 0, item);
    commitDraft({
      ...draft,
      groups: arr.map((g, i) => ({ ...g, order: i })),
    });
  };

  const updateRowAnnotation = (rowIndex: number, patch: Partial<RowAnnotationConfig>) => {
    const prev = draft.rowAnnotations[rowIndex] ?? { rowIndex, source: 'user_confirmed' as const };
    const nextAnn = {
      ...draft.rowAnnotations,
      [rowIndex]: { ...prev, ...patch, rowIndex, source: 'user_confirmed' as const },
    };
    let nextGroups = draft.groups;
    if (patch.group !== undefined && activeGroupingCol === ROW_ANNOTATION_GROUP_KEY) {
      nextGroups = discoverGroupsForColumn(
        activeTable,
        ROW_ANNOTATION_GROUP_KEY,
        nextAnn,
        draft.groups,
        study.groupPalette
      );
    }
    commitDraft({ ...draft, rowAnnotations: nextAnn, groups: nextGroups });
  };

  const handleBulkAssignRows = () => {
    const targetIds =
      selectedRowIds.length > 0
        ? selectedRowIds
        : parseRowRangeSpec(rowRangeText, activeTable.rows.length);
    if (targetIds.length === 0) {
      onNotify(tx('Select rows or enter a range (e.g. 1-5) first.', 'ابتدا ردیف‌ها را انتخاب کنید یا بازه‌ای مانند 1-5 وارد نمایید.'));
      return;
    }
    const nextAnn = { ...draft.rowAnnotations };
    for (const id of targetIds) {
      const prev = nextAnn[id] ?? { rowIndex: id, source: 'user_confirmed' as const };
      nextAnn[id] = {
        ...prev,
        rowIndex: id,
        group: bulkGroup.trim() ? bulkGroup.trim() : prev.group,
        condition: bulkCondition.trim() ? bulkCondition.trim() : prev.condition,
        isControl: bulkControl === 'unchanged' ? prev.isControl : bulkControl === 'yes',
        replicateId: bulkReplicate.trim() ? bulkReplicate.trim() : prev.replicateId,
        timePoint: bulkTime.trim() ? bulkTime.trim() : prev.timePoint,
        concentration: bulkConc.trim() ? bulkConc.trim() : prev.concentration,
        metadataNote: bulkNote.trim() ? bulkNote.trim() : prev.metadataNote,
        excluded: bulkExclude === 'unchanged' ? prev.excluded : bulkExclude === 'exclude',
        source: 'user_confirmed',
      };
    }
    const useAnnGroup = Boolean(bulkGroup.trim()) && (!activeGroupingCol || activeGroupingCol === ROW_ANNOTATION_GROUP_KEY);
    const nextGroupCol = useAnnGroup ? ROW_ANNOTATION_GROUP_KEY : activeGroupingCol;
    const nextGroups = nextGroupCol
      ? discoverGroupsForColumn(activeTable, nextGroupCol, nextAnn, draft.groups, study.groupPalette)
      : draft.groups;
    const nextComparisons = useAnnGroup
      ? draft.comparisons.map((c) =>
          c.id === activeComparison?.id
            ? {
                ...c,
                groupingColumn: ROW_ANNOTATION_GROUP_KEY,
                selectedGroups: nextGroups.map((g) => g.name),
                controlGroup: nextGroups.find((g) => g.isControl)?.name,
              }
            : c
        )
      : draft.comparisons;
    commitDraft({
      ...draft,
      rowAnnotations: nextAnn,
      groups: nextGroups,
      comparisons: nextComparisons,
      chartConfig: useAnnGroup
        ? { ...draft.chartConfig, groupCol: ROW_ANNOTATION_GROUP_KEY }
        : draft.chartConfig,
    });
    onNotify(tx(`Annotated ${targetIds.length} row(s).`, `${targetIds.length} ردیف حاشیه‌نویسی شد.`));
  };

  const updateActiveComparison = (patch: Partial<ComparisonConfig>) => {
    if (!activeComparison) return;
    const nextComparisons = draft.comparisons.map((c) =>
      c.id === activeComparison.id ? { ...c, ...patch } : c
    );
    commitDraft({ ...draft, comparisons: nextComparisons });
  };

  const handleAddComparison = () => {
    const newCmp: ComparisonConfig = {
      id: `cmp_${activeTable.id}_${Date.now().toString(36)}`,
      name: `Comparison ${draft.comparisons.length + 1}`,
      outcomeVariables: Object.values(draft.columns)
        .filter((c) => c.role === 'dependent' && c.dataType === 'numerical')
        .slice(0, 2)
        .map((c) => c.columnKey),
      groupingColumn: activeGroupingCol,
      selectedGroups: draft.groups.map((g) => g.name),
      controlGroup: draft.groups.find((g) => g.isControl)?.name,
      comparisonMode: draft.groups.length === 2 ? 'two_group' : 'all_pairs',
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
    commitDraft({
      ...draft,
      comparisons: [...draft.comparisons, newCmp],
      activeComparisonId: newCmp.id,
    });
  };

  const handleDeleteComparison = (id: string) => {
    if (draft.comparisons.length <= 1) return;
    const next = draft.comparisons.filter((c) => c.id !== id);
    commitDraft({ ...draft, comparisons: next, activeComparisonId: next[0]?.id });
  };

  const updateChartConfig = (patch: Partial<IntelligentChartConfig>) => {
    const nextCfg: IntelligentChartConfig = { ...draft.chartConfig, ...patch };
    if (patch.xCol && patch.xUnit === undefined) {
      nextCfg.xUnit = draft.columns[patch.xCol]?.unit ?? '';
    }
    if (patch.yCol && patch.yUnit === undefined) {
      nextCfg.yUnit = draft.columns[patch.yCol]?.unit ?? '';
    }
    commitDraft({ ...draft, chartConfig: nextCfg });
  };

  const handleSaveChartToStudio = () => {
    const cc = draft.chartConfig;
    const xLabel = draft.columns[cc.xCol]?.displayName ?? cc.xCol;
    const yLabel = draft.columns[cc.yCol]?.displayName ?? cc.yCol;
    const spec: RecommendedChartSpec = {
      id: `mapped_${activeTable.id}_${Date.now().toString(36)}`,
      renderer: cc.chartType,
      category: cc.chartType === 'mapped_scatter' ? 'correlation' : cc.chartType === 'mapped_line' ? 'spectral_time' : 'distribution',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: cc.title || `${yLabel} (${cc.chartType.replace('mapped_', '')})`,
      graphTypeLabel: `Mapped ${cc.chartType.replace('mapped_', '').toUpperCase()} Plot`,
      variablesText: `${xLabel}${cc.xUnit ? ` (${cc.xUnit})` : ''} → ${yLabel}${cc.yUnit ? ` (${cc.yUnit})` : ''}${cc.groupCol ? ` · grouped by ${cc.groupCol === ROW_ANNOTATION_GROUP_KEY ? 'Row Annotations' : cc.groupCol}` : ''}`,
      calculationsText: `Error bars: ${cc.errorBarType.toUpperCase()} · Scales: X=${cc.xScale}, Y=${cc.yScale}`,
      scientificPurpose: 'User-configured scientific figure driven by explicit worksheet mapping, units, and persistent group colour identities.',
      expectedInterpretation: 'Compare group central tendencies, dispersion, and individual replicate distributions directly using confirmed units.',
      availability: 'available',
      provenance: activeTable.provenance,
      isOriginalReproduction: false,
      tableId: activeTable.id,
      defaultParams: {
        xCol: cc.xCol,
        yCol: cc.yCol,
        groupCol: cc.groupCol,
        xUnit: cc.xUnit,
        yUnit: cc.yUnit,
        xScale: cc.xScale,
        yScale: cc.yScale,
        errorBarType: cc.errorBarType,
        showPoints: cc.showPoints,
        showMean: cc.showMean,
        showMedian: cc.showMedian,
        showFittedCurve: cc.showFittedCurve,
        ...(cc.seriesLabels && Object.keys(cc.seriesLabels).length > 0
          ? { seriesLabelsJson: JSON.stringify(cc.seriesLabels) }
          : {}),
      },
      defaultStyle: {
        title: cc.title,
        subtitle: cc.subtitle,
        palette: cc.palette,
        xLabel: cc.xUnit ? `${xLabel} (${cc.xUnit})` : xLabel,
        yLabel: cc.yUnit ? `${yLabel} (${cc.yUnit})` : yLabel,
        showPoints: cc.showPoints,
        ...(cc.errorBarType !== 'none' ? { errorBarMode: cc.errorBarType } : {}),
      },
    };
    onSaveCustomChart(spec);
    onNotify(tx(`Saved "${spec.title}" to Figures Studio.`, `نمودار «${spec.title}» در استودیو نمودارها ذخیره شد.`));
  };

  // Structural actions
  const handleApplyHeaderReparse = () => {
    const reparsed = reparseTableWithHeaderRow(activeTable, selHeaderRow, selMetaRows, selUnitsRow);
    onReplaceTable(reparsed);
    if (reparsed.mapping) setDraft(reparsed.mapping);
    onNotify(
      tx(
        `Re-parsed "${activeTable.name}" using Row ${selHeaderRow + 1} as header (${reparsed.rows.length} measurement rows).`,
        `کاربرگ «${activeTable.name}» با ردیف سرستون ${selHeaderRow + 1} بازخوانی شد (${reparsed.rows.length} ردیف داده).`
      )
    );
  };

  const handleUnpivotWide = () => {
    try {
      const longTbl = transformReplicatesWideToLong(activeTable, draft, unpivotOutcome, unpivotUnit);
      onAddWorksheet(longTbl);
      onNotify(
        tx(
          `Created long-format worksheet "${longTbl.name}" (${longTbl.rows.length} rows).`,
          `کاربرگ قالب بلند «${longTbl.name}» با ${longTbl.rows.length} ردیف ایجاد شد.`
        )
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to unpivot replicate columns.');
    }
  };

  const handleTranspose = () => {
    try {
      const tr = transposeWorksheet(activeTable);
      onAddWorksheet(tr);
      onNotify(tx(`Created transposed worksheet "${tr.name}".`, `کاربرگ ترانهاده «${tr.name}» ایجاد شد.`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to transpose worksheet.');
    }
  };

  const handleMergeSheets = () => {
    try {
      const chosen = study.tables.filter((t) => mergeSheetIds.includes(t.id));
      const merged = mergeSheetsAsGroups(chosen, mergeGroupLabels, mergeName);
      onAddWorksheet(merged);
      onNotify(tx(`Merged ${chosen.length} sheets into "${merged.name}" (${merged.rows.length} rows).`, `${chosen.length} کاربرگ در «${merged.name}» ادغام شد.`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to merge selected worksheets.');
    }
  };

  // Template actions
  const handleSaveTemplate = () => {
    const name = tplName.trim() || `${activeTable.sheetName ?? activeTable.name} Template`;
    const created = createTemplateFromMapping(draft, name, tplDesc);
    const next = [created, ...templates];
    setTemplates(next);
    saveTemplatesList(next);
    setSelectedTplId(created.id);
    setTplName('');
    setTplDesc('');
    onNotify(tx(`Saved mapping template "${created.name}".`, `قالب نگاشت «${created.name}» ذخیره شد.`));
  };

  const handleDeleteTemplate = (id: string) => {
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    saveTemplatesList(next);
    if (selectedTplId === id) setSelectedTplId(next[0]?.id ?? '');
    onNotify(tx('Deleted mapping template.', 'قالب نگاشت حذف شد.'));
  };

  const handleExportTemplate = (tpl: MappingTemplate) => {
    const blob = new Blob([serializeTemplateJson(tpl)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tpl.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_mapping_template.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(tx(`Exported template "${tpl.name}".`, `قالب «${tpl.name}» صادر شد.`));
  };

  const handleImportTemplateFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseImportedTemplateJson(text);
      const next = [...imported, ...templates];
      setTemplates(next);
      saveTemplatesList(next);
      setSelectedTplId(imported[0].id);
      onNotify(tx(`Imported ${imported.length} mapping template(s).`, `${imported.length} قالب نگاشت وارد شد.`));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse template JSON.');
    }
  };

  const handleApplyTemplateBatch = (tpl: MappingTemplate, targetIds: string[]) => {
    const targets = study.tables.filter((t) => targetIds.includes(t.id));
    if (targets.length === 0) return;
    let totalMatched = 0;
    for (const t of targets) {
      const { mapping: applied, matchedCount } = applyTemplateToWorksheet(tpl, t, study.groupPalette);
      totalMatched += matchedCount;
      onSaveMapping(t.id, applied, true);
      if (t.id === activeTable.id) setDraft(applied);
    }
    onNotify(
      tx(
        `Applied "${tpl.name}" to ${targets.length} worksheet(s) (${totalMatched} column matches).`,
        `قالب «${tpl.name}» روی ${targets.length} کاربرگ اعمال شد (${totalMatched} ستون منطبق).`
      )
    );
  };

  // Filtered columns for table
  const visibleColumns = activeTable.columns.filter((c) => {
    const cfg = draft.columns[c];
    if (!cfg) return false;
    if (colSearch.trim()) {
      const q = colSearch.toLowerCase();
      if (!c.toLowerCase().includes(q) && !cfg.displayName.toLowerCase().includes(q) && !cfg.unit.toLowerCase().includes(q)) {
        return false;
      }
    }
    if (colFilter === 'review') {
      return cfg.roleSource === 'uncertain' || cfg.dataTypeSource === 'uncertain' || cfg.confidence === 'low';
    }
    if (colFilter === 'missing_unit') {
      return (
        cfg.dataType === 'numerical' &&
        !['identifier', 'replicate', 'grouping', 'control', 'metadata', 'excluded'].includes(cfg.role) &&
        !cfg.unit.trim()
      );
    }
    return true;
  });

  const numColumns = activeTable.columns.filter((c) => draft.columns[c]?.dataType === 'numerical' && draft.columns[c]?.role !== 'excluded');
  const rowPageCount = Math.max(1, Math.ceil(activeTable.rows.length / ROW_PAGE_SIZE));
  const safeRowPage = Math.min(rowPage, rowPageCount - 1);
  const pageRows = activeTable.rows.slice(safeRowPage * ROW_PAGE_SIZE, (safeRowPage + 1) * ROW_PAGE_SIZE);
  const selectedTemplate = templates.find((t) => t.id === selectedTplId) ?? templates[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Shared unit autocomplete datalist */}
      <datalist id="veristat-scientific-units">
        {COMMON_SCIENTIFIC_UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>

      {/* Header + Worksheet Selector + Actions */}
      <div className="border-b border-slate-200 pb-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700 font-semibold">
              {tx('Advanced Configuration Centre', 'مرکز پیکربندی پیشرفته')}
            </div>
            <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
              {tx('Intelligent Data Mapping, Annotation & Validation', 'نگاشت هوشمند داده، حاشیه‌نویسی و اعتبارسنجی')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 max-w-3xl">
              {tx(
                'Explicitly define Excel sheet headers, variables, units, row conditions, control groups, statistical comparisons, and chart aesthetics. Confirmed mappings drive all downstream analyses and figures.',
                'سرستون‌های اکسل، متغیرها، واحدهای علمی، شرایط ردیف‌ها، گروه‌های کنترل، مقایسه‌های آماری و نمودارها را به‌طور دقیق تعریف کنید. نگاشت‌های تأییدشده مستقیماً در تمام تحلیل‌ها و نمودارها اعمال می‌شوند.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {tx('Upload Workbook / CSV', 'بارگذاری فایل')}
            </button>
            <button
              type="button"
              onClick={handleResetMapping}
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {tx('Reset Auto', 'بازنشانی')}
            </button>
            <button
              type="button"
              onClick={confirmAllColumns}
              className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-1.5 rounded-md whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {tx('Confirm & Save Mapping', 'تأیید و ذخیره نگاشت')}
            </button>
          </div>
        </div>

        {/* Worksheet Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10.5px] uppercase tracking-wider text-slate-500 me-1">
            {tx(`Worksheets (${study.tables.length}):`, `کاربرگ‌ها (${study.tables.length}):`)}
          </span>
          {study.tables.map((tbl) => {
            const active = tbl.id === activeTable.id;
            const confirmed = Boolean(tbl.mapping?.confirmedByUser);
            return (
              <button
                key={tbl.id}
                type="button"
                onClick={() => onSelectTable(tbl.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 font-medium'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 opacity-80" />
                <span>{tbl.name}</span>
                <span className={`font-mono text-[10px] tabular-nums ${active ? 'text-slate-300' : 'text-slate-400'}`} data-ltr="true">
                  {tbl.rows.length}×{tbl.columns.length}
                </span>
                <span
                  className={`font-mono text-[9.5px] px-1 py-0.5 rounded border ${
                    confirmed
                      ? active
                        ? 'border-emerald-400/50 text-emerald-200'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : active
                      ? 'border-amber-400/50 text-amber-200'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {confirmed ? 'OK' : 'AUTO'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Readiness Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {tx('Mapping Readiness', 'آمادگی نگاشت')}
            </div>
            <div className="flex items-baseline gap-2 mt-0.5 tabular-nums">
              <span className={`text-lg font-semibold ${validation.errorCount > 0 ? 'text-red-700' : validation.warningCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {validation.readinessScore}%
              </span>
              <span className="text-[11px] text-slate-500">
                {tx(
                  `${validation.errorCount} err · ${validation.warningCount} warn`,
                  `${validation.errorCount} خطا · ${validation.warningCount} هشدار`
                )}
              </span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {tx('Column Provenance', 'وضعیت ستون‌ها')}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-800 mt-1.5 flex items-center flex-wrap gap-2">
              <span className="text-emerald-700 font-semibold">
                {tx(`${validation.counts.confirmedColumns} conf`, `${validation.counts.confirmedColumns} تأیید`)}
              </span>
              <span className="text-slate-300">·</span>
              <span>{tx(`${validation.counts.autoColumns} auto`, `${validation.counts.autoColumns} خودکار`)}</span>
              <span className="text-slate-300">·</span>
              <span className={validation.counts.uncertainColumns > 0 ? 'text-amber-700 font-semibold' : 'text-slate-400'}>
                {tx(`${validation.counts.uncertainColumns} review`, `${validation.counts.uncertainColumns} بررسی`)}
              </span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {tx('Units Specified', 'واحدهای اندازه‌گیری')}
            </div>
            <div className="text-xs font-mono tabular-nums mt-1.5">
              {validation.counts.missingUnits === 0 ? (
                <span className="text-emerald-700 font-semibold">
                  {tx('All numeric units defined', 'تمام واحدهای عددی تعریف شده‌اند')}
                </span>
              ) : (
                <span className="text-amber-700 font-semibold">
                  {tx(
                    `${validation.counts.missingUnits} missing unit(s) — never guessed`,
                    `${validation.counts.missingUnits} واحد نامشخص (حدس زده نمی‌شود)`
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {tx('Groups & Rows', 'گروه‌ها و ردیف‌ها')}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-800 mt-1.5">
              {tx(
                `${draft.groups.length} groups · ${validation.counts.annotatedRows} annotated · ${validation.counts.excludedRows} excl.`,
                `${draft.groups.length} گروه · ${validation.counts.annotatedRows} حاشیه‌نویسی · ${validation.counts.excludedRows} حذف‌شده`
              )}
            </div>
          </div>
        </div>

        {/* Sub-tab navigation */}
        <div className="flex flex-wrap items-center gap-1 border border-slate-200 bg-slate-100 p-1 rounded-md w-fit" role="tablist">
          {(
            [
              ['structure', tx('Structure & Sheets', 'ساختار و کاربرگ‌ها'), Layers],
              ['columns', tx(`Column Mapping (${activeTable.columns.length})`, `نگاشت ستون‌ها (${activeTable.columns.length})`), Columns3],
              ['rows_groups', tx(`Rows & Groups (${draft.groups.length})`, `ردیف‌ها و گروه‌ها (${draft.groups.length})`), TableProperties],
              ['comparisons', tx(`Comparisons (${draft.comparisons.length})`, `مقایسه‌ها (${draft.comparisons.length})`), GitCompare],
              ['chart', tx('Chart Config', 'پیکربندی نمودار'), LineChart],
              ['validation', tx(`Validation & Templates (${validation.errorCount + validation.warningCount})`, `اعتبارسنجی و قالب‌ها`), ShieldCheck],
            ] as const
          ).map(([id, label, Icon]) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1: STRUCTURE & SHEETS                                         */}
      {/* ===================================================================== */}
      {subTab === 'structure' && (
        <div className="space-y-6">
          {structureReport?.clarificationPrompt && (
            <div className="bg-amber-50 border border-amber-300 rounded-md p-4 flex items-start gap-3 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">
                  {tx('User Clarification Requested — Sheet Structure', 'نیاز به تأیید کاربر — ساختار کاربرگ')}
                </div>
                <p>{structureReport.clarificationPrompt}</p>
              </div>
            </div>
          )}

          {/* Layout selector */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {tx('Dataset Layout & Orientation', 'ساختار و چیدمان داده‌ها')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx('Tell VeriStat Lab how variables, experimental groups, and replicates are arranged in this worksheet.', 'مشخص کنید متغیرها، گروه‌های آزمایشی و تکرارها چگونه در این کاربرگ چیده شده‌اند.')}
                </p>
              </div>
              <span className={`font-mono text-[10px] px-2 py-0.5 border rounded ${sourceTag(draft.layoutSource).cls}`}>
                {sourceTag(draft.layoutSource).label}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {LAYOUT_OPTIONS.map((opt) => {
                const active = draft.layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => commitDraft({ ...draft, layout: opt.id, layoutSource: 'user_confirmed' })}
                    className={`text-start p-3 rounded-md border transition-colors ${
                      active
                        ? 'border-blue-700 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold flex items-center justify-between">
                      <span>{opt.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-blue-700" />}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Raw Excel Grid Header / Metadata / Units Row Picker */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {tx('Header, Metadata & Units Row Inspector', 'بازرس ردیف‌های سرستون، فراداده و واحدها')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    `Inspect the top rows of "${activeTable.name}". Mark the exact header row, any title/metadata rows to skip, and an optional dedicated units row.`,
                    `ردیف‌های ابتدایی کاربرگ «${activeTable.name}» را بررسی کنید و ردیف سرستون، فراداده و واحدها را مشخص نمایید.`
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {structureReport && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelHeaderRow(structureReport.recommendedHeaderRow);
                      setSelMetaRows(structureReport.metadataRowIndices);
                      setSelUnitsRow(structureReport.unitsRowIndex);
                    }}
                    className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium px-2.5 py-1.5 rounded-md"
                  >
                    Use Auto-Detected (Row {structureReport.recommendedHeaderRow + 1})
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleApplyHeaderReparse}
                  className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium px-3 py-1.5 rounded-md"
                >
                  Apply Header &amp; Re-parse
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded" data-ltr="true">
              <table className="w-full text-[11px] font-mono border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                    <th className="py-1.5 px-2 text-left whitespace-nowrap">Row #</th>
                    <th className="py-1.5 px-2 text-left whitespace-nowrap">Assign Role</th>
                    {Array.from({ length: Math.min(10, structureReport?.maxCols ?? activeTable.columns.length) }, (_, ci) => (
                      <th key={ci} className="py-1.5 px-2 text-left whitespace-nowrap">C{ci + 1}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rawGrid.slice(0, 12).map((row, rIdx) => {
                    const isHeader = selHeaderRow === rIdx;
                    const isUnits = selUnitsRow === rIdx;
                    const isMeta = selMetaRows.includes(rIdx);
                    const rowCls = isHeader
                      ? 'bg-blue-50/70'
                      : isUnits
                      ? 'bg-emerald-50/60'
                      : isMeta
                      ? 'bg-amber-50/60 text-slate-500'
                      : '';
                    return (
                      <tr key={rIdx} className={rowCls}>
                        <td className="py-1.5 px-2 font-semibold text-slate-700 whitespace-nowrap">R{rIdx + 1}</td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelHeaderRow(rIdx);
                                setSelMetaRows((prev) => prev.filter((x) => x !== rIdx));
                                if (selUnitsRow === rIdx) setSelUnitsRow(null);
                              }}
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                isHeader ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-slate-600 border-slate-300'
                              }`}
                            >
                              Header
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isHeader) return;
                                setSelUnitsRow(isUnits ? null : rIdx);
                                setSelMetaRows((prev) => prev.filter((x) => x !== rIdx));
                              }}
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                isUnits ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-600 border-slate-300'
                              }`}
                            >
                              Units
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isHeader) return;
                                if (isUnits) setSelUnitsRow(null);
                                setSelMetaRows((prev) =>
                                  prev.includes(rIdx) ? prev.filter((x) => x !== rIdx) : [...prev, rIdx]
                                );
                              }}
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                isMeta ? 'bg-amber-700 text-white border-amber-700' : 'bg-white text-slate-600 border-slate-300'
                              }`}
                            >
                              Meta
                            </button>
                          </div>
                        </td>
                        {Array.from({ length: Math.min(10, structureReport?.maxCols ?? activeTable.columns.length) }, (_, ci) => (
                          <td key={ci} className="py-1.5 px-2 max-w-[140px] truncate text-slate-800">
                            {row[ci] ?? ''}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Structural Transforms */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Wide Replicates -> Long */}
            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">Unpivot Wide Replicates → Long Sheet</h3>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Stacks columns that share a <strong>Replicate Group</strong> name (assigned in Column Mapping) into tidy <code className="font-mono">Group / Replicate / Outcome</code> rows.
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-500">Outcome Name</span>
                  <input
                    type="text"
                    value={unpivotOutcome}
                    onChange={(e) => setUnpivotOutcome(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-500">Unit</span>
                  <input
                    type="text"
                    list="veristat-scientific-units"
                    value={unpivotUnit}
                    onChange={(e) => setUnpivotUnit(e.target.value)}
                    placeholder="e.g. mg/L"
                    className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleUnpivotWide}
                className="w-full border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-medium py-1.5 rounded-md"
              >
                Create Long-Format Worksheet ({Object.values(draft.columns).filter((c) => c.replicateGroupName).length} cols tagged)
              </button>
            </div>

            {/* Transpose */}
            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900">Transpose Rows ↔ Columns</h3>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Use when experimental groups or variables are arranged horizontally across rows. Creates a new non-destructive worksheet copy.
                </p>
              </div>
              <button
                type="button"
                onClick={handleTranspose}
                className="w-full border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-medium py-1.5 rounded-md"
              >
                Create Transposed Worksheet
              </button>
            </div>

            {/* Multi-sheet merge */}
            <div className="bg-white border border-slate-200 rounded-md p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900">Merge Separate Sheets as Groups</h3>
              {study.tables.length < 2 ? (
                <p className="text-[11px] text-slate-500">
                  Import a multi-sheet Excel workbook (≥ 2 worksheets) to combine separate group sheets into one comparative table.
                </p>
              ) : (
                <>
                  <input
                    type="text"
                    value={mergeName}
                    onChange={(e) => setMergeName(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                    placeholder="Merged worksheet name"
                  />
                  <div className="max-h-28 overflow-y-auto space-y-1.5 border border-slate-200 rounded p-2">
                    {study.tables.map((t) => {
                      const checked = mergeSheetIds.includes(t.id);
                      return (
                        <div key={t.id} className="flex items-center gap-2 text-[11px]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setMergeSheetIds((prev) =>
                                e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)
                              )
                            }
                            className="accent-blue-700"
                          />
                          <input
                            type="text"
                            value={mergeGroupLabels[t.id] ?? t.sheetName ?? t.name}
                            onChange={(e) =>
                              setMergeGroupLabels((prev) => ({ ...prev, [t.id]: e.target.value }))
                            }
                            className="flex-1 border border-slate-200 rounded px-1.5 py-0.5 text-[11px]"
                            aria-label={`Group label for ${t.name}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={handleMergeSheets}
                    disabled={mergeSheetIds.length < 2}
                    className="w-full border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 text-slate-900 text-xs font-medium py-1.5 rounded-md"
                  >
                    Merge {mergeSheetIds.length} Selected Sheets
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: INTERACTIVE COLUMN MAPPING TABLE                           */}
      {/* ===================================================================== */}
      {subTab === 'columns' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={colSearch}
                onChange={(e) => setColSearch(e.target.value)}
                placeholder={tx('Filter columns or units...', 'جستجوی ستون یا واحد...')}
                className="border border-slate-300 rounded-md px-3 py-1.5 text-xs bg-white w-56 focus:outline-none focus:border-blue-600"
              />
              <div className="inline-flex items-center border border-slate-200 bg-slate-100 p-0.5 rounded-md text-xs">
                {(
                  [
                    ['all', `All (${activeTable.columns.length})`],
                    ['review', `Needs Review (${validation.counts.uncertainColumns})`],
                    ['missing_unit', `Missing Units (${validation.counts.missingUnits})`],
                  ] as const
                ).map(([fid, lbl]) => (
                  <button
                    key={fid}
                    type="button"
                    onClick={() => setColFilter(fid)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                      colFilter === fid ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              {tx('Units are never silently guessed — enter exact units or choose from presets.', 'واحدها هرگز به‌صورت پنهانی حدس زده نمی‌شوند؛ واحد دقیق را وارد کنید.')}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto" data-ltr="true">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[10.5px] uppercase text-slate-500">
                    <th className="py-2.5 px-3 text-left">Source Column</th>
                    <th className="py-2.5 px-2.5 text-left">Status</th>
                    <th className="py-2.5 px-2.5 text-left">Scientific Variable Name</th>
                    <th className="py-2.5 px-2.5 text-left">Data Type</th>
                    <th className="py-2.5 px-2.5 text-left">Variable Role</th>
                    <th className="py-2.5 px-2.5 text-left">Unit</th>
                    <th className="py-2.5 px-2.5 text-left">Value Kind</th>
                    <th className="py-2.5 px-2.5 text-left">Direction</th>
                    <th className="py-2.5 px-2.5 text-left">Rep. Group</th>
                    <th className="py-2.5 px-2.5 text-center">Confirm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleColumns.map((colKey) => {
                    const cfg = draft.columns[colKey];
                    const prof = activeTable.profiles.find((p) => p.name === colKey);
                    const overallSrc: MappingFieldSource =
                      cfg.roleSource === 'user_confirmed' && cfg.dataTypeSource === 'user_confirmed'
                        ? 'user_confirmed'
                        : cfg.roleSource === 'uncertain' || cfg.dataTypeSource === 'uncertain'
                        ? 'uncertain'
                        : 'auto';
                    const tag = sourceTag(overallSrc);
                    const isUnitMissing =
                      cfg.dataType === 'numerical' &&
                      !['identifier', 'replicate', 'grouping', 'control', 'metadata', 'excluded'].includes(cfg.role) &&
                      !cfg.unit.trim();

                    return (
                      <tr key={colKey} className={cfg.role === 'excluded' ? 'bg-slate-50/70 opacity-60' : 'hover:bg-slate-50/60'}>
                        <td className="py-2 px-3 align-top min-w-[140px]">
                          <div className="font-mono font-semibold text-slate-900 break-all">{colKey}</div>
                          <div className="text-[10px] font-mono text-slate-400 truncate max-w-[170px]" title={prof?.sampleValues.join(', ')}>
                            {prof?.sampleValues.slice(0, 3).join(', ') || 'empty'}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap">
                          <span className={`inline-block font-mono text-[9.5px] px-1.5 py-0.5 rounded border ${tag.cls}`}>
                            {tag.label}
                          </span>
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[160px]">
                          <input
                            type="text"
                            value={cfg.displayName}
                            onChange={(e) =>
                              updateColumn(colKey, { displayName: e.target.value })
                            }
                            aria-label={`Display name for ${colKey}`}
                            className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white focus:outline-none focus:border-blue-600"
                          />
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[115px]">
                          <select
                            value={cfg.dataType}
                            onChange={(e) =>
                              updateColumn(colKey, {
                                dataType: e.target.value as MappedDataType,
                                dataTypeSource: 'user_confirmed',
                              })
                            }
                            aria-label={`Data type for ${colKey}`}
                            className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white"
                          >
                            <option value="numerical">Numerical</option>
                            <option value="categorical">Categorical</option>
                            <option value="text">Text</option>
                            <option value="date">Date</option>
                            <option value="identifier">Identifier</option>
                          </select>
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[155px]">
                          <select
                            value={cfg.role}
                            onChange={(e) =>
                              updateColumn(colKey, {
                                role: e.target.value as MappedVariableRole,
                                roleSource: 'user_confirmed',
                                confidence: 'high',
                              })
                            }
                            aria-label={`Role for ${colKey}`}
                            className={`w-full border rounded px-1.5 py-1 text-xs bg-white ${
                              cfg.roleSource === 'uncertain' ? 'border-amber-400' : 'border-slate-300'
                            }`}
                          >
                            {ROLE_OPTIONS.map((ro) => (
                              <option key={ro.id} value={ro.id}>{ro.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[100px]">
                          <input
                            type="text"
                            list="veristat-scientific-units"
                            value={cfg.unit}
                            onChange={(e) =>
                              updateColumn(colKey, {
                                unit: e.target.value,
                                unitSource: e.target.value.trim() ? 'user_confirmed' : 'uncertain',
                              })
                            }
                            placeholder={isUnitMissing ? 'Specify…' : '—'}
                            aria-label={`Unit for ${colKey}`}
                            className={`w-full border rounded px-2 py-1 text-xs font-mono bg-white ${
                              isUnitMissing ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                            }`}
                          />
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[130px]">
                          <select
                            value={cfg.valueKind}
                            onChange={(e) =>
                              updateColumn(colKey, {
                                valueKind: e.target.value as MappedValueKind,
                                valueKindSource: 'user_confirmed',
                              })
                            }
                            aria-label={`Value kind for ${colKey}`}
                            className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white"
                          >
                            {VALUE_KIND_OPTIONS.map((vk) => (
                              <option key={vk.id} value={vk.id}>{vk.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[125px]">
                          <select
                            value={cfg.direction}
                            onChange={(e) =>
                              updateColumn(colKey, {
                                direction: e.target.value as OptimisationDirection,
                              })
                            }
                            aria-label={`Performance direction for ${colKey}`}
                            className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white"
                          >
                            {DIRECTION_OPTIONS.map((doOpt) => (
                              <option key={doOpt.id} value={doOpt.id}>{doOpt.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[105px]">
                          <input
                            type="text"
                            value={cfg.replicateGroupName ?? ''}
                            onChange={(e) =>
                              updateColumn(colKey, {
                                replicateGroupName: e.target.value || undefined,
                              })
                            }
                            placeholder="Wide rep…"
                            aria-label={`Replicate group for ${colKey}`}
                            className="w-full border border-slate-200 rounded px-1.5 py-1 text-[11px] bg-white"
                          />
                        </td>
                        <td className="py-2 px-2.5 align-top text-center">
                          <button
                            type="button"
                            onClick={() =>
                              updateColumn(colKey, {
                                roleSource: overallSrc === 'user_confirmed' ? 'auto' : 'user_confirmed',
                                dataTypeSource: overallSrc === 'user_confirmed' ? 'auto' : 'user_confirmed',
                                valueKindSource: overallSrc === 'user_confirmed' ? 'auto' : 'user_confirmed',
                                unitSource: cfg.unit.trim() ? 'user_confirmed' : cfg.unitSource,
                                confidence: 'high',
                              })
                            }
                            aria-label={`Confirm column ${colKey}`}
                            className={`p-1 rounded border transition-colors ${
                              overallSrc === 'user_confirmed'
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-white text-slate-500 border-slate-300 hover:border-blue-600'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: ROWS & EXPERIMENTAL GROUP IDENTITY                         */}
      {/* ===================================================================== */}
      {subTab === 'rows_groups' && (
        <div className="space-y-6">
          {/* Group colour & control identity */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {tx('Experimental Group Identities & Persistent Colours', 'هویت گروه‌های آزمایشی و رنگ‌های ثابت')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Assign display labels, mark the control/reference group, and lock colourblind-safe colours shared consistently across all charts in this project.',
                    'برچسب نمایشی، گروه کنترل/مرجع و رنگ ثابت هر گروه را تعیین کنید تا در تمام نمودارهای پروژه یکسان حفظ شود.'
                  )}
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <span className="font-mono text-[10.5px] uppercase text-slate-500">Group Source:</span>
                <select
                  value={activeGroupingCol}
                  onChange={(e) => handleSwitchGroupingSource(e.target.value)}
                  className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-mono"
                >
                  <option value="">— None —</option>
                  <option value={ROW_ANNOTATION_GROUP_KEY}>Row Annotations (custom)</option>
                  {activeTable.columns.map((c) => (
                    <option key={c} value={c}>{draft.columns[c]?.displayName ?? c} ({c})</option>
                  ))}
                </select>
              </label>
            </div>

            {draft.groups.length === 0 ? (
              <p className="text-xs text-slate-500 border border-dashed border-slate-200 rounded p-4">
                No groups detected yet. Choose a grouping column above, or select rows below and bulk-assign experimental group labels.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded" data-ltr="true">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[10.5px] uppercase text-slate-500">
                      <th className="py-2 px-3 text-left">Order</th>
                      <th className="py-2 px-3 text-left">Raw Group Value</th>
                      <th className="py-2 px-3 text-left">Figure Display Label</th>
                      <th className="py-2 px-3 text-left">Persistent Colour</th>
                      <th className="py-2 px-3 text-center">Control / Ref</th>
                      <th className="py-2 px-3 text-right">Active Rows</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draft.groups.map((g, gi) => {
                      const rowCount = activeTable.rows.filter((r) => {
                        if (draft.rowAnnotations[r.__rowIndex]?.excluded) return false;
                        if (activeGroupingCol === ROW_ANNOTATION_GROUP_KEY) {
                          return draft.rowAnnotations[r.__rowIndex]?.group?.trim() === g.name;
                        }
                        return String(r[activeGroupingCol] ?? '').trim() === g.name;
                      }).length;
                      return (
                        <tr key={g.name}>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => moveGroup(gi, -1)}
                                disabled={gi === 0}
                                aria-label={`Move ${g.name} up`}
                                className="p-1 border border-slate-200 rounded disabled:opacity-30 hover:bg-slate-50"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveGroup(gi, 1)}
                                disabled={gi === draft.groups.length - 1}
                                aria-label={`Move ${g.name} down`}
                                className="p-1 border border-slate-200 rounded disabled:opacity-30 hover:bg-slate-50"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2 px-3 font-mono font-medium text-slate-800">{g.name}</td>
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={g.displayLabel}
                              onChange={(e) => updateGroup(g.name, { displayLabel: e.target.value })}
                              className="border border-slate-300 rounded px-2 py-1 text-xs w-48"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={g.color}
                                onChange={(e) => updateGroup(g.name, { color: e.target.value })}
                                aria-label={`Colour for ${g.name}`}
                                className="w-6 h-6 p-0 border border-slate-300 rounded cursor-pointer"
                              />
                              <div className="flex items-center gap-1">
                                {SWATCH_COLORS.slice(0, 6).map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() => updateGroup(g.name, { color: hex })}
                                    title={hex}
                                    className={`w-4 h-4 rounded-xs border ${
                                      g.color.toLowerCase() === hex.toLowerCase() ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-300'
                                    }`}
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                            </div>
                          </td>
                          <td className="py-2 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={g.isControl}
                              onChange={(e) => updateGroup(g.name, { isControl: e.target.checked })}
                              aria-label={`Mark ${g.name} as control`}
                              className="accent-blue-700"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">{rowCount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Row & Row-Group Annotation Editor */}
          <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {tx('Row & Row-Group Experimental Annotations', 'حاشیه‌نویسی ردیف‌ها و گروه‌های ردیفی')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Tag individual rows or bulk-assign ranges with condition, group, control status, replicate ID, time point, concentration, or metadata notes.',
                    'برای تک‌ردیف‌ها یا بازه‌ای از ردیف‌ها شرایط آزمایش، گروه، کنترل، شناسه تکرار، زمان، غلظت و یادداشت تعریف کنید.'
                  )}
                </p>
              </div>
              <div className="text-xs font-mono text-slate-500 tabular-nums">
                {selectedRowIds.length} selected · Page {safeRowPage + 1}/{rowPageCount}
              </div>
            </div>

            {/* Bulk assignment bar */}
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 items-end text-xs">
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Rows (e.g. 1-5)</span>
                <input
                  type="text"
                  value={rowRangeText}
                  onChange={(e) => setRowRangeText(e.target.value)}
                  placeholder={selectedRowIds.length > 0 ? `${selectedRowIds.length} checked` : '1-5, 8'}
                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Group</span>
                <input type="text" value={bulkGroup} onChange={(e) => setBulkGroup(e.target.value)} placeholder="e.g. Control" className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Condition</span>
                <input type="text" value={bulkCondition} onChange={(e) => setBulkCondition(e.target.value)} placeholder="e.g. pH 7" className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Control?</span>
                <select value={bulkControl} onChange={(e) => setBulkControl(e.target.value as 'unchanged' | 'yes' | 'no')} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white">
                  <option value="unchanged">—</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Replicate</span>
                <input type="text" value={bulkReplicate} onChange={(e) => setBulkReplicate(e.target.value)} placeholder="R1" className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Time Point</span>
                <input type="text" value={bulkTime} onChange={(e) => setBulkTime(e.target.value)} placeholder="20 min" className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Conc.</span>
                <input type="text" value={bulkConc} onChange={(e) => setBulkConc(e.target.value)} placeholder="10 mg/L" className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white" />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-500">Include</span>
                <select value={bulkExclude} onChange={(e) => setBulkExclude(e.target.value as 'unchanged' | 'exclude' | 'include')} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white">
                  <option value="unchanged">—</option>
                  <option value="include">Include</option>
                  <option value="exclude">Exclude</option>
                </select>
              </label>
              <button
                type="button"
                onClick={handleBulkAssignRows}
                className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
              >
                Bulk Assign
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded" data-ltr="true">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[10px] uppercase text-slate-500">
                    <th className="py-2 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={pageRows.length > 0 && pageRows.every((r) => selectedRowIds.includes(r.__rowIndex))}
                        onChange={(e) => {
                          const ids = pageRows.map((r) => r.__rowIndex);
                          setSelectedRowIds((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, ...ids]))
                              : prev.filter((id) => !ids.includes(id))
                          );
                        }}
                        aria-label="Select all rows on page"
                        className="accent-blue-700"
                      />
                    </th>
                    <th className="py-2 px-2 text-left">Row</th>
                    <th className="py-2 px-2 text-left">Preview</th>
                    <th className="py-2 px-2 text-left">Sample ID</th>
                    <th className="py-2 px-2 text-left">Group</th>
                    <th className="py-2 px-2 text-left">Condition</th>
                    <th className="py-2 px-2 text-center">Ctrl</th>
                    <th className="py-2 px-2 text-left">Rep.</th>
                    <th className="py-2 px-2 text-left">Time / Conc.</th>
                    <th className="py-2 px-2 text-left">Metadata Note</th>
                    <th className="py-2 px-2 text-center">Excl.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((r) => {
                    const ann = draft.rowAnnotations[r.__rowIndex];
                    const checked = selectedRowIds.includes(r.__rowIndex);
                    const preview = activeTable.columns
                      .slice(0, 3)
                      .map((c) => `${r[c] ?? '—'}`)
                      .join(' · ');
                    return (
                      <tr key={r.__rowIndex} className={ann?.excluded ? 'bg-slate-100/80 text-slate-400' : ''}>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedRowIds((prev) =>
                                e.target.checked ? [...prev, r.__rowIndex] : prev.filter((x) => x !== r.__rowIndex)
                              )
                            }
                            aria-label={`Select row ${r.__rowIndex}`}
                            className="accent-blue-700"
                          />
                        </td>
                        <td className="py-1.5 px-2 font-mono font-semibold text-slate-700">R{r.__rowIndex}</td>
                        <td className="py-1.5 px-2 font-mono text-slate-500 max-w-[150px] truncate" title={preview}>
                          {preview}
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={ann?.sampleId ?? ''}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { sampleId: e.target.value })}
                            className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={ann?.group ?? ''}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { group: e.target.value })}
                            placeholder={activeGroupingCol && activeGroupingCol !== ROW_ANNOTATION_GROUP_KEY ? String(r[activeGroupingCol] ?? '') : ''}
                            className="w-24 border border-slate-200 rounded px-1.5 py-0.5 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={ann?.condition ?? ''}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { condition: e.target.value })}
                            className="w-24 border border-slate-200 rounded px-1.5 py-0.5 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={Boolean(ann?.isControl)}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { isControl: e.target.checked })}
                            className="accent-blue-700"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={ann?.replicateId ?? ''}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { replicateId: e.target.value })}
                            className="w-14 border border-slate-200 rounded px-1.5 py-0.5 text-[11px] font-mono"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={ann?.timePoint ?? ''}
                              onChange={(e) => updateRowAnnotation(r.__rowIndex, { timePoint: e.target.value })}
                              placeholder="t"
                              className="w-14 border border-slate-200 rounded px-1 py-0.5 text-[11px]"
                            />
                            <input
                              type="text"
                              value={ann?.concentration ?? ''}
                              onChange={(e) => updateRowAnnotation(r.__rowIndex, { concentration: e.target.value })}
                              placeholder="c"
                              className="w-14 border border-slate-200 rounded px-1 py-0.5 text-[11px]"
                            />
                          </div>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="text"
                            value={ann?.metadataNote ?? ''}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { metadataNote: e.target.value })}
                            className="w-28 border border-slate-200 rounded px-1.5 py-0.5 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={Boolean(ann?.excluded)}
                            onChange={(e) => updateRowAnnotation(r.__rowIndex, { excluded: e.target.checked })}
                            className="accent-red-700"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {rowPageCount > 1 && (
              <div className="flex items-center justify-end gap-2 text-xs">
                <button
                  type="button"
                  disabled={safeRowPage === 0}
                  onClick={() => setRowPage((p) => Math.max(0, p - 1))}
                  className="px-2.5 py-1 border border-slate-300 rounded disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums text-slate-600">
                  {safeRowPage + 1} / {rowPageCount}
                </span>
                <button
                  type="button"
                  disabled={safeRowPage >= rowPageCount - 1}
                  onClick={() => setRowPage((p) => Math.min(rowPageCount - 1, p + 1))}
                  className="px-2.5 py-1 border border-slate-300 rounded disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 4: SCIENTIFIC COMPARISON CONFIGURATION & GUARDED RESULTS      */}
      {/* ===================================================================== */}
      {subTab === 'comparisons' && activeComparison && (
        <div className="space-y-6">
          {/* Comparison switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {draft.comparisons.map((cmp) => (
                <button
                  key={cmp.id}
                  type="button"
                  onClick={() => commitDraft({ ...draft, activeComparisonId: cmp.id })}
                  className={`px-3 py-1.5 text-xs rounded-md border ${
                    cmp.id === activeComparison.id
                      ? 'bg-slate-900 text-white border-slate-900 font-medium'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {cmp.name}
                </button>
              ))}
              <button
                type="button"
                onClick={handleAddComparison}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-dashed border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" /> New Comparison
              </button>
            </div>
            {draft.comparisons.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteComparison(activeComparison.id)}
                className="inline-flex items-center gap-1 text-xs text-red-700 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
            )}
          </div>

          {/* Configuration Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Variables & Groups */}
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">1. Variables &amp; Group Structure</h2>
                <input
                  type="text"
                  value={activeComparison.name}
                  onChange={(e) => updateActiveComparison({ name: e.target.value })}
                  aria-label="Comparison name"
                  className="border border-slate-300 rounded px-2 py-1 text-xs w-48"
                />
              </div>

              <div className="space-y-1.5">
                <div className="font-mono text-[10.5px] uppercase text-slate-500">
                  Outcome Variables to Compare ({activeComparison.outcomeVariables.length} selected)
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {numColumns.map((colKey) => {
                    const cfg = draft.columns[colKey];
                    const checked = activeComparison.outcomeVariables.includes(colKey);
                    return (
                      <label key={colKey} className="flex items-center gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            updateActiveComparison({
                              outcomeVariables: e.target.checked
                                ? [...activeComparison.outcomeVariables, colKey]
                                : activeComparison.outcomeVariables.filter((x) => x !== colKey),
                            })
                          }
                          className="accent-blue-700"
                        />
                        <span className="truncate">
                          {cfg.displayName}
                          {cfg.unit ? <span className="text-slate-400 font-mono"> ({cfg.unit})</span> : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Grouping Source</span>
                  <select
                    value={activeComparison.groupingColumn}
                    onChange={(e) => handleSwitchGroupingSource(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-xs"
                  >
                    <option value="">— Select —</option>
                    <option value={ROW_ANNOTATION_GROUP_KEY}>Row Annotations (custom)</option>
                    {activeTable.columns.map((c) => (
                      <option key={c} value={c}>{draft.columns[c]?.displayName ?? c}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Comparison Mode</span>
                  <select
                    value={activeComparison.comparisonMode}
                    onChange={(e) =>
                      updateActiveComparison({
                        comparisonMode: e.target.value as ComparisonConfig['comparisonMode'],
                      })
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white text-xs"
                  >
                    <option value="two_group">Two-group comparison</option>
                    <option value="vs_control">Each group vs Control</option>
                    <option value="all_pairs">All pairwise comparisons</option>
                  </select>
                </label>
              </div>

              {draft.groups.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10.5px] font-mono uppercase text-slate-500">
                    <span>Groups Included ({activeComparison.selectedGroups.length})</span>
                    <label className="flex items-center gap-1.5 normal-case font-sans text-xs text-slate-700">
                      <span>Control:</span>
                      <select
                        value={activeComparison.controlGroup ?? ''}
                        onChange={(e) => updateActiveComparison({ controlGroup: e.target.value || undefined })}
                        className="border border-slate-300 rounded px-2 py-0.5 text-xs bg-white"
                      >
                        <option value="">None</option>
                        {draft.groups.map((g) => (
                          <option key={g.name} value={g.name}>{g.displayLabel}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {draft.groups.map((g) => {
                      const checked = activeComparison.selectedGroups.includes(g.name);
                      return (
                        <label
                          key={g.name}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs cursor-pointer ${
                            checked ? 'border-slate-400 bg-slate-50 text-slate-900' : 'border-slate-200 text-slate-400'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              updateActiveComparison({
                                selectedGroups: e.target.checked
                                  ? [...activeComparison.selectedGroups, g.name]
                                  : activeComparison.selectedGroups.filter((x) => x !== g.name),
                              })
                            }
                            className="accent-blue-700"
                          />
                          <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: g.color }} />
                          <span>{g.displayLabel}</span>
                          {activeComparison.controlGroup === g.name && (
                            <span className="font-mono text-[9.5px] text-blue-700 font-semibold">[CTRL]</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Design Assertions & Statistical Test Options */}
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">2. Design Assumptions &amp; Statistical Settings</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Pairing (Required)</span>
                  <select
                    value={activeComparison.pairing}
                    onChange={(e) =>
                      updateActiveComparison({
                        pairing: e.target.value as ComparisonConfig['pairing'],
                        confirmed: true,
                      })
                    }
                    className={`w-full border rounded px-2 py-1.5 bg-white ${
                      activeComparison.pairing === 'unknown' ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                    }`}
                  >
                    <option value="unknown">— Select Pairing —</option>
                    <option value="unpaired">Unpaired (different samples)</option>
                    <option value="paired">Paired (matched samples / subjects)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Independence (Required)</span>
                  <select
                    value={activeComparison.independence}
                    onChange={(e) =>
                      updateActiveComparison({
                        independence: e.target.value as ComparisonConfig['independence'],
                        confirmed: true,
                      })
                    }
                    className={`w-full border rounded px-2 py-1.5 bg-white ${
                      activeComparison.independence === 'unknown' ? 'border-amber-400 bg-amber-50/40' : 'border-slate-300'
                    }`}
                  >
                    <option value="unknown">— Select Independence —</option>
                    <option value="independent">Independent observations</option>
                    <option value="repeated">Repeated measurements</option>
                  </select>
                </label>

                {activeComparison.pairing === 'paired' && (
                  <label className="space-y-1 sm:col-span-2">
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      Pair / Subject Identifier Column (Required for Paired)
                    </span>
                    <select
                      value={activeComparison.pairIdColumn ?? ''}
                      onChange={(e) => updateActiveComparison({ pairIdColumn: e.target.value || undefined })}
                      className={`w-full border rounded px-2 py-1.5 bg-white font-mono ${
                        !activeComparison.pairIdColumn ? 'border-red-400 bg-red-50/30' : 'border-slate-300'
                      }`}
                    >
                      <option value="">— Choose Subject / Sample ID column —</option>
                      {activeTable.columns.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Statistical Test</span>
                  <select
                    value={activeComparison.testChoice}
                    onChange={(e) =>
                      updateActiveComparison({ testChoice: e.target.value as StatisticalTestChoice })
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                  >
                    {TEST_OPTIONS.map((to) => (
                      <option key={to.id} value={to.id}>{to.label}</option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Multiple-Comparison Correction</span>
                  <select
                    value={activeComparison.multiplicity}
                    onChange={(e) =>
                      updateActiveComparison({ multiplicity: e.target.value as MultiplicityCorrection })
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                  >
                    <option value="holm">Holm–Bonferroni (recommended)</option>
                    <option value="bh">Benjamini–Hochberg (FDR)</option>
                    <option value="bonferroni">Bonferroni (conservative)</option>
                    <option value="none">Unadjusted (none)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">
                    Significance Level (<span className="normal-case">α</span>)
                  </span>
                  <select
                    value={activeComparison.alpha}
                    onChange={(e) => {
                      const a = Number(e.target.value);
                      updateActiveComparison({ alpha: a, confidenceLevel: Math.round((1 - a) * 100) / 100 });
                    }}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono"
                  >
                    <option value={0.05}>α = 0.05 (95% CI)</option>
                    <option value={0.01}>α = 0.01 (99% CI)</option>
                    <option value={0.10}>α = 0.10 (90% CI)</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Expected Replicates (n/group)</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={activeComparison.expectedReplicates ?? ''}
                    placeholder="Optional"
                    onChange={(e) => {
                      const v = e.target.value.trim();
                      updateActiveComparison({ expectedReplicates: v ? Math.max(1, parseInt(v, 10)) : null });
                    }}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Missing Values</span>
                  <select
                    value={activeComparison.missingStrategy}
                    onChange={(e) =>
                      updateActiveComparison({ missingStrategy: e.target.value as MissingValueStrategy })
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                  >
                    <option value="keep_blank_pairwise">Keep blank (pairwise deletion)</option>
                    <option value="complete_case_listwise">Complete-case (listwise)</option>
                    <option value="within_group_mean_sim">Within-group mean impute [SIM]</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-mono text-[10px] uppercase text-slate-500">Outlier Handling</span>
                  <select
                    value={activeComparison.outlierStrategy}
                    onChange={(e) =>
                      updateActiveComparison({ outlierStrategy: e.target.value as OutlierStrategy })
                    }
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                  >
                    <option value="flag_only">Flag only (keep all values)</option>
                    <option value="keep_all">Keep all without flagging</option>
                    <option value="exclude_tukey_1_5">Mask Tukey 1.5×IQR outliers</option>
                    <option value="exclude_tukey_3_0">Mask extreme 3.0×IQR outliers</option>
                  </select>
                </label>
              </div>
            </section>
          </div>

          {/* Assumption Gate & Results */}
          {comparisonReport && !comparisonReport.canRun && (
            <section className="bg-amber-50 border border-amber-300 rounded-md p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
                <ShieldAlert className="w-4 h-4 text-amber-700" />
                Additional Information Required Before Running Statistical Test
              </div>
              <p className="text-xs text-amber-900">
                VeriStat Lab does not apply hypothesis tests automatically until pairing, independence, and data structure are explicitly confirmed:
              </p>
              <ul className="list-disc ps-5 text-xs text-amber-950 space-y-1">
                {comparisonReport.blockedReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </section>
          )}

          {comparisonReport && comparisonReport.canRun && (
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-blue-700" />
                    Verified Comparison Results ({comparisonReport.pairwise.length} pair(s))
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {comparisonReport.assumptionSummary.join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={comparisonReport.pairwise.length === 0}
                  onClick={() => {
                    const outTbl = comparisonReportToScientificTable(
                      comparisonReport,
                      activeComparison,
                      activeTable.name
                    );
                    onSaveGeneratedTables([outTbl]);
                    onNotify(tx('Saved comparison table to Tables & Scientific Report.', 'جدول مقایسه در بخش جداول و گزارش علمی ذخیره شد.'));
                  }}
                  className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white text-xs font-medium px-3 py-1.5 rounded-md"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Table to Project
                </button>
              </div>

              {comparisonReport.warnings.length > 0 && (
                <div className="bg-amber-50/80 border border-amber-200 rounded p-3 text-xs text-amber-900 space-y-1">
                  {comparisonReport.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              {comparisonReport.excludedOutlierRows.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded p-2.5 text-[11px] font-mono text-slate-700">
                  Masked outliers ({activeComparison.outlierStrategy}, raw sheet untouched):{' '}
                  {comparisonReport.excludedOutlierRows.map((e) => `${e.column} [R${e.rowIndices.join(', R')}]`).join(' · ')}
                </div>
              )}

              {comparisonReport.omnibus.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[10.5px] uppercase text-slate-500">Omnibus Multi-Group Tests</div>
                  <div className="overflow-x-auto border border-slate-200 rounded" data-ltr="true">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                          <th className="py-2 px-3 text-left">Outcome (Unit)</th>
                          <th className="py-2 px-3 text-left">Test</th>
                          <th className="py-2 px-3 text-left">Statistic</th>
                          <th className="py-2 px-3 text-right">p-value</th>
                          <th className="py-2 px-3 text-left">Effect</th>
                          <th className="py-2 px-3 text-right">Min Shapiro p</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {comparisonReport.omnibus.map((o) => (
                          <tr key={o.outcomeKey}>
                            <td className="py-1.5 px-3 font-sans font-medium text-slate-900">
                              {o.outcomeLabel}{o.unit ? ` (${o.unit})` : ''}
                            </td>
                            <td className="py-1.5 px-3 font-sans">{o.testUsed}</td>
                            <td className="py-1.5 px-3">{o.statisticLabel}</td>
                            <td className={`py-1.5 px-3 text-right ${o.p < comparisonReport.effectiveAlpha ? 'text-blue-700 font-semibold' : ''}`}>
                              {formatP(o.p)}
                            </td>
                            <td className="py-1.5 px-3">{o.effectLabel}</td>
                            <td className="py-1.5 px-3 text-right text-slate-500">
                              {o.shapiroMinP !== undefined ? formatP(o.shapiroMinP) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {comparisonReport.pairwise.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded" data-ltr="true">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                        <th className="py-2 px-3 text-left">Variable (Unit)</th>
                        <th className="py-2 px-3 text-left">Comparison</th>
                        <th className="py-2 px-3 text-left">Group 1</th>
                        <th className="py-2 px-3 text-left">Group 2</th>
                        <th className="py-2 px-3 text-right">Est ({Math.round(comparisonReport.confidenceLevel * 100)}% CI)</th>
                        <th className="py-2 px-3 text-right">Effect</th>
                        <th className="py-2 px-3 text-left">Test &amp; Stat</th>
                        <th className="py-2 px-3 text-right">Raw p</th>
                        <th className="py-2 px-3 text-right">Adj. p</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {comparisonReport.pairwise.map((r, idx) => (
                        <tr key={`${r.outcomeKey}_${idx}`}>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {r.outcomeLabel}{r.unit ? <span className="font-mono text-slate-500"> ({r.unit})</span> : ''}
                            {r.assumptionNotes.length > 0 && (
                              <div className="text-[10px] text-amber-700 font-normal mt-0.5">
                                {r.assumptionNotes.join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-700">{r.group1} vs {r.group2}</td>
                          <td className="py-2 px-3 font-mono text-[11px]">{r.summary1} (n={r.n1})</td>
                          <td className="py-2 px-3 font-mono text-[11px]">{r.summary2} (n={r.n2})</td>
                          <td className="py-2 px-3 font-mono text-[11px] text-right">
                            {Number.isFinite(r.ciLow) && Number.isFinite(r.ciHigh)
                              ? `${r.estimate.toFixed(3)} [${r.ciLow.toFixed(3)}, ${r.ciHigh.toFixed(3)}]`
                              : `${r.estimate.toFixed(3)} [—]`}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-right">
                            {r.effectSizeLabel}=
                            {Number.isFinite(r.effectSize)
                              ? r.effectSize.toFixed(2)
                              : r.effectSize === Infinity
                              ? '∞'
                              : r.effectSize === -Infinity
                              ? '-∞'
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-[11px]">
                            <div>{r.testUsed}</div>
                            <div className="font-mono text-slate-500">{r.statisticLabel}</div>
                          </td>
                          <td className="py-2 px-3 font-mono text-right">{formatP(r.rawP)}</td>
                          <td className={`py-2 px-3 font-mono text-right ${r.significant ? 'text-blue-700 font-semibold' : 'text-slate-700'}`}>
                            {formatP(r.adjustedP)}{r.significant ? ' *' : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 5: INTELLIGENT CHART CONFIGURATION & LIVE PREVIEW             */}
      {/* ===================================================================== */}
      {subTab === 'chart' && (
        <div className="space-y-4">
          {/* Smart chart recommendations strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {chartRecs.map((rec) => {
              const selected = draft.chartConfig.chartType === rec.chartType;
              return (
                <button
                  key={rec.chartType}
                  type="button"
                  onClick={() => updateChartConfig({ chartType: rec.chartType as MappedChartKind, confirmed: true })}
                  className={`text-start p-3 rounded-md border transition-colors ${
                    selected
                      ? 'border-blue-700 bg-blue-50/50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900">{rec.label}</span>
                    {rec.recommended && (
                      <span className="font-mono text-[9px] uppercase px-1 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                        Rec
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-500 mt-1 line-clamp-2">{rec.rationale}</p>
                  {rec.warning && (
                    <p className="text-[10px] text-amber-700 mt-1">{rec.warning}</p>
                  )}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Live SVG preview */}
            <div className="xl:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-slate-600">
                  Live Mapped Figure Preview
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSaveChartToStudio}
                    className="inline-flex items-center gap-1 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-2.5 py-1 rounded"
                  >
                    <Save className="w-3 h-3" /> Save to Figures Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (chartSvgRef.current) exportSvgFile(chartSvgRef.current, `${draft.chartConfig.title || 'mapped_chart'}.svg`);
                    }}
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2 py-1 rounded"
                  >
                    <Download className="w-3 h-3" /> SVG
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (chartSvgRef.current) {
                        void exportPngFile(chartSvgRef.current, `${draft.chartConfig.title || 'mapped_chart'}_300dpi.png`, 300);
                      }
                    }}
                    className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2 py-1 rounded"
                  >
                    PNG 300
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (chartSvgRef.current) {
                        const base = (draft.chartConfig.title || 'mapped_chart').replace(/[^a-zA-Z0-9_-]+/g, '_');
                        void exportChartPdfFile(
                          chartSvgRef.current,
                          base,
                          draft.chartConfig.title || 'Mapped Scientific Chart',
                          draft.chartConfig.subtitle
                        );
                      }
                    }}
                    className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2 py-1 rounded"
                  >
                    PDF
                  </button>
                </div>
              </div>
              <div className="p-3" data-ltr="true">
                <MappedChartSvg
                  renderer={draft.chartConfig.chartType}
                  study={study}
                  table={activeTable}
                  rows={activeTable.rows.filter((r) => !sens.excludeRowIndices.includes(r.__rowIndex))}
                  mappingOverride={draft}
                  style={liveChartStyle}
                  svgRef={chartSvgRef}
                />
              </div>
            </div>

            {/* Chart controls */}
            <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-md p-4 space-y-3 text-xs">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-2">
                Axes, Units &amp; Overlays
              </div>
              <label className="block space-y-1">
                <span className="text-[10.5px] text-slate-600">Figure Title</span>
                <input
                  type="text"
                  value={draft.chartConfig.title}
                  onChange={(e) => updateChartConfig({ title: e.target.value })}
                  className="w-full border border-slate-300 rounded px-2 py-1.5"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10.5px] text-slate-600">Subtitle</span>
                <input
                  type="text"
                  value={draft.chartConfig.subtitle ?? ''}
                  onChange={(e) => updateChartConfig({ subtitle: e.target.value })}
                  className="w-full border border-slate-300 rounded px-2 py-1.5"
                />
              </label>

              <div className="grid grid-cols-12 gap-2">
                <label className="col-span-7 space-y-1">
                  <span className="text-[10.5px] text-slate-600">X-Axis Variable</span>
                  <select
                    value={draft.chartConfig.xCol}
                    onChange={(e) => updateChartConfig({ xCol: e.target.value })}
                    className="w-full border border-slate-300 rounded px-1.5 py-1.5 bg-white"
                  >
                    {activeTable.columns.map((c) => (
                      <option key={c} value={c}>{draft.columns[c]?.displayName ?? c}</option>
                    ))}
                  </select>
                </label>
                <label className="col-span-5 space-y-1">
                  <span className="text-[10.5px] text-slate-600">X Unit</span>
                  <input
                    type="text"
                    list="veristat-scientific-units"
                    value={draft.chartConfig.xUnit}
                    onChange={(e) => updateChartConfig({ xUnit: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <label className="col-span-7 space-y-1">
                  <span className="text-[10.5px] text-slate-600">Y-Axis Variable</span>
                  <select
                    value={draft.chartConfig.yCol}
                    onChange={(e) => updateChartConfig({ yCol: e.target.value })}
                    className="w-full border border-slate-300 rounded px-1.5 py-1.5 bg-white"
                  >
                    {numColumns.map((c) => (
                      <option key={c} value={c}>{draft.columns[c]?.displayName ?? c}</option>
                    ))}
                  </select>
                </label>
                <label className="col-span-5 space-y-1">
                  <span className="text-[10.5px] text-slate-600">Y Unit</span>
                  <input
                    type="text"
                    list="veristat-scientific-units"
                    value={draft.chartConfig.yUnit}
                    onChange={(e) => updateChartConfig({ yUnit: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[10.5px] text-slate-600">Grouping / Colour Variable</span>
                <select
                  value={draft.chartConfig.groupCol}
                  onChange={(e) => {
                    const gCol = e.target.value;
                    const discovered = gCol
                      ? discoverGroupsForColumn(activeTable, gCol, draft.rowAnnotations, draft.groups, study.groupPalette)
                      : [];
                    commitDraft({
                      ...draft,
                      groups: discovered.length > 0 ? discovered : draft.groups,
                      chartConfig: { ...draft.chartConfig, groupCol: gCol },
                    });
                  }}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  <option value="">None (single series)</option>
                  <option value={ROW_ANNOTATION_GROUP_KEY}>Row Annotations (custom)</option>
                  {activeTable.columns.map((c) => (
                    <option key={c} value={c}>{draft.columns[c]?.displayName ?? c}</option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-600">X Scale</span>
                  <select
                    value={draft.chartConfig.xScale}
                    onChange={(e) => updateChartConfig({ xScale: e.target.value as 'linear' | 'log10' })}
                    className="w-full border border-slate-300 rounded px-1.5 py-1 bg-white font-mono"
                  >
                    <option value="linear">Linear</option>
                    <option value="log10">Log₁₀</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-600">Y Scale</span>
                  <select
                    value={draft.chartConfig.yScale}
                    onChange={(e) => updateChartConfig({ yScale: e.target.value as 'linear' | 'log10' })}
                    className="w-full border border-slate-300 rounded px-1.5 py-1 bg-white font-mono"
                  >
                    <option value="linear">Linear</option>
                    <option value="log10">Log₁₀</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-slate-600">Error Bars</span>
                  <select
                    value={draft.chartConfig.errorBarType}
                    onChange={(e) =>
                      updateChartConfig({ errorBarType: e.target.value as IntelligentChartConfig['errorBarType'] })
                    }
                    className="w-full border border-slate-300 rounded px-1.5 py-1 bg-white font-mono"
                  >
                    <option value="sd">± SD</option>
                    <option value="sem">± SEM</option>
                    <option value="ci95">95% CI</option>
                    <option value="none">None</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                {(
                  [
                    ['showPoints', 'Individual points'],
                    ['showMean', 'Show mean'],
                    ['showMedian', 'Show median'],
                    ['showFittedCurve', 'Fitted OLS curve'],
                  ] as const
                ).map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={draft.chartConfig[k]}
                      onChange={(e) => updateChartConfig({ [k]: e.target.checked })}
                      className="accent-blue-700"
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>

              {draft.groups.length > 0 && draft.chartConfig.groupCol && (
                <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                  <div className="font-mono text-[10px] uppercase text-slate-500">
                    Series Labels &amp; Consistent Group Colours
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {draft.groups.map((g) => (
                      <div key={g.name} className="flex items-center gap-2">
                        <input
                          type="color"
                          value={g.color}
                          onChange={(e) => updateGroup(g.name, { color: e.target.value })}
                          className="w-5 h-5 p-0 border border-slate-300 rounded cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          value={draft.chartConfig.seriesLabels[g.name] ?? g.displayLabel}
                          onChange={(e) => updateGroup(g.name, { displayLabel: e.target.value })}
                          className="flex-1 border border-slate-200 rounded px-2 py-0.5 text-[11px]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 6: VALIDATION REPORT & REUSABLE TEMPLATES                     */}
      {/* ===================================================================== */}
      {subTab === 'validation' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Validation Report */}
          <section className="xl:col-span-7 bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Pre-Analysis Validation &amp; Interpretation Report
                </h2>
                <p className="text-xs text-slate-500">
                  Distinguishes automatically detected fields from user-confirmed definitions before analysis.
                </p>
              </div>
              <button
                type="button"
                onClick={confirmAllColumns}
                className="inline-flex items-center gap-1.5 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-medium px-3 py-1.5 rounded-md"
              >
                <CopyCheck className="w-3.5 h-3.5" /> Confirm All Auto-Detections
              </button>
            </div>

            <div className="space-y-2">
              {validation.items.map((item) => {
                const styleMap =
                  item.severity === 'error'
                    ? 'border-red-200 bg-red-50/60 text-red-950'
                    : item.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50/60 text-amber-950'
                    : 'border-emerald-200 bg-emerald-50/50 text-emerald-950';
                return (
                  <div key={item.id} className={`border rounded-md p-3 flex items-start justify-between gap-3 text-xs ${styleMap}`}>
                    <div className="space-y-0.5">
                      <div className="font-semibold flex items-center gap-2">
                        <span>{item.title}</span>
                        {item.source && (
                          <span className={`font-mono text-[9px] px-1 py-0.5 rounded border ${sourceTag(item.source).cls}`}>
                            {sourceTag(item.source).label}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] opacity-85">{item.detail}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubTab(item.targetTab)}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium underline whitespace-nowrap shrink-0"
                    >
                      Review <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600">
                Ready to run downstream analyses using your confirmed mapping?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('statistics')}
                  className="border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-slate-800 font-medium"
                >
                  Open Statistics →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('figures')}
                  className="border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-slate-800 font-medium"
                >
                  Open Figures →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tables')}
                  className="border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-slate-800 font-medium"
                >
                  Open Tables →
                </button>
              </div>
            </div>
          </section>

          {/* Reusable Templates */}
          <section className="xl:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Reusable Mapping Templates</h2>
              <div>
                <input
                  ref={tplFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportTemplateFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => tplFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2.5 py-1 rounded-md"
                >
                  <Upload className="w-3 h-3" /> Import JSON
                </button>
              </div>
            </div>

            {/* Save current mapping as template */}
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2 text-xs">
              <div className="font-mono text-[10px] uppercase text-slate-500">
                Save Current Sheet Configuration
              </div>
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder={`${activeTable.sheetName ?? activeTable.name} Template`}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-xs"
              />
              <input
                type="text"
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                placeholder="Optional description (e.g. HPLC duplicate runs, mg/L)"
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-xs"
              />
              <button
                type="button"
                onClick={handleSaveTemplate}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium py-1.5 rounded-md"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> Save Template
              </button>
            </div>

            {/* Saved templates list */}
            {templates.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">
                No saved mapping templates yet. Save the current configuration or import a `.json` template file.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {templates.map((tpl) => {
                    const active = selectedTemplate?.id === tpl.id;
                    const compat = assessTemplateCompatibility(tpl, activeTable);
                    return (
                      <div
                        key={tpl.id}
                        className={`border rounded-md p-2.5 text-xs flex items-start justify-between gap-2 cursor-pointer ${
                          active ? 'border-blue-600 bg-blue-50/40' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                        onClick={() => setSelectedTplId(tpl.id)}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{tpl.name}</div>
                          <div className="text-[10.5px] text-slate-500 truncate">{tpl.description}</div>
                          <div className="text-[10px] font-mono text-slate-600 mt-0.5 tabular-nums">
                            {tpl.columns.length} cols · {compat.scorePct}% match on active sheet
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleExportTemplate(tpl);
                            }}
                            title="Export JSON"
                            aria-label={`Export ${tpl.name}`}
                            className="p-1 border border-slate-200 rounded bg-white hover:bg-slate-100 text-slate-600"
                          >
                            <Download className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteTemplate(tpl.id);
                            }}
                            title="Delete template"
                            aria-label={`Delete ${tpl.name}`}
                            className="p-1 border border-slate-200 rounded bg-white hover:bg-red-50 text-red-600"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Multi-worksheet compatibility & batch apply */}
                {selectedTemplate && (
                  <div className="border-t border-slate-200 pt-3 space-y-2 text-xs">
                    <div className="font-mono text-[10px] uppercase text-slate-500">
                      Apply &ldquo;{selectedTemplate.name}&rdquo; to Compatible Sheets
                    </div>
                    <div className="space-y-1 max-h-32 overflow-y-auto">
                      {study.tables.map((t) => {
                        const c = assessTemplateCompatibility(selectedTemplate, t);
                        const checked = batchTargetIds.includes(t.id);
                        return (
                          <label key={t.id} className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                            <span className="flex items-center gap-1.5 truncate">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setBatchTargetIds((prev) =>
                                    e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)
                                  )
                                }
                                className="accent-blue-700"
                              />
                              <span className="truncate">{t.name}</span>
                            </span>
                            <span className={`font-mono tabular-nums shrink-0 ${c.compatible ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {c.scorePct}% ({c.matchedColumns.length}/{t.columns.length})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={batchTargetIds.length === 0}
                      onClick={() => handleApplyTemplateBatch(selectedTemplate, batchTargetIds)}
                      className="w-full bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium py-1.5 rounded-md"
                    >
                      Apply to {batchTargetIds.length} Selected Worksheet(s)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
