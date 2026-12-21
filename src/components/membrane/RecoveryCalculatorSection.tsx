import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, PlusCircle } from 'lucide-react';
import type { DataTableAsset } from '../../core/types';
import {
  buildBatchExtractionTable,
  computeExtractionMetrics,
  type AmountUnit,
  type ConcUnit,
  type VolUnit,
} from '../../core/membrane/membraneModels';
import { useI18n } from '../../core/i18n/I18nContext';

interface RecoveryCalculatorSectionProps {
  table: DataTableAsset | null;
  defaultCInitialCol?: string;
  defaultCAcceptorCol?: string;
  defaultVDonorCol?: string;
  defaultVAcceptorCol?: string;
  onAddWorksheet: (tbl: DataTableAsset) => void;
  onNotify: (msg: string) => void;
}

const CONC_UNITS: ConcUnit[] = ['ng/mL', 'µg/L', 'µg/mL', 'mg/L', 'mg/mL', 'g/L', 'nM', 'µM', 'mM', 'M'];
const VOL_UNITS: VolUnit[] = ['nL', 'µL', 'mL', 'L'];
const AMOUNT_UNITS: AmountUnit[] = ['pg', 'ng', 'µg', 'mg', 'g', 'pmol', 'nmol', 'µmol', 'mmol', 'mol'];

const parseOpt = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export const RecoveryCalculatorSection: React.FC<RecoveryCalculatorSectionProps> = ({
  table,
  defaultCInitialCol,
  defaultCAcceptorCol,
  defaultVDonorCol,
  defaultVAcceptorCol,
  onAddWorksheet,
  onNotify,
}) => {
  const { tx } = useI18n();

  const [mode, setMode] = useState<'conc_volume' | 'amount'>('conc_volume');

  // Single-run calculator inputs (intentionally blank until user enters or loads example? No hardcoded fake experimental records — start blank with clear placeholder hints!)
  const [c0, setC0] = useState('');
  const [c0Unit, setC0Unit] = useState<ConcUnit>('µg/mL');
  const [ca, setCa] = useState('');
  const [caUnit, setCaUnit] = useState<ConcUnit>('µg/mL');
  const [vd, setVd] = useState('');
  const [vdUnit, setVdUnit] = useState<VolUnit>('mL');
  const [va, setVa] = useState('');
  const [vaUnit, setVaUnit] = useState<VolUnit>('µL');
  const [dilution, setDilution] = useState('1');
  const [molarMass, setMolarMass] = useState('');

  // Amount mode
  const [n0, setN0] = useState('');
  const [n0Unit, setN0Unit] = useState<AmountUnit>('µg');
  const [na, setNa] = useState('');
  const [naUnit, setNaUnit] = useState<AmountUnit>('µg');

  const hasAnyInput =
    mode === 'conc_volume'
      ? Boolean(c0.trim() || ca.trim() || vd.trim() || va.trim())
      : Boolean(n0.trim() || na.trim());

  const result = useMemo(() => {
    if (!hasAnyInput) return null;
    return computeExtractionMetrics({
      mode,
      cInitial: parseOpt(c0),
      cInitialUnit: c0Unit,
      cAcceptor: parseOpt(ca),
      cAcceptorUnit: caUnit,
      vDonor: parseOpt(vd),
      vDonorUnit: vdUnit,
      vAcceptor: parseOpt(va),
      vAcceptorUnit: vaUnit,
      acceptorDilutionFactor: parseOpt(dilution) ?? 1,
      molarMassGPerMol: parseOpt(molarMass),
      nInitial: parseOpt(n0),
      nInitialUnit: n0Unit,
      nExtracted: parseOpt(na),
      nExtractedUnit: naUnit,
    });
  }, [hasAnyInput, mode, c0, c0Unit, ca, caUnit, vd, vdUnit, va, vaUnit, dilution, molarMass, n0, n0Unit, na, naUnit]);

  // Batch dataset calculator
  const numCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 1)
      .map((p) => p.name);
  }, [table]);

  const [bC0Col, setBC0Col] = useState(defaultCInitialCol ?? '');
  const [bC0Unit, setBC0Unit] = useState<ConcUnit>('µg/mL');
  const [bCaCol, setBCaCol] = useState(defaultCAcceptorCol ?? '');
  const [bCaUnit, setBCaUnit] = useState<ConcUnit>('µg/mL');
  const [bVdMode, setBVdMode] = useState<'col' | 'const'>(defaultVDonorCol ? 'col' : 'const');
  const [bVdCol, setBVdCol] = useState(defaultVDonorCol ?? '');
  const [bVdConst, setBVdConst] = useState('');
  const [bVdUnit, setBVdUnit] = useState<VolUnit>('mL');
  const [bVaMode, setBVaMode] = useState<'col' | 'const'>(defaultVAcceptorCol ? 'col' : 'const');
  const [bVaCol, setBVaCol] = useState(defaultVAcceptorCol ?? '');
  const [bVaConst, setBVaConst] = useState('');
  const [bVaUnit, setBVaUnit] = useState<VolUnit>('µL');
  const [bDil, setBDil] = useState('1');
  const [bMm, setBMm] = useState('');

  const effBC0 = numCols.includes(bC0Col)
    ? bC0Col
    : defaultCInitialCol && numCols.includes(defaultCInitialCol)
    ? defaultCInitialCol
    : numCols[0] ?? '';
  const effBCa = numCols.includes(bCaCol)
    ? bCaCol
    : defaultCAcceptorCol && numCols.includes(defaultCAcceptorCol)
    ? defaultCAcceptorCol
    : numCols[1] ?? numCols[0] ?? '';
  const effBVdCol = numCols.includes(bVdCol)
    ? bVdCol
    : defaultVDonorCol && numCols.includes(defaultVDonorCol)
    ? defaultVDonorCol
    : numCols[0] ?? '';
  const effBVaCol = numCols.includes(bVaCol)
    ? bVaCol
    : defaultVAcceptorCol && numCols.includes(defaultVAcceptorCol)
    ? defaultVAcceptorCol
    : numCols[0] ?? '';

  const handleBatchCompute = () => {
    if (!table || !effBC0 || !effBCa) return;
    const out = buildBatchExtractionTable({
      sourceTable: table,
      cInitialCol: effBC0,
      cInitialUnit: bC0Unit,
      cAcceptorCol: effBCa,
      cAcceptorUnit: bCaUnit,
      vDonorCol: bVdMode === 'col' ? effBVdCol : undefined,
      vDonorConst: bVdMode === 'const' ? parseOpt(bVdConst) : undefined,
      vDonorUnit: bVdUnit,
      vAcceptorCol: bVaMode === 'col' ? effBVaCol : undefined,
      vAcceptorConst: bVaMode === 'const' ? parseOpt(bVaConst) : undefined,
      vAcceptorUnit: bVaUnit,
      dilutionFactor: parseOpt(bDil) ?? 1,
      molarMassGPerMol: parseOpt(bMm),
    });
    onAddWorksheet(out.table);
    onNotify(
      tx(
        `Created worksheet "${out.table.name}" (EF computed: ${out.computedEf}, Recovery % computed: ${out.computedEr}${out.computedEr === 0 ? ' — phase volumes missing' : ''}).`,
        `کاربرگ «${out.table.name}» ایجاد شد (EF محاسبه‌شده: ${out.computedEf}، بازیابی ٪: ${out.computedEr}).`
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* Fundamental distinction callout */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-4 py-3 text-xs text-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <div className="font-semibold text-slate-900">
            {tx('Enrichment Factor (EF) — Concentration-Based', 'ضریب تغلیظ (EF) — مبتنی بر غلظت')}
          </div>
          <div className="font-mono text-[11px] text-blue-800 mt-1">
            EF = C_acceptor / C_initial
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5">
            {tx(
              'Can be computed from donor and acceptor concentrations alone (with matching dimensions or molar mass). Bounded above by EF_max = V_donor / V_acceptor at 100% recovery.',
              'تنها از غلظت فاز دهنده و پذیرنده قابل محاسبه است (با ابعاد همسان یا جرم مولی). حد بالای نظری آن EF_max = V_donor / V_acceptor است.'
            )}
          </p>
        </div>
        <div>
          <div className="font-semibold text-slate-900">
            {tx('Extraction Recovery (ER%) — Mass / Molar-Based', 'بازده استخراج (ER%) — مبتنی بر جرم / مول')}
          </div>
          <div className="font-mono text-[11px] text-emerald-800 mt-1">
            ER (%) = (n_a / n_0) × 100 = [(C_a · V_a) / (C_0 · V_0)] × 100
          </div>
          <p className="text-[11px] text-slate-600 mt-0.5">
            {tx(
              'Strictly requires BOTH donor (V_0) and acceptor (V_a) volumes when computed from concentrations. VeriStat Lab refuses to estimate ER% if either volume is missing.',
              'در محاسبه از روی غلظت، هر دو حجم فاز دهنده (V_0) و پذیرنده (V_a) الزامی است. در نبود هر حجم، محاسبه ER% انجام نمی‌شود.'
            )}
          </p>
        </div>
      </div>

      {/* Single Calculation Panel */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Calculator className="w-3.5 h-3.5 text-blue-700" />
            {tx('Single-Run Dimensional Calculator', 'ماشین‌حساب ابعادی تک‌اجرا')}
          </div>
          <div className="flex items-center gap-1 border border-slate-200 rounded p-0.5 bg-white text-[11px]">
            <button
              type="button"
              onClick={() => setMode('conc_volume')}
              className={`px-2.5 py-0.5 rounded font-medium ${
                mode === 'conc_volume' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tx('Concentration & Volume', 'غلظت و حجم')}
            </button>
            <button
              type="button"
              onClick={() => setMode('amount')}
              className={`px-2.5 py-0.5 rounded font-medium ${
                mode === 'amount' ? 'bg-blue-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tx('Direct Mass / Molar Amount', 'مقدار مستقیم جرم / مول')}
            </button>
          </div>
        </div>

        <div className="p-4 space-y-4">
          {mode === 'conc_volume' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Initial Donor Conc. (C₀)', 'غلظت اولیه دهنده (C₀)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={c0}
                    onChange={(e) => setC0(e.target.value)}
                    placeholder="e.g. 10"
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={c0Unit}
                    onChange={(e) => setC0Unit(e.target.value as ConcUnit)}
                    className="w-24 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {CONC_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Final Acceptor Conc. (Cₐ)', 'غلظت نهایی پذیرنده (Cₐ)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={ca}
                    onChange={(e) => setCa(e.target.value)}
                    placeholder="e.g. 160"
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={caUnit}
                    onChange={(e) => setCaUnit(e.target.value as ConcUnit)}
                    className="w-24 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {CONC_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Acceptor Dilution Factor', 'ضریب رقت پذیرنده')}
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={dilution}
                  onChange={(e) => setDilution(e.target.value)}
                  placeholder="1"
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Donor / Sample Volume (V₀)', 'حجم فاز دهنده / نمونه (V₀)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={vd}
                    onChange={(e) => setVd(e.target.value)}
                    placeholder={tx('required for ER%', 'الزامی برای ER%')}
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={vdUnit}
                    onChange={(e) => setVdUnit(e.target.value as VolUnit)}
                    className="w-20 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {VOL_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Acceptor Volume (Vₐ)', 'حجم فاز پذیرنده (Vₐ)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={va}
                    onChange={(e) => setVa(e.target.value)}
                    placeholder={tx('required for ER%', 'الزامی برای ER%')}
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={vaUnit}
                    onChange={(e) => setVaUnit(e.target.value as VolUnit)}
                    className="w-20 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {VOL_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Molar Mass (g/mol, optional)', 'جرم مولی (g/mol، اختیاری)')}
                </span>
                <input
                  type="number"
                  step="any"
                  value={molarMass}
                  onChange={(e) => setMolarMass(e.target.value)}
                  placeholder={tx('Only for mass ↔ molar', 'فقط تبدیل جرم ↔ مول')}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Initial Analyte Amount (n₀)', 'مقدار اولیه آنالیت (n₀)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={n0}
                    onChange={(e) => setN0(e.target.value)}
                    placeholder="e.g. 50"
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={n0Unit}
                    onChange={(e) => setN0Unit(e.target.value as AmountUnit)}
                    className="w-24 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {AMOUNT_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Extracted Amount (nₐ)', 'مقدار استخراج‌شده (nₐ)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={na}
                    onChange={(e) => setNa(e.target.value)}
                    placeholder="e.g. 40"
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={naUnit}
                    onChange={(e) => setNaUnit(e.target.value as AmountUnit)}
                    className="w-24 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {AMOUNT_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Molar Mass (g/mol, optional)', 'جرم مولی (g/mol، اختیاری)')}
                </span>
                <input
                  type="number"
                  step="any"
                  value={molarMass}
                  onChange={(e) => setMolarMass(e.target.value)}
                  placeholder={tx('Only for mass ↔ molar', 'فقط تبدیل جرم ↔ مول')}
                  className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                />
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Donor Volume V₀ (optional for EF)', 'حجم دهنده V₀ (اختیاری برای EF)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={vd}
                    onChange={(e) => setVd(e.target.value)}
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={vdUnit}
                    onChange={(e) => setVdUnit(e.target.value as VolUnit)}
                    className="w-20 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {VOL_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block font-medium text-slate-700">
                  {tx('Acceptor Volume Vₐ (optional for EF)', 'حجم پذیرنده Vₐ (اختیاری برای EF)')}
                </span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={va}
                    onChange={(e) => setVa(e.target.value)}
                    className="flex-1 border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                  />
                  <select
                    value={vaUnit}
                    onChange={(e) => setVaUnit(e.target.value as VolUnit)}
                    className="w-20 border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px] bg-white"
                  >
                    {VOL_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>
            </div>
          )}

          {/* Output cards */}
          {result && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              {result.errors.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-md px-3.5 py-2 text-xs text-rose-900 space-y-1">
                  {result.errors.map((e, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{e}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx('Extraction Recovery (ER%)', 'بازده استخراج (ER%)')}
                  </div>
                  <div
                    className={`font-mono text-xl font-semibold tabular-nums mt-0.5 ${
                      result.recoveryPct === null
                        ? 'text-slate-400'
                        : result.recoveryPct > 100
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {result.recoveryPct !== null ? `${result.recoveryPct.toFixed(2)}%` : tx('Not computed', 'محاسبه نشد')}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    {tx('Mass / molar balance', 'موازنه جرم / مول')}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx('Enrichment Factor (EF)', 'ضریب تغلیظ (EF)')}
                  </div>
                  <div className="font-mono text-xl font-semibold text-blue-700 tabular-nums mt-0.5">
                    {result.enrichmentFactor !== null ? result.enrichmentFactor.toFixed(3) : '—'}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    {tx('Concentration ratio Cₐ / C₀', 'نسبت غلظت Cₐ / C₀')}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx('Theoretical EF_max', 'حد بالای نظری EF_max')}
                  </div>
                  <div className="font-mono text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                    {result.maxTheoreticalEf !== null ? result.maxTheoreticalEf.toFixed(2) : '—'}
                  </div>
                  <div className="text-[10.5px] text-slate-500 font-mono tabular-nums">
                    {result.phaseRatio !== null ? `Vₐ/V₀ = ${result.phaseRatio.toExponential(2)}` : 'V₀ / Vₐ'}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx(`Amounts (${result.amountBaseUnit})`, `مقادیر (${result.amountBaseUnit})`)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-800 tabular-nums mt-1 space-y-0.5">
                    <div>
                      n₀: {result.initialAmountBase !== null ? result.initialAmountBase.toExponential(3) : '—'}
                    </div>
                    <div>
                      nₐ: {result.extractedAmountBase !== null ? result.extractedAmountBase.toExponential(3) : '—'}
                    </div>
                  </div>
                </div>
              </div>

              {result.warnings.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-md px-3.5 py-2 text-xs text-amber-950 space-y-1">
                  {result.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {result.formulaUsed.length > 0 && (
                <div className="text-[11px] text-slate-600 font-mono space-y-0.5 bg-slate-50 border border-slate-200 rounded px-3 py-2">
                  {result.formulaUsed.map((f, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Batch Dataset Derivation */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
          {tx(
            'Batch Dataset Calculation (Derive Calc_EF, Calc_Recovery (%), Calc_EF_max)',
            'محاسبه دسته‌ای روی مجموعه‌داده (ایجاد ستون‌های EF و بازیابی)'
          )}
        </div>
        {!table || numCols.length < 2 ? (
          <div className="p-4 text-xs text-slate-500">
            {tx(
              'Load a worksheet with at least two numeric concentration columns (C_initial and C_acceptor) to batch-calculate a derived worksheet while preserving all raw columns.',
              'برای محاسبه دسته‌ای، کاربرگی با حداقل دو ستون عددی غلظت (C_initial و C_acceptor) بارگذاری کنید.'
            )}
          </div>
        ) : (
          <div className="p-4 space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="block text-[10.5px] font-medium text-slate-600">C_initial column</span>
                <div className="flex gap-1">
                  <select
                    value={effBC0}
                    onChange={(e) => setBC0Col(e.target.value)}
                    className="flex-1 min-w-0 border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
                  >
                    {numCols.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={bC0Unit}
                    onChange={(e) => setBC0Unit(e.target.value as ConcUnit)}
                    className="w-20 border border-slate-300 rounded px-1 py-1 font-mono text-[11px] bg-white"
                  >
                    {CONC_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <label className="space-y-1">
                <span className="block text-[10.5px] font-medium text-slate-600">C_acceptor column</span>
                <div className="flex gap-1">
                  <select
                    value={effBCa}
                    onChange={(e) => setBCaCol(e.target.value)}
                    className="flex-1 min-w-0 border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
                  >
                    {numCols.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={bCaUnit}
                    onChange={(e) => setBCaUnit(e.target.value as ConcUnit)}
                    className="w-20 border border-slate-300 rounded px-1 py-1 font-mono text-[11px] bg-white"
                  >
                    {CONC_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </label>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-slate-600">
                  <span>V_donor</span>
                  <button
                    type="button"
                    onClick={() => setBVdMode(bVdMode === 'col' ? 'const' : 'col')}
                    className="text-blue-700 hover:underline"
                  >
                    {bVdMode === 'col' ? tx('use constant', 'مقدار ثابت') : tx('use column', 'از ستون')}
                  </button>
                </div>
                <div className="flex gap-1">
                  {bVdMode === 'col' ? (
                    <select
                      value={effBVdCol}
                      onChange={(e) => setBVdCol(e.target.value)}
                      className="flex-1 min-w-0 border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
                    >
                      {numCols.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={bVdConst}
                      onChange={(e) => setBVdConst(e.target.value)}
                      placeholder="blank = omit ER%"
                      className="flex-1 min-w-0 border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
                    />
                  )}
                  <select
                    value={bVdUnit}
                    onChange={(e) => setBVdUnit(e.target.value as VolUnit)}
                    className="w-16 border border-slate-300 rounded px-1 py-1 font-mono text-[11px] bg-white"
                  >
                    {VOL_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px] font-medium text-slate-600">
                  <span>V_acceptor</span>
                  <button
                    type="button"
                    onClick={() => setBVaMode(bVaMode === 'col' ? 'const' : 'col')}
                    className="text-blue-700 hover:underline"
                  >
                    {bVaMode === 'col' ? tx('use constant', 'مقدار ثابت') : tx('use column', 'از ستون')}
                  </button>
                </div>
                <div className="flex gap-1">
                  {bVaMode === 'col' ? (
                    <select
                      value={effBVaCol}
                      onChange={(e) => setBVaCol(e.target.value)}
                      className="flex-1 min-w-0 border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
                    >
                      {numCols.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={bVaConst}
                      onChange={(e) => setBVaConst(e.target.value)}
                      placeholder="blank = omit ER%"
                      className="flex-1 min-w-0 border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
                    />
                  )}
                  <select
                    value={bVaUnit}
                    onChange={(e) => setBVaUnit(e.target.value as VolUnit)}
                    className="w-16 border border-slate-300 rounded px-1 py-1 font-mono text-[11px] bg-white"
                  >
                    {VOL_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <span>{tx('Dilution factor:', 'ضریب رقت:')}</span>
                  <input
                    type="number"
                    step="any"
                    value={bDil}
                    onChange={(e) => setBDil(e.target.value)}
                    className="w-16 border border-slate-300 rounded px-1.5 py-1 font-mono text-[11px] tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <span>{tx('Molar mass (g/mol):', 'جرم مولی:')}</span>
                  <input
                    type="number"
                    step="any"
                    value={bMm}
                    onChange={(e) => setBMm(e.target.value)}
                    placeholder="optional"
                    className="w-24 border border-slate-300 rounded px-1.5 py-1 font-mono text-[11px] tabular-nums"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleBatchCompute}
                className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-1.5 rounded-md"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                {tx('Generate Worksheet with EF & Recovery (%)', 'ایجاد کاربرگ با EF و بازیابی (٪)')}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
