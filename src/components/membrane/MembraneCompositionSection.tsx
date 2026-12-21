import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, PlusCircle } from 'lucide-react';
import type { DataTableAsset } from '../../core/types';
import {
  analyseConcentrationEffect,
  fitScheffeModel,
  generateSimplexDesign,
  type ScheffeOrder,
} from '../../core/membrane/membraneModels';
import { fitDoeModel } from '../../core/doe/doeEngine';
import { ConcentrationCurveSvg, PredVsActualSvg, TernaryMixtureSvg } from '../charts/MembraneCharts';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../../core/export/exporters';
import { formatP } from '../../core/viz/palettes';
import { useI18n } from '../../core/i18n/I18nContext';

interface MembraneCompositionSectionProps {
  table: DataTableAsset | null;
  defaultComponentCols?: string[];
  defaultResponseCol?: string;
  onAddWorksheet: (tbl: DataTableAsset) => void;
  onOpenImport: () => void;
  onNotify: (msg: string) => void;
}

export const MembraneCompositionSection: React.FC<MembraneCompositionSectionProps> = ({
  table,
  defaultComponentCols,
  defaultResponseCol,
  onAddWorksheet,
  onOpenImport,
  onNotify,
}) => {
  const { tx } = useI18n();
  const ternaryRef = useRef<SVGSVGElement>(null);
  const compCurveRef = useRef<SVGSVGElement>(null);

  const [subMode, setSubMode] = useState<'mixture' | 'independent' | 'generator'>('mixture');

  const numCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 3)
      .map((p) => p.name);
  }, [table]);

  const [selectedComps, setSelectedComps] = useState<string[]>(defaultComponentCols ?? []);
  const [respCol, setRespCol] = useState(defaultResponseCol ?? '');
  const [scheffeOrder, setScheffeOrder] = useState<ScheffeOrder>('quadratic');
  const [expectedTotal, setExpectedTotal] = useState<string>('');
  const [tolerance, setTolerance] = useState<string>('');

  // Independent single component inspector
  const [singleComp, setSingleComp] = useState('');

  // Mixture design generator controls
  const [genKind, setGenKind] = useState<'simplex_lattice' | 'simplex_centroid'>('simplex_centroid');
  const [genCompsText, setGenCompsText] = useState('AG, PA, urea');
  const [genDegree, setGenDegree] = useState<2 | 3>(2);
  const [genTotal, setGenTotal] = useState(100);
  const [genAugment, setGenAugment] = useState(true);
  const [genReps, setGenReps] = useState(1);
  const [genRespName, setGenRespName] = useState('Extraction_Recovery (%)');

  const effComps = useMemo(() => {
    const valid = selectedComps.filter((c) => numCols.includes(c));
    if (valid.length >= 2) return valid;
    const def = (defaultComponentCols ?? []).filter((c) => numCols.includes(c));
    if (def.length >= 2) return def.slice(0, 4);
    return numCols.slice(0, Math.min(3, Math.max(0, numCols.length - 1)));
  }, [selectedComps, numCols, defaultComponentCols]);

  const effResp = numCols.includes(respCol) && !effComps.includes(respCol)
    ? respCol
    : defaultResponseCol && numCols.includes(defaultResponseCol) && !effComps.includes(defaultResponseCol)
    ? defaultResponseCol
    : numCols.find((c) => !effComps.includes(c)) ?? numCols[numCols.length - 1] ?? '';

  const scheffeResult = useMemo(() => {
    if (!table || effComps.length < 2 || !effResp) return null;
    const expT = expectedTotal.trim() === '' ? undefined : Number(expectedTotal);
    const tol = tolerance.trim() === '' ? undefined : Number(tolerance);
    return fitScheffeModel({
      rows: table.rows,
      componentCols: effComps,
      responseCol: effResp,
      order: scheffeOrder,
      expectedTotal: expT && Number.isFinite(expT) ? expT : undefined,
      tolerance: tol !== undefined && Number.isFinite(tol) ? tol : undefined,
    });
  }, [table, effComps, effResp, scheffeOrder, expectedTotal, tolerance]);

  const indepModel = useMemo(() => {
    if (!table || effComps.length < 2 || !effResp) return null;
    return fitDoeModel(table.rows, effComps, effResp, '2fi') ?? fitDoeModel(table.rows, effComps, effResp, 'linear');
  }, [table, effComps, effResp]);

  const effSingleComp = numCols.includes(singleComp) && singleComp !== effResp
    ? singleComp
    : effComps[0] ?? numCols.find((c) => c !== effResp) ?? '';

  const singleAnalysis = useMemo(() => {
    if (!table || !effSingleComp || !effResp) return null;
    const obs = table.rows
      .filter((r) => typeof r[effSingleComp] === 'number' && typeof r[effResp] === 'number')
      .map((r) => ({ x: r[effSingleComp] as number, y: r[effResp] as number, rowIndex: r.__rowIndex }));
    return analyseConcentrationEffect({ obs, xCol: effSingleComp, yCol: effResp, unit: '%' });
  }, [table, effSingleComp, effResp]);

  const toggleComp = (col: string) => {
    setSelectedComps((prev) => {
      const base = prev.length > 0 ? prev : effComps;
      return base.includes(col) ? base.filter((c) => c !== col) : [...base, col];
    });
  };

  const handleGenerateDesign = () => {
    const comps = genCompsText
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (comps.length < 2 || comps.length > 6) {
      onNotify(tx('Specify between 2 and 6 component names separated by commas.', 'بین ۲ تا ۶ نام جزء با کاما وارد کنید.'));
      return;
    }
    const ws = generateSimplexDesign({
      designKind: genKind,
      components: comps,
      degree: genDegree,
      total: genTotal > 0 ? genTotal : 100,
      augmentAxial: genAugment,
      replicates: genReps,
      responseName: genRespName,
    });
    onAddWorksheet(ws);
    onNotify(
      tx(
        `Generated "${ws.name}" (${ws.rows.length} runs, blank response column) and added to project worksheets.`,
        `طرح مخلوط با ${ws.rows.length} اجرا و ستون پاسخ خالی ساخته شد.`
      )
    );
  };

  return (
    <div className="space-y-5">
      {/* Variable Type Distinction Note */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-4 py-2.5 text-[11.5px] text-slate-700 leading-relaxed">
        <strong>{tx('Variable Type Separation:', 'تفکیک نوع متغیرها:')}</strong>{' '}
        {tx(
          'Scheffé mixture equations apply ONLY to constrained mixture variables whose component proportions sum to a constant total (Σxᵢ = T, xᵢ ≥ 0). Unconstrained additive concentrations (e.g., AG %, AA %, CTAB %, urea %, ST %, PA %, DES %) must be analysed with Independent Concentration Regression; process variables (voltage, time, pH) are analysed in Integrated EME Optimisation.',
          'معادلات مخلوط شفه فقط زمانی اجرا می‌شوند که مجموع نسبت اجزا برابر مقدار ثابت (Σxᵢ = T و xᵢ ≥ 0) باشد. غلظت‌های مستقل با رگرسیون چندمتغیره و متغیرهای فرآیندی در بخش بهینه‌سازی یکپارچه تحلیل می‌شوند.'
        )}
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md w-fit text-xs">
        {[
          { id: 'mixture' as const, label: tx('Constrained Mixture (Scheffé)', 'طرح مخلوط مقید (شفه)') },
          { id: 'independent' as const, label: tx('Independent Component Effects', 'اثر مستقل اجزا و برهم‌کنش') },
          { id: 'generator' as const, label: tx('Generate Simplex Matrix', 'تولید ماتریس سیمپلکس') },
        ].map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setSubMode(m.id)}
            className={`px-3 py-1.5 rounded text-[11.5px] font-medium whitespace-nowrap ${
              subMode === m.id ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* MODE: SIMPLEX DESIGN GENERATOR (works even without uploaded table!) */}
      {subMode === 'generator' && (
        <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4 text-xs">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              {tx('Simplex-Lattice & Simplex-Centroid Mixture Design Generator', 'مولد طرح مخلوط سیمپلکس-شبکه‌ای و سیمپلکس-مرکزی')}
            </h3>
            <p className="text-slate-500 mt-0.5">
              {tx(
                'Response cells are left intentionally blank until you record real experimental measurements.',
                'سلول‌های پاسخ تا زمان ورود داده‌های واقعی آزمایشگاهی عمداً خالی باقی می‌مانند.'
              )}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="font-medium text-slate-700">{tx('Design Type', 'نوع طرح')}</span>
              <select value={genKind} onChange={(e) => setGenKind(e.target.value as 'simplex_lattice' | 'simplex_centroid')} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white">
                <option value="simplex_centroid">Simplex-Centroid</option>
                <option value="simplex_lattice">Simplex-Lattice {'{q, m}'}</option>
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-medium text-slate-700">{tx('Components (comma-separated, e.g., AG, PA, urea)', 'اجزا (جدا شده با کاما)')}</span>
              <input type="text" value={genCompsText} onChange={(e) => setGenCompsText(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]" />
            </label>
            {genKind === 'simplex_lattice' && (
              <label className="space-y-1">
                <span className="font-medium text-slate-700">{tx('Lattice Degree (m)', 'درجه شبکه (m)')}</span>
                <select value={genDegree} onChange={(e) => setGenDegree(Number(e.target.value) as 2 | 3)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono">
                  <option value={2}>m = 2 (Quadratic)</option>
                  <option value={3}>m = 3 (Cubic)</option>
                </select>
              </label>
            )}
            <label className="space-y-1">
              <span className="font-medium text-slate-700">{tx('Constraint Sum (Σxᵢ)', 'مجموع مقید (Σxᵢ)')}</span>
              <input type="number" step="any" min={0.01} value={genTotal} onChange={(e) => setGenTotal(Number(e.target.value) || 100)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]" />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700">{tx('Replicates', 'تکرارها')}</span>
              <input type="number" min={1} max={4} value={genReps} onChange={(e) => setGenReps(Number(e.target.value) || 1)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]" />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700">{tx('Blank Response Column', 'نام ستون پاسخ خالی')}</span>
              <input type="text" value={genRespName} onChange={(e) => setGenRespName(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]" />
            </label>
            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input type="checkbox" checked={genAugment} onChange={(e) => setGenAugment(e.target.checked)} className="accent-blue-700" />
              <span>{tx('Augment with axial check blends', 'افزودن نقاط بررسی محوری')}</span>
            </label>
          </div>
          <button
            type="button"
            onClick={handleGenerateDesign}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-4 py-2 rounded-md"
          >
            <PlusCircle className="w-4 h-4" />
            {tx('Generate Blank Mixture Worksheet', 'ایجاد کاربرگ طرح مخلوط خالی')}
          </button>
        </section>
      )}

      {/* Data-driven modes require an active table */}
      {subMode !== 'generator' && !table && (
        <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-2.5">
          <div className="text-sm font-semibold text-slate-900">
            {tx('No Composition Dataset Loaded', 'هیچ مجموعه‌داده ترکیبی بارگذاری نشده است')}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {tx(
              'Import an Excel/CSV file with component columns (AG, AA, CTAB, urea, ST, PA, DES, etc.), or switch to "Generate Simplex Matrix" to build a new mixture design.',
              'یک فایل اکسل/CSV با ستون‌های اجزای غشا وارد کنید یا یک ماتریس سیمپلکس جدید بسازید.'
            )}
          </p>
          <button type="button" onClick={onOpenImport} className="bg-blue-700 text-white text-xs font-medium px-3.5 py-2 rounded-md">
            {tx('Import CSV / Excel', 'ورود CSV / اکسل')}
          </button>
        </div>
      )}

      {subMode !== 'generator' && table && (
        <>
          {/* Shared Component & Response Selector */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-medium text-slate-800">{tx('Select Membrane Component Columns:', 'انتخاب ستون‌های اجزای غشا:')}</div>
                <div className="flex flex-wrap gap-2 mt-1.5">
                  {numCols.map((c) => {
                    const checked = effComps.includes(c);
                    return (
                      <label key={c} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-mono cursor-pointer ${checked ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-slate-200 text-slate-600'}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleComp(c)} className="accent-blue-700" />
                        <span>{c}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <label className="space-y-1 min-w-[200px]">
                <span className="font-medium text-slate-700">{tx('Response Column', 'ستون پاسخ')}</span>
                <select value={effResp} onChange={(e) => setRespCol(e.target.value)} className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-mono text-[11px]">
                  {numCols.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>

            {subMode === 'mixture' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Scheffé Model Order', 'مرتبه مدل شفه')}</span>
                  <select value={scheffeOrder} onChange={(e) => setScheffeOrder(e.target.value as ScheffeOrder)} className="w-full border border-slate-300 rounded px-2 py-1 bg-white text-[11px]">
                    <option value="linear">Linear (Σ βᵢ xᵢ)</option>
                    <option value="quadratic">Quadratic (Σ βᵢ xᵢ + Σ βᵢⱼ xᵢxⱼ)</option>
                    <option value="special_cubic">Special Cubic (+ Σ βᵢⱼₖ xᵢxⱼxₖ)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Expected Sum T (blank = auto)', 'مجموع مورد انتظار T')}</span>
                  <input type="number" step="any" value={expectedTotal} onChange={(e) => setExpectedTotal(e.target.value)} placeholder="auto (1 or 100)" className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px]" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Sum Tolerance ± (blank = 1%)', 'تلرانس مجموع ±')}</span>
                  <input type="number" step="any" value={tolerance} onChange={(e) => setTolerance(e.target.value)} placeholder="auto" className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px]" />
                </label>
              </div>
            )}
          </div>

          {/* MIXTURE MODE */}
          {subMode === 'mixture' && scheffeResult && (
            <div className="space-y-4">
              <div className={`border rounded-md p-3.5 text-xs flex items-start gap-2 ${scheffeResult.constraint.valid ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
                {scheffeResult.constraint.valid ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-700" />
                )}
                <div className="space-y-1">
                  <div className="font-semibold">
                    {scheffeResult.constraint.valid
                      ? tx('Mixture Constraint Validated', 'قید مخلوط تأیید شد')
                      : tx('Scheffé Mixture Model Blocked — Constraint Violated', 'مدل مخلوط شفه متوقف شد — نقض قید مجموع')}
                  </div>
                  <p>{scheffeResult.error || scheffeResult.constraint.reason}</p>
                  {!scheffeResult.constraint.valid && (
                    <button
                      type="button"
                      onClick={() => setSubMode('independent')}
                      className="underline font-medium text-rose-900 mt-1"
                    >
                      {tx('Switch to Independent Component Regression →', 'انتقال به رگرسیون اجزای مستقل ←')}
                    </button>
                  )}
                </div>
              </div>

              {scheffeResult.fit && (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                    <div className="bg-white border border-slate-200 rounded-md p-3">
                      <div className="text-[10.5px] font-mono text-slate-500">R² / Adj R²</div>
                      <div className="text-sm font-mono font-semibold tabular-nums mt-0.5">{scheffeResult.fit.r2.toFixed(4)} / {scheffeResult.fit.adjR2.toFixed(4)}</div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md p-3">
                      <div className="text-[10.5px] font-mono text-slate-500">Pred R² (PRESS)</div>
                      <div className="text-sm font-mono font-semibold tabular-nums mt-0.5">{scheffeResult.fit.predR2 !== null ? scheffeResult.fit.predR2.toFixed(4) : '—'}</div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md p-3">
                      <div className="text-[10.5px] font-mono text-slate-500">Model F / p</div>
                      <div className="text-sm font-mono font-semibold tabular-nums mt-0.5">{Number.isFinite(scheffeResult.fit.fValue) ? scheffeResult.fit.fValue.toFixed(2) : '—'} ({Number.isFinite(scheffeResult.fit.pValue) ? formatP(scheffeResult.fit.pValue) : '—'})</div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-md p-3 lg:col-span-2">
                      <div className="text-[10.5px] font-mono text-amber-700">{tx('Model-Predicted Blend (Unconfirmed)', 'ترکیب بهینه پیش‌بینی‌شده (نیازمند تأیید)')}</div>
                      <div className="text-[11.5px] font-mono font-semibold tabular-nums text-slate-900 mt-0.5" data-ltr="true">
                        {Object.entries(scheffeResult.fit.predictedOptimum.proportions).map(([k, v]) => `${k}: ${v.toFixed(1)}`).join(' · ')} → ŷ = {scheffeResult.fit.predictedOptimum.predictedY.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                    <div className="xl:col-span-7 bg-white border border-slate-200 rounded-md p-3 space-y-2">
                      <div className="flex items-center justify-end gap-2 text-[11px]">
                        <button type="button" onClick={() => ternaryRef.current && exportSvgFile(ternaryRef.current, `mixture_ternary_${effResp}`)} className="inline-flex items-center gap-1 border border-slate-300 px-2 py-0.5 rounded">
                          <Download className="w-3 h-3" /> SVG
                        </button>
                        <button type="button" onClick={() => ternaryRef.current && exportPngFile(ternaryRef.current, `mixture_ternary_${effResp}`, 300)} className="border border-slate-300 px-2 py-0.5 rounded">PNG</button>
                        <button type="button" onClick={() => ternaryRef.current && exportChartPdfFile(ternaryRef.current, `mixture_ternary_${effResp}`, `Mixture Contour — ${effResp}`)} className="border border-slate-300 px-2 py-0.5 rounded">PDF</button>
                      </div>
                      <TernaryMixtureSvg fit={scheffeResult.fit} svgRef={ternaryRef} />
                    </div>
                    <div className="xl:col-span-5 bg-white border border-slate-200 rounded-md p-3 space-y-3">
                      <PredVsActualSvg points={scheffeResult.fit.fitted} r2={scheffeResult.fit.r2} rmse={scheffeResult.fit.rmse} responseLabel={effResp} />
                      <div className="text-[10.5px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded p-2 break-words" data-ltr="true">
                        {scheffeResult.fit.equation}
                      </div>
                    </div>
                  </div>

                  <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                    <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                      {tx('Scheffé Canonical Polynomial Coefficients (No Intercept)', 'ضرایب چندجمله‌ای کانونیک شفه (بدون عرض از مبدأ)')}
                    </div>
                    <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5 text-start">Term</th>
                          <th className="px-3 py-1.5 text-end">β (fraction scale)</th>
                          <th className="px-3 py-1.5 text-end">SE</th>
                          <th className="px-3 py-1.5 text-end">t</th>
                          <th className="px-3 py-1.5 text-end">p</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {scheffeResult.fit.terms.map((tm) => (
                          <tr key={tm.key}>
                            <td className="px-3 py-1.5 font-sans text-slate-900">{tm.label}</td>
                            <td className="px-3 py-1.5 text-end font-semibold">{tm.beta.toFixed(4)}</td>
                            <td className="px-3 py-1.5 text-end">{Number.isFinite(tm.se) ? tm.se.toFixed(4) : '—'}</td>
                            <td className="px-3 py-1.5 text-end">{Number.isFinite(tm.t) ? tm.t.toFixed(3) : '—'}</td>
                            <td className={`px-3 py-1.5 text-end ${tm.significant ? 'text-blue-700 font-semibold' : ''}`}>{Number.isFinite(tm.p) ? formatP(tm.p) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                </>
              )}
            </div>
          )}

          {/* INDEPENDENT COMPONENT REGRESSION MODE */}
          {subMode === 'independent' && (
            <div className="space-y-4">
              {singleAnalysis && (
                <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className="flex items-center gap-2">
                      <span className="font-medium text-slate-700">{tx('Inspect Single Component:', 'بررسی تک‌جزء:')}</span>
                      <select value={effSingleComp} onChange={(e) => setSingleComp(e.target.value)} className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]">
                        {numCols.filter((c) => c !== effResp).map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </label>
                    <button type="button" onClick={() => compCurveRef.current && exportSvgFile(compCurveRef.current, `component_${effSingleComp}_${effResp}`)} className="inline-flex items-center gap-1 border border-slate-300 px-2 py-1 rounded text-[11px]">
                      <Download className="w-3 h-3" /> SVG
                    </button>
                  </div>
                  <ConcentrationCurveSvg
                    analysis={singleAnalysis}
                    model={singleAnalysis.models.find((m) => m.kind === singleAnalysis.recommendedModelKind) ?? singleAnalysis.models[0]}
                    errorBarMode="sd"
                    showPoints={true}
                    showCiBand={true}
                    title={`Individual Component Effect: ${effSingleComp} → ${effResp}`}
                    xLabel={effSingleComp}
                    yLabel={effResp}
                    svgRef={compCurveRef}
                  />
                </div>
              )}

              {indepModel && (
                <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                    {tx(`Multi-Component Independent Regression (${indepModel.order.toUpperCase()}) · R² = ${indepModel.r2.toFixed(4)} · Adj R² = ${indepModel.adjR2.toFixed(4)}`, `رگرسیون چندجزئی مستقل · R² = ${indepModel.r2.toFixed(4)}`)}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] border-collapse font-mono tabular-nums">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5 text-start">Term</th>
                          <th className="px-3 py-1.5 text-end">Coded β</th>
                          <th className="px-3 py-1.5 text-end">SE</th>
                          <th className="px-3 py-1.5 text-end">t</th>
                          <th className="px-3 py-1.5 text-end">p</th>
                          <th className="px-3 py-1.5 text-end">VIF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {indepModel.coefficients.map((c) => (
                          <tr key={c.term}>
                            <td className="px-3 py-1.5 font-sans text-slate-800">{c.term}</td>
                            <td className="px-3 py-1.5 text-end">{c.codedBeta.toFixed(4)}</td>
                            <td className="px-3 py-1.5 text-end">{c.se.toFixed(4)}</td>
                            <td className="px-3 py-1.5 text-end">{c.tValue.toFixed(3)}</td>
                            <td className={`px-3 py-1.5 text-end ${c.significant ? 'text-blue-700 font-semibold' : ''}`}>{formatP(c.pValue)}</td>
                            <td className="px-3 py-1.5 text-end">{c.vif !== null ? c.vif.toFixed(2) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
