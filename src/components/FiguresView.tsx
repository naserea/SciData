import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  SlidersHorizontal,
  Columns2,
  Upload,
  Crosshair,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  Archive,
  ArrowUp,
  ArrowDown,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import type {
  ChartCategory,
  ChartFont,
  ChartRendererKind,
  ChartStyleConfig,
  DataTableAsset,
  JournalPreset,
  PaletteName,
  PaperSectionName,
  RecommendedChartSpec,
  SensitivityOptions,
  SequentialFigureItem,
  StudyProject,
} from '../core/types';
import { recommendChartsForStudy } from '../core/viz/recommender';
import { generateAllRelevantFiguresAutomatically } from '../core/viz/sequentialGenerator';
import { defaultChartStyle, JOURNAL_PRESETS, PALETTES } from '../core/viz/palettes';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../core/export/exporters';
import { ChartDispatcher } from './charts/ChartDispatcher';
import { FigureDigitiser } from './FigureDigitiser';
import { ScientificStudioView } from './plotting/ScientificStudioView';
import { provenanceLabel, provenanceTone } from './OverviewView';
import { useI18n } from '../core/i18n/I18nContext';

interface FiguresViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  initialMode?: 'gallery' | 'sequential' | 'builder' | 'scientific' | 'digitiser';
  initialSelectedId?: string | null;
  onClearInitialSelectedId?: () => void;
  digitiserInit?: { url: string; title: string } | null;
  onClearDigitiserInit: () => void;
  onOpenImportForSlot: (slotId: string) => void;
  onSaveDigitisedTable: (table: DataTableAsset) => void;
  onSaveSequentialFigures?: (items: SequentialFigureItem[]) => void;
  onStartDownloadAllFiguresZip?: (items: SequentialFigureItem[]) => void;
  zipBusy?: boolean;
  onNotify: (msg: string) => void;
}

const CATEGORIES: { id: 'all' | ChartCategory; label: string; labelFa: string }[] = [
  { id: 'all', label: 'All', labelFa: 'همه' },
  { id: 'original', label: 'Original', labelFa: 'اصلی' },
  { id: 'methodology', label: 'Methods / Diagrams', labelFa: 'روش‌ها / نمودارهای جریان' },
  { id: 'distribution', label: 'Distributions', labelFa: 'توزیع‌ها' },
  { id: 'correlation', label: 'Correlation', labelFa: 'همبستگی' },
  { id: 'multivariable', label: 'Multivariable', labelFa: 'چندمتغیره' },
  { id: 'optimisation', label: 'Optimisation / RSM', labelFa: 'بهینه‌سازی / RSM' },
  { id: 'survival_roc', label: 'Survival & ROC', labelFa: 'بقا و ROC' },
  { id: 'spectral_time', label: 'Spectral & Time', labelFa: 'طیفی و زمانی' },
  { id: 'diagnostic', label: 'Diagnostics', labelFa: 'تشخیصی' },
  { id: 'summary', label: 'Summary', labelFa: 'خلاصه' },
  { id: 'awaiting', label: 'Awaiting Data', labelFa: 'در انتظار داده' },
];

const SIZE_PRESETS = [
  { label: 'Wide 16:9 (960×520)', w: 960, h: 520 },
  { label: 'Standard (860×460)', w: 860, h: 460 },
  { label: 'Compact 4:3 (760×520)', w: 760, h: 520 },
  { label: 'Square (680×620)', w: 680, h: 620 },
];

interface CustomTypeDef {
  id: ChartRendererKind;
  label: string;
  needsGroup?: boolean;
  needsX?: boolean;
  needsZ?: boolean;
  needsFill?: boolean;
  needsWeight?: boolean;
  needsTimeEvent?: boolean;
  noY?: boolean;
}

const CUSTOM_TYPES: CustomTypeDef[] = [
  { id: 'generic_boxplot', label: 'Boxplot + Jitter Points', needsGroup: true },
  { id: 'generic_violin', label: 'Violin / KDE Distribution', needsGroup: true },
  { id: 'generic_bar_error', label: 'Mean ± Error Bar Chart', needsGroup: true },
  { id: 'adv_grouped_bar', label: 'Two-Factor Grouped Bar Chart', needsGroup: true, needsFill: true },
  { id: 'generic_histogram', label: 'Histogram + KDE Density' },
  { id: 'generic_qq', label: 'Normal Q–Q Plot (Shapiro–Wilk)' },
  { id: 'generic_scatter', label: 'Scatter + OLS / LOESS Regression', needsX: true, needsGroup: true },
  { id: 'generic_calibration', label: 'Analytical Calibration Curve (OLS/WLS)', needsX: true, needsWeight: true },
  { id: 'adv_contour_rsm', label: '2D RSM Contour / Response Surface', needsX: true, needsZ: true },
  { id: 'adv_kaplan_meier', label: 'Kaplan–Meier Survival + Log-Rank', needsTimeEvent: true, needsGroup: true, noY: true },
  { id: 'adv_roc_pr', label: 'Dual ROC & Precision–Recall Curve', needsGroup: true },
  { id: 'adv_forest_generic', label: 'Effect-Size / Regression Forest Plot', needsGroup: true },
  { id: 'adv_spectrum', label: 'Spectral / Chromatographic Profile + Peaks', needsX: true },
  { id: 'adv_time_series', label: 'Time-Series / Longitudinal Ribbon', needsX: true, needsGroup: true },
  { id: 'generic_bland_altman', label: 'Bland–Altman Agreement Plot', needsX: true },
  { id: 'generic_corr_heatmap', label: 'Spearman Correlation Heatmap', noY: true },
  { id: 'generic_stacked_bar', label: 'Stacked Proportion Bar Chart', needsGroup: true, needsFill: true, noY: true },
  { id: 'generic_pca', label: 'PCA Biplot (PC1 vs PC2)', needsGroup: true, noY: true },
  { id: 'adv_kmeans_cluster', label: 'K-Means++ Multivariate Clustering', noY: true },
  { id: 'diagram_workflow', label: 'Experimental Workflow Diagram (Methods)', noY: true },
  { id: 'diagram_exp_design', label: 'Experimental Design Schematic', noY: true },
  { id: 'adv_graphical_summary', label: 'Graphical Summary (Conclusion)', noY: true },
];

export const FiguresView: React.FC<FiguresViewProps> = ({
  study,
  sens,
  initialMode = 'gallery',
  initialSelectedId,
  onClearInitialSelectedId,
  digitiserInit,
  onClearDigitiserInit,
  onOpenImportForSlot,
  onSaveDigitisedTable,
  onSaveSequentialFigures,
  onStartDownloadAllFiguresZip,
  zipBusy,
  onNotify,
}) => {
  const { locale, tx, sectionLabel } = useI18n();
  const [mode, setMode] = useState<'gallery' | 'sequential' | 'builder' | 'scientific' | 'digitiser'>(
    digitiserInit ? 'digitiser' : initialMode
  );
  const [originScope, setOriginScope] = useState<'all' | 'original' | 'additional'>('all');
  const [sectionFilter, setSectionFilter] = useState<'all' | PaperSectionName>('all');
  const [category, setCategory] = useState<'all' | ChartCategory>('all');
  const [selectedId, setSelectedId] = useState<string>('');
  const [styleOverrides, setStyleOverrides] = useState<Record<string, Partial<ChartStyleConfig>>>({});
  const [showEditor, setShowEditor] = useState(true);
  const [compareRef, setCompareRef] = useState(false);
  const [showRationale, setShowRationale] = useState(true);
  const [exporting, setExporting] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const customSvgRef = useRef<SVGSVGElement | null>(null);

  React.useEffect(() => {
    if (digitiserInit) {
      setMode('digitiser');
    }
  }, [digitiserInit]);

  const specs = useMemo(() => {
    const base = recommendChartsForStudy(study);
    const custom = study.customCharts ?? [];
    if (custom.length === 0) return base;
    const seen = new Set(base.map((s) => s.id));
    return [...custom.filter((c) => !seen.has(c.id)), ...base];
  }, [study]);

  const sequentialItems = study.sequentialFigures ?? [];

  const handleGenerateSequential = () => {
    const generated = generateAllRelevantFiguresAutomatically(study);
    onSaveSequentialFigures?.(generated);
    setMode('sequential');
    onNotify(`Generated ${generated.length} sequentially numbered scientific figures (Figure 1–${generated.length}).`);
  };

  const updateSeq = (next: SequentialFigureItem[]) => {
    onSaveSequentialFigures?.(next.map((it, idx) => ({ ...it, figureNumber: idx + 1 })));
  };

  const moveSeq = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= sequentialItems.length) return;
    const copy = [...sequentialItems];
    const [removed] = copy.splice(idx, 1);
    copy.splice(target, 0, removed);
    updateSeq(copy);
  };

  React.useEffect(() => {
    if (initialSelectedId && specs.some((s) => s.id === initialSelectedId)) {
      setMode('gallery');
      setOriginScope('all');
      setSectionFilter('all');
      setCategory('all');
      setSelectedId(initialSelectedId);
      setCompareRef(false);
      onClearInitialSelectedId?.();
    }
  }, [initialSelectedId, specs, onClearInitialSelectedId]);

  const sectionsPresent = useMemo(() => {
    const out: PaperSectionName[] = [];
    for (const s of specs) {
      if (s.paperSection && !out.includes(s.paperSection)) out.push(s.paperSection);
    }
    return out;
  }, [specs]);

  const scopedSpecs = useMemo(() => {
    return specs.filter((s) => {
      if (originScope === 'original' && !s.isOriginalReproduction) return false;
      if (originScope === 'additional' && s.isOriginalReproduction) return false;
      if (sectionFilter !== 'all' && s.paperSection !== sectionFilter) return false;
      return true;
    });
  }, [specs, originScope, sectionFilter]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { all: scopedSpecs.length };
    for (const s of scopedSpecs) map[s.category] = (map[s.category] ?? 0) + 1;
    return map;
  }, [scopedSpecs]);

  const filteredSpecs = useMemo(
    () => (category === 'all' ? scopedSpecs : scopedSpecs.filter((s) => s.category === category)),
    [scopedSpecs, category]
  );

  const activeSpec: RecommendedChartSpec | undefined = useMemo(() => {
    return filteredSpecs.find((s) => s.id === selectedId) ?? filteredSpecs[0] ?? specs[0];
  }, [filteredSpecs, selectedId, specs]);

  React.useEffect(() => {
    setOriginScope('all');
    setSectionFilter('all');
    setCategory('all');
    setCompareRef(false);
    if (!initialSelectedId && specs[0]) setSelectedId(specs[0].id);
  }, [study.id, study.activeTableId]);

  const activeStyle: ChartStyleConfig = useMemo(() => {
    if (!activeSpec) return defaultChartStyle();
    return defaultChartStyle({
      title: activeSpec.title,
      ...activeSpec.defaultStyle,
      ...(styleOverrides[activeSpec.id] ?? {}),
    });
  }, [activeSpec, styleOverrides]);

  const patchActiveStyle = (patch: Partial<ChartStyleConfig>) => {
    if (!activeSpec) return;
    setStyleOverrides((prev) => ({
      ...prev,
      [activeSpec.id]: { ...(prev[activeSpec.id] ?? {}), ...patch },
    }));
  };

  const applyPreset = (presetKey: JournalPreset) => {
    const p = JOURNAL_PRESETS[presetKey];
    patchActiveStyle({
      preset: presetKey,
      palette: p.palette,
      font: p.font,
      showGrid: p.showGrid,
      fontSize: p.fontSize,
    });
  };

  // --- Custom Chart Builder state ---
  const activeTable = useMemo(
    () => study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0],
    [study.tables, study.activeTableId]
  );
  const contCols = useMemo(
    () => activeTable?.profiles.filter((p) => p.kind === 'continuous' || p.kind === 'ordinal').map((p) => p.name) ?? [],
    [activeTable]
  );
  const catCols = useMemo(
    () => activeTable?.profiles.filter((p) => p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal').map((p) => p.name) ?? [],
    [activeTable]
  );

  const [customType, setCustomType] = useState<ChartRendererKind>('generic_boxplot');
  const [customY, setCustomY] = useState<string>(contCols[0] ?? '');
  const [customX, setCustomX] = useState<string>(contCols[1] ?? contCols[0] ?? '');
  const [customZ, setCustomZ] = useState<string>(contCols[2] ?? contCols[0] ?? '');
  const [customTime, setCustomTime] = useState<string>(contCols[0] ?? '');
  const [customEvent, setCustomEvent] = useState<string>(catCols[0] ?? '');
  const [customGroup, setCustomGroup] = useState<string>(study.roleConfig.groupCol ?? catCols[0] ?? '');
  const [customFill, setCustomFill] = useState<string>(catCols[1] ?? catCols[0] ?? '');
  const [customWeight, setCustomWeight] = useState<'ols' | 'wls_1x' | 'wls_1x2'>('ols');
  const [customStyle, setCustomStyle] = useState<ChartStyleConfig>(() =>
    defaultChartStyle({ title: 'Custom Scientific Figure', subtitle: '' })
  );

  React.useEffect(() => {
    setCustomY(study.roleConfig.outcomeCols.find((c) => contCols.includes(c)) ?? contCols[0] ?? '');
    setCustomX(contCols.find((c) => c !== contCols[0]) ?? contCols[0] ?? '');
    setCustomZ(contCols[2] ?? contCols[contCols.length - 1] ?? '');
    setCustomTime(contCols.find((c) => /time|month|day|surv|dur|cycle/i.test(c)) ?? contCols[0] ?? '');
    setCustomEvent(catCols.find((c) => /event|status|death|fail|cens/i.test(c)) ?? catCols[0] ?? '');
    setCustomGroup(
      study.roleConfig.groupCol && catCols.includes(study.roleConfig.groupCol)
        ? study.roleConfig.groupCol
        : catCols[0] ?? ''
    );
    setCustomFill(catCols.find((c) => c !== catCols[0]) ?? catCols[0] ?? '');
  }, [study.id, activeTable?.id, contCols, catCols, study.roleConfig.groupCol, study.roleConfig.outcomeCols]);

  const customSpec: RecommendedChartSpec = useMemo(
    () => ({
      id: 'custom_live',
      renderer: customType,
      category: 'distribution',
      title: customStyle.title,
      graphTypeLabel: CUSTOM_TYPES.find((t) => t.id === customType)?.label ?? 'Custom',
      variablesText: `${customY} / ${customX}`,
      calculationsText: 'Live recalculation from active worksheet',
      scientificPurpose: 'User-configured exploratory visualisation',
      expectedInterpretation: '',
      availability: 'available',
      provenance: activeTable?.provenance ?? 'raw',
      isOriginalReproduction: false,
      tableId: activeTable?.id,
      defaultParams: {
        yCol: customY,
        xCol: customX,
        zCol: customZ,
        timeCol: customTime,
        eventCol: customEvent,
        groupCol: customGroup,
        fillCol: customFill,
        weighting: customWeight,
        cols: contCols.slice(0, 8),
      },
      defaultStyle: customStyle,
    }),
    [customType, customY, customX, customZ, customTime, customEvent, customGroup, customFill, customWeight, contCols, activeTable, customStyle]
  );

  const runExport = async (
    target: SVGSVGElement | null,
    kind: 'svg' | 'png300' | 'png600' | 'pdf',
    title: string,
    caption?: string
  ) => {
    if (!target) return;
    setExporting(true);
    try {
      if (kind === 'svg') {
        exportSvgFile(target, title);
        onNotify('Exported vector SVG.');
      } else if (kind === 'png300') {
        await exportPngFile(target, title, 300);
        onNotify('Exported 300 DPI PNG.');
      } else if (kind === 'png600') {
        await exportPngFile(target, title, 600);
        onNotify('Exported 600 DPI publication PNG.');
      } else {
        await exportChartPdfFile(target, title, title, caption);
        onNotify('Exported vector-crisp A4 PDF figure.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? `Export failed: ${err.message}` : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const availableCount = specs.filter((s) => s.availability !== 'awaiting_data').length;
  const awaitingCount = specs.filter((s) => s.availability === 'awaiting_data').length;

  return (
    <div className="space-y-5">
      {/* Top Header & Mode Switch */}
      <div className="border-b border-slate-200 pb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              {tx('Scientific Figures & Interactive Studio', 'نمودارهای علمی و استودیو تعاملی')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {tx(
                `${availableCount} live recommended figures (${specs.filter((s) => s.isOriginalReproduction).length} original reproductions) · ${awaitingCount} awaiting raw data · Vector SVG, 300/600 DPI PNG & PDF export.`,
                `${availableCount} نمودار پیشنهادی فعال (${specs.filter((s) => s.isOriginalReproduction).length} بازتولید اصلی) · ${awaitingCount} در انتظار داده خام · خروجی SVG برداری، PNG با وضوح 300/600 DPI و PDF.`
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateSequential}
              className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {tx('Generate All Relevant Figures', 'تولید همه نمودارهای مرتبط')}
            </button>
            {onStartDownloadAllFiguresZip && (
              <button
                type="button"
                disabled={zipBusy}
                onClick={() => {
                  const list =
                    sequentialItems.length > 0
                      ? sequentialItems
                      : generateAllRelevantFiguresAutomatically(study);
                  if (sequentialItems.length === 0) onSaveSequentialFigures?.(list);
                  onStartDownloadAllFiguresZip(list);
                }}
                className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap shrink-0"
              >
                <Archive className="w-3.5 h-3.5" />
                {tx('Download All Figures (.zip)', 'دانلود همه نمودارها (.zip)')}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 border border-slate-200 bg-slate-100 p-0.5 rounded-md overflow-x-auto" role="tablist">
            {(
              [
                ['gallery', tx(`Studio (${specs.length})`, `استودیو (${specs.length})`)],
                ['scientific', tx('OriginPro Studio', 'استودیوی OriginPro')],
                ['sequential', tx(`Auto-Sequential (${sequentialItems.length})`, `توالی خودکار (${sequentialItems.length})`)],
                ['builder', tx('Custom Builder', 'سازنده سفارشی')],
                ['digitiser', tx('Figure Digitiser', 'رقومی‌ساز نمودار')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => {
                  setMode(id);
                  if (id !== 'digitiser') onClearDigitiserInit();
                }}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  mode === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Sequential Auto-Generated Figure Deck */}
        {mode === 'sequential' && (
          <div className="pt-2 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-md px-4 py-2.5 text-xs">
              <span className="text-slate-700">
                {locale === 'fa' ? (
                  <>
                    توالی علمی مرتب‌شده (<strong>نمودار ۱ تا {sequentialItems.length}</strong>). نام و زیرنویس را ویرایش کنید، ترتیب را تغییر دهید، حذف کنید یا بسته ZIP کامل را دانلود نمایید.
                  </>
                ) : (
                  <>
                    Logically ordered scientific sequence (<strong>Figure 1–{sequentialItems.length}</strong>). Rename, edit captions, reorder, remove, or export the full ZIP archive.
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={handleGenerateSequential}
                className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-medium whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3" /> {tx('Regenerate Sequence', 'بازتولید توالی')}
              </button>
            </div>
            {sequentialItems.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
                {locale === 'fa' ? (
                  <>
                    روی دکمه <strong>تولید همه نمودارهای مرتبط</strong> در بالا کلیک کنید تا مجموعه‌ای شماره‌گذاری‌شده متناسب با مجموعه داده فعال شما (DOE/RSM، تشخیصی، مقایسه‌های EME، کالیبراسیون، همبستگی، PCA) ساخته شود.
                  </>
                ) : (
                  <>
                    Click <strong>Generate All Relevant Figures</strong> above to build a numbered sequence tailored to your active dataset (DOE/RSM, diagnostics, EME comparisons, calibration, correlation, PCA).
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {sequentialItems.map((item, idx) => (
                  <article key={item.id} className="bg-white border border-slate-200 rounded-md overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="font-mono text-xs font-semibold text-blue-700 whitespace-nowrap tabular-nums">
                          {tx(`Figure ${item.figureNumber}.`, `نمودار ${item.figureNumber}.`)}
                        </span>
                        <input
                          value={item.title}
                          onChange={(e) => {
                            const copy = [...sequentialItems];
                            copy[idx] = { ...item, title: e.target.value };
                            updateSeq(copy);
                          }}
                          className="flex-1 min-w-[200px] text-xs font-semibold text-slate-900 bg-transparent border border-transparent hover:border-slate-300 focus:border-blue-600 focus:bg-white rounded px-1.5 py-0.5 focus:outline-none"
                        />
                        <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                          {item.sectionGroup}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSeq(idx, -1)}
                          aria-label="Move figure up"
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === sequentialItems.length - 1}
                          onClick={() => moveSeq(idx, 1)}
                          aria-label="Move figure down"
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSeq(sequentialItems.filter((_, i) => i !== idx))}
                          aria-label="Remove figure"
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="p-3">
                      <ChartDispatcher
                        spec={item.spec}
                        study={study}
                        sens={sens}
                        style={defaultChartStyle({
                          title: `Figure ${item.figureNumber}. ${item.title}`,
                          ...item.spec.defaultStyle,
                          ...item.styleOverrides,
                        })}
                        paramsOverride={item.paramsOverrides}
                      />
                    </div>
                    <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 text-[11px] space-y-1">
                      <div className="text-slate-700">
                        <strong>Caption:</strong> {item.caption}
                      </div>
                      <div className="text-slate-600">
                        <strong>Interpretation:</strong> {item.interpretation}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400">
                        Source: {item.sourceLabel} · Analysis: {item.analysisLabel} · Provenance: {item.spec.provenance.toUpperCase()}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Origin Scope (A vs B) + Paper Section + Category Filter Strip */}
        {mode === 'gallery' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex items-center gap-1 border border-slate-200 bg-slate-100 p-0.5 rounded-md"
                role="tablist"
                aria-label={tx('Figure origin category', 'دسته منشأ نمودار')}
              >
                {(
                  [
                    ['all', tx(`All Figures (${specs.length})`, `همه نمودارها (${specs.length})`)],
                    [
                      'original',
                      tx(
                        `A. Original Reproductions (${specs.filter((s) => s.isOriginalReproduction).length})`,
                        `الف. بازتولید اصلی (${specs.filter((s) => s.isOriginalReproduction).length})`
                      ),
                    ],
                    [
                      'additional',
                      tx(
                        `B. Additional Visualisations (${specs.filter((s) => !s.isOriginalReproduction).length})`,
                        `ب. مصورسازی‌های تکمیلی (${specs.filter((s) => !s.isOriginalReproduction).length})`
                      ),
                    ],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={originScope === id}
                    onClick={() => {
                      setOriginScope(id);
                      setCategory('all');
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap tabular-nums ${
                      originScope === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {sectionsPresent.length > 1 && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                  <span className="font-mono uppercase text-[10px] text-slate-500">
                    {tx('Paper Section:', 'بخش مقاله:')}
                  </span>
                  <select
                    value={sectionFilter}
                    onChange={(e) => {
                      setSectionFilter(e.target.value as 'all' | PaperSectionName);
                      setCategory('all');
                    }}
                    className="border border-slate-300 rounded px-2 py-1 text-xs bg-white text-slate-800"
                  >
                    <option value="all">{tx('All Sections', 'همه بخش‌ها')}</option>
                    {sectionsPresent.map((sec) => (
                      <option key={sec} value={sec}>{sectionLabel(sec)}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div
              className="flex flex-wrap items-center gap-1.5"
              role="tablist"
              aria-label={tx('Figure category filter', 'فیلتر دسته نمودار')}
            >
              {CATEGORIES.filter((c) => c.id === 'all' || (categoryCounts[c.id] ?? 0) > 0).map((c) => {
                const active = category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategory(c.id)}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap tabular-nums ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 font-medium'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <bdi>{locale === 'fa' ? c.labelFa : c.label}</bdi>{' '}
                    <span dir="ltr">({categoryCounts[c.id] ?? 0})</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* MODE 1: RECOMMENDED GALLERY + LIVE INSPECTOR & EDITOR */}
      {mode === 'gallery' && (
        <div className="space-y-5">
          {/* Selected Figure Stage + Interactive Editor */}
          {activeSpec && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              <div className={showEditor && activeSpec.availability !== 'awaiting_data' ? 'xl:col-span-8 space-y-3' : 'xl:col-span-12 space-y-3'}>
                {/* Stage toolbar */}
                <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono min-w-0">
                      <span className={`font-semibold ${provenanceTone(activeSpec.provenance)}`}>
                        {provenanceLabel(activeSpec.provenance)}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">{activeSpec.graphTypeLabel}</span>
                      {activeSpec.originalRef && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-800 font-medium">{activeSpec.originalRef}</span>
                        </>
                      )}
                    </div>

                    {activeSpec.availability !== 'awaiting_data' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeSpec.referenceImageUrl && (
                          <button
                            type="button"
                            onClick={() => setCompareRef((v) => !v)}
                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                              compareRef
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <Columns2 className="w-3 h-3" />
                            Compare Original
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowEditor((v) => !v)}
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                            showEditor
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          Edit Style
                        </button>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => runExport(svgRef.current, 'svg', activeStyle.title)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 whitespace-nowrap"
                        >
                          <Download className="w-3 h-3" />
                          SVG
                        </button>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => runExport(svgRef.current, 'png300', activeStyle.title)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 whitespace-nowrap"
                        >
                          PNG 300
                        </button>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => runExport(svgRef.current, 'png600', activeStyle.title)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 whitespace-nowrap"
                        >
                          600
                        </button>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => runExport(svgRef.current, 'pdf', activeStyle.title, activeSpec.scientificPurpose)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 whitespace-nowrap"
                        >
                          PDF
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Figure Canvas */}
                  {activeSpec.availability === 'awaiting_data' ? (
                    <div className="p-10 text-center space-y-3 bg-slate-50/50">
                      <div className="text-xs font-mono uppercase tracking-wider text-amber-700 font-semibold">
                        Awaiting Raw Experimental Data — Never Fabricated
                      </div>
                      <h2 className="text-base font-semibold text-slate-900">{activeSpec.title}</h2>
                      <p className="text-xs text-slate-600 max-w-xl mx-auto leading-relaxed">
                        {activeSpec.scientificPurpose}
                      </p>
                      {activeSpec.missingVariables && activeSpec.missingVariables.length > 0 && (
                        <p className="text-[11px] font-mono text-amber-800 max-w-xl mx-auto">
                          Missing required variable(s): {activeSpec.missingVariables.join(', ')}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                        {activeSpec.missingSlotId && (
                          <button
                            type="button"
                            onClick={() => onOpenImportForSlot(activeSpec.missingSlotId!)}
                            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-2 rounded-md"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Upload Missing Sheet
                          </button>
                        )}
                        {activeSpec.referenceImageUrl && (
                          <button
                            type="button"
                            onClick={() => setMode('digitiser')}
                            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3.5 py-2 rounded-md"
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                            Open in Figure Digitiser
                          </button>
                        )}
                      </div>
                      {activeSpec.referenceImageUrl && (
                        <div className="pt-4 max-w-2xl mx-auto">
                          <div className="text-[10px] font-mono uppercase text-slate-500 mb-1">
                            Attached Reference Image (Read-Only Raster)
                          </div>
                          <img
                            src={activeSpec.referenceImageUrl}
                            alt={activeSpec.title}
                            className="w-full h-auto border border-slate-200 rounded bg-white"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={`p-3 bg-white ${compareRef && activeSpec.referenceImageUrl ? 'grid grid-cols-1 lg:grid-cols-2 gap-3' : ''}`}>
                      <div className="overflow-x-auto">
                        {compareRef && (
                          <div className="text-[10px] font-mono uppercase text-blue-700 mb-1 font-semibold">
                            Recalculated Vector SVG (VeriStat Lab)
                          </div>
                        )}
                        <ChartDispatcher
                          spec={activeSpec}
                          study={study}
                          sens={sens}
                          style={activeStyle}
                          svgRef={svgRef}
                        />
                      </div>
                      {compareRef && activeSpec.referenceImageUrl && (
                        <div className="border-t lg:border-t-0 lg:border-l border-slate-200 pt-3 lg:pt-0 lg:pl-3">
                          <div className="text-[10px] font-mono uppercase text-slate-500 mb-1 font-semibold">
                            Original Uploaded Raster ({activeSpec.originalRef ?? 'Reference'})
                          </div>
                          <img
                            src={activeSpec.referenceImageUrl}
                            alt={`Original ${activeSpec.title}`}
                            className="w-full h-auto border border-slate-200 rounded bg-white"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Scientific Recommendation Justification (all 6 criteria) */}
                  <div className="border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setShowRationale((v) => !v)}
                      aria-expanded={showRationale}
                      className="w-full px-4 py-2 bg-slate-50 hover:bg-slate-100/70 flex items-center justify-between gap-2 text-start text-[11px] font-mono uppercase tracking-wider text-slate-600"
                    >
                      <span>
                        {tx(
                          'Scientific Recommendation Rationale & Traceability',
                          'منطق علمی پیشنهاد نمودار و قابلیت ردیابی'
                        )}
                      </span>
                      {showRationale ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                    {showRationale && (
                      <dl className="px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs bg-white">
                        <div>
                          <dt className="font-mono text-[10px] uppercase text-slate-400">
                            {tx('Variables', 'متغیرها')}
                          </dt>
                          <dd className="text-slate-700" dir="auto">{activeSpec.variablesText}</dd>
                        </div>
                        <div>
                          <dt className="font-mono text-[10px] uppercase text-slate-400">
                            {tx('Calculations', 'محاسبات')}
                          </dt>
                          <dd className="text-slate-700" dir="auto">{activeSpec.calculationsText}</dd>
                        </div>
                        <div>
                          <dt className="font-mono text-[10px] uppercase text-slate-400">
                            {tx('Scientific Purpose', 'هدف علمی')}
                          </dt>
                          <dd className="text-slate-700" dir="auto">{activeSpec.scientificPurpose}</dd>
                        </div>
                        <div>
                          <dt className="font-mono text-[10px] uppercase text-slate-400">
                            {tx('Expected Interpretation', 'تفسیر مورد انتظار')}
                          </dt>
                          <dd className="text-slate-700" dir="auto">{activeSpec.expectedInterpretation}</dd>
                        </div>
                      </dl>
                    )}
                  </div>
                </div>
              </div>

              {/* Interactive Figure Editor Sidebar */}
              {showEditor && activeSpec.availability !== 'awaiting_data' && (
                <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-md p-4 space-y-3.5 text-xs" aria-label="Interactive figure style editor">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-mono uppercase text-[11px] tracking-wider text-slate-700 font-semibold">
                      {tx('Interactive Figure Editor', 'ویرایشگر تعاملی نمودار')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setStyleOverrides((prev) => {
                          const next = { ...prev };
                          delete next[activeSpec.id];
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {tx('Reset', 'بازنشانی')}
                    </button>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-700">
                      {tx('Figure Title', 'عنوان نمودار')}
                    </span>
                    <input
                      type="text"
                      dir="auto"
                      value={activeStyle.title}
                      onChange={(e) => patchActiveStyle({ title: e.target.value })}
                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-slate-700">
                      {tx('Subtitle / Annotation Line', 'زیرعنوان / خط توضیح')}
                    </span>
                    <input
                      type="text"
                      dir="auto"
                      value={activeStyle.subtitle}
                      onChange={(e) => patchActiveStyle({ subtitle: e.target.value })}
                      className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">
                        {tx('X Axis Label', 'برچسب محور X')}
                      </span>
                      <input
                        type="text"
                        dir="auto"
                        value={activeStyle.xLabel}
                        onChange={(e) => patchActiveStyle({ xLabel: e.target.value })}
                        placeholder={tx('Default', 'پیش‌فرض')}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">
                        {tx('Y Axis Label', 'برچسب محور Y')}
                      </span>
                      <input
                        type="text"
                        dir="auto"
                        value={activeStyle.yLabel}
                        onChange={(e) => patchActiveStyle({ yLabel: e.target.value })}
                        placeholder={tx('Default', 'پیش‌فرض')}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">
                        {tx('Journal Preset', 'قالب ژورنال')}
                      </span>
                      <select
                        value={activeStyle.preset}
                        onChange={(e) => applyPreset(e.target.value as JournalPreset)}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                      >
                        {(Object.keys(JOURNAL_PRESETS) as JournalPreset[]).map((k) => (
                          <option key={k} value={k}>{JOURNAL_PRESETS[k].label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">Colour Palette</span>
                      <select
                        value={activeStyle.palette}
                        onChange={(e) => patchActiveStyle({ palette: e.target.value as PaletteName })}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                      >
                        {(Object.keys(PALETTES) as PaletteName[]).map((k) => (
                          <option key={k} value={k}>{PALETTES[k].label}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Swatch preview row */}
                  <div className="flex items-center gap-1" aria-hidden="true">
                    {PALETTES[activeStyle.palette].colors.slice(0, 6).map((hex) => (
                      <span key={hex} className="h-2.5 flex-1 rounded-xs" style={{ backgroundColor: hex }} />
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">Typography</span>
                      <select
                        value={activeStyle.font}
                        onChange={(e) => patchActiveStyle({ font: e.target.value as ChartFont })}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                      >
                        <option value="sans">IBM Plex Sans</option>
                        <option value="serif">Source Serif 4</option>
                        <option value="mono">IBM Plex Mono</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">Error Bars</span>
                      <select
                        value={activeStyle.errorBarMode}
                        onChange={(e) => patchActiveStyle({ errorBarMode: e.target.value as 'sd' | 'sem' | 'ci95' })}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                      >
                        <option value="sd">± SD</option>
                        <option value="sem">± SEM</option>
                        <option value="ci95">95% CI</option>
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 items-center">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700 tabular-nums">
                        Font Size ({activeStyle.fontSize} pt)
                      </span>
                      <input
                        type="range"
                        min={9}
                        max={14}
                        step={0.5}
                        value={activeStyle.fontSize}
                        onChange={(e) => patchActiveStyle({ fontSize: Number(e.target.value) })}
                        className="w-full accent-blue-700"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-700">Canvas Aspect</span>
                      <select
                        value={`${activeStyle.width}x${activeStyle.height}`}
                        onChange={(e) => {
                          const [w, h] = e.target.value.split('x').map(Number);
                          if (w && h) patchActiveStyle({ width: w, height: h });
                        }}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white font-mono"
                      >
                        {!SIZE_PRESETS.some((p) => p.w === activeStyle.width && p.h === activeStyle.height) && (
                          <option value={`${activeStyle.width}x${activeStyle.height}`}>
                            Auto ({activeStyle.width}×{activeStyle.height})
                          </option>
                        )}
                        {SIZE_PRESETS.map((p) => (
                          <option key={p.label} value={`${p.w}x${p.h}`}>{p.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                    {(
                      [
                        ['showGrid', 'Gridlines'],
                        ['showPoints', 'Individual points'],
                        ['showAnnotations', 'Stat annotations'],
                        ['showRefLine', 'Reference line'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeStyle[key]}
                          onChange={(e) => patchActiveStyle({ [key]: e.target.checked })}
                          className="accent-blue-700 rounded"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </aside>
              )}
            </div>
          )}

          {/* Strictly Separated Figure Catalogue: Category A (Original) vs Category B (Additional) */}
          {(() => {
            const origList = filteredSpecs.filter((s) => s.isOriginalReproduction);
            const addList = filteredSpecs.filter((s) => !s.isOriginalReproduction);
            const renderCard = (spec: RecommendedChartSpec) => {
              const isSelected = activeSpec?.id === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(spec.id);
                    setCompareRef(false);
                  }}
                  className={`text-left p-3 rounded-md border transition-colors ${
                    isSelected
                      ? 'bg-blue-50/50 border-blue-700 ring-1 ring-blue-700/20'
                      : 'bg-white border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase">
                    <span className={`font-semibold ${provenanceTone(spec.provenance)}`}>
                      {spec.availability === 'awaiting_data'
                        ? 'AWAITING DATA'
                        : spec.isOriginalReproduction
                        ? `ORIGINAL · ${spec.provenance}`
                        : spec.originSource === 'ai_gemini'
                        ? `AI · ${spec.provenance}`
                        : spec.provenance}
                    </span>
                    <span className="text-slate-400 truncate">
                      {spec.paperSection ?? spec.originalRef ?? spec.category}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 mt-1 line-clamp-2 leading-snug">
                    {spec.title}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate">{spec.graphTypeLabel}</div>
                </button>
              );
            };

            return (
              <div className="space-y-5">
                {origList.length > 0 && (
                  <div>
                    <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5 mb-2.5">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-slate-900 font-semibold">
                        A. Original Figure Reproductions ({origList.length})
                      </span>
                      <span className="text-[10.5px] text-slate-500">
                        Published figures reconstructed from source data
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {origList.map(renderCard)}
                    </div>
                  </div>
                )}

                {addList.length > 0 && (
                  <div>
                    <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5 mb-2.5">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-blue-800 font-semibold">
                        B. Additional Scientific Visualisations ({addList.length})
                      </span>
                      <span className="text-[10.5px] text-slate-500">
                        Newly generated statistical, diagnostic &amp; section schematics (not in original paper)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {addList.map(renderCard)}
                    </div>
                  </div>
                )}

                {filteredSpecs.length === 0 && (
                  <div className="bg-white border border-slate-200 rounded-md p-6 text-center text-xs text-slate-500">
                    No figures match the current origin / section / category filters.
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* MODE 2: CUSTOM CHART BUILDER */}
      {mode === 'builder' && (
        activeTable ? (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-4 bg-white border border-slate-200 rounded-md p-4 space-y-3 text-xs">
              <div className="font-mono uppercase text-[11px] tracking-wider text-slate-700 font-semibold border-b border-slate-100 pb-2">
                Map Columns ({activeTable.name})
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Chart Type</span>
                <select
                  value={customType}
                  onChange={(e) => {
                    const next = e.target.value as ChartRendererKind;
                    setCustomType(next);
                    const lbl = CUSTOM_TYPES.find((t) => t.id === next)?.label ?? 'Custom Figure';
                    setCustomStyle((s) => ({ ...s, title: `${lbl} — ${customY || activeTable.name}` }));
                  }}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white"
                >
                  {CUSTOM_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </label>

              {contCols.length > 0 && !CUSTOM_TYPES.find((t) => t.id === customType)?.noY && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Y / Numeric Variable</span>
                  <select value={customY} onChange={(e) => setCustomY(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                    {contCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}

              {CUSTOM_TYPES.find((t) => t.id === customType)?.needsX && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">X / Predictor Variable</span>
                  <select value={customX} onChange={(e) => setCustomX(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                    {contCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}

              {CUSTOM_TYPES.find((t) => t.id === customType)?.needsZ && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Z / Response Surface Output</span>
                  <select value={customZ} onChange={(e) => setCustomZ(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                    {contCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}

              {CUSTOM_TYPES.find((t) => t.id === customType)?.needsTimeEvent && (
                <>
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700">Time-to-Event Column</span>
                    <select value={customTime} onChange={(e) => setCustomTime(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                      {contCols.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700">Event Indicator (0/1)</span>
                    <select value={customEvent} onChange={(e) => setCustomEvent(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                      {activeTable.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                </>
              )}

              {CUSTOM_TYPES.find((t) => t.id === customType)?.needsGroup && catCols.length > 0 && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Grouping / Colour Column</span>
                  <select value={customGroup} onChange={(e) => setCustomGroup(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                    <option value="">None (single series)</option>
                    {catCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}

              {CUSTOM_TYPES.find((t) => t.id === customType)?.needsFill && catCols.length > 0 && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Stack / Category Variable</span>
                  <select value={customFill} onChange={(e) => setCustomFill(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                    {catCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}

              {CUSTOM_TYPES.find((t) => t.id === customType)?.needsWeight && (
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Calibration Weighting</span>
                  <select value={customWeight} onChange={(e) => setCustomWeight(e.target.value as 'ols' | 'wls_1x' | 'wls_1x2')} className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs font-mono bg-white">
                    <option value="ols">OLS (unweighted)</option>
                    <option value="wls_1x">WLS (1/x)</option>
                    <option value="wls_1x2">WLS (1/x²)</option>
                  </select>
                </label>
              )}

              <label className="block space-y-1 pt-2 border-t border-slate-100">
                <span className="font-medium text-slate-700">Title</span>
                <input
                  type="text"
                  value={customStyle.title}
                  onChange={(e) => setCustomStyle((s) => ({ ...s, title: e.target.value }))}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Palette</span>
                <select
                  value={customStyle.palette}
                  onChange={(e) => setCustomStyle((s) => ({ ...s, palette: e.target.value as PaletteName }))}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white"
                >
                  {(Object.keys(PALETTES) as PaletteName[]).map((k) => (
                    <option key={k} value={k}>{PALETTES[k].label}</option>
                  ))}
                </select>
              </label>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                <button type="button" onClick={() => runExport(customSvgRef.current, 'svg', customStyle.title)} className="border border-slate-300 rounded px-2.5 py-1 text-[11px] font-mono bg-white hover:bg-slate-50">SVG</button>
                <button type="button" onClick={() => runExport(customSvgRef.current, 'png300', customStyle.title)} className="border border-slate-300 rounded px-2.5 py-1 text-[11px] font-mono bg-white hover:bg-slate-50">PNG 300</button>
                <button type="button" onClick={() => runExport(customSvgRef.current, 'png600', customStyle.title)} className="border border-slate-300 rounded px-2.5 py-1 text-[11px] font-mono bg-white hover:bg-slate-50">PNG 600</button>
                <button type="button" onClick={() => runExport(customSvgRef.current, 'pdf', customStyle.title)} className="border border-slate-300 rounded px-2.5 py-1 text-[11px] font-mono bg-white hover:bg-slate-50">PDF</button>
              </div>
            </div>

            <div className="xl:col-span-8 bg-white border border-slate-200 rounded-md p-3 overflow-x-auto">
              <ChartDispatcher
                spec={customSpec}
                study={study}
                sens={sens}
                style={customStyle}
                svgRef={customSvgRef}
              />
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
            Import a dataset first to use the Custom Chart Builder.
          </div>
        )
      )}

      {/* MODE: ORIGINPRO SCIENTIFIC PLOT STUDIO */}
      {mode === 'scientific' && (
        <ScientificStudioView
          study={study}
          initialTab="plots"
          onOpenImport={() => onOpenImportForSlot('custom')}
          onNotify={onNotify}
        />
      )}

      {/* MODE 3: INTERACTIVE FIGURE DIGITISER */}
      {mode === 'digitiser' && (
        <FigureDigitiser
          referenceFigures={study.referenceFigures}
          initialImageUrl={digitiserInit?.url}
          initialTitle={digitiserInit?.title}
          onSaveDigitisedTable={(tbl) => {
            onSaveDigitisedTable(tbl);
            setMode('builder');
            onClearDigitiserInit();
          }}
        />
      )}
    </div>
  );
};
