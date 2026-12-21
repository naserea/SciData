import React, { useMemo, useRef, useState } from 'react';
import { Download, Plus, Save, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { ScientificTableOutput, StudyProject } from '../core/types';
import {
  type CalibrationWeightMode,
  checkComparisonAssumptions,
  computeMethodValidation,
  fitCalibrationSuite,
  fitPls1,
  type ValidationLevelInput,
} from '../core/chem/analyticalChem';
import { autoDetectFactorsAndResponses } from '../core/viz/sequentialGenerator';
import { defaultChartStyle, formatP } from '../core/viz/palettes';
import { exportPngFile, exportSvgFile } from '../core/export/exporters';
import { DoeChartSvg } from './charts/DoeCharts';
import { useI18n } from '../core/i18n/I18nContext';

interface AnalyticalChemViewProps {
  study: StudyProject;
  onSaveGeneratedTables: (tables: ScientificTableOutput[]) => void;
  onNotify: (msg: string) => void;
}

interface EditableValRow {
  id: string;
  label: string;
  nominal: string;
  day1: string;
  day2: string;
  day3: string;
}

const parseNumList = (s: string): number[] =>
  s
    .split(/[\s,;]+/)
    .map((v) => v.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n));

export const AnalyticalChemView: React.FC<AnalyticalChemViewProps> = ({
  study,
  onSaveGeneratedTables,
  onNotify,
}) => {
  const { tx } = useI18n();
  const activeTable =
    study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0] ?? null;

  const [tab, setTab] = useState<'calibration' | 'validation' | 'pls' | 'assumptions'>('calibration');

  const numericCols = useMemo(
    () =>
      activeTable
        ? activeTable.profiles
            .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 3)
            .map((p) => p.name)
        : [],
    [activeTable]
  );

  const catCols = useMemo(
    () =>
      activeTable
        ? activeTable.profiles
            .filter((p) => (p.kind === 'categorical' || p.kind === 'binary') && p.uniqueCount >= 2 && p.uniqueCount <= 12)
            .map((p) => p.name)
        : [],
    [activeTable]
  );

  // ---------------- Calibration State ----------------
  const [xCol, setXCol] = useState('');
  const [yCol, setYCol] = useState('');
  const [matrixCol, setMatrixCol] = useState('');
  const [weightMode, setWeightMode] = useState<CalibrationWeightMode>('none');
  const [showPoly, setShowPoly] = useState(true);
  const [blankSd, setBlankSd] = useState('');
  const [noiseSd, setNoiseSd] = useState('');
  const calSvgRef = useRef<SVGSVGElement>(null);

  const effX = numericCols.includes(xCol)
    ? xCol
    : numericCols.find((c) => /conc|std|dose|level|ppm|mg/i.test(c)) ?? numericCols[0] ?? '';
  const effY = numericCols.includes(yCol) && yCol !== effX
    ? yCol
    : numericCols.find((c) => c !== effX && /area|signal|peak|intens|abs|fluor|resp/i.test(c)) ??
      numericCols.find((c) => c !== effX) ??
      '';
  const effMatrix = numericCols.includes(matrixCol) ? matrixCol : numericCols.find((c) => c !== effX && c !== effY && /matrix/i.test(c)) ?? '';

  const calSuite = useMemo(() => {
    if (!activeTable || !effX || !effY) return null;
    const xs: number[] = [];
    const ys: number[] = [];
    const mYs: number[] = [];
    for (const r of activeTable.rows) {
      const xv = r[effX];
      const yv = r[effY];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
        xs.push(xv);
        ys.push(yv);
        if (effMatrix) {
          const mv = r[effMatrix];
          if (typeof mv === 'number' && Number.isFinite(mv)) mYs.push(mv);
        }
      }
    }
    return fitCalibrationSuite(xs, ys, weightMode, {
      blankSd: blankSd.trim() ? Number(blankSd) : undefined,
      noiseSd: noiseSd.trim() ? Number(noiseSd) : undefined,
      matrixYs: mYs.length === xs.length && mYs.length >= 3 ? mYs : undefined,
    });
  }, [activeTable, effX, effY, effMatrix, weightMode, blankSd, noiseSd]);

  // ---------------- Method Validation State (Blank user-editable spike rows) ----------------
  const [valRows, setValRows] = useState<EditableValRow[]>([
    { id: 'v1', label: 'Low QC', nominal: '', day1: '', day2: '', day3: '' },
    { id: 'v2', label: 'Mid QC', nominal: '', day1: '', day2: '', day3: '' },
    { id: 'v3', label: 'High QC', nominal: '', day1: '', day2: '', day3: '' },
  ]);
  const [calRelUnc, setCalRelUnc] = useState(1.2);
  const [coverageK, setCoverageK] = useState(2);

  const valResults = useMemo(() => {
    const inputs: ValidationLevelInput[] = valRows
      .map((r) => ({
        label: r.label.trim() || 'Level',
        nominal: Number(r.nominal),
        day1: parseNumList(r.day1),
        day2: parseNumList(r.day2),
        day3: parseNumList(r.day3),
      }))
      .filter((i) => Number.isFinite(i.nominal) && i.nominal !== 0 && i.day1.length > 0);
    return computeMethodValidation(inputs, calRelUnc, coverageK);
  }, [valRows, calRelUnc, coverageK]);

  // ---------------- PLS1 State ----------------
  const auto = useMemo(
    () => (activeTable ? autoDetectFactorsAndResponses(activeTable) : { factorCols: [], responseCols: [], catCols: [] }),
    [activeTable]
  );
  const [plsXCols, setPlsXCols] = useState<string[]>([]);
  const [plsYCol, setPlsYCol] = useState('');
  const [plsComp, setPlsComp] = useState(2);
  const plsSvgRef = useRef<SVGSVGElement>(null);

  const effPlsY = numericCols.includes(plsYCol) ? plsYCol : auto.responseCols[0] ?? numericCols[numericCols.length - 1] ?? '';
  const effPlsX = useMemo(() => {
    const valid = plsXCols.filter((c) => numericCols.includes(c) && c !== effPlsY);
    if (valid.length >= 2) return valid;
    const def = auto.factorCols.filter((c) => c !== effPlsY);
    return def.length >= 2 ? def : numericCols.filter((c) => c !== effPlsY).slice(0, 6);
  }, [plsXCols, numericCols, effPlsY, auto.factorCols]);

  const plsFit = useMemo(() => {
    if (!activeTable || effPlsX.length < 2 || !effPlsY) return null;
    return fitPls1(activeTable.rows, effPlsX, effPlsY, Math.min(plsComp, effPlsX.length));
  }, [activeTable, effPlsX, effPlsY, plsComp]);

  // ---------------- Assumption Advisor State ----------------
  const [assumpGroup, setAssumpGroup] = useState('');
  const [assumpVal, setAssumpVal] = useState('');
  const effAG = catCols.includes(assumpGroup) ? assumpGroup : catCols[0] ?? '';
  const effAV = numericCols.includes(assumpVal) ? assumpVal : auto.responseCols[0] ?? numericCols[0] ?? '';

  const assumptionSummary = useMemo(() => {
    if (!activeTable || !effAG || !effAV) return null;
    const map = new Map<string, number[]>();
    for (const r of activeTable.rows) {
      const g = r[effAG];
      const y = r[effAV];
      if (g !== null && g !== undefined && typeof y === 'number' && Number.isFinite(y)) {
        const key = String(g);
        const arr = map.get(key) ?? [];
        arr.push(y);
        map.set(key, arr);
      }
    }
    return checkComparisonAssumptions(Array.from(map.entries()).map(([name, values]) => ({ name, values })));
  }, [activeTable, effAG, effAV]);

  const handleSaveCalibrationTable = () => {
    if (!calSuite || !activeTable) return;
    const tbl: ScientificTableOutput = {
      id: `chem_cal_${Date.now()}`,
      title: `Analytical Calibration & LOD/LOQ Summary (${effY} vs ${effX})`,
      subtitle: `Weighting: ${weightMode.toUpperCase()} · n = ${calSuite.n}`,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      equationNote: `y = ${calSuite.slope.toFixed(5)}x + ${calSuite.intercept.toFixed(4)} (R² = ${calSuite.r2.toFixed(5)})`,
      headers: ['Parameter / Method', 'Estimate', 'Formula / Notes'],
      numericColIndices: [1],
      rows: [
        ['Slope (b ± SE)', `${calSuite.slope.toFixed(5)} ± ${calSuite.seSlope.toFixed(5)}`, `95% CI [${calSuite.slopeCiLow.toFixed(5)}, ${calSuite.slopeCiHigh.toFixed(5)}]`],
        ['Intercept (a ± SE)', `${calSuite.intercept.toFixed(4)} ± ${calSuite.seIntercept.toFixed(4)}`, `95% CI [${calSuite.interceptCiLow.toFixed(4)}, ${calSuite.interceptCiHigh.toFixed(4)}]`],
        ['R² / Adj. R²', `${calSuite.r2.toFixed(5)} / ${calSuite.adjR2.toFixed(5)}`, `Sy/x = ${calSuite.syx.toFixed(4)}`],
        ['Mandel Linearity F-test', calSuite.mandelF !== null ? `F = ${calSuite.mandelF.toFixed(2)} (p = ${formatP(calSuite.mandelP ?? NaN)})` : '—', calSuite.linearityConclusion],
        ['LOD (ICH Q2 Residual SD)', calSuite.lodLoq.ichResidual.lod.toFixed(4), calSuite.lodLoq.ichResidual.formula],
        ['LOQ (ICH Q2 Residual SD)', calSuite.lodLoq.ichResidual.loq.toFixed(4), '10 × Sy/x / slope'],
        ['LOD (Intercept SE)', calSuite.lodLoq.interceptSe.lod.toFixed(4), calSuite.lodLoq.interceptSe.formula],
        ['LOQ (Intercept SE)', calSuite.lodLoq.interceptSe.loq.toFixed(4), '10 × SE(a) / slope'],
        ...(calSuite.lodLoq.blankSd
          ? [['LOD / LOQ (Blank SD)', `${calSuite.lodLoq.blankSd.lod.toFixed(4)} / ${calSuite.lodLoq.blankSd.loq.toFixed(4)}`, calSuite.lodLoq.blankSd.formula]]
          : []),
        ...(calSuite.matrixEffectPct !== null
          ? [['Matrix Effect (Slope Ratio)', `${calSuite.matrixEffectPct.toFixed(2)}%`, `Matrix slope = ${calSuite.matrixSlope?.toFixed(5)}`]]
          : []),
      ],
      footnote: `Computed from ${activeTable.name}. Mean |% bias| of back-calculated standards = ${calSuite.meanAbsPctBias.toFixed(2)}%.`,
    };
    onSaveGeneratedTables([tbl]);
    onNotify('Saved calibration & LOD/LOQ table to project Tables.');
  };

  const handleSaveValidationTable = () => {
    if (valResults.length === 0) return;
    const tbl: ScientificTableOutput = {
      id: `chem_val_${Date.now()}`,
      title: 'Analytical Method Validation & Expanded Measurement Uncertainty',
      subtitle: `EURACHEM/GUM approach (u_cal = ${calRelUnc}%, k = ${coverageK})`,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: ['QC Level', 'Nominal', 'n', 'Mean Found', 'Recovery (%)', 'Bias (%)', 'Repeatability RSD%', 'Intermed. RSD%', 'u_c (%)', `U (k=${coverageK}) %`],
      numericColIndices: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      rows: valResults.map((r) => [
        r.label,
        r.nominal.toFixed(3),
        r.nTotal,
        r.meanFound.toFixed(3),
        r.recoveryPct.toFixed(2),
        r.biasPct.toFixed(2),
        r.repeatabilityRsdPct.toFixed(2),
        r.intermediateRsdPct !== null ? r.intermediateRsdPct.toFixed(2) : '—',
        r.combinedUncertaintyPct.toFixed(2),
        r.expandedUncertaintyPct.toFixed(2),
      ]),
      footnote: 'One-way ANOVA within-day pooled repeatability and between+within-day intermediate precision. Combined uncertainty combines precision, bias, and calibration standard uncertainty.',
    };
    onSaveGeneratedTables([tbl]);
    onNotify('Saved method validation & measurement uncertainty table to project Tables.');
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
          {tx('Analytical Chemistry | Method Validation & Chemometrics', 'شیمی تجزیه | اعتبارسنجی روش و کمومتریکس')}
        </div>
        <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
          {tx('Calibration, LOD/LOQ, Measurement Uncertainty & PLS1', 'کالیبراسیون، LOD/LOQ، عدم قطعیت اندازه‌گیری و PLS1')}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {tx(
            'OLS / WLS weighted calibration with Mandel linearity F-test, four documented LOD/LOQ formulas, EURACHEM/GUM uncertainty, NIPALS PLS1 regression, and statistical assumption advisor.',
            'کالیبراسیون وزنی OLS / WLS همراه با آزمون خطی بودن F مندل، چهار فرمول مستند LOD/LOQ، عدم قطعیت EURACHEM/GUM، رگرسیون NIPALS PLS1 و مشاور مفروضات آماری.'
          )}
        </p>
      </div>

      {/* Tabs */}
      <div className="border-b border-slate-200 flex items-center gap-5 overflow-x-auto">
        {[
          { id: 'calibration' as const, label: tx('Calibration & LOD/LOQ', 'کالیبراسیون و LOD/LOQ') },
          { id: 'validation' as const, label: tx('Validation & Uncertainty (GUM)', 'اعتبارسنجی و عدم قطعیت (GUM)') },
          { id: 'pls' as const, label: tx('PLS1 Chemometrics (VIP / Q²)', 'کمومتریکس PLS1 (VIP / Q²)') },
          { id: 'assumptions' as const, label: tx('Assumption Advisor', 'مشاور مفروضات آماری') },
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

      {/* TAB 1: CALIBRATION */}
      {tab === 'calibration' && (
        <div className="space-y-5">
          {!activeTable || numericCols.length < 2 ? (
            <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
              Import a dataset with at least two numeric columns (concentration and detector response) to run the calibration suite.
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-md p-4 grid grid-cols-2 md:grid-cols-6 gap-3 text-xs items-end">
                <label className="space-y-1">
                  <span className="text-[10.5px] font-mono text-slate-500">X (Concentration)</span>
                  <select value={effX} onChange={(e) => setXCol(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]">
                    {numericCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] font-mono text-slate-500">Y (Neat Signal)</span>
                  <select value={effY} onChange={(e) => setYCol(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]">
                    {numericCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] font-mono text-slate-500">Matrix Signal (opt.)</span>
                  <select value={effMatrix} onChange={(e) => setMatrixCol(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]">
                    <option value="">None</option>
                    {numericCols.filter((c) => c !== effX && c !== effY).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] font-mono text-slate-500">Weighting</span>
                  <select value={weightMode} onChange={(e) => setWeightMode(e.target.value as CalibrationWeightMode)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]">
                    <option value="none">OLS (unweighted)</option>
                    <option value="inv_x">WLS (1 / x)</option>
                    <option value="inv_x2">WLS (1 / x²)</option>
                    <option value="inv_y2">WLS (1 / y²)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] font-mono text-slate-500">Blank SD (opt.)</span>
                  <input type="number" step="any" placeholder="σ_blank" value={blankSd} onChange={(e) => setBlankSd(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px]" />
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] font-mono text-slate-500">Noise SD (opt.)</span>
                  <input type="number" step="any" placeholder="S/N σ" value={noiseSd} onChange={(e) => setNoiseSd(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px]" />
                </label>
              </div>

              {calSuite && (
                <>
                  <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={showPoly} onChange={(e) => setShowPoly(e.target.checked)} className="accent-blue-700" />
                        <span>Overlay quadratic polynomial (Mandel test)</span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={handleSaveCalibrationTable} className="inline-flex items-center gap-1 bg-blue-700 hover:bg-blue-800 text-white px-2.5 py-1 rounded text-[11px] font-medium">
                          <Save className="w-3 h-3" /> Save Table
                        </button>
                        <button type="button" onClick={() => calSvgRef.current && exportSvgFile(calSvgRef.current, `calibration_${effY}`)} className="inline-flex items-center gap-1 border border-slate-300 px-2 py-1 rounded text-[11px]">
                          <Download className="w-3 h-3" /> SVG
                        </button>
                        <button type="button" onClick={() => calSvgRef.current && exportPngFile(calSvgRef.current, `calibration_${effY}`, 300)} className="inline-flex items-center gap-1 border border-slate-300 px-2 py-1 rounded text-[11px]">
                          <Download className="w-3 h-3" /> PNG
                        </button>
                      </div>
                    </div>
                    <DoeChartSvg
                      renderer="chem_calibration_suite"
                      table={activeTable}
                      rows={activeTable.rows}
                      params={{ xCol: effX, yCol: effY, matrixCol: effMatrix, weightMode, showPoly }}
                      style={defaultChartStyle({
                        title: `Calibration Suite: ${effY} vs ${effX} (${weightMode === 'none' ? 'OLS' : `WLS ${weightMode}`})`,
                        xLabel: effX,
                        yLabel: effY,
                        width: 920,
                        height: 450,
                      })}
                      svgRef={calSvgRef}
                    />
                  </div>

                  {/* Summary Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                    {[
                      { k: 'Slope (b)', v: calSuite.slope.toFixed(4) },
                      { k: 'Intercept (a)', v: calSuite.intercept.toFixed(3) },
                      { k: 'R²', v: calSuite.r2.toFixed(5) },
                      { k: 'Sy/x', v: calSuite.syx.toFixed(3) },
                      { k: 'Mandel p', v: calSuite.mandelP !== null ? formatP(calSuite.mandelP) : '—' },
                      { k: 'Matrix Effect', v: calSuite.matrixEffectPct !== null ? `${calSuite.matrixEffectPct.toFixed(1)}%` : 'n/a' },
                    ].map((m) => (
                      <div key={m.k} className="bg-white border border-slate-200 rounded-md px-3 py-2">
                        <div className="font-mono text-[10px] uppercase text-slate-500">{m.k}</div>
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">{m.v}</div>
                      </div>
                    ))}
                  </div>

                  {/* 4 Documented LOD/LOQ Methods */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                        Documented LOD &amp; LOQ Estimates (4 Methods)
                      </div>
                      <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                        <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                          <tr>
                            <th className="px-3 py-2 text-left">Method</th>
                            <th className="px-3 py-2 text-right">LOD</th>
                            <th className="px-3 py-2 text-right">LOQ</th>
                            <th className="px-3 py-2 text-left">Formula</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          <tr>
                            <td className="px-3 py-2 font-sans">ICH Q2 Residual SD</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.ichResidual.lod.toFixed(4)}</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.ichResidual.loq.toFixed(4)}</td>
                            <td className="px-3 py-2 text-[10px] text-slate-500">{calSuite.lodLoq.ichResidual.formula}</td>
                          </tr>
                          <tr>
                            <td className="px-3 py-2 font-sans">Intercept SE</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.interceptSe.lod.toFixed(4)}</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.interceptSe.loq.toFixed(4)}</td>
                            <td className="px-3 py-2 text-[10px] text-slate-500">{calSuite.lodLoq.interceptSe.formula}</td>
                          </tr>
                          <tr>
                            <td className="px-3 py-2 font-sans">Blank SD (3σ / 10σ)</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.blankSd ? calSuite.lodLoq.blankSd.lod.toFixed(4) : 'Enter σ'}</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.blankSd ? calSuite.lodLoq.blankSd.loq.toFixed(4) : '—'}</td>
                            <td className="px-3 py-2 text-[10px] text-slate-500">3.3·σ_blank / b</td>
                          </tr>
                          <tr>
                            <td className="px-3 py-2 font-sans">Signal-to-Noise (3 / 10)</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.snrRef ? calSuite.lodLoq.snrRef.lod.toFixed(4) : 'Enter σ'}</td>
                            <td className="px-3 py-2 text-right">{calSuite.lodLoq.snrRef ? calSuite.lodLoq.snrRef.loq.toFixed(4) : '—'}</td>
                            <td className="px-3 py-2 text-[10px] text-slate-500">3·σ_noise / b</td>
                          </tr>
                        </tbody>
                      </table>
                      <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-600">
                        {calSuite.linearityConclusion}
                      </div>
                    </section>

                    <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">Back-Calculated Concentrations &amp; % Bias</span>
                        <span className="font-mono text-[10.5px] text-slate-500">Mean |bias|: {calSuite.meanAbsPctBias.toFixed(2)}%</span>
                      </div>
                      <div className="max-h-56 overflow-y-auto">
                        <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                          <thead className="border-b border-slate-200 text-[10.5px] text-slate-500 sticky top-0 bg-white">
                            <tr>
                              <th className="px-3 py-1.5 text-right">Nominal X</th>
                              <th className="px-3 py-1.5 text-right">Observed Y</th>
                              <th className="px-3 py-1.5 text-right">Back-Calc X</th>
                              <th className="px-3 py-1.5 text-right">% Bias</th>
                              <th className="px-3 py-1.5 text-left">±15%</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {calSuite.points.map((pt) => (
                              <tr key={pt.index}>
                                <td className="px-3 py-1 text-right">{pt.x.toFixed(3)}</td>
                                <td className="px-3 py-1 text-right">{pt.y.toFixed(2)}</td>
                                <td className="px-3 py-1 text-right">{pt.backCalcConc.toFixed(3)}</td>
                                <td className={`px-3 py-1 text-right ${pt.within15Pct ? 'text-slate-700' : 'text-amber-700 font-semibold'}`}>
                                  {Number.isFinite(pt.pctBias) ? `${pt.pctBias >= 0 ? '+' : ''}${pt.pctBias.toFixed(2)}%` : '—'}
                                </td>
                                <td className="px-3 py-1 font-sans text-[10.5px]">
                                  {pt.within15Pct ? <span className="text-emerald-700">Pass</span> : <span className="text-amber-700">Flag</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: METHOD VALIDATION & UNCERTAINTY */}
      {tab === 'validation' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-slate-900">
                  Enter Real Spiked QC Replicates (EURACHEM / GUM Uncertainty)
                </h2>
                <p className="text-[11px] text-slate-500">
                  Separate replicate measured concentrations with commas (leave blank until measured; nothing is pre-filled or fabricated).
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 font-mono text-[11px]">
                  <span>u_cal (%)</span>
                  <input type="number" step="0.1" value={calRelUnc} onChange={(e) => setCalRelUnc(Number(e.target.value) || 0)} className="w-16 border border-slate-300 rounded px-1.5 py-1 text-right" />
                </label>
                <label className="flex items-center gap-1.5 font-mono text-[11px]">
                  <span>k</span>
                  <input type="number" step="0.5" value={coverageK} onChange={(e) => setCoverageK(Number(e.target.value) || 2)} className="w-14 border border-slate-300 rounded px-1.5 py-1 text-right" />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setValRows((p) => [
                      ...p,
                      { id: `v_${Date.now()}`, label: `QC Level ${p.length + 1}`, nominal: '', day1: '', day2: '', day3: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-medium"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Level
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                  <tr>
                    <th className="py-1.5 text-left">QC Label</th>
                    <th className="py-1.5 text-left w-24">Nominal Conc.</th>
                    <th className="py-1.5 text-left">Day 1 Replicates</th>
                    <th className="py-1.5 text-left">Day 2 Replicates (opt.)</th>
                    <th className="py-1.5 text-left">Day 3 Replicates (opt.)</th>
                    <th className="py-1.5 w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {valRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-1.5 pr-2">
                        <input value={r.label} onChange={(e) => setValRows((p) => p.map((x) => x.id === r.id ? { ...x, label: e.target.value } : x))} className="w-28 border border-slate-200 rounded px-2 py-1 text-xs" />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input type="number" step="any" placeholder="e.g. 10" value={r.nominal} onChange={(e) => setValRows((p) => p.map((x) => x.id === r.id ? { ...x, nominal: e.target.value } : x))} className="w-24 border border-slate-200 rounded px-2 py-1 font-mono text-xs" />
                      </td>
                      {(['day1', 'day2', 'day3'] as const).map((dk) => (
                        <td key={dk} className="py-1.5 pr-2">
                          <input placeholder="e.g. 9.8, 10.1, 9.7" value={r[dk]} onChange={(e) => setValRows((p) => p.map((x) => x.id === r.id ? { ...x, [dk]: e.target.value } : x))} className="w-full border border-slate-200 rounded px-2 py-1 font-mono text-[11px]" />
                        </td>
                      ))}
                      <td className="py-1.5">
                        <button type="button" onClick={() => setValRows((p) => p.filter((x) => x.id !== r.id))} className="p-1 text-slate-400 hover:text-red-600">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {valResults.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">Computed Accuracy, Precision &amp; Uncertainty</span>
                <button type="button" onClick={handleSaveValidationTable} className="inline-flex items-center gap-1 bg-blue-700 hover:bg-blue-800 text-white px-2.5 py-1 rounded text-[11px] font-medium">
                  <Save className="w-3 h-3" /> Save Table
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                  <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-left">Level</th>
                      <th className="px-3 py-2 text-right">Nominal</th>
                      <th className="px-3 py-2 text-right">n</th>
                      <th className="px-3 py-2 text-right">Mean Found</th>
                      <th className="px-3 py-2 text-right">Recovery%</th>
                      <th className="px-3 py-2 text-right">Bias%</th>
                      <th className="px-3 py-2 text-right">Repeat. RSD%</th>
                      <th className="px-3 py-2 text-right">Intermed. RSD%</th>
                      <th className="px-3 py-2 text-right">u_c%</th>
                      <th className="px-3 py-2 text-right">U (k={coverageK})%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {valResults.map((r) => (
                      <tr key={r.label}>
                        <td className="px-3 py-2 font-sans font-medium text-slate-900">{r.label}</td>
                        <td className="px-3 py-2 text-right">{r.nominal.toFixed(3)}</td>
                        <td className="px-3 py-2 text-right">{r.nTotal}</td>
                        <td className="px-3 py-2 text-right">{r.meanFound.toFixed(3)}</td>
                        <td className="px-3 py-2 text-right">{r.recoveryPct.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right">{r.biasPct >= 0 ? '+' : ''}{r.biasPct.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right">{r.repeatabilityRsdPct.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right">{r.intermediateRsdPct !== null ? `${r.intermediateRsdPct.toFixed(2)}%` : '—'}</td>
                        <td className="px-3 py-2 text-right">{r.combinedUncertaintyPct.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right font-semibold text-blue-700">±{r.expandedUncertaintyPct.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 3: PLS1 CHEMOMETRICS */}
      {tab === 'pls' && (
        <div className="space-y-4">
          {!activeTable || numericCols.length < 3 ? (
            <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
              PLS1 regression requires at least 2 numeric predictor columns and 1 numeric response column.
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-md p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-800">Predictors X ({effPlsX.length})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {numericCols.filter((c) => c !== effPlsY).map((c) => {
                      const on = effPlsX.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            const next = on ? effPlsX.filter((x) => x !== c) : [...effPlsX, c];
                            if (next.length >= 2) setPlsXCols(next);
                          }}
                          className={`px-2 py-1 rounded text-[11px] font-mono border ${
                            on ? 'bg-blue-700 border-blue-700 text-white' : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <label className="lg:col-span-3 space-y-1 text-xs">
                  <span className="font-semibold text-slate-800">Target Response Y</span>
                  <select value={effPlsY} onChange={(e) => setPlsYCol(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]">
                    {numericCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="lg:col-span-2 space-y-1 text-xs">
                  <span className="font-semibold text-slate-800">Latent Vars ({plsComp})</span>
                  <input type="range" min={1} max={Math.min(5, effPlsX.length)} value={plsComp} onChange={(e) => setPlsComp(Number(e.target.value))} className="w-full accent-blue-700 mt-2" />
                </label>
              </div>

              {plsFit && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {[
                      { k: 'R²X', v: plsFit.r2X.toFixed(4) },
                      { k: 'R²Y', v: plsFit.r2Y.toFixed(4) },
                      { k: 'Q² (LOO-CV)', v: plsFit.q2Loo.toFixed(4) },
                      { k: 'RMSEC', v: plsFit.rmsec.toFixed(3) },
                      { k: 'RMSECV', v: plsFit.rmsecv.toFixed(3) },
                    ].map((m) => (
                      <div key={m.k} className="bg-white border border-slate-200 rounded-md px-3 py-2">
                        <div className="font-mono text-[10px] uppercase text-slate-500">{m.k}</div>
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">{m.v}</div>
                      </div>
                    ))}
                  </div>
                  <div className="bg-white border border-slate-200 rounded-md p-3">
                    <div className="flex justify-end gap-2 mb-2">
                      <button type="button" onClick={() => plsSvgRef.current && exportSvgFile(plsSvgRef.current, `pls1_${effPlsY}`)} className="inline-flex items-center gap-1 border border-slate-300 px-2 py-1 rounded text-[11px]">
                        <Download className="w-3 h-3" /> SVG
                      </button>
                    </div>
                    <DoeChartSvg
                      renderer="chem_pls_vip"
                      table={activeTable}
                      rows={activeTable.rows}
                      params={{ xCols: effPlsX, yCol: effPlsY, nComponents: plsComp }}
                      style={defaultChartStyle({
                        title: `PLS1 Regression (NIPALS, ${plsFit.nComponents} LV) — ${effPlsY}`,
                        width: 920,
                        height: 430,
                      })}
                      svgRef={plsSvgRef}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: ASSUMPTION ADVISOR */}
      {tab === 'assumptions' && (
        <div className="space-y-4">
          {!activeTable || catCols.length === 0 || numericCols.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
              Requires at least one categorical grouping column and one numeric variable in the active worksheet.
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-2">
                  <span className="font-medium text-slate-700">Grouping Variable:</span>
                  <select value={effAG} onChange={(e) => setAssumpGroup(e.target.value)} className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]">
                    {catCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <span className="font-medium text-slate-700">Outcome Variable:</span>
                  <select value={effAV} onChange={(e) => setAssumpVal(e.target.value)} className="border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]">
                    {numericCols.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              </div>
              {assumptionSummary && (
                <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
                  <div className="flex items-start gap-2.5">
                    {assumptionSummary.normalityOk && assumptionSummary.varianceHomogeneous ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1 text-xs">
                      <div className="font-semibold text-slate-900">
                        Recommended Test: {assumptionSummary.recommendedTest} · Post-hoc: {assumptionSummary.postHocTest}
                      </div>
                      <p className="text-slate-600">{assumptionSummary.rationale}</p>
                    </div>
                  </div>
                  <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                    <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                      <tr>
                        <th className="py-1.5 text-left">Group</th>
                        <th className="py-1.5 text-right">n</th>
                        <th className="py-1.5 text-right">SD</th>
                        <th className="py-1.5 text-right">Shapiro–Wilk W</th>
                        <th className="py-1.5 text-right">p-value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assumptionSummary.groupNormality.map((g) => (
                        <tr key={g.group}>
                          <td className="py-1.5 font-sans text-slate-900">{g.group}</td>
                          <td className="py-1.5 text-right">{g.n}</td>
                          <td className="py-1.5 text-right">{g.sd.toFixed(3)}</td>
                          <td className="py-1.5 text-right">{g.shapiroW !== null ? g.shapiroW.toFixed(4) : 'n<3'}</td>
                          <td className="py-1.5 text-right">{g.shapiroP !== null ? formatP(g.shapiroP) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
