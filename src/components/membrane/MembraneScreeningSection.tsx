import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookmarkPlus, CheckCircle2, Download, Table2 } from 'lucide-react';
import type { DataTableAsset, RecommendedChartSpec, ScientificTableOutput } from '../../core/types';
import type { MembraneFormulation, MultiplicityCorrection } from '../../core/membrane/types';
import {
  isDesLabel,
  PREDEFINED_GEL_ORDER,
  resolveMembraneColor,
  sortMembraneLabels,
} from '../../core/membrane/membraneLibrary';
import {
  runMembraneScreening,
  type MembraneScreeningResult,
  type ScreeningMethodMode,
} from '../../core/membrane/membraneStats';
import {
  MembraneScreeningSvg,
  type ErrorBarKind,
  type MembranePlotKind,
} from '../charts/MembraneCharts';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../../core/export/exporters';
import { formatP } from '../../core/viz/palettes';
import { useI18n } from '../../core/i18n/I18nContext';

interface MembraneScreeningSectionProps {
  table: DataTableAsset | null;
  library: MembraneFormulation[];
  defaultMembraneCol?: string;
  defaultResponseCol?: string;
  defaultAnalyteCol?: string;
  defaultBatchCol?: string;
  onUpdateMapping: (patch: { membraneCol?: string; recoveryCol?: string }) => void;
  onScreeningComputed?: (res: MembraneScreeningResult | null) => void;
  onSaveTable: (tbl: ScientificTableOutput) => void;
  onSaveFigure: (spec: RecommendedChartSpec) => void;
  onSelectMembraneByName: (label: string) => void;
  onOpenImport: () => void;
  onNotify: (msg: string) => void;
}

export const MembraneScreeningSection: React.FC<MembraneScreeningSectionProps> = ({
  table,
  library,
  defaultMembraneCol,
  defaultResponseCol,
  defaultAnalyteCol,
  defaultBatchCol,
  onUpdateMapping,
  onSaveTable,
  onSaveFigure,
  onSelectMembraneByName,
  onOpenImport,
  onNotify,
}) => {
  const { tx } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);

  const catCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'categorical' || p.kind === 'binary' || p.kind === 'text') && p.uniqueCount >= 2 && p.uniqueCount <= 40)
      .map((p) => p.name);
  }, [table]);

  const numCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 2)
      .map((p) => p.name);
  }, [table]);

  const [groupCol, setGroupCol] = useState(defaultMembraneCol ?? '');
  const [responseCol, setResponseCol] = useState(defaultResponseCol ?? '');
  const [analyteFilter, setAnalyteFilter] = useState('__all__');
  const [batchFilter, setBatchFilter] = useState('__all__');
  const [subset, setSubset] = useState<'all' | 'gel12' | 'des' | 'gel_vs_des'>('all');
  const [methodMode, setMethodMode] = useState<ScreeningMethodMode>('auto');
  const [correction, setCorrection] = useState<MultiplicityCorrection>('holm');
  const [plotKind, setPlotKind] = useState<MembranePlotKind>('bar');
  const [errorBarMode, setErrorBarMode] = useState<ErrorBarKind>('sd');
  const [showPoints, setShowPoints] = useState(true);
  const [showCld, setShowCld] = useState(true);
  const [classicFrame, setClassicFrame] = useState(true);
  const [customTitle, setCustomTitle] = useState('');
  const [customXLabel, setCustomXLabel] = useState('');
  const [customYLabel, setCustomYLabel] = useState('');
  const [showOnlySigPairs, setShowOnlySigPairs] = useState(false);

  const effGroupCol = catCols.includes(groupCol)
    ? groupCol
    : defaultMembraneCol && catCols.includes(defaultMembraneCol)
    ? defaultMembraneCol
    : catCols[0] ?? '';

  const effRespCol = numCols.includes(responseCol)
    ? responseCol
    : defaultResponseCol && numCols.includes(defaultResponseCol)
    ? defaultResponseCol
    : numCols[0] ?? '';

  const analyteValues = useMemo(() => {
    if (!table || !defaultAnalyteCol || !table.columns.includes(defaultAnalyteCol)) return [];
    return Array.from(new Set(table.rows.map((r) => String(r[defaultAnalyteCol] ?? '').trim()).filter(Boolean)));
  }, [table, defaultAnalyteCol]);

  const batchValues = useMemo(() => {
    if (!table || !defaultBatchCol || !table.columns.includes(defaultBatchCol)) return [];
    return Array.from(new Set(table.rows.map((r) => String(r[defaultBatchCol] ?? '').trim()).filter(Boolean)));
  }, [table, defaultBatchCol]);

  const screening = useMemo(() => {
    if (!table || !effGroupCol || !effRespCol) return null;
    const gelSet = new Set(PREDEFINED_GEL_ORDER.map((n) => n.toLowerCase()));
    const map = new Map<string, { values: number[]; rowIndices: number[] }>();
    let missingCount = 0;

    for (const r of table.rows) {
      if (analyteFilter !== '__all__' && defaultAnalyteCol && String(r[defaultAnalyteCol] ?? '').trim() !== analyteFilter) continue;
      if (batchFilter !== '__all__' && defaultBatchCol && String(r[defaultBatchCol] ?? '').trim() !== batchFilter) continue;
      const gRaw = r[effGroupCol];
      if (gRaw === null || gRaw === undefined) continue;
      const labelOrig = String(gRaw).trim();
      if (!labelOrig) continue;

      const isDes = isDesLabel(labelOrig, library);
      if (subset === 'gel12' && !gelSet.has(labelOrig.toLowerCase().replace(/\s*\/\s*/g, '/'))) continue;
      if (subset === 'des' && !isDes) continue;

      const key =
        subset === 'gel_vs_des'
          ? isDes
            ? 'DES-Modified Membranes'
            : 'Conventional Gel Membranes'
          : labelOrig;

      const y = r[effRespCol];
      if (typeof y !== 'number' || !Number.isFinite(y)) {
        missingCount++;
        continue;
      }
      const entry = map.get(key) ?? { values: [], rowIndices: [] };
      entry.values.push(y);
      entry.rowIndices.push(r.__rowIndex);
      map.set(key, entry);
    }

    const sortedLabels = sortMembraneLabels(Array.from(map.keys()), library);
    if (sortedLabels.length === 0) return null;

    const groups = sortedLabels.map((label, i) => ({
      label,
      values: map.get(label)!.values,
      rowIndices: map.get(label)!.rowIndices,
      color:
        label === 'DES-Modified Membranes'
          ? '#4674a6'
          : label === 'Conventional Gel Membranes'
          ? '#a4c0a8'
          : resolveMembraneColor(label, library, i),
      isDes: label === 'DES-Modified Membranes' || isDesLabel(label, library),
    }));

    return runMembraneScreening({
      groups,
      responseCol: effRespCol,
      groupCol: effGroupCol,
      missingCount,
      methodMode,
      correction,
      alpha: 0.05,
    });
  }, [table, effGroupCol, effRespCol, analyteFilter, batchFilter, defaultAnalyteCol, defaultBatchCol, subset, library, methodMode, correction]);

  if (!table) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-2.5">
        <div className="text-sm font-semibold text-slate-900">
          {tx('Membrane Screening Dashboard — Awaiting Experimental Dataset', 'داشبورد غربالگری غشا — در انتظار مجموعه‌داده')}
        </div>
        <p className="text-xs text-slate-500 max-w-lg mx-auto">
          {tx(
            'Upload an Excel (.xlsx/.ods) or CSV file containing a membrane formulation column (e.g., AG, AG/AA, …, AG/PA/urea, DES1, DES3) and replicate measurements (recovery %, enrichment factor, signal intensity, etc.).',
            'یک فایل اکسل یا CSV شامل ستون فرمولاسیون غشا و تکرارهای آزمایشگاهی وارد کنید.'
          )}
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-2 rounded-md"
        >
          {tx('Import CSV / Excel', 'ورود CSV / اکسل')}
        </button>
      </div>
    );
  }

  const effTitle = customTitle || (subset === 'gel12' ? `Gel-Based Membrane Screening — ${effRespCol}` : subset === 'gel_vs_des' ? `Conventional Gel vs. DES-Modified Membranes — ${effRespCol}` : `Membrane Screening — ${effRespCol}`);
  const effX = customXLabel || (subset === 'gel12' ? 'Gel-based membranes' : effGroupCol);
  const effY = customYLabel || effRespCol;

  const handleSaveSummaryTable = () => {
    if (!screening) return;
    onSaveTable({
      id: `mem_screen_${table.id}_${effRespCol}_${Date.now()}`,
      title: `Membrane Screening Summary — ${effRespCol}`,
      subtitle: `${table.name} · Method: ${screening.appliedMode} (${screening.correction})`,
      footnote: `n = ${screening.totalN} total observations (${screening.missingCount} missing). ${screening.recommendationReason} Shared CLD letters indicate no statistically significant difference at α = 0.05.`,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: ['Formulation', 'n', 'Mean', 'SD', 'SEM', 'RSD%', '95% CI', 'Median', 'IQR', 'Shapiro–Wilk p', 'CLD'],
      numericColIndices: [1, 2, 3, 4, 5, 7, 8, 9],
      rows: screening.groups.map((g) => [
        g.label,
        g.stats.n,
        g.stats.mean.toFixed(3),
        g.stats.n >= 2 ? g.stats.sd.toFixed(3) : '—',
        g.stats.n >= 2 ? g.stats.sem.toFixed(3) : '—',
        g.stats.n >= 2 && Number.isFinite(g.stats.rsd) ? g.stats.rsd.toFixed(2) : '—',
        g.stats.n >= 2 ? `[${g.stats.ci95Low.toFixed(2)}, ${g.stats.ci95High.toFixed(2)}]` : '—',
        g.stats.median.toFixed(3),
        g.stats.iqr.toFixed(3),
        Number.isFinite(g.stats.shapiroP) ? g.stats.shapiroP.toFixed(4) : '—',
        g.cld || '—',
      ]),
    });
    onNotify(tx('Saved screening summary table to Project Tables.', 'جدول خلاصه غربالگری در جداول پروژه ذخیره شد.'));
  };

  const handleSaveToStudio = () => {
    if (!screening) return;
    const renderer =
      plotKind === 'box' ? 'mapped_box' : plotKind === 'violin' ? 'mapped_violin' : 'mapped_bar';
    onSaveFigure({
      id: `mem_fig_${Date.now()}`,
      renderer,
      category: 'distribution',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: effTitle,
      graphTypeLabel: `Membrane ${plotKind.toUpperCase()} Plot`,
      variablesText: `${effGroupCol} → ${effRespCol}`,
      calculationsText: `${errorBarMode.toUpperCase()} error bars · ${screening.appliedMode} (${screening.correction})`,
      scientificPurpose: 'Comparative membrane formulation screening preserving raw replicate observations.',
      expectedInterpretation: `Highest mean: ${screening.highestMeanGroup} (${screening.highestMean.toFixed(2)}).`,
      availability: 'available',
      provenance: 'raw',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: {
        xCol: effGroupCol,
        yCol: effRespCol,
        groupCol: effGroupCol,
        errorBarType: errorBarMode,
        showPoints,
      },
      defaultStyle: {
        title: effTitle,
        xLabel: effX,
        yLabel: effY,
        errorBarMode,
        showPoints,
      },
    });
    onNotify(tx('Saved figure to Figures Studio.', 'نمودار در استودیوی نمودارها ذخیره شد.'));
  };

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="font-medium text-slate-700">{tx('Membrane Column', 'ستون فرمولاسیون غشا')}</span>
            <select
              value={effGroupCol}
              onChange={(e) => {
                setGroupCol(e.target.value);
                onUpdateMapping({ membraneCol: e.target.value });
              }}
              className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]"
            >
              {catCols.length === 0 && <option value="">No categorical column</option>}
              {catCols.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700">{tx('Experimental Response', 'پاسخ آزمایشگاهی')}</span>
            <select
              value={effRespCol}
              onChange={(e) => {
                setResponseCol(e.target.value);
                onUpdateMapping({ recoveryCol: e.target.value });
              }}
              className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]"
            >
              {numCols.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700">{tx('Statistical Method', 'روش آماری')}</span>
            <select
              value={methodMode}
              onChange={(e) => setMethodMode(e.target.value as ScreeningMethodMode)}
              className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-[11px]"
            >
              <option value="auto">{tx('Auto (assumption-guided)', 'خودکار (مبتنی بر پیش‌فرض‌ها)')}</option>
              <option value="anova_tukey">One-way ANOVA + Tukey HSD</option>
              <option value="welch_gh">Welch&apos;s ANOVA + Games–Howell</option>
              <option value="kw_dunn">Kruskal–Wallis + Dunn&apos;s test</option>
              <option value="mw_pairwise">Kruskal–Wallis + Mann–Whitney U</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-700">{tx('Multiplicity Correction', 'اصلاح مقایسه‌های چندگانه')}</span>
            <select
              value={correction}
              onChange={(e) => setCorrection(e.target.value as MultiplicityCorrection)}
              className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-[11px]"
            >
              <option value="holm">Holm–Bonferroni</option>
              <option value="bonferroni">Bonferroni</option>
              <option value="bh">Benjamini–Hochberg (FDR)</option>
              <option value="none">Unadjusted (none)</option>
            </select>
          </label>
        </div>

        {/* Subset & Optional Analyte / Batch Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-md">
            {[
              { id: 'all' as const, label: tx('All Formulations', 'همه فرمولاسیون‌ها') },
              { id: 'gel12' as const, label: tx('12 Predefined Gel', '۱۲ غشای ژلی') },
              { id: 'des' as const, label: tx('DES Only', 'فقط DES') },
              { id: 'gel_vs_des' as const, label: tx('Gel vs. DES', 'ژلی در برابر DES') },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSubset(s.id)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                  subset === s.id ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {analyteValues.length > 1 && (
              <select value={analyteFilter} onChange={(e) => setAnalyteFilter(e.target.value)} className="border border-slate-300 rounded px-2 py-1 text-[11px] bg-white">
                <option value="__all__">{tx('All Analytes', 'همه آنالیت‌ها')}</option>
                {analyteValues.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            )}
            {batchValues.length > 1 && (
              <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} className="border border-slate-300 rounded px-2 py-1 text-[11px] bg-white">
                <option value="__all__">{tx('All Batches', 'همه دسته‌ها')}</option>
                {batchValues.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            )}
          </div>
        </div>
      </div>

      {!screening ? (
        <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
          {tx(
            'No matching numeric rows found for the selected membrane column, response, and filter subset. Try switching the subset to "All Formulations" or select another worksheet.',
            'ردیف عددی معتبری برای ستون و فیلتر انتخاب‌شده یافت نشد.'
          )}
        </div>
      ) : (
        <>
          {/* Assumption Check & Recommendation Banner */}
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                <span>{tx('Assumption Audit & Active Method:', 'بررسی پیش‌فرض‌ها و روش فعال:')}</span>
                <span className="font-mono text-blue-800">
                  {screening.appliedMode === 'anova_tukey'
                    ? 'One-way ANOVA + Tukey–Kramer HSD'
                    : screening.appliedMode === 'welch_gh'
                    ? "Welch's ANOVA + Games–Howell"
                    : screening.appliedMode === 'kw_dunn'
                    ? "Kruskal–Wallis + Dunn's Test"
                    : 'Kruskal–Wallis + Mann–Whitney U'}
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {`k = ${screening.groups.length} · N = ${screening.totalN} · missing = ${screening.missingCount}`}
                {screening.brownForsythe && (
                  <span>{` · Brown–Forsythe F = ${screening.brownForsythe.F.toFixed(2)}, p = ${formatP(screening.brownForsythe.p)}`}</span>
                )}
              </div>
            </div>
            <p className="text-slate-700">{screening.recommendationReason}</p>
            {screening.warnings.map((w, i) => (
              <div key={i} className="text-[11px] text-amber-800 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>

          {/* 4-Metric KPI Strip (tabular-nums) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-md p-3">
              <div className="text-[10.5px] font-mono text-slate-500">{tx('Highest Mean Formulation', 'بیشترین میانگین')}</div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate" data-ltr="true">{screening.highestMeanGroup}</div>
              <div className="text-[11px] font-mono tabular-nums text-blue-700 mt-0.5">
                {screening.highestMean.toFixed(3)}
                <button
                  type="button"
                  onClick={() => onSelectMembraneByName(screening.highestMeanGroup)}
                  className="ms-2 text-[10px] underline text-slate-600 hover:text-blue-700 font-sans"
                >
                  {tx('Link to EME', 'اتصال به EME')}
                </button>
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3">
              <div className="text-[10.5px] font-mono text-slate-500">{tx('Best Reproducibility (Min RSD%)', 'بهترین تکرارپذیری (RSD%)')}</div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate" data-ltr="true">{screening.lowestRsdGroup}</div>
              <div className="text-[11px] font-mono tabular-nums text-emerald-700 mt-0.5">
                {Number.isFinite(screening.lowestRsd) ? `${screening.lowestRsd.toFixed(2)}%` : '—'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3">
              <div className="text-[10.5px] font-mono text-slate-500">{tx('ANOVA / Welch p', 'ANOVA / ولچ p')}</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {screening.anova ? formatP(screening.anova.p) : '—'} / {screening.welch ? formatP(screening.welch.p) : '—'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                {screening.anova ? `η² = ${screening.anova.eta2.toFixed(3)} · ω² = ${screening.anova.omega2.toFixed(3)}` : '—'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3">
              <div className="text-[10.5px] font-mono text-slate-500">{tx('Kruskal–Wallis H / p', 'کروسکال-والیس H / p')}</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {screening.kruskal ? `${screening.kruskal.H.toFixed(2)} (${formatP(screening.kruskal.p)})` : '—'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                {screening.topGroupStatisticallyTiedWith.length > 0
                  ? tx(`Top tied w/: ${screening.topGroupStatisticallyTiedWith.slice(0, 2).join(', ')}`, `برابر آماری با: ${screening.topGroupStatisticallyTiedWith.slice(0, 2).join(', ')}`)
                  : tx('Top statistically distinct', 'برتر از نظر آماری متمایز')}
              </div>
            </div>
          </div>

          {/* Publication Chart Card */}
          <section className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-md">
                {[
                  { id: 'bar' as const, label: tx('Bar + Error', 'میله‌ای') },
                  { id: 'box' as const, label: tx('Box Plot', 'جعبه‌ای') },
                  { id: 'violin' as const, label: tx('Violin', 'ویولنی') },
                  { id: 'replicate' as const, label: tx('Replicates', 'تکرارها') },
                  { id: 'point_range' as const, label: tx('Mean ± Err', 'میانگین ± خطا') },
                ].map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    onClick={() => setPlotKind(pk.id)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                      plotKind === pk.id ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {pk.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <select
                  value={errorBarMode}
                  onChange={(e) => setErrorBarMode(e.target.value as ErrorBarKind)}
                  aria-label="Error bar type"
                  className="border border-slate-300 rounded px-2 py-1 bg-white font-mono"
                >
                  <option value="sd">± SD</option>
                  <option value="sem">± SEM</option>
                  <option value="ci95">± 95% CI</option>
                </select>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} className="accent-blue-700" />
                  <span>{tx('Points', 'نقاط')}</span>
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="checkbox" checked={showCld} onChange={(e) => setShowCld(e.target.checked)} className="accent-blue-700" />
                  <span>CLD</span>
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input type="checkbox" checked={classicFrame} onChange={(e) => setClassicFrame(e.target.checked)} className="accent-blue-700" />
                  <span>{tx('Journal Frame', 'کادر نشریه')}</span>
                </label>
                <button type="button" onClick={() => svgRef.current && exportSvgFile(svgRef.current, `membrane_screening_${effRespCol}`)} className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded">
                  <Download className="w-3 h-3" /> SVG
                </button>
                <button type="button" onClick={() => svgRef.current && exportPngFile(svgRef.current, `membrane_screening_${effRespCol}`, 300)} className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded">
                  PNG 300
                </button>
                <button type="button" onClick={() => svgRef.current && exportPngFile(svgRef.current, `membrane_screening_${effRespCol}`, 600)} className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded">
                  600 DPI
                </button>
                <button type="button" onClick={() => svgRef.current && exportChartPdfFile(svgRef.current, `membrane_screening_${effRespCol}`, effTitle)} className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded">
                  PDF
                </button>
                <button type="button" onClick={handleSaveToStudio} className="inline-flex items-center gap-1 border border-blue-300 bg-blue-50 text-blue-800 px-2 py-1 rounded font-medium">
                  <BookmarkPlus className="w-3 h-3" /> {tx('Save Figure', 'ذخیره نمودار')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
              <input type="text" value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} placeholder={`Title: ${effTitle}`} className="border border-slate-200 rounded px-2 py-1" />
              <input type="text" value={customXLabel} onChange={(e) => setCustomXLabel(e.target.value)} placeholder={`X-axis: ${effX}`} className="border border-slate-200 rounded px-2 py-1" />
              <input type="text" value={customYLabel} onChange={(e) => setCustomYLabel(e.target.value)} placeholder={`Y-axis: ${effY}`} className="border border-slate-200 rounded px-2 py-1" />
            </div>

            <div className="border border-slate-200 rounded overflow-hidden">
              <MembraneScreeningSvg
                groups={screening.groups}
                plotKind={plotKind}
                errorBarMode={errorBarMode}
                showPoints={showPoints}
                showCld={showCld}
                classicFrame={classicFrame}
                title={effTitle}
                xLabel={effX}
                yLabel={effY}
                fontFamily={classicFrame ? 'serif' : 'sans'}
                svgRef={svgRef}
              />
            </div>
          </section>

          {/* Descriptive Statistics Table */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                {tx(`Per-Membrane Descriptive Statistics — ${effRespCol}`, `آمار توصیفی هر غشا — ${effRespCol}`)}
              </span>
              <button
                type="button"
                onClick={handleSaveSummaryTable}
                className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-[11px] font-medium"
              >
                <Table2 className="w-3 h-3" /> {tx('Save Table', 'ذخیره جدول')}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-start">Formulation</th>
                    <th className="px-2.5 py-2 text-end">n</th>
                    <th className="px-2.5 py-2 text-end">Mean</th>
                    <th className="px-2.5 py-2 text-end">SD</th>
                    <th className="px-2.5 py-2 text-end">SEM</th>
                    <th className="px-2.5 py-2 text-end">RSD%</th>
                    <th className="px-2.5 py-2 text-end">95% CI</th>
                    <th className="px-2.5 py-2 text-end">Median</th>
                    <th className="px-2.5 py-2 text-end">IQR</th>
                    <th className="px-2.5 py-2 text-end">Shapiro p</th>
                    <th className="px-2.5 py-2 text-center">CLD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {screening.groups.map((g) => (
                    <tr key={g.label} className={g.label === screening.highestMeanGroup ? 'bg-blue-50/40' : ''}>
                      <td className="px-3 py-1.5 font-sans font-medium text-slate-900 whitespace-nowrap" data-ltr="true">
                        <span className="inline-block w-2.5 h-2.5 me-1.5 border border-slate-800/80" style={{ backgroundColor: g.color }} />
                        {g.label}
                      </td>
                      <td className="px-2.5 py-1.5 text-end">{g.stats.n}</td>
                      <td className="px-2.5 py-1.5 text-end font-semibold">{g.stats.mean.toFixed(3)}</td>
                      <td className="px-2.5 py-1.5 text-end">{g.stats.n >= 2 ? g.stats.sd.toFixed(3) : '—'}</td>
                      <td className="px-2.5 py-1.5 text-end">{g.stats.n >= 2 ? g.stats.sem.toFixed(3) : '—'}</td>
                      <td className="px-2.5 py-1.5 text-end">{g.stats.n >= 2 && Number.isFinite(g.stats.rsd) ? `${g.stats.rsd.toFixed(2)}%` : '—'}</td>
                      <td className="px-2.5 py-1.5 text-end whitespace-nowrap">{g.stats.n >= 2 ? `[${g.stats.ci95Low.toFixed(2)}, ${g.stats.ci95High.toFixed(2)}]` : '—'}</td>
                      <td className="px-2.5 py-1.5 text-end">{g.stats.median.toFixed(3)}</td>
                      <td className="px-2.5 py-1.5 text-end">{g.stats.iqr.toFixed(3)}</td>
                      <td className={`px-2.5 py-1.5 text-end ${g.normalityStatus === 'non_normal' ? 'text-amber-700 font-semibold' : 'text-slate-600'}`}>
                        {Number.isFinite(g.stats.shapiroP) ? g.stats.shapiroP.toFixed(4) : 'n<3'}
                      </td>
                      <td className="px-2.5 py-1.5 text-center font-semibold text-blue-800">{g.cld || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Post-Hoc Pairwise Table (adapts to applied method) */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                {screening.appliedMode === 'anova_tukey'
                  ? `Tukey–Kramer HSD Pairwise Comparisons (q₀.₀₅ = ${screening.anova?.qCrit05.toFixed(3) ?? '—'})`
                  : screening.appliedMode === 'welch_gh'
                  ? `Games–Howell Post-Hoc Pairwise Comparisons (${screening.correction} adj.)`
                  : screening.appliedMode === 'kw_dunn'
                  ? `Dunn's Test Pairwise Comparisons (${screening.correction} adj., tie-corrected rank variance)`
                  : `Pairwise Mann–Whitney U Comparisons (${screening.correction} adj.)`}
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-normal text-slate-600 cursor-pointer">
                <input type="checkbox" checked={showOnlySigPairs} onChange={(e) => setShowOnlySigPairs(e.target.checked)} className="accent-blue-700" />
                <span>{tx('Significant only (α = 0.05)', 'فقط معنادار (α = 0.05)')}</span>
              </label>
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              {screening.appliedMode === 'anova_tukey' && (
                <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                  <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5 text-start">Pair</th>
                      <th className="px-3 py-1.5 text-end">Δ Mean</th>
                      <th className="px-3 py-1.5 text-end">SE</th>
                      <th className="px-3 py-1.5 text-end">q</th>
                      <th className="px-3 py-1.5 text-end">95% HSD CI</th>
                      <th className="px-3 py-1.5 text-center">Sig.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {screening.tukeyPairs.filter((p) => !showOnlySigPairs || p.sig05).map((p) => (
                      <tr key={`${p.i}_${p.j}`}>
                        <td className="px-3 py-1 font-sans text-slate-800">{p.labelA} vs {p.labelB}</td>
                        <td className="px-3 py-1 text-end">{p.diff.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">{p.se.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">{p.q.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">[{p.ciLow.toFixed(2)}, {p.ciHigh.toFixed(2)}]</td>
                        <td className={`px-3 py-1 text-center font-semibold ${p.sig05 ? 'text-blue-700' : 'text-slate-400'}`}>
                          {p.sig01 ? 'p<0.01' : p.sig05 ? 'p<0.05' : 'ns'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {screening.appliedMode === 'welch_gh' && (
                <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                  <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5 text-start">Pair</th>
                      <th className="px-3 py-1.5 text-end">Δ Mean</th>
                      <th className="px-3 py-1.5 text-end">df (Welch)</th>
                      <th className="px-3 py-1.5 text-end">q</th>
                      <th className="px-3 py-1.5 text-end">raw p</th>
                      <th className="px-3 py-1.5 text-end">adj. p</th>
                      <th className="px-3 py-1.5 text-center">Sig.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {screening.gamesHowellPairs.filter((p) => !showOnlySigPairs || p.sig05).map((p) => (
                      <tr key={`${p.i}_${p.j}`}>
                        <td className="px-3 py-1 font-sans text-slate-800">{p.labelA} vs {p.labelB}</td>
                        <td className="px-3 py-1 text-end">{p.diff.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">{p.df.toFixed(1)}</td>
                        <td className="px-3 py-1 text-end">{Number.isFinite(p.q) ? p.q.toFixed(3) : '∞'}</td>
                        <td className="px-3 py-1 text-end">{formatP(p.rawP)}</td>
                        <td className="px-3 py-1 text-end">{formatP(p.adjP)}</td>
                        <td className={`px-3 py-1 text-center font-semibold ${p.sig05 ? 'text-blue-700' : 'text-slate-400'}`}>
                          {p.sig05 ? 'sig' : 'ns'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {screening.appliedMode === 'kw_dunn' && (
                <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                  <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5 text-start">Pair</th>
                      <th className="px-3 py-1.5 text-end">Δ Mean Rank</th>
                      <th className="px-3 py-1.5 text-end">SE</th>
                      <th className="px-3 py-1.5 text-end">z</th>
                      <th className="px-3 py-1.5 text-end">raw p</th>
                      <th className="px-3 py-1.5 text-end">adj. p</th>
                      <th className="px-3 py-1.5 text-center">Sig.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {screening.dunnPairs.filter((p) => !showOnlySigPairs || p.significant).map((p) => (
                      <tr key={`${p.i}_${p.j}`}>
                        <td className="px-3 py-1 font-sans text-slate-800">{p.labelA} vs {p.labelB}</td>
                        <td className="px-3 py-1 text-end">{p.rankDiff.toFixed(2)}</td>
                        <td className="px-3 py-1 text-end">{p.se.toFixed(2)}</td>
                        <td className="px-3 py-1 text-end">{p.z.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">{formatP(p.rawP)}</td>
                        <td className="px-3 py-1 text-end">{formatP(p.adjP)}</td>
                        <td className={`px-3 py-1 text-center font-semibold ${p.significant ? 'text-blue-700' : 'text-slate-400'}`}>
                          {p.significant ? 'sig' : 'ns'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {screening.appliedMode === 'mw_pairwise' && (
                <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                  <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5 text-start">Pair</th>
                      <th className="px-3 py-1.5 text-end">Δ Median</th>
                      <th className="px-3 py-1.5 text-end">U (min)</th>
                      <th className="px-3 py-1.5 text-end">z</th>
                      <th className="px-3 py-1.5 text-end">raw p</th>
                      <th className="px-3 py-1.5 text-end">adj. p</th>
                      <th className="px-3 py-1.5 text-center">Sig.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {screening.mannWhitneyPairs.filter((p) => !showOnlySigPairs || p.significant).map((p) => (
                      <tr key={`${p.i}_${p.j}`}>
                        <td className="px-3 py-1 font-sans text-slate-800">{p.labelA} vs {p.labelB}</td>
                        <td className="px-3 py-1 text-end">{p.medianDiff.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">{p.Umin.toFixed(1)}</td>
                        <td className="px-3 py-1 text-end">{p.z.toFixed(3)}</td>
                        <td className="px-3 py-1 text-end">{formatP(p.rawP)}</td>
                        <td className="px-3 py-1 text-end">{formatP(p.adjP)}</td>
                        <td className={`px-3 py-1 text-center font-semibold ${p.significant ? 'text-blue-700' : 'text-slate-400'}`}>
                          {p.significant ? 'sig' : 'ns'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
