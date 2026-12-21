import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Download,
  AlertTriangle,
  CheckCircle2,
  Save,
  Sparkles,
  RotateCw,
  Table2,
  Sliders,
} from 'lucide-react';
import type {
  ChartRendererKind,
  DataTableAsset,
  DatasetRow,
  JournalPreset,
  RecommendedChartSpec,
  ScientificTableOutput,
  StudyProject,
} from '../core/types';
import {
  buildDoeScientificTables,
  compareDoeModels,
  type DesirabilityGoal,
  type DoeDesignConfig,
  type DoeDesignType,
  type DoeFactorDef,
  type DoeModelOrder,
  factorSymbol,
  fitDoeModel,
  generateDoeDesign,
  optimiseDesirability,
} from '../core/doe/doeEngine';
import { autoDetectFactorsAndResponses } from '../core/viz/sequentialGenerator';
import { defaultChartStyle, formatP, JOURNAL_PRESETS } from '../core/viz/palettes';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../core/export/exporters';
import { DoeChartSvg } from './charts/DoeCharts';
import { profileColumns } from '../core/ingest/csvParser';
import { useI18n } from '../core/i18n/I18nContext';

interface DoeRsmViewProps {
  study: StudyProject;
  onAddWorksheet: (table: DataTableAsset) => void;
  onUpdateWorksheetRows: (tableId: string, rows: DatasetRow[]) => void;
  onSaveGeneratedTables: (tables: ScientificTableOutput[]) => void;
  onSaveCustomChart: (spec: RecommendedChartSpec) => void;
  onNotify: (msg: string) => void;
}

const DESIGN_TYPES: { id: DoeDesignType; label: string; desc: string }[] = [
  { id: 'ccd', label: 'Central Composite Design (CCD)', desc: 'Factorial + axial stars + centre points for quadratic RSM' },
  { id: 'bbd', label: 'Box–Behnken Design (BBD)', desc: '3-level spherical RSM avoiding extreme factor corners (k ≥ 3)' },
  { id: 'full_factorial', label: 'Full Factorial (2ᵏ)', desc: 'All corner combinations; unbiased main effects & interactions' },
  { id: 'fractional_factorial', label: 'Fractional Factorial (2ᵏ⁻ᵖ)', desc: 'Reduced screening design with documented resolution' },
  { id: 'two_level_factorial', label: 'Two-Level Factorial', desc: 'Standard high/low 2-level design with optional centre points' },
  { id: 'three_level_factorial', label: 'Three-Level Factorial (3ᵏ)', desc: 'Full 3-level grid supporting quadratic curvature estimation' },
  { id: 'plackett_burman', label: 'Plackett–Burman Screening', desc: 'Saturated orthogonal 12/20-run main-effects screening' },
  { id: 'taguchi', label: 'Taguchi Orthogonal Array', desc: 'Robust L4 / L8 / L9 / L16 orthogonal array design' },
  { id: 'mixture', label: 'Mixture Simplex-Lattice', desc: 'Component proportions constrained to sum to 100% (or total)' },
  { id: 'custom', label: 'Custom User Matrix', desc: 'Blank editable starter matrix for bespoke experimental plans' },
];

const EME_FACTOR_PRESETS: Omit<DoeFactorDef, 'id' | 'symbol'>[] = [
  { name: 'Applied_Voltage_V', unit: 'V', type: 'numeric', low: 20, high: 60 },
  { name: 'Extraction_Time_min', unit: 'min', type: 'numeric', low: 10, high: 30 },
  { name: 'Donor_pH', unit: 'pH', type: 'numeric', low: 5.0, high: 9.0 },
  { name: 'Acceptor_pH', unit: 'pH', type: 'numeric', low: 2.0, high: 6.0 },
  { name: 'Agarose_pct', unit: '% w/v', type: 'numeric', low: 1.5, high: 3.5 },
  { name: 'DES_Conc_pct', unit: '% w/v', type: 'numeric', low: 10, high: 30 },
  { name: 'Stirring_rpm', unit: 'rpm', type: 'numeric', low: 200, high: 800 },
  { name: 'Membrane_Type', unit: '', type: 'categorical', low: 0, high: 1, levels: ['Agarose', 'Polymer', 'DES'] },
];

const DOE_CHART_CATALOG: {
  group: string;
  groupFa: string;
  items: { id: ChartRendererKind; label: string; labelFa: string }[];
}[] = [
  {
    group: 'Response Surface & Optimisation',
    groupFa: 'سطح پاسخ و بهینه‌سازی',
    items: [
      { id: 'doe_rsm_3d', label: '3D Response Surface', labelFa: 'سطح پاسخ سه‌بعدی (3D)' },
      { id: 'doe_contour_2d', label: '2D Contour + Iso-Lines', labelFa: 'کانتور دوبعدی و خطوط هم‌تراز' },
      { id: 'doe_overlay_contour', label: 'Multi-Response Overlay', labelFa: 'هم‌پوشانی چندپاسخه' },
      { id: 'doe_desirability', label: 'Desirability Surface', labelFa: 'سطح تابع مطلوبیت' },
    ],
  },
  {
    group: 'Factor Effects & Screening',
    groupFa: 'اثرات عوامل و غربالگری',
    items: [
      { id: 'doe_main_effects', label: 'Main Effects', labelFa: 'اثرات اصلی' },
      { id: 'doe_interaction', label: 'Interaction Plot', labelFa: 'نمودار برهم‌کنش' },
      { id: 'doe_pareto', label: 'Pareto of |t| Effects', labelFa: 'پارتوی اثرات |t|' },
      { id: 'doe_normal_effects', label: 'Normal Prob. of Effects', labelFa: 'احتمال نرمال اثرات' },
      { id: 'doe_half_normal', label: 'Half-Normal Effects', labelFa: 'نمودار نیم‌نرمال اثرات' },
      { id: 'doe_contribution', label: '% Contribution', labelFa: 'درصد سهم هر عامل' },
      { id: 'doe_coefficients', label: 'Coded Coeffs (95% CI)', labelFa: 'ضرایب کدشده (CI 95%)' },
      { id: 'doe_perturbation', label: 'Perturbation Plot', labelFa: 'نمودار اختلال (Perturbation)' },
      { id: 'doe_cube', label: '3D Cube Plot', labelFa: 'نمودار مکعبی سه‌بعدی' },
    ],
  },
  {
    group: 'Model Diagnostics',
    groupFa: 'تشخیص و اعتبارسنجی مدل',
    items: [
      { id: 'doe_pred_vs_actual', label: 'Predicted vs Actual', labelFa: 'مقدار پیش‌بینی در برابر واقعی' },
      { id: 'doe_diag_res_pred', label: 'Residuals vs Predicted', labelFa: 'باقیمانده‌ها در برابر پیش‌بینی' },
      { id: 'doe_diag_res_run', label: 'Residuals vs Run Order', labelFa: 'باقیمانده‌ها در برابر ترتیب اجرا' },
      { id: 'doe_diag_normal_res', label: 'Normal Q–Q Residuals', labelFa: 'Q–Q نرمال باقیمانده‌ها' },
      { id: 'doe_diag_res_hist', label: 'Residual Histogram', labelFa: 'هیستوگرام باقیمانده‌ها' },
      { id: 'doe_diag_studentised', label: 'Ext. Studentised (R-stud)', labelFa: 'باقیمانده استیودنت‌شده (R-stud)' },
      { id: 'doe_diag_cooks', label: "Cook's Distance", labelFa: 'فاصله کوک (Cook)' },
      { id: 'doe_diag_leverage', label: 'Leverage (Hat hᵢᵢ)', labelFa: 'اهرم آماری (Hat hᵢᵢ)' },
      { id: 'doe_diag_dffits', label: 'DFFITS Influence', labelFa: 'شاخص نفوذ DFFITS' },
    ],
  },
  {
    group: 'Design Geometry',
    groupFa: 'هندسه طرح آزمایش',
    items: [
      { id: 'doe_design_space', label: 'Design-Space Map', labelFa: 'نقشه فضای طراحی' },
      { id: 'doe_run_order', label: 'Run-Order Randomisation', labelFa: 'تصادفی‌سازی ترتیب اجرا' },
    ],
  },
];

export const DoeRsmView: React.FC<DoeRsmViewProps> = ({
  study,
  onAddWorksheet,
  onUpdateWorksheetRows,
  onSaveGeneratedTables,
  onSaveCustomChart,
  onNotify,
}) => {
  const { locale, tx } = useI18n();
  const activeTable =
    study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0] ?? null;

  const auto = useMemo(
    () =>
      activeTable
        ? autoDetectFactorsAndResponses(activeTable)
        : { factorCols: [], responseCols: [], catCols: [], runOrderCol: undefined },
    [activeTable]
  );

  const [tab, setTab] = useState<'generator' | 'anova' | 'charts' | 'desirability'>(
    activeTable && auto.factorCols.length >= 2 && auto.responseCols.length >= 1
      ? 'anova'
      : 'generator'
  );

  // ---------------- Design Generator State ----------------
  const [designType, setDesignType] = useState<DoeDesignType>('ccd');
  const [factors, setFactors] = useState<DoeFactorDef[]>([
    { id: 'f1', name: 'Applied_Voltage_V', symbol: 'A', unit: 'V', type: 'numeric', low: 20, high: 60 },
    { id: 'f2', name: 'Extraction_Time_min', symbol: 'B', unit: 'min', type: 'numeric', low: 10, high: 30 },
    { id: 'f3', name: 'Donor_pH', symbol: 'C', unit: 'pH', type: 'numeric', low: 5.0, high: 9.0 },
  ]);
  const [responseText, setResponseText] = useState('Extraction_Recovery_pct, Enrichment_Factor, RSD_pct');
  const [centerPoints, setCenterPoints] = useState(5);
  const [replicates, setReplicates] = useState(1);
  const [blocks, setBlocks] = useState(1);
  const [randomise, setRandomise] = useState(true);
  const [seed, setSeed] = useState(42);
  const [ccdAlphaMode, setCcdAlphaMode] = useState<'rotatable' | 'face_centred' | 'inscribed'>('rotatable');
  const [fractionP, setFractionP] = useState(1);
  const [taguchiArray, setTaguchiArray] = useState<'L4' | 'L8' | 'L9' | 'L16'>('L9');
  const [mixtureDegree, setMixtureDegree] = useState<2 | 3>(2);
  const [mixtureTotal, setMixtureTotal] = useState(100);
  const [generatedPreview, setGeneratedPreview] = useState<ReturnType<typeof generateDoeDesign> | null>(null);

  // ---------------- Model Analysis State ----------------
  const numericCols = useMemo(
    () =>
      activeTable
        ? activeTable.profiles
            .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal' || p.kind === 'binary') && p.uniqueCount >= 2)
            .map((p) => p.name)
        : [],
    [activeTable]
  );

  const [selectedFactors, setSelectedFactors] = useState<string[]>([]);
  const [selectedResponse, setSelectedResponse] = useState<string>('');
  const [orderOverride, setOrderOverride] = useState<DoeModelOrder | 'auto'>('auto');
  const [alpha, setAlpha] = useState<number>(0.05);
  const [showCellEditor, setShowCellEditor] = useState(false);

  const effFactors = useMemo(() => {
    const valid = selectedFactors.filter((c) => numericCols.includes(c));
    return valid.length >= 1 ? valid : auto.factorCols;
  }, [selectedFactors, numericCols, auto.factorCols]);

  const effResponse = useMemo(() => {
    if (selectedResponse && numericCols.includes(selectedResponse)) return selectedResponse;
    return auto.responseCols[0] ?? numericCols.find((c) => !effFactors.includes(c)) ?? '';
  }, [selectedResponse, numericCols, auto.responseCols, effFactors]);

  const comparison = useMemo(() => {
    if (!activeTable || effFactors.length < 1 || !effResponse) return null;
    return compareDoeModels(activeTable.rows, effFactors, effResponse, alpha, auto.runOrderCol);
  }, [activeTable, effFactors, effResponse, alpha, auto.runOrderCol]);

  const effOrder: DoeModelOrder =
    orderOverride === 'auto' ? comparison?.suggestedOrder ?? 'quadratic' : orderOverride;

  const fit = useMemo(() => {
    if (!activeTable || effFactors.length < 1 || !effResponse) return null;
    return fitDoeModel(activeTable.rows, effFactors, effResponse, effOrder, alpha, auto.runOrderCol);
  }, [activeTable, effFactors, effResponse, effOrder, alpha, auto.runOrderCol]);

  // Point predictor inputs
  const [predInputs, setPredInputs] = useState<Record<string, number>>({});
  const prediction = useMemo(() => {
    if (!fit) return null;
    const vec = fit.factors.map((f) =>
      predInputs[f.name] !== undefined && Number.isFinite(predInputs[f.name])
        ? predInputs[f.name]
        : f.center
    );
    return fit.predictActualWithIntervals(vec, alpha);
  }, [fit, predInputs, alpha]);

  // ---------------- Chart Gallery State ----------------
  const [activeChart, setActiveChart] = useState<ChartRendererKind>('doe_rsm_3d');
  const [xFactor, setXFactor] = useState<string>('');
  const [yFactor, setYFactor] = useState<string>('');
  const [zFactor, setZFactor] = useState<string>('');
  const [codedAxis, setCodedAxis] = useState(false);
  const [azimuth, setAzimuth] = useState(38);
  const [elevation, setElevation] = useState(27);
  const [heldActual, setHeldActual] = useState<Record<string, number>>({});
  const [preset, setPreset] = useState<JournalPreset>('nature');
  const svgRef = useRef<SVGSVGElement>(null);

  const effX = effFactors.includes(xFactor) ? xFactor : effFactors[0] ?? '';
  const effY = effFactors.includes(yFactor) && yFactor !== effX ? yFactor : effFactors.find((f) => f !== effX) ?? effFactors[0] ?? '';
  const effZ = effFactors.includes(zFactor) && zFactor !== effX && zFactor !== effY
    ? zFactor
    : effFactors.find((f) => f !== effX && f !== effY) ?? effFactors[0] ?? '';

  // ---------------- Multi-Response Desirability State ----------------
  const candidateResponses = useMemo(
    () =>
      auto.responseCols.length > 0
        ? auto.responseCols
        : numericCols.filter((c) => !effFactors.includes(c)),
    [auto.responseCols, numericCols, effFactors]
  );

  const [goalConfigs, setGoalConfigs] = useState<Record<string, DesirabilityGoal & { enabled: boolean }>>({});

  const activeGoals: DesirabilityGoal[] = useMemo(() => {
    if (!activeTable) return [];
    const list: DesirabilityGoal[] = [];
    for (let i = 0; i < candidateResponses.length; i++) {
      const col = candidateResponses[i];
      const prof = activeTable.profiles.find((p) => p.name === col);
      const lo = prof?.min ?? 0;
      const hi = prof?.max ?? 100;
      const isMin = /(rsd|cv|lod|loq|current|error|bias|loss|cost|time)/i.test(col);
      const saved = goalConfigs[col];
      const enabled = saved ? saved.enabled : i < 3;
      if (!enabled) continue;
      list.push({
        responseCol: col,
        goal: saved?.goal ?? (isMin ? 'minimize' : 'maximize'),
        lower: saved?.lower ?? lo,
        upper: saved?.upper ?? hi,
        target: saved?.target ?? (lo + hi) / 2,
        weightLow: saved?.weightLow ?? 1,
        weightHigh: saved?.weightHigh ?? 1,
        importance: saved?.importance ?? 3,
      });
    }
    return list;
  }, [activeTable, candidateResponses, goalConfigs]);

  const multiModels = useMemo(() => {
    if (!activeTable || effFactors.length < 1) return [];
    return activeGoals
      .map((g) => {
        const cmp = compareDoeModels(activeTable.rows, effFactors, g.responseCol, alpha, auto.runOrderCol);
        return fitDoeModel(activeTable.rows, effFactors, g.responseCol, cmp.suggestedOrder, alpha, auto.runOrderCol);
      })
      .filter((m): m is NonNullable<typeof m> => m !== null);
  }, [activeTable, effFactors, activeGoals, alpha, auto.runOrderCol]);

  const desirabilitySolutions = useMemo(() => {
    if (multiModels.length === 0 || activeGoals.length === 0) return [];
    return optimiseDesirability(multiModels, activeGoals, 5);
  }, [multiModels, activeGoals]);

  // Handlers for Design Generator
  const handleAddFactor = (presetItem?: Omit<DoeFactorDef, 'id' | 'symbol'>) => {
    const idx = factors.length;
    const base = presetItem ?? {
      name: `Factor_${factorSymbol(idx)}`,
      unit: '',
      type: 'numeric' as const,
      low: -1,
      high: 1,
    };
    setFactors((prev) => [
      ...prev,
      { ...base, id: `f_${Date.now()}_${idx}`, symbol: factorSymbol(idx) },
    ]);
  };

  const handleGenerate = () => {
    const respList = responseText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cfg: DoeDesignConfig = {
      designType,
      factors: factors.map((f, i) => ({ ...f, symbol: factorSymbol(i) })),
      responseNames: respList.length > 0 ? respList : ['Response_1'],
      centerPoints,
      replicates,
      blocks,
      randomise,
      seed,
      ccdAlphaMode,
      fractionP,
      taguchiArray,
      mixtureDegree,
      mixtureTotal,
    };
    const res = generateDoeDesign(cfg);
    setGeneratedPreview(res);
    onNotify(`Generated ${res.designLabel} (${res.totalRuns} runs, blank response cells awaiting real lab input).`);
  };

  const handleAddGeneratedToProject = () => {
    if (!generatedPreview) return;
    onAddWorksheet(generatedPreview.table);
    setShowCellEditor(true);
    setSelectedFactors([]);
    setSelectedResponse('');
  };

  const handleEditCell = (rowIdx: number, col: string, rawVal: string) => {
    if (!activeTable) return;
    const trimmed = rawVal.trim();
    const parsed: string | number | null =
      trimmed === '' ? null : Number.isFinite(Number(trimmed)) ? Number(trimmed) : trimmed;
    const nextRows = activeTable.rows.map((r, i) => (i === rowIdx ? { ...r, [col]: parsed } : r));
    onUpdateWorksheetRows(activeTable.id, nextRows);
  };

  const handleEditPreviewCell = (rowIdx: number, col: string, rawVal: string) => {
    if (!generatedPreview) return;
    const trimmed = rawVal.trim();
    const parsed: string | number | null =
      trimmed === '' ? null : Number.isFinite(Number(trimmed)) ? Number(trimmed) : trimmed;
    const nextRows = generatedPreview.table.rows.map((r, i) => (i === rowIdx ? { ...r, [col]: parsed } : r));
    setGeneratedPreview({
      ...generatedPreview,
      table: {
        ...generatedPreview.table,
        rows: nextRows,
        profiles: profileColumns(generatedPreview.table.columns, nextRows),
      },
    });
  };

  const chartStyle = useMemo(() => {
    const p = JOURNAL_PRESETS[preset];
    return defaultChartStyle({
      title: `${DOE_CHART_CATALOG.flatMap((g) => g.items).find((i) => i.id === activeChart)?.label ?? 'DOE Plot'} — ${effResponse}`,
      xLabel: codedAxis ? `${effX} (coded)` : effX,
      yLabel: activeChart.includes('contour') || activeChart === 'doe_rsm_3d' || activeChart === 'doe_desirability' || activeChart === 'doe_design_space' || activeChart === 'doe_overlay_contour'
        ? (codedAxis ? `${effY} (coded)` : effY)
        : effResponse,
      preset,
      palette: p.palette,
      font: p.font,
      showGrid: p.showGrid,
      fontSize: p.fontSize,
      width: 920,
      height: activeChart === 'doe_rsm_3d' ? 510 : 460,
    });
  }, [preset, activeChart, effResponse, effX, effY, codedAxis]);

  const chartParams = useMemo(
    () => ({
      factorCols: effFactors,
      responseCol: effResponse,
      responseCols: activeGoals.map((g) => g.responseCol),
      goals: activeGoals,
      order: effOrder,
      xFactor: effX,
      yFactor: effY,
      zFactor: effZ,
      coded: codedAxis,
      azimuth,
      elevation,
      heldActual,
      runOrderCol: auto.runOrderCol ?? '',
    }),
    [effFactors, effResponse, activeGoals, effOrder, effX, effY, effZ, codedAxis, azimuth, elevation, heldActual, auto.runOrderCol]
  );

  const handleSaveDoeTables = () => {
    if (!fit || !activeTable) return;
    const built = buildDoeScientificTables(
      fit,
      comparison?.rows,
      desirabilitySolutions.length > 0 ? desirabilitySolutions : undefined,
      activeTable.name
    );
    onSaveGeneratedTables(built);
    onNotify(`Saved ${built.length} DOE publication tables (ANOVA, coefficients, fit, comparison) to project Tables.`);
  };

  const handleSaveCurrentChart = () => {
    if (!activeTable || !effResponse) return;
    const label = DOE_CHART_CATALOG.flatMap((g) => g.items).find((i) => i.id === activeChart)?.label ?? activeChart;
    const spec: RecommendedChartSpec = {
      id: `custom_doe_${activeChart}_${effResponse}_${Date.now()}`,
      renderer: activeChart,
      category: activeChart.startsWith('doe_diag') ? 'diagnostic' : 'optimisation',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: `${label} — ${effResponse} (${effX}${effY && effY !== effX ? ` × ${effY}` : ''})`,
      graphTypeLabel: label,
      variablesText: `${effFactors.join(', ')} → ${effResponse}`,
      calculationsText: fit ? `${fit.order.toUpperCase()} OLS (R² = ${fit.r2.toFixed(4)}, Adj R² = ${fit.adjR2.toFixed(4)})` : '',
      scientificPurpose: `DOE/RSM ${label} generated from ${activeTable.name}.`,
      expectedInterpretation: 'Inspect fitted trends alongside ANOVA lack-of-fit and residual diagnostics; confirm predicted optima experimentally.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: activeTable.id,
      defaultParams: {
        factorCols: effFactors,
        responseCol: effResponse,
        responseCols: activeGoals.map((g) => g.responseCol),
        order: effOrder,
        xFactor: effX,
        yFactor: effY,
        zFactor: effZ,
        coded: codedAxis,
        azimuth,
        elevation,
        runOrderCol: auto.runOrderCol ?? '',
      },
      defaultStyle: chartStyle,
    };
    onSaveCustomChart(spec);
    onNotify(`Saved "${spec.title}" to project Figures.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-slate-200 pb-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx(
              'Analytical Chemistry · DOE & RSM Optimisation',
              'شیمی تجزیه · بهینه‌سازی طراحی آزمایش (DOE) و سطح پاسخ (RSM)'
            )}
          </div>
          <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
            {tx(
              'Design of Experiments & Response Surface Methodology',
              'طراحی آزمایش‌ها (DOE) و روش سطح پاسخ (RSM)'
            )}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeTable
              ? tx(
                  `Active worksheet: ${activeTable.name} (${activeTable.rows.length} runs × ${activeTable.columns.length} cols)`,
                  `کاربرگ فعال: ${activeTable.name} (${activeTable.rows.length} اجرا × ${activeTable.columns.length} ستون)`
                )
              : tx(
                  'No worksheet loaded yet — generate a DOE matrix below or import CSV/Excel data.',
                  'هنوز کاربرگی بارگذاری نشده است — یک ماتریس DOE در پایین بسازید یا فایل CSV/اکسل وارد کنید.'
                )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {fit && (
            <button
              type="button"
              onClick={handleSaveDoeTables}
              className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {tx('Save ANOVA Tables', 'ذخیره جدول‌های ANOVA')}
            </button>
          )}
          {activeTable && (
            <button
              type="button"
              onClick={() => setShowCellEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap shrink-0"
            >
              <Table2 className="w-3.5 h-3.5" />
              {showCellEditor
                ? tx('Hide Data Entry', 'بستن ورود داده')
                : tx('Edit Run Responses', 'ویرایش پاسخ‌های اجرا')}
            </button>
          )}
        </div>
      </div>

      {/* Inline Editable Response Sheet (great for entering measured results into blank DOE matrices) */}
      {showCellEditor && activeTable && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800">
              {tx(
                `Inline Run-Table Editor — ${activeTable.name} (enter measured responses; blank cells stay null)`,
                `ویرایشگر داخلی جدول اجراها — ${activeTable.name} (پاسخ‌های اندازه‌گیری‌شده را وارد کنید؛ خانه‌های خالی null می‌مانند)`
              )}
            </span>
            <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
              {tx(`${activeTable.rows.length} runs`, `${activeTable.rows.length} اجرا`)}
            </span>
          </div>
          <div className="overflow-x-auto max-h-72" dir="ltr">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="px-2 py-1.5 text-left font-mono text-[10.5px] text-slate-500">#</th>
                  {activeTable.columns.map((c) => (
                    <th key={c} className="px-2 py-1.5 text-left font-mono text-[10.5px] text-slate-700 whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeTable.rows.slice(0, 80).map((r, ri) => (
                  <tr key={r.__rowIndex} className="hover:bg-slate-50/70">
                    <td className="px-2 py-1 font-mono text-[10.5px] text-slate-400 tabular-nums">{ri + 1}</td>
                    {activeTable.columns.map((c) => {
                      const val = r[c];
                      return (
                        <td key={c} className="px-1 py-0.5">
                          <input
                            type="text"
                            defaultValue={val === null || val === undefined ? '' : String(val)}
                            onBlur={(e) => handleEditCell(ri, c, e.target.value)}
                            placeholder="—"
                            className="w-24 px-1.5 py-0.5 text-[11px] font-mono tabular-nums border border-transparent hover:border-slate-300 focus:border-blue-600 focus:bg-white rounded bg-transparent focus:outline-none"
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Underline Sub-Tabs */}
      <div className="border-b border-slate-200 flex items-center gap-5 overflow-x-auto">
        {[
          {
            id: 'generator' as const,
            label: tx('1. Design Generator (10 Designs)', '۱. مولد طرح آزمایش (۱۰ طرح)'),
          },
          {
            id: 'anova' as const,
            label: tx('2. Model Comparison & Type-III ANOVA', '۲. مقایسه مدل‌ها و ANOVA نوع III'),
          },
          {
            id: 'charts' as const,
            label: tx('3. RSM & Diagnostic Charts (24)', '۳. نمودارهای RSM و تشخیصی (۲۴)'),
          },
          {
            id: 'desirability' as const,
            label: tx('4. Multi-Response Desirability', '۴. تابع مطلوبیت چندپاسخه'),
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`pb-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'border-blue-700 text-blue-700 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ================= TAB 1: DESIGN GENERATOR ================= */}
      {tab === 'generator' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Design selection & options */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  {tx('Experimental Design Type', 'نوع طرح آزمایشی')}
                </label>
                <select
                  value={designType}
                  onChange={(e) => setDesignType(e.target.value as DoeDesignType)}
                  className="w-full border border-slate-300 rounded-md px-2.5 py-2 text-xs bg-white"
                >
                  {DESIGN_TYPES.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  {DESIGN_TYPES.find((d) => d.id === designType)?.desc}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-600">Centre points</span>
                  <input
                    type="number"
                    min={0}
                    max={12}
                    value={centerPoints}
                    onChange={(e) => setCenterPoints(Math.max(0, Number(e.target.value)))}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">Replicates</span>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={replicates}
                    onChange={(e) => setReplicates(Math.max(1, Number(e.target.value)))}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">Blocks</span>
                  <input
                    type="number"
                    min={1}
                    max={4}
                    value={blocks}
                    onChange={(e) => setBlocks(Math.max(1, Number(e.target.value)))}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">Random seed</span>
                  <input
                    type="number"
                    value={seed}
                    onChange={(e) => setSeed(Number(e.target.value))}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono tabular-nums"
                  />
                </label>
              </div>

              {designType === 'ccd' && (
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-600">CCD Axial Distance (α)</span>
                  <select
                    value={ccdAlphaMode}
                    onChange={(e) => setCcdAlphaMode(e.target.value as 'rotatable' | 'face_centred' | 'inscribed')}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                  >
                    <option value="rotatable">Rotatable (α = (2ᵏ)^¼)</option>
                    <option value="face_centred">Face-Centred CCF (α = 1.0)</option>
                    <option value="inscribed">Inscribed CCI (scaled inside bounds)</option>
                  </select>
                </label>
              )}

              {designType === 'fractional_factorial' && (
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-600">Fraction p in 2^(k − p)</span>
                  <select
                    value={fractionP}
                    onChange={(e) => setFractionP(Number(e.target.value))}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono"
                  >
                    <option value={1}>Half-fraction (p = 1)</option>
                    <option value={2}>Quarter-fraction (p = 2)</option>
                  </select>
                </label>
              )}

              {designType === 'taguchi' && (
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-600">Orthogonal Array</span>
                  <select
                    value={taguchiArray}
                    onChange={(e) => setTaguchiArray(e.target.value as 'L4' | 'L8' | 'L9' | 'L16')}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono"
                  >
                    <option value="L4">L4 (2-level, up to 3 factors)</option>
                    <option value="L8">L8 (2-level, up to 7 factors)</option>
                    <option value="L9">L9 (3-level, up to 4 factors)</option>
                    <option value="L16">L16 (2-level, up to 15 factors)</option>
                  </select>
                </label>
              )}

              {designType === 'mixture' && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-600">Lattice degree (m)</span>
                    <select
                      value={mixtureDegree}
                      onChange={(e) => setMixtureDegree(Number(e.target.value) as 2 | 3)}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono"
                    >
                      <option value={2}>Quadratic (m = 2)</option>
                      <option value={3}>Cubic (m = 3)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600">Total sum</span>
                    <input
                      type="number"
                      value={mixtureTotal}
                      onChange={(e) => setMixtureTotal(Number(e.target.value) || 100)}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono tabular-nums"
                    />
                  </label>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={randomise}
                  onChange={(e) => setRandomise(e.target.checked)}
                  className="accent-blue-700"
                />
                <span>Randomise experimental run order (seeded Fisher–Yates)</span>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-slate-600 font-medium">Response Columns (comma-separated, left blank until measured)</span>
                <input
                  type="text"
                  value={responseText}
                  onChange={(e) => setResponseText(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]"
                />
              </label>

              <button
                type="button"
                onClick={handleGenerate}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-4 py-2 rounded-md"
              >
                <Sliders className="w-3.5 h-3.5" />
                Generate Experimental Design Matrix
              </button>
            </div>

            {/* Factor Definition Table */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900">
                  Experimental Factors ({factors.length})
                </h2>
                <button
                  type="button"
                  onClick={() => handleAddFactor()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Factor
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="border-b border-slate-200 text-[10.5px] font-mono text-slate-500">
                    <tr>
                      <th className="py-1.5 text-left w-8">Code</th>
                      <th className="py-1.5 text-left">Factor Name</th>
                      <th className="py-1.5 text-left w-20">Unit</th>
                      <th className="py-1.5 text-left w-24">Type</th>
                      <th className="py-1.5 text-right w-20">Low (−1)</th>
                      <th className="py-1.5 text-right w-20">High (+1)</th>
                      <th className="py-1.5 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {factors.map((f, idx) => (
                      <tr key={f.id}>
                        <td className="py-1.5 font-mono font-semibold text-blue-700">{factorSymbol(idx)}</td>
                        <td className="py-1.5 pr-2">
                          <input
                            type="text"
                            value={f.name}
                            onChange={(e) =>
                              setFactors((prev) =>
                                prev.map((it) => (it.id === f.id ? { ...it, name: e.target.value } : it))
                              )
                            }
                            className="w-full border border-slate-200 rounded px-2 py-1 text-xs font-mono"
                          />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            type="text"
                            value={f.unit}
                            onChange={(e) =>
                              setFactors((prev) =>
                                prev.map((it) => (it.id === f.id ? { ...it, unit: e.target.value } : it))
                              )
                            }
                            className="w-full border border-slate-200 rounded px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="py-1.5 pr-2">
                          <select
                            value={f.type}
                            onChange={(e) =>
                              setFactors((prev) =>
                                prev.map((it) =>
                                  it.id === f.id
                                    ? {
                                        ...it,
                                        type: e.target.value as 'numeric' | 'categorical',
                                        levels: e.target.value === 'categorical' ? ['Level_1', 'Level_2'] : undefined,
                                      }
                                    : it
                                )
                              )
                            }
                            className="w-full border border-slate-200 rounded px-1 py-1 text-[11px] bg-white"
                          >
                            <option value="numeric">Numeric</option>
                            <option value="categorical">Categorical</option>
                          </select>
                        </td>
                        {f.type === 'numeric' ? (
                          <>
                            <td className="py-1.5 pr-2">
                              <input
                                type="number"
                                step="any"
                                value={f.low}
                                onChange={(e) =>
                                  setFactors((prev) =>
                                    prev.map((it) => (it.id === f.id ? { ...it, low: Number(e.target.value) } : it))
                                  )
                                }
                                className="w-full border border-slate-200 rounded px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 pr-2">
                              <input
                                type="number"
                                step="any"
                                value={f.high}
                                onChange={(e) =>
                                  setFactors((prev) =>
                                    prev.map((it) => (it.id === f.id ? { ...it, high: Number(e.target.value) } : it))
                                  )
                                }
                                className="w-full border border-slate-200 rounded px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                          </>
                        ) : (
                          <td colSpan={2} className="py-1.5 pr-2">
                            <input
                              type="text"
                              value={(f.levels ?? []).join(', ')}
                              onChange={(e) =>
                                setFactors((prev) =>
                                  prev.map((it) =>
                                    it.id === f.id
                                      ? {
                                          ...it,
                                          levels: e.target.value
                                            .split(',')
                                            .map((s) => s.trim())
                                            .filter(Boolean),
                                        }
                                      : it
                                  )
                                )
                              }
                              placeholder="Level A, Level B"
                              className="w-full border border-slate-200 rounded px-2 py-1 text-[11px]"
                            />
                          </td>
                        )}
                        <td className="py-1.5 text-right">
                          <button
                            type="button"
                            disabled={factors.length <= 2}
                            onClick={() => setFactors((prev) => prev.filter((it) => it.id !== f.id))}
                            aria-label={`Remove ${f.name}`}
                            className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
                  Quick-Add Standard EME Factors
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {EME_FACTOR_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => handleAddFactor(p)}
                      className="text-[11px] border border-slate-200 hover:border-blue-400 hover:text-blue-700 bg-slate-50 px-2 py-1 rounded text-slate-700"
                    >
                      + {p.name.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Generated Matrix Preview */}
          {generatedPreview && (
            <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    {generatedPreview.designLabel} — {generatedPreview.totalRuns} runs
                    {generatedPreview.alphaValue !== undefined ? ` (α = ${generatedPreview.alphaValue.toFixed(4)})` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {generatedPreview.resolutionNote} · Response cells are intentionally blank until real measurements are entered.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleAddGeneratedToProject}
                  className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-1.5 rounded-md whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Matrix to Project Worksheets
                </button>
              </div>
              {generatedPreview.warnings.length > 0 && (
                <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 space-y-0.5">
                  {generatedPreview.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-white border-b border-slate-200 sticky top-0">
                    <tr>
                      {generatedPreview.table.columns.map((c) => (
                        <th key={c} className="px-2.5 py-1.5 text-left font-mono text-[10.5px] text-slate-600 whitespace-nowrap">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {generatedPreview.table.rows.map((r, ri) => (
                      <tr key={r.__rowIndex}>
                        {generatedPreview.table.columns.map((c) => {
                          const isResp = r[c] === null;
                          return (
                            <td key={c} className="px-2 py-1 font-mono text-[11px] tabular-nums whitespace-nowrap">
                              {isResp || responseText.includes(c) ? (
                                <input
                                  type="text"
                                  defaultValue={r[c] === null ? '' : String(r[c])}
                                  onBlur={(e) => handleEditPreviewCell(ri, c, e.target.value)}
                                  placeholder="blank"
                                  className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-[11px] bg-slate-50 focus:bg-white focus:border-blue-600 focus:outline-none"
                                />
                              ) : (
                                String(r[c] ?? '—')
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ================= TAB 2: MODEL COMPARISON & ANOVA ================= */}
      {tab === 'anova' && (
        <div className="space-y-5">
          {!activeTable ? (
            <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
              No worksheet loaded. Generate a DOE matrix in Tab 1 (and enter response measurements) or import a CSV/Excel dataset.
            </div>
          ) : (
            <>
              {/* Factor & Response Selection Bar */}
              <div className="bg-white border border-slate-200 rounded-md p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-6 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Model Factors ({effFactors.length} selected)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {numericCols
                      .filter((c) => c !== effResponse)
                      .map((c) => {
                        const checked = effFactors.includes(c);
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => {
                              const next = checked
                                ? effFactors.filter((f) => f !== c)
                                : [...effFactors, c];
                              if (next.length >= 1) setSelectedFactors(next);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                              checked
                                ? 'bg-blue-700 border-blue-700 text-white'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {c}
                          </button>
                        );
                      })}
                  </div>
                </div>
                <label className="lg:col-span-3 space-y-1 text-xs">
                  <span className="font-semibold text-slate-800">Response Variable</span>
                  <select
                    value={effResponse}
                    onChange={(e) => setSelectedResponse(e.target.value)}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]"
                  >
                    {numericCols.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="lg:col-span-2 space-y-1 text-xs">
                  <span className="font-semibold text-slate-800">Model Order</span>
                  <select
                    value={orderOverride}
                    onChange={(e) => setOrderOverride(e.target.value as DoeModelOrder | 'auto')}
                    className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white text-xs"
                  >
                    <option value="auto">Auto ({comparison?.suggestedOrder ?? 'quadratic'})</option>
                    <option value="linear">Linear</option>
                    <option value="2fi">2FI (Interactions)</option>
                    <option value="quadratic">Quadratic (RSM)</option>
                    <option value="cubic">Cubic</option>
                  </select>
                </label>
                <label className="lg:col-span-1 space-y-1 text-xs">
                  <span className="font-semibold text-slate-800">α</span>
                  <select
                    value={alpha}
                    onChange={(e) => setAlpha(Number(e.target.value))}
                    className="w-full border border-slate-300 rounded px-1.5 py-1.5 bg-white font-mono text-[11px]"
                  >
                    <option value={0.05}>0.05</option>
                    <option value={0.01}>0.01</option>
                    <option value={0.1}>0.10</option>
                  </select>
                </label>
              </div>

              {!fit ? (
                <div className="bg-amber-50 border border-amber-200 rounded-md p-5 text-xs text-amber-900">
                  Unable to fit regression model for <strong>{effResponse || 'selected response'}</strong> — verify that sufficient non-missing numeric response measurements exist (click <strong>Edit Run Responses</strong> above to enter laboratory measurements).
                </div>
              ) : (
                <>
                  {/* Warnings / Suitability banner */}
                  {fit.warnings.length > 0 && (
                    <div className="bg-amber-50 border border-amber-200 rounded-md p-3.5 text-xs text-amber-900 space-y-1">
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Model Diagnostics &amp; Suitability Warnings</span>
                      </div>
                      {fit.warnings.map((w, i) => (
                        <div key={i} className="text-[11.5px]">• {w}</div>
                      ))}
                    </div>
                  )}

                  {/* Fit Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                    {[
                      { label: 'Model R²', value: fit.r2.toFixed(4) },
                      { label: 'Adj. R²', value: fit.adjR2.toFixed(4) },
                      { label: 'Pred. R²', value: Number.isFinite(fit.predR2) ? fit.predR2.toFixed(4) : '—' },
                      { label: 'RMSE', value: fit.rmse.toFixed(3) },
                      { label: 'CV (%)', value: Number.isFinite(fit.cvPct) ? `${fit.cvPct.toFixed(2)}%` : '—' },
                      { label: 'Adeq. Prec.', value: Number.isFinite(fit.adequatePrecision) ? fit.adequatePrecision.toFixed(2) : '—' },
                      { label: 'Model p', value: fit.modelP !== null ? formatP(fit.modelP) : '—' },
                      { label: 'LOF p', value: fit.lofP !== null ? formatP(fit.lofP) : 'n/a' },
                    ].map((m) => (
                      <div key={m.label} className="bg-white border border-slate-200 rounded-md px-3 py-2.5">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{m.label}</div>
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">{m.value}</div>
                      </div>
                    ))}
                  </div>

                  {/* Equations (Coded vs Actual explicitly separated) */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-white border border-slate-200 rounded-md p-4 space-y-1">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-blue-700">
                        Regression Equation — Coded Factors [−1, +1]
                      </div>
                      <p className="font-mono text-[11.5px] text-slate-900 break-words leading-relaxed">
                        {fit.codedEquation}
                      </p>
                      <p className="text-[10.5px] text-slate-500">
                        Use coded coefficients to compare relative factor magnitudes directly.
                      </p>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md p-4 space-y-1">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-slate-600">
                        Regression Equation — Actual Engineering Units
                      </div>
                      <p className="font-mono text-[11.5px] text-slate-900 break-words leading-relaxed">
                        {fit.actualEquation}
                      </p>
                      <p className="text-[10.5px] text-slate-500">
                        Valid strictly within observed experimental bounds (do not extrapolate).
                      </p>
                    </div>
                  </div>

                  {/* Smart Model Comparison Table */}
                  {comparison && (
                    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <h2 className="text-xs font-semibold text-slate-900">
                          Sequential Model Comparison (Linear vs 2FI vs Quadratic vs Cubic)
                        </h2>
                        <span className="text-[10.5px] font-mono text-slate-500">
                          Parsimonious selection (Pred R², Adj R², LOF, AICc, aliasing)
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead className="border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                            <tr>
                              <th className="px-3 py-2 text-left">Model</th>
                              <th className="px-3 py-2 text-right">p</th>
                              <th className="px-3 py-2 text-right">Seq. p</th>
                              <th className="px-3 py-2 text-right">LOF p</th>
                              <th className="px-3 py-2 text-right">R²</th>
                              <th className="px-3 py-2 text-right">Adj R²</th>
                              <th className="px-3 py-2 text-right">Pred R²</th>
                              <th className="px-3 py-2 text-right">AICc</th>
                              <th className="px-3 py-2 text-left">Assessment</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                            {comparison.rows.map((r) => (
                              <tr
                                key={r.order}
                                onClick={() => r.fitable && setOrderOverride(r.order)}
                                className={`${r.fitable ? 'cursor-pointer hover:bg-slate-50' : 'opacity-60'} ${
                                  effOrder === r.order ? 'bg-blue-50/60' : ''
                                }`}
                              >
                                <td className="px-3 py-2 font-sans font-medium text-slate-900">{r.label}</td>
                                <td className="px-3 py-2 text-right">{r.p}</td>
                                <td className="px-3 py-2 text-right">{r.seqP !== null ? formatP(r.seqP) : '—'}</td>
                                <td className="px-3 py-2 text-right">{r.lofP !== null ? formatP(r.lofP) : '—'}</td>
                                <td className="px-3 py-2 text-right">{r.r2 !== null ? r.r2.toFixed(4) : '—'}</td>
                                <td className="px-3 py-2 text-right">{r.adjR2 !== null ? r.adjR2.toFixed(4) : '—'}</td>
                                <td className="px-3 py-2 text-right">{r.predR2 !== null && Number.isFinite(r.predR2) ? r.predR2.toFixed(4) : '—'}</td>
                                <td className="px-3 py-2 text-right">{r.aicc !== null && Number.isFinite(r.aicc) ? r.aicc.toFixed(1) : '—'}</td>
                                <td className="px-3 py-2 font-sans text-[11px]">
                                  <span
                                    className={
                                      r.status === 'suggested'
                                        ? 'text-emerald-700 font-semibold'
                                        : r.status === 'aliased' || r.status === 'overfit'
                                        ? 'text-amber-700 font-semibold'
                                        : 'text-slate-600'
                                    }
                                  >
                                    {r.status.toUpperCase()}
                                  </span>
                                  <span className="text-slate-500 ml-1.5">{r.rationale}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Type-III ANOVA Table */}
                  <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <h2 className="text-xs font-semibold text-slate-900">
                        Type-III ANOVA Table — {fit.responseCol} ({fit.order.toUpperCase()} model, n = {fit.n})
                      </h2>
                      <span className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                        PRESS = {Number.isFinite(fit.press) ? fit.press.toFixed(2) : '—'} · BIC = {fit.bic.toFixed(1)}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                          <tr>
                            <th className="px-3 py-2 text-left">Source</th>
                            <th className="px-3 py-2 text-right">Sum of Squares</th>
                            <th className="px-3 py-2 text-right">df</th>
                            <th className="px-3 py-2 text-right">Mean Square</th>
                            <th className="px-3 py-2 text-right">F-value</th>
                            <th className="px-3 py-2 text-right">p-value</th>
                            <th className="px-3 py-2 text-right">% Contrib.</th>
                            <th className="px-3 py-2 text-left">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                          {fit.anova.map((r, i) => (
                            <tr
                              key={i}
                              className={
                                r.kind === 'model' || r.kind === 'total'
                                  ? 'bg-slate-50/80 font-semibold'
                                  : r.kind === 'lof' && r.significant === 'significant'
                                  ? 'bg-amber-50/70'
                                  : ''
                              }
                            >
                              <td className="px-3 py-1.5 font-sans text-slate-900">{r.source}</td>
                              <td className="px-3 py-1.5 text-right">{r.ss.toFixed(3)}</td>
                              <td className="px-3 py-1.5 text-right">{r.df}</td>
                              <td className="px-3 py-1.5 text-right">{Number.isFinite(r.ms) ? r.ms.toFixed(3) : '—'}</td>
                              <td className="px-3 py-1.5 text-right">{r.fValue !== null ? r.fValue.toFixed(2) : '—'}</td>
                              <td className="px-3 py-1.5 text-right">{r.pValue !== null ? formatP(r.pValue) : '—'}</td>
                              <td className="px-3 py-1.5 text-right">{r.pctContribution !== null ? `${r.pctContribution.toFixed(1)}%` : '—'}</td>
                              <td className="px-3 py-1.5 font-sans text-[11px]">
                                {r.kind === 'lof'
                                  ? r.significant === 'significant'
                                    ? <span className="text-amber-700 font-semibold">Significant LOF</span>
                                    : r.significant === 'not_significant'
                                    ? <span className="text-emerald-700">Not significant (good)</span>
                                    : '—'
                                  : r.significant === 'significant'
                                  ? <span className="text-blue-700 font-semibold">Significant</span>
                                  : r.significant === 'borderline'
                                  ? <span className="text-amber-700">Borderline</span>
                                  : r.significant === 'not_significant'
                                  ? <span className="text-slate-400">NS</span>
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Coded & Actual Coefficients Table */}
                  <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                      <h2 className="text-xs font-semibold text-slate-900">
                        Regression Coefficients (Coded [−1, +1] &amp; Actual Units) + VIF
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                          <tr>
                            <th className="px-3 py-2 text-left">Term</th>
                            <th className="px-3 py-2 text-right">Coded β</th>
                            <th className="px-3 py-2 text-right">Effect (2β)</th>
                            <th className="px-3 py-2 text-right">SE</th>
                            <th className="px-3 py-2 text-right">t-value</th>
                            <th className="px-3 py-2 text-right">p-value</th>
                            <th className="px-3 py-2 text-right">95% CI (Coded)</th>
                            <th className="px-3 py-2 text-right">VIF</th>
                            <th className="px-3 py-2 text-right">Actual β</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                          {fit.coefficients.map((c) => (
                            <tr key={c.shortLabel}>
                              <td className="px-3 py-1.5 font-sans text-slate-900">{c.term}</td>
                              <td className="px-3 py-1.5 text-right">{c.codedBeta.toFixed(4)}</td>
                              <td className="px-3 py-1.5 text-right">{c.effect !== null ? c.effect.toFixed(4) : '—'}</td>
                              <td className="px-3 py-1.5 text-right">{c.se.toFixed(4)}</td>
                              <td className="px-3 py-1.5 text-right">{Number.isFinite(c.tValue) ? c.tValue.toFixed(2) : '—'}</td>
                              <td className="px-3 py-1.5 text-right">{Number.isFinite(c.pValue) ? formatP(c.pValue) : '—'}</td>
                              <td className="px-3 py-1.5 text-right">[{c.ciLow.toFixed(2)}, {c.ciHigh.toFixed(2)}]</td>
                              <td className={`px-3 py-1.5 text-right ${c.vif !== null && c.vif > 10 ? 'text-amber-700 font-semibold' : ''}`}>
                                {c.vif !== null && Number.isFinite(c.vif) ? c.vif.toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right">{c.actualBeta !== null ? c.actualBeta.toFixed(5) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* Interactive Point Predictor */}
                  <section className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-900">
                      Model Confirmation / Point Prediction (with 95% CI &amp; 95% Prediction Interval)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 items-end">
                      {fit.factors.map((f) => (
                        <label key={f.name} className="space-y-1 text-xs">
                          <span className="text-[11px] font-mono text-slate-600 block truncate">
                            {f.name} [{f.min}–{f.max}]
                          </span>
                          <input
                            type="number"
                            step="any"
                            value={predInputs[f.name] ?? f.center}
                            onChange={(e) =>
                              setPredInputs((p) => ({ ...p, [f.name]: Number(e.target.value) }))
                            }
                            className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono text-xs tabular-nums"
                          />
                        </label>
                      ))}
                      {prediction && (
                        <div className="col-span-2 bg-slate-50 border border-slate-200 rounded px-3 py-2 font-mono text-[11px] tabular-nums">
                          <div className="text-slate-900 font-semibold">
                            ŷ = {prediction.predicted.toFixed(3)} ({fit.responseCol})
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            95% CI: [{prediction.ciLow.toFixed(2)}, {prediction.ciHigh.toFixed(2)}] · 95% PI: [{prediction.piLow.toFixed(2)}, {prediction.piHigh.toFixed(2)}]
                          </div>
                          {prediction.extrapolated && (
                            <div className="text-red-700 font-sans font-semibold mt-0.5">
                              Warning: Outside experimental design space (extrapolation).
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ================= TAB 3: 24 VECTOR DOE/RSM CHARTS ================= */}
      {tab === 'charts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left catalog */}
          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-md p-3 space-y-4">
            {DOE_CHART_CATALOG.map((grp) => (
              <div key={grp.group} className="space-y-1">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400 px-1">
                  {locale === 'fa' ? grp.groupFa : grp.group}
                </div>
                {grp.items.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setActiveChart(it.id)}
                    className={`w-full text-start px-2.5 py-1.5 rounded text-xs transition-colors ${
                      activeChart === it.id
                        ? 'bg-blue-50 text-blue-800 font-semibold border border-blue-200'
                        : 'text-slate-700 hover:bg-slate-100 border border-transparent'
                    }`}
                  >
                    {locale === 'fa' ? it.labelFa : it.label}
                  </button>
                ))}
              </div>
            ))}
          </div>

          {/* Right interactive canvas */}
          <div className="lg:col-span-9 space-y-4">
            <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap items-end gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] font-mono text-slate-500">{tx('Response', 'پاسخ')}</span>
                <select
                  value={effResponse}
                  onChange={(e) => setSelectedResponse(e.target.value)}
                  className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                >
                  {numericCols.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] font-mono text-slate-500">{tx('X Factor', 'عامل X')}</span>
                <select
                  value={effX}
                  onChange={(e) => setXFactor(e.target.value)}
                  className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                >
                  {effFactors.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              {effFactors.length >= 2 && (
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] font-mono text-slate-500">{tx('Y Factor', 'عامل Y')}</span>
                  <select
                    value={effY}
                    onChange={(e) => setYFactor(e.target.value)}
                    className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                  >
                    {effFactors.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
              )}
              {activeChart === 'doe_cube' && effFactors.length >= 3 && (
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] font-mono text-slate-500">{tx('Z Factor', 'عامل Z')}</span>
                  <select
                    value={effZ}
                    onChange={(e) => setZFactor(e.target.value)}
                    className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                  >
                    {effFactors.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] font-mono text-slate-500">{tx('Style Preset', 'قالب نمودار')}</span>
                <select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as JournalPreset)}
                  className="border border-slate-300 rounded px-2 py-1 bg-white text-[11px]"
                >
                  {(Object.keys(JOURNAL_PRESETS) as JournalPreset[]).map((k) => (
                    <option key={k} value={k}>{JOURNAL_PRESETS[k].label}</option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 py-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={codedAxis}
                  onChange={(e) => setCodedAxis(e.target.checked)}
                  className="accent-blue-700"
                />
                <span className="text-[11px] font-mono">{tx('Coded [−1, +1]', 'کدشده [−1, +1]')}</span>
              </label>
            </div>

            {activeChart === 'doe_rsm_3d' && (
              <div className="bg-slate-50 border border-slate-200 rounded-md px-4 py-2.5 flex flex-wrap items-center gap-5 text-xs">
                <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                  <RotateCw className="w-3.5 h-3.5 text-blue-700" />
                  <span>{tx('3D Camera:', 'دوربین سه‌بعدی:')}</span>
                </div>
                <label className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span>{tx(`Azimuth ${azimuth}°`, `آزیموت ${azimuth}°`)}</span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={azimuth}
                    onChange={(e) => setAzimuth(Number(e.target.value))}
                    className="w-32 accent-blue-700"
                  />
                </label>
                <label className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                  <span>{tx(`Elevation ${elevation}°`, `ارتفاع ${elevation}°`)}</span>
                  <input
                    type="range"
                    min={10}
                    max={65}
                    value={elevation}
                    onChange={(e) => setElevation(Number(e.target.value))}
                    className="w-28 accent-blue-700"
                  />
                </label>
              </div>
            )}

            {/* Held-factor sliders for 3+ factor RSM plots */}
            {fit && fit.factors.length >= 3 && (activeChart === 'doe_rsm_3d' || activeChart === 'doe_contour_2d' || activeChart === 'doe_desirability' || activeChart === 'doe_overlay_contour') && (
              <div className="bg-slate-50 border border-slate-200 rounded-md px-4 py-2 flex flex-wrap items-center gap-4 text-[11px] font-mono">
                <span className="text-slate-500">Held constant:</span>
                {fit.factors
                  .filter((f) => f.name !== effX && f.name !== effY)
                  .map((f) => {
                    const cur = heldActual[f.name] ?? f.center;
                    return (
                      <label key={f.name} className="flex items-center gap-2 tabular-nums">
                        <span className="text-slate-700">{f.name} = {cur.toFixed(2)}</span>
                        <input
                          type="range"
                          min={f.min}
                          max={f.max}
                          step={(f.max - f.min) / 40 || 0.1}
                          value={cur}
                          onChange={(e) =>
                            setHeldActual((prev) => ({ ...prev, [f.name]: Number(e.target.value) }))
                          }
                          className="w-28 accent-blue-700"
                        />
                      </label>
                    );
                  })}
              </div>
            )}

            {/* Live Pure Vector SVG */}
            <div className="bg-white border border-slate-200 rounded-md p-3 overflow-hidden">
              <DoeChartSvg
                renderer={activeChart}
                table={activeTable ?? undefined}
                rows={activeTable?.rows ?? []}
                params={chartParams}
                style={chartStyle}
                precomputedFit={fit}
                svgRef={svgRef}
              />
            </div>

            {/* Export / Save Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-[11px] text-slate-500">
                {tx('Pure vector SVG · Basis:', 'SVG برداری خالص · مبنا:')}{' '}
                <strong>
                  {codedAxis
                    ? tx('Coded [−1, +1]', 'کدشده [−1, +1]')
                    : tx('Actual units', 'واحدهای واقعی')}
                </strong>{' '}
                · {tx('Model:', 'مدل:')} <strong>{effOrder.toUpperCase()}</strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveCurrentChart}
                  className="inline-flex items-center gap-1 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 px-2.5 py-1.5 rounded font-medium whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" /> {tx('Save to Figures', 'ذخیره در نمودارها')}
                </button>
                <button
                  type="button"
                  onClick={() => svgRef.current && exportSvgFile(svgRef.current, `${activeChart}_${effResponse}`)}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 rounded whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" /> SVG
                </button>
                <button
                  type="button"
                  onClick={() => svgRef.current && exportPngFile(svgRef.current, `${activeChart}_${effResponse}`, 300)}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 rounded whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" /> PNG (300 DPI)
                </button>
                <button
                  type="button"
                  onClick={() => svgRef.current && exportChartPdfFile(svgRef.current, `${activeChart}_${effResponse}`, chartStyle.title)}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 rounded whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: MULTI-RESPONSE DESIRABILITY ================= */}
      {tab === 'desirability' && (
        <div className="space-y-5">
          <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Model-Predicted Optimum:</strong> All Derringer–Suich solutions are constrained strictly inside the observed factor domain and require independent laboratory confirmation runs before acceptance.
            </span>
          </div>

          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
              Response Optimisation Criteria (Derringer–Suich Composite Desirability D)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">Include</th>
                    <th className="px-3 py-2 text-left">Response</th>
                    <th className="px-3 py-2 text-left">Goal</th>
                    <th className="px-3 py-2 text-right">Lower</th>
                    <th className="px-3 py-2 text-right">Target</th>
                    <th className="px-3 py-2 text-right">Upper</th>
                    <th className="px-3 py-2 text-right">Importance (1–5)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidateResponses.map((col, idx) => {
                    const prof = activeTable?.profiles.find((p) => p.name === col);
                    const defLo = prof?.min ?? 0;
                    const defHi = prof?.max ?? 100;
                    const isMin = /(rsd|cv|lod|loq|current|error|bias|loss|cost|time)/i.test(col);
                    const cur = goalConfigs[col] ?? {
                      enabled: idx < 3,
                      responseCol: col,
                      goal: isMin ? 'minimize' : 'maximize',
                      lower: defLo,
                      upper: defHi,
                      target: (defLo + defHi) / 2,
                      weightLow: 1,
                      weightHigh: 1,
                      importance: 3,
                    };
                    const update = (patch: Partial<typeof cur>) =>
                      setGoalConfigs((prev) => ({ ...prev, [col]: { ...cur, ...patch } }));
                    return (
                      <tr key={col}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={cur.enabled}
                            onChange={(e) => update({ enabled: e.target.checked })}
                            className="accent-blue-700"
                          />
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] font-medium text-slate-900">{col}</td>
                        <td className="px-3 py-2">
                          <select
                            value={cur.goal}
                            onChange={(e) => update({ goal: e.target.value as DesirabilityGoal['goal'] })}
                            className="border border-slate-300 rounded px-2 py-1 text-[11px] bg-white"
                          >
                            <option value="maximize">Maximize</option>
                            <option value="minimize">Minimize</option>
                            <option value="target">Target</option>
                            <option value="in_range">In Range</option>
                          </select>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            step="any"
                            value={cur.lower}
                            onChange={(e) => update({ lower: Number(e.target.value) })}
                            className="w-20 border border-slate-200 rounded px-1.5 py-1 text-right font-mono tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            step="any"
                            disabled={cur.goal !== 'target'}
                            value={cur.target ?? (cur.lower + cur.upper) / 2}
                            onChange={(e) => update({ target: Number(e.target.value) })}
                            className="w-20 border border-slate-200 rounded px-1.5 py-1 text-right font-mono tabular-nums disabled:opacity-40"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            step="any"
                            value={cur.upper}
                            onChange={(e) => update({ upper: Number(e.target.value) })}
                            className="w-20 border border-slate-200 rounded px-1.5 py-1 text-right font-mono tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <select
                            value={cur.importance}
                            onChange={(e) => update({ importance: Number(e.target.value) })}
                            className="border border-slate-200 rounded px-2 py-1 font-mono text-[11px] bg-white"
                          >
                            {[1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {desirabilitySolutions.length > 0 && (
            <>
              <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-700" />
                    Top Ranked Compromise Solutions (Predicted — Unconfirmed)
                  </h2>
                  <button
                    type="button"
                    onClick={handleSaveDoeTables}
                    className="text-[11px] font-medium text-blue-700 hover:text-blue-900"
                  >
                    Save Solutions Table
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                    <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                      <tr>
                        <th className="px-3 py-2 text-left">Rank</th>
                        {effFactors.map((f) => (
                          <th key={f} className="px-3 py-2 text-right">{f}</th>
                        ))}
                        {activeGoals.map((g) => (
                          <th key={g.responseCol} className="px-3 py-2 text-right">ŷ {g.responseCol}</th>
                        ))}
                        <th className="px-3 py-2 text-right">Composite D</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {desirabilitySolutions.map((sol) => (
                        <tr key={sol.rank} className={sol.rank === 1 ? 'bg-emerald-50/50 font-semibold' : ''}>
                          <td className="px-3 py-2 font-sans">
                            #{sol.rank}{' '}
                            {sol.rank === 1 && (
                              <CheckCircle2 className="w-3 h-3 text-emerald-700 inline ml-0.5" />
                            )}
                          </td>
                          {effFactors.map((f) => (
                            <td key={f} className="px-3 py-2 text-right">
                              {sol.actualFactors[f]?.toFixed(2) ?? '—'}
                            </td>
                          ))}
                          {sol.responses.map((rr) => (
                            <td key={rr.responseCol} className="px-3 py-2 text-right">
                              {rr.predicted.toFixed(2)}{' '}
                              <span className="text-[10px] text-slate-400">
                                (d={rr.individualDesirability.toFixed(2)})
                              </span>
                            </td>
                          ))}
                          <td className="px-3 py-2 text-right text-emerald-700">
                            {sol.compositeDesirability.toFixed(4)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {effFactors.length >= 2 && (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-200 rounded-md p-3">
                    <DoeChartSvg
                      renderer="doe_desirability"
                      table={activeTable ?? undefined}
                      rows={activeTable?.rows ?? []}
                      params={chartParams}
                      style={defaultChartStyle({
                        title: `Composite Desirability Surface D (${effX} × ${effY})`,
                        xLabel: effX,
                        yLabel: effY,
                        width: 820,
                        height: 440,
                      })}
                    />
                  </div>
                  <div className="bg-white border border-slate-200 rounded-md p-3">
                    <DoeChartSvg
                      renderer="doe_overlay_contour"
                      table={activeTable ?? undefined}
                      rows={activeTable?.rows ?? []}
                      params={chartParams}
                      style={defaultChartStyle({
                        title: `Overlay Sweet-Spot Plot (${effX} × ${effY})`,
                        xLabel: effX,
                        yLabel: effY,
                        width: 820,
                        height: 440,
                      })}
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
