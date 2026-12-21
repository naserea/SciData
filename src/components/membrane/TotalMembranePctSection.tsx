import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Table2 } from 'lucide-react';
import type { DataTableAsset, ScientificTableOutput } from '../../core/types';
import {
  analyseConcentrationEffect,
  type ConcModelKind,
} from '../../core/membrane/membraneModels';
import {
  ConcentrationCurveSvg,
  PredVsActualSvg,
  type ErrorBarKind,
} from '../charts/MembraneCharts';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../../core/export/exporters';
import { formatP } from '../../core/viz/palettes';
import { useI18n } from '../../core/i18n/I18nContext';

interface TotalMembranePctSectionProps {
  table: DataTableAsset | null;
  defaultConcCol?: string;
  defaultUnit?: string;
  defaultResponseCol?: string;
  onSelectOptimalPct: (pct: number, unit: string) => void;
  onSaveTable: (tbl: ScientificTableOutput) => void;
  onOpenImport: () => void;
  onNotify: (msg: string) => void;
}

export const TotalMembranePctSection: React.FC<TotalMembranePctSectionProps> = ({
  table,
  defaultConcCol,
  defaultUnit = '% w/v',
  defaultResponseCol,
  onSelectOptimalPct,
  onSaveTable,
  onOpenImport,
  onNotify,
}) => {
  const { tx } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);

  const numCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 3)
      .map((p) => p.name);
  }, [table]);

  const [xCol, setXCol] = useState(defaultConcCol ?? '');
  const [yCol, setYCol] = useState(defaultResponseCol ?? '');
  const [unit, setUnit] = useState(defaultUnit);
  const [selectedModel, setSelectedModel] = useState<ConcModelKind | 'auto'>('auto');
  const [errorBarMode, setErrorBarMode] = useState<ErrorBarKind>('sd');
  const [showPoints, setShowPoints] = useState(true);
  const [showCiBand, setShowCiBand] = useState(true);
  const [showPiBand, setShowPiBand] = useState(false);
  const [customTitle, setCustomTitle] = useState('');

  const effX = numCols.includes(xCol)
    ? xCol
    : defaultConcCol && numCols.includes(defaultConcCol)
    ? defaultConcCol
    : numCols[0] ?? '';
  const effY = numCols.includes(yCol) && yCol !== effX
    ? yCol
    : defaultResponseCol && numCols.includes(defaultResponseCol) && defaultResponseCol !== effX
    ? defaultResponseCol
    : numCols.find((c) => c !== effX) ?? '';

  const analysis = useMemo(() => {
    if (!table || !effX || !effY) return null;
    const obs: { x: number; y: number; rowIndex: number }[] = [];
    for (const r of table.rows) {
      const xv = r[effX];
      const yv = r[effY];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
        obs.push({ x: xv, y: yv, rowIndex: r.__rowIndex });
      }
    }
    return analyseConcentrationEffect({ obs, xCol: effX, yCol: effY, unit });
  }, [table, effX, effY, unit]);

  const activeModel = useMemo(() => {
    if (!analysis) return null;
    if (selectedModel !== 'auto') {
      const found = analysis.models.find((m) => m.kind === selectedModel);
      if (found) return found;
    }
    return analysis.models.find((m) => m.kind === analysis.recommendedModelKind) ?? analysis.models[0];
  }, [analysis, selectedModel]);

  if (!table) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-2.5">
        <div className="text-sm font-semibold text-slate-900">
          {tx('Total Membrane Concentration Optimisation', 'بهینه‌سازی درصد کل غشا')}
        </div>
        <p className="text-xs text-slate-500 max-w-lg mx-auto">
          {tx(
            'Import an experimental dataset with measurements at different total membrane percentages/concentrations to fit Linear, Quadratic, Cubic, and Nonlinear peak models and detect over-concentration decline.',
            'یک مجموعه‌داده آزمایشگاهی شامل درصدهای مختلف غشا وارد کنید تا مدل‌های رگرسیون برازش شده و نقطه بهینه واقعی از پیش‌بینی مدل تفکیک شود.'
          )}
        </p>
        <button type="button" onClick={onOpenImport} className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-2 rounded-md">
          {tx('Import CSV / Excel', 'ورود CSV / اکسل')}
        </button>
      </div>
    );
  }

  const xLabelWithUnit = unit && !effX.toLowerCase().includes(unit.toLowerCase()) ? `${effX} (${unit})` : effX;
  const effTitle = customTitle || `Effect of ${xLabelWithUnit} on ${effY}`;

  return (
    <div className="space-y-5">
      {/* Parameter Controls */}
      <div className="bg-white border border-slate-200 rounded-md p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="space-y-1">
          <span className="font-medium text-slate-700">{tx('Total Membrane % Column', 'ستون درصد کل غشا')}</span>
          <select value={effX} onChange={(e) => setXCol(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]">
            {numCols.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-700">{tx('Concentration Unit', 'واحد غلظت')}</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]">
            <option value="% w/v">% w/v</option>
            <option value="% w/w">% w/w</option>
            <option value="% v/v">% v/v</option>
            <option value="mg/mL">mg/mL</option>
            <option value="g/L">g/L</option>
            <option value="mM">mM</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-700">{tx('Response (Recovery / Signal / EF)', 'پاسخ (بازیابی / سیگنال / EF)')}</span>
          <select value={effY} onChange={(e) => setYCol(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]">
            {numCols.filter((c) => c !== effX).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-slate-700">{tx('Active Regression Model', 'مدل رگرسیون فعال')}</span>
          <select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value as ConcModelKind | 'auto')} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-[11px]">
            <option value="auto">{tx('Auto (lowest AICc / justified)', 'خودکار (بهترین AICc)')}</option>
            <option value="linear">Linear (degree 1)</option>
            <option value="quadratic">Quadratic RSM (degree 2)</option>
            <option value="cubic">Cubic (degree 3, if justified)</option>
            <option value="gaussian_peak">Nonlinear Gaussian Peak</option>
          </select>
        </label>
      </div>

      {!analysis || !activeModel ? (
        <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
          {tx(
            'Need at least 3 numeric observations across ≥ 2 distinct concentration levels to fit regression models.',
            'حداقل ۳ مشاهده عددی در ۲ سطح غلظتی متمایز مورد نیاز است.'
          )}
        </div>
      ) : (
        <>
          {/* Observed vs. Predicted Optimum Separation Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-1">
              <div className="text-[10.5px] font-mono text-emerald-700 font-semibold">
                {tx('EXPERIMENTALLY OBSERVED MAXIMUM', 'بیشینه مشاهده‌شده آزمایشگاهی')}
              </div>
              <div className="text-lg font-mono font-semibold tabular-nums text-slate-900" data-ltr="true">
                {analysis.observedBest.x} <span className="text-xs font-normal text-slate-500">{unit}</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {`Mean = ${analysis.observedBest.mean.toFixed(3)}${analysis.observedBest.n >= 2 ? ` ± ${analysis.observedBest.sd.toFixed(3)}` : ''} (n = ${analysis.observedBest.n})`}
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectOptimalPct(analysis.observedBest.x, unit);
                  onNotify(tx(`Saved observed optimal total membrane conc. (${analysis.observedBest.x} ${unit}) to EME workflow.`, 'درصد بهینه مشاهده‌شده ذخیره شد.'));
                }}
                className="text-[11px] font-medium text-blue-700 hover:underline pt-0.5"
              >
                {tx('Use as selected membrane %', 'انتخاب برای گردش‌کار EME')}
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-1">
              <div className="text-[10.5px] font-mono text-amber-700 font-semibold">
                {tx('MODEL-PREDICTED OPTIMUM (INTERPOLATED)', 'بهینه پیش‌بینی‌شده مدل (درون‌یابی)')}
              </div>
              <div className="text-lg font-mono font-semibold tabular-nums text-slate-900" data-ltr="true">
                {activeModel.predictedOptimumX.toFixed(3)} <span className="text-xs font-normal text-slate-500">{unit}</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                {`ŷ = ${activeModel.predictedOptimumY.toFixed(3)}`}
                {activeModel.predictedOptimumCiLow !== null && activeModel.predictedOptimumCiHigh !== null
                  ? ` · 95% CI [${activeModel.predictedOptimumCiLow.toFixed(2)}, ${activeModel.predictedOptimumCiHigh.toFixed(2)}]`
                  : ''}
              </div>
              <div className="text-[10.5px] text-amber-800">{activeModel.optimumNote}</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-1">
              <div className="text-[10.5px] font-mono text-slate-500 font-semibold">
                {tx('OPTIMAL OPERATING BAND', 'بازه عملکرد بهینه')}
              </div>
              <div className="text-lg font-mono font-semibold tabular-nums text-slate-900" data-ltr="true">
                {analysis.optimalRange
                  ? `${analysis.optimalRange.lowX} – ${analysis.optimalRange.highX} `
                  : '—'}
                <span className="text-xs font-normal text-slate-500">{unit}</span>
              </div>
              <div className="text-[11px] text-slate-600">{analysis.optimalRange?.basis ?? ''}</div>
              {analysis.overConcentrationDetected ? (
                <div className="text-[10.5px] text-rose-700 font-medium">
                  {tx('▲ Over-concentration decline detected after peak', '▲ افت ناشی از غلظت بیش از حد شناسایی شد')}
                </div>
              ) : (
                <div className="text-[10.5px] text-slate-500">
                  {tx('No post-peak decline detected in tested range.', 'افت پس از قله مشاهده نشد.')}
                </div>
              )}
            </div>
          </div>

          {analysis.overConcentrationNote && (
            <div className="bg-rose-50 border border-rose-200 rounded-md px-4 py-2.5 text-xs text-rose-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
              <span>{analysis.overConcentrationNote}</span>
            </div>
          )}

          {/* Curve + Predicted vs Actual */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-8 bg-white border border-slate-200 rounded-md p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder={`Title: ${effTitle}`}
                  className="border border-slate-200 rounded px-2 py-1 w-64"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <select value={errorBarMode} onChange={(e) => setErrorBarMode(e.target.value as ErrorBarKind)} className="border border-slate-300 rounded px-2 py-1 bg-white font-mono">
                    <option value="sd">± SD</option>
                    <option value="sem">± SEM</option>
                    <option value="ci95">± 95% CI</option>
                  </select>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} className="accent-blue-700" />
                    <span>Points</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={showCiBand} onChange={(e) => setShowCiBand(e.target.checked)} className="accent-blue-700" />
                    <span>95% CI</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={showPiBand} onChange={(e) => setShowPiBand(e.target.checked)} className="accent-blue-700" />
                    <span>95% PI</span>
                  </label>
                  <button type="button" onClick={() => svgRef.current && exportSvgFile(svgRef.current, `membrane_conc_${effX}_${effY}`)} className="inline-flex items-center gap-1 border border-slate-300 bg-white px-2 py-1 rounded">
                    <Download className="w-3 h-3" /> SVG
                  </button>
                  <button type="button" onClick={() => svgRef.current && exportPngFile(svgRef.current, `membrane_conc_${effX}_${effY}`, 300)} className="border border-slate-300 bg-white px-2 py-1 rounded">
                    PNG
                  </button>
                  <button type="button" onClick={() => svgRef.current && exportChartPdfFile(svgRef.current, `membrane_conc_${effX}_${effY}`, effTitle)} className="border border-slate-300 bg-white px-2 py-1 rounded">
                    PDF
                  </button>
                </div>
              </div>
              <ConcentrationCurveSvg
                analysis={analysis}
                model={activeModel}
                errorBarMode={errorBarMode}
                showPoints={showPoints}
                showCiBand={showCiBand}
                showPiBand={showPiBand}
                title={effTitle}
                xLabel={xLabelWithUnit}
                yLabel={effY}
                svgRef={svgRef}
              />
              <div className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-1.5" data-ltr="true">
                {activeModel.equation}
              </div>
            </div>

            <div className="xl:col-span-4 space-y-4">
              <div className="bg-white border border-slate-200 rounded-md p-3">
                <PredVsActualSvg
                  points={activeModel.fittedValues}
                  r2={activeModel.r2}
                  rmse={activeModel.rmse}
                  responseLabel={effY}
                />
              </div>
              <div className="bg-white border border-slate-200 rounded-md p-3.5 space-y-1.5 text-[11px]">
                <div className="font-semibold text-slate-900">{tx('Detected Response Regions', 'نواحی رفتاری پاسخ')}</div>
                <ul className="space-y-1 text-slate-700">
                  {analysis.regions.map((reg, i) => (
                    <li key={i} className={reg.kind === 'over_concentration' ? 'text-rose-700 font-medium' : reg.kind === 'peak' ? 'text-emerald-800 font-medium' : ''}>
                      • {reg.description}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Model Comparison Table */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">{tx('Regression Model Comparison', 'مقایسه مدل‌های رگرسیون')}</span>
              <span className="text-[11px] text-slate-600">{analysis.recommendationNote}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-start">Model</th>
                    <th className="px-2.5 py-2 text-end">R²</th>
                    <th className="px-2.5 py-2 text-end">Adj R²</th>
                    <th className="px-2.5 py-2 text-end">Pred R²</th>
                    <th className="px-2.5 py-2 text-end">RMSE</th>
                    <th className="px-2.5 py-2 text-end">AICc</th>
                    <th className="px-2.5 py-2 text-end">Model p</th>
                    <th className="px-2.5 py-2 text-end">LOF p</th>
                    <th className="px-2.5 py-2 text-end">Pred. Opt. x</th>
                    <th className="px-2.5 py-2 text-start">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.models.map((m) => {
                    const isRec = m.kind === analysis.recommendedModelKind;
                    return (
                      <tr key={m.kind} className={m.kind === activeModel.kind ? 'bg-blue-50/50' : ''}>
                        <td className="px-3 py-1.5 font-sans font-medium text-slate-900">
                          <button type="button" onClick={() => setSelectedModel(m.kind)} className="hover:underline text-start">
                            {m.label}
                          </button>
                          {isRec && <CheckCircle2 className="w-3 h-3 inline ms-1 text-emerald-600" />}
                        </td>
                        <td className="px-2.5 py-1.5 text-end">{m.r2.toFixed(4)}</td>
                        <td className="px-2.5 py-1.5 text-end">{m.adjR2.toFixed(4)}</td>
                        <td className="px-2.5 py-1.5 text-end">{m.predR2 !== null ? m.predR2.toFixed(4) : '—'}</td>
                        <td className="px-2.5 py-1.5 text-end">{m.rmse.toFixed(3)}</td>
                        <td className="px-2.5 py-1.5 text-end">{Number.isFinite(m.aicc) ? m.aicc.toFixed(2) : '—'}</td>
                        <td className="px-2.5 py-1.5 text-end">{formatP(m.pValue)}</td>
                        <td className="px-2.5 py-1.5 text-end">{m.lofP !== null ? formatP(m.lofP) : '—'}</td>
                        <td className="px-2.5 py-1.5 text-end font-semibold">{m.predictedOptimumX.toFixed(3)}</td>
                        <td className="px-2.5 py-1.5 font-sans text-[10.5px] text-slate-600">
                          {isRec ? 'Recommended' : m.justified ? 'Supported' : 'Not justified'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Per-Level Descriptive Table + Coefficients Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">{tx('Descriptive Statistics per Concentration', 'آمار هر غلظت')}</span>
                <button
                  type="button"
                  onClick={() => {
                    onSaveTable({
                      id: `mem_conc_${Date.now()}`,
                      title: `Total Membrane Concentration Summary — ${effX} vs ${effY}`,
                      subtitle: `${table.name} · Unit: ${unit}`,
                      footnote: `Observed max: ${analysis.observedBest.x} ${unit} (${analysis.observedBest.mean.toFixed(3)}). Recommended model: ${activeModel.label} (pred. opt. ${activeModel.predictedOptimumX.toFixed(3)} ${unit}).`,
                      provenance: 'calculated',
                      isOriginalReproduction: false,
                      headers: [`${effX} (${unit})`, 'n', 'Mean', 'SD', 'SEM', 'RSD%', '95% CI'],
                      numericColIndices: [0, 1, 2, 3, 4, 5],
                      rows: analysis.levels.map((l) => [
                        l.level,
                        l.stats.n,
                        l.stats.mean.toFixed(3),
                        l.stats.n >= 2 ? l.stats.sd.toFixed(3) : '—',
                        l.stats.n >= 2 ? l.stats.sem.toFixed(3) : '—',
                        l.stats.n >= 2 && Number.isFinite(l.stats.rsd) ? l.stats.rsd.toFixed(2) : '—',
                        l.stats.n >= 2 ? `[${l.stats.ci95Low.toFixed(2)}, ${l.stats.ci95High.toFixed(2)}]` : '—',
                      ]),
                    });
                    onNotify(tx('Saved concentration summary table.', 'جدول خلاصه غلظت ذخیره شد.'));
                  }}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white px-2 py-0.5 rounded text-[10.5px]"
                >
                  <Table2 className="w-3 h-3" /> {tx('Save', 'ذخیره')}
                </button>
              </div>
              <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-1.5 text-end">{unit}</th>
                    <th className="px-2 py-1.5 text-end">n</th>
                    <th className="px-2 py-1.5 text-end">Mean</th>
                    <th className="px-2 py-1.5 text-end">SD</th>
                    <th className="px-2 py-1.5 text-end">RSD%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analysis.levels.map((l) => (
                    <tr key={l.level} className={l.level === analysis.observedBest.x ? 'bg-emerald-50/50 font-semibold' : ''}>
                      <td className="px-3 py-1.5 text-end">{l.level}</td>
                      <td className="px-2 py-1.5 text-end">{l.stats.n}</td>
                      <td className="px-2 py-1.5 text-end">{l.stats.mean.toFixed(3)}</td>
                      <td className="px-2 py-1.5 text-end">{l.stats.n >= 2 ? l.stats.sd.toFixed(3) : '—'}</td>
                      <td className="px-2 py-1.5 text-end">{l.stats.n >= 2 && Number.isFinite(l.stats.rsd) ? `${l.stats.rsd.toFixed(2)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                {tx(`Active Model Coefficients (${activeModel.label})`, `ضرایب مدل فعال (${activeModel.label})`)}
              </div>
              <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-1.5 text-start">Term</th>
                    <th className="px-2 py-1.5 text-end">Estimate</th>
                    <th className="px-2 py-1.5 text-end">SE</th>
                    <th className="px-2 py-1.5 text-end">t</th>
                    <th className="px-2 py-1.5 text-end">p</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeModel.coefficients.map((c) => (
                    <tr key={c.term}>
                      <td className="px-3 py-1.5 text-start font-sans text-slate-800">{c.term}</td>
                      <td className="px-2 py-1.5 text-end">{c.estimate.toFixed(4)}</td>
                      <td className="px-2 py-1.5 text-end">{Number.isFinite(c.se) ? c.se.toFixed(4) : '—'}</td>
                      <td className="px-2 py-1.5 text-end">{Number.isFinite(c.t) ? c.t.toFixed(3) : '—'}</td>
                      <td className={`px-2 py-1.5 text-end ${c.p < 0.05 ? 'text-blue-700 font-semibold' : ''}`}>
                        {Number.isFinite(c.p) ? formatP(c.p) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
