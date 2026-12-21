import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  FlaskConical,
  Table2,
} from 'lucide-react';
import type { DataTableAsset, ScientificTableOutput } from '../../core/types';
import type { MembraneFormulation, MultiplicityCorrection } from '../../core/membrane/types';
import {
  formatDesMolarRatio,
  isDesLabel,
  isDesMolarRatioComplete,
  resolveMembraneColor,
  sortMembraneLabels,
} from '../../core/membrane/membraneLibrary';
import {
  analyseConcentrationEffect,
  type ConcModelKind,
} from '../../core/membrane/membraneModels';
import {
  runMembraneScreening,
  type ScreeningMethodMode,
} from '../../core/membrane/membraneStats';
import {
  ConcentrationCurveSvg,
  MembraneScreeningSvg,
  type ErrorBarKind,
  type MembranePlotKind,
} from '../charts/MembraneCharts';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../../core/export/exporters';
import { formatP } from '../../core/viz/palettes';
import { useI18n } from '../../core/i18n/I18nContext';

interface DesOptimisationSectionProps {
  table: DataTableAsset | null;
  library: MembraneFormulation[];
  defaultDesConcCol?: string;
  defaultDesConcUnit?: string;
  defaultDesTypeCol?: string;
  defaultMembraneCol?: string;
  defaultRecoveryCol?: string;
  defaultEfCol?: string;
  defaultSignalCol?: string;
  onEditInLibrary: () => void;
  onQuickSaveDesMolarRatio: (id: string, parts: (number | null)[]) => void;
  onSelectDesOptimum: (desId: string | undefined, conc: number | null, unit: string) => void;
  onSaveTable: (tbl: ScientificTableOutput) => void;
  onOpenImport: () => void;
  onNotify: (msg: string) => void;
}

export const DesOptimisationSection: React.FC<DesOptimisationSectionProps> = ({
  table,
  library,
  defaultDesConcCol,
  defaultDesConcUnit = '% w/v',
  defaultDesTypeCol,
  defaultMembraneCol,
  defaultRecoveryCol,
  defaultEfCol,
  defaultSignalCol,
  onEditInLibrary,
  onQuickSaveDesMolarRatio,
  onSelectDesOptimum,
  onSaveTable,
  onOpenImport,
  onNotify,
}) => {
  const { tx } = useI18n();
  const concSvgRef = useRef<SVGSVGElement>(null);
  const cmpSvgRef = useRef<SVGSVGElement>(null);

  const desSystems = useMemo(
    () => library.filter((m) => m.isDesSystem || m.family === 'des_modified'),
    [library]
  );

  // Quick inline molar ratio editor for DES3 (or any DES with unconfigured molar ratio)
  const [editingRatioId, setEditingRatioId] = useState<string | null>(null);
  const [ratioDraft, setRatioDraft] = useState<string[]>([]);

  const numCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 3)
      .map((p) => p.name);
  }, [table]);

  const catCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter(
        (p) =>
          (p.kind === 'categorical' || p.kind === 'binary' || p.kind === 'text') &&
          p.uniqueCount >= 2 &&
          p.uniqueCount <= 40
      )
      .map((p) => p.name);
  }, [table]);

  const [subTab, setSubTab] = useState<'concentration' | 'comparison'>('concentration');

  // DES Concentration curve state
  const [desConcCol, setDesConcCol] = useState(defaultDesConcCol ?? '');
  const [desConcUnit, setDesConcUnit] = useState(defaultDesConcUnit);
  const [desFilterCol, setDesFilterCol] = useState(defaultDesTypeCol ?? defaultMembraneCol ?? '');
  const [desFilterVal, setDesFilterVal] = useState('__all__');
  const [respCol, setRespCol] = useState(defaultRecoveryCol ?? defaultEfCol ?? defaultSignalCol ?? '');
  const [modelKind, setModelKind] = useState<ConcModelKind | 'auto'>('auto');
  const [errMode, setErrMode] = useState<ErrorBarKind>('sd');
  const [showCi, setShowCi] = useState(true);
  const [showPts, setShowPts] = useState(true);

  const effConcCol = numCols.includes(desConcCol)
    ? desConcCol
    : defaultDesConcCol && numCols.includes(defaultDesConcCol)
    ? defaultDesConcCol
    : numCols.find((c) => /des/i.test(c)) ?? numCols[0] ?? '';

  const effFilterCol = catCols.includes(desFilterCol)
    ? desFilterCol
    : defaultDesTypeCol && catCols.includes(defaultDesTypeCol)
    ? defaultDesTypeCol
    : defaultMembraneCol && catCols.includes(defaultMembraneCol)
    ? defaultMembraneCol
    : '';

  const effRespCol = numCols.includes(respCol)
    ? respCol
    : defaultRecoveryCol && numCols.includes(defaultRecoveryCol)
    ? defaultRecoveryCol
    : numCols.find((c) => c !== effConcCol) ?? numCols[0] ?? '';

  const filterValues = useMemo(() => {
    if (!table || !effFilterCol) return [];
    return Array.from(
      new Set(table.rows.map((r) => String(r[effFilterCol] ?? '').trim()).filter(Boolean))
    );
  }, [table, effFilterCol]);

  const concAnalysis = useMemo(() => {
    if (!table || !effConcCol || !effRespCol || effConcCol === effRespCol) return null;
    const obs: { x: number; y: number; rowIndex: number }[] = [];
    for (const r of table.rows) {
      if (effFilterCol && desFilterVal !== '__all__') {
        if (String(r[effFilterCol] ?? '').trim() !== desFilterVal) continue;
      }
      const x = r[effConcCol];
      const y = r[effRespCol];
      if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
        obs.push({ x, y, rowIndex: r.__rowIndex });
      }
    }
    return analyseConcentrationEffect({
      obs,
      xCol: effConcCol,
      yCol: effRespCol,
      unit: desConcUnit,
    });
  }, [table, effConcCol, effRespCol, effFilterCol, desFilterVal, desConcUnit]);

  const activeModel = useMemo(() => {
    if (!concAnalysis) return null;
    const want = modelKind === 'auto' ? concAnalysis.recommendedModelKind : modelKind;
    return concAnalysis.models.find((m) => m.kind === want) ?? concAnalysis.models[0] ?? null;
  }, [concAnalysis, modelKind]);

  // Multi-response per-DES-level table (Recovery, EF, Signal, RSD%)
  const quickResponses = useMemo(() => {
    const picks = [defaultRecoveryCol, defaultEfCol, defaultSignalCol].filter(
      (c): c is string => Boolean(c && numCols.includes(c) && c !== effConcCol)
    );
    const unique = Array.from(new Set(picks));
    if (unique.length > 0) return unique;
    return numCols.filter((c) => c !== effConcCol).slice(0, 4);
  }, [defaultRecoveryCol, defaultEfCol, defaultSignalCol, numCols, effConcCol]);

  // DES1 vs DES3 vs Conventional Gel Comparison state
  const [cmpGroupCol, setCmpGroupCol] = useState(defaultMembraneCol ?? defaultDesTypeCol ?? '');
  const [cmpRespCol, setCmpRespCol] = useState(defaultRecoveryCol ?? '');
  const [cmpScope, setCmpScope] = useState<'all_with_des' | 'des_only' | 'des_vs_gel_pooled'>('all_with_des');
  const [cmpMethod, setCmpMethod] = useState<ScreeningMethodMode>('auto');
  const [cmpCorr, setCmpCorr] = useState<MultiplicityCorrection>('holm');
  const [cmpPlot, setCmpPlot] = useState<MembranePlotKind>('bar');

  const effCmpGroupCol = catCols.includes(cmpGroupCol)
    ? cmpGroupCol
    : defaultMembraneCol && catCols.includes(defaultMembraneCol)
    ? defaultMembraneCol
    : defaultDesTypeCol && catCols.includes(defaultDesTypeCol)
    ? defaultDesTypeCol
    : catCols[0] ?? '';

  const effCmpRespCol = numCols.includes(cmpRespCol)
    ? cmpRespCol
    : defaultRecoveryCol && numCols.includes(defaultRecoveryCol)
    ? defaultRecoveryCol
    : numCols[0] ?? '';

  const comparisonResult = useMemo(() => {
    if (!table || !effCmpGroupCol || !effCmpRespCol) return null;
    const map = new Map<string, { values: number[]; rowIndices: number[]; isDes: boolean }>();
    let missingCount = 0;

    for (const r of table.rows) {
      const rawG = r[effCmpGroupCol];
      if (rawG === null || rawG === undefined) continue;
      const gLabel = String(rawG).trim();
      if (!gLabel) continue;
      const desFlag = isDesLabel(gLabel, library);
      if (cmpScope === 'des_only' && !desFlag) continue;

      const key = cmpScope === 'des_vs_gel_pooled' && !desFlag ? 'Conventional Gel (pooled)' : gLabel;
      const y = r[effCmpRespCol];
      if (typeof y !== 'number' || !Number.isFinite(y)) {
        missingCount++;
        continue;
      }
      const entry = map.get(key) ?? { values: [], rowIndices: [], isDes: desFlag };
      entry.values.push(y);
      entry.rowIndices.push(r.__rowIndex);
      map.set(key, entry);
    }

    const sortedKeys = sortMembraneLabels(Array.from(map.keys()), library);
    const groups = sortedKeys.map((label, i) => {
      const e = map.get(label)!;
      return {
        label,
        values: e.values,
        rowIndices: e.rowIndices,
        color:
          label === 'Conventional Gel (pooled)'
            ? '#94a3b8'
            : resolveMembraneColor(label, library, i),
        isDes: e.isDes,
      };
    });
    if (groups.length < 2) return null;
    return runMembraneScreening({
      groups,
      responseCol: effCmpRespCol,
      groupCol: effCmpGroupCol,
      missingCount,
      methodMode: cmpMethod,
      correction: cmpCorr,
    });
  }, [table, effCmpGroupCol, effCmpRespCol, library, cmpScope, cmpMethod, cmpCorr]);

  const startQuickRatioEdit = (m: MembraneFormulation) => {
    setEditingRatioId(m.id);
    setRatioDraft(
      (m.desSpec?.constituents ?? []).map((c) =>
        c.molarPart !== null && Number.isFinite(c.molarPart) ? String(c.molarPart) : ''
      )
    );
  };

  const commitQuickRatioEdit = (m: MembraneFormulation) => {
    const parts = ratioDraft.map((s) => {
      const t = s.trim();
      if (!t) return null;
      const n = Number(t);
      return Number.isFinite(n) && n > 0 ? n : null;
    });
    onQuickSaveDesMolarRatio(m.id, parts);
    setEditingRatioId(null);
    onNotify(tx(`Updated stoichiometric molar ratio for ${m.name}.`, `نسبت مولی استوکیومتری ${m.name} به‌روزرسانی شد.`));
  };

  const handleSaveConcTable = () => {
    if (!concAnalysis || !table) return;
    const tbl: ScientificTableOutput = {
      id: `tbl_des_conc_${Date.now()}`,
      title: `DES Concentration Optimisation — ${concAnalysis.xCol} → ${concAnalysis.yCol}`,
      subtitle: `${table.name}${desFilterVal !== '__all__' ? ` · Filtered: ${desFilterVal}` : ''} · Unit: ${desConcUnit}`,
      footnote: `Observed max: ${concAnalysis.observedBest.x} ${desConcUnit} (mean = ${concAnalysis.observedBest.mean.toFixed(3)}). ${
        activeModel
          ? `Model-predicted optimum (${activeModel.label}): ${activeModel.predictedOptimumX.toFixed(3)} ${desConcUnit} (ŷ = ${activeModel.predictedOptimumY.toFixed(3)}).`
          : ''
      }`,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: [
        `DES Conc. (${desConcUnit})`,
        'n',
        `Mean ${concAnalysis.yCol}`,
        'SD',
        'SEM',
        'RSD%',
        '95% CI',
        'Median',
      ],
      numericColIndices: [0, 1, 2, 3, 4, 5, 7],
      rows: concAnalysis.levels.map((lv) => [
        lv.level,
        lv.stats.n,
        lv.stats.mean.toFixed(3),
        lv.stats.n >= 2 ? lv.stats.sd.toFixed(3) : '—',
        lv.stats.n >= 2 ? lv.stats.sem.toFixed(3) : '—',
        lv.stats.n >= 2 && Number.isFinite(lv.stats.rsd) ? lv.stats.rsd.toFixed(2) : '—',
        lv.stats.n >= 2 ? `[${lv.stats.ci95Low.toFixed(2)}, ${lv.stats.ci95High.toFixed(2)}]` : '—',
        lv.stats.median.toFixed(3),
      ]),
    };
    onSaveTable(tbl);
    onNotify(tx('Saved DES concentration table to Project Tables.', 'جدول غلظت DES در جدول‌های پروژه ذخیره شد.'));
  };

  return (
    <div className="space-y-5">
      {/* Scientific non-equivalence notice */}
      <div className="bg-amber-50/80 border border-amber-200 rounded-md px-4 py-2.5 text-xs text-amber-950 flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        <div className="leading-relaxed">
          <span className="font-semibold">
            {tx('Non-Equivalence & Parameter Separation Notice: ', 'هشدار عدم معادل‌بودن و تفکیک پارامترها: ')}
          </span>
          {tx(
            'Different DES systems (e.g., DES1 vs. DES3) have distinct chemical and physical properties (viscosity, hydrogen-bonding acidity, conductivity, miscibility) and are NOT assumed equivalent. Internal DES molar ratio (stoichiometry) is tracked strictly separately from DES concentration added to the membrane.',
            'سامانه‌های مختلف DES (مانند DES1 و DES3) ویژگی‌های شیمیایی و فیزیکی متفاوتی (ویسکوزیته، اسیدیته پیوند هیدروژنی، رسانایی) دارند و معادل فرض نمی‌شوند. نسبت مولی داخلی DES کاملاً جدا از غلظت DES اضافه‌شده به غشا ثبت می‌شود.'
          )}
        </div>
      </div>

      {/* Registered DES systems strip */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <FlaskConical className="w-3.5 h-3.5 text-blue-700" />
            {tx(`Registered DES Systems (${desSystems.length})`, `سامانه‌های DES ثبت‌شده (${desSystems.length})`)}
          </div>
          <button
            type="button"
            onClick={onEditInLibrary}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900"
          >
            <Edit3 className="w-3 h-3" />
            {tx('Add / Manage DES in Library', 'افزودن / مدیریت DES در کتابخانه')}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {desSystems.map((m) => {
            const complete = isDesMolarRatioComplete(m);
            const isEditing = editingRatioId === m.id;
            return (
              <div key={m.id} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-slate-900 shrink-0"
                      style={{ backgroundColor: m.color }}
                    />
                    <span className="font-semibold text-slate-900">{m.name}</span>
                    <span className="font-mono text-[10px] text-slate-500">{m.id}</span>
                  </div>
                  {m.desSpec && !isEditing && (
                    <button
                      type="button"
                      onClick={() => startQuickRatioEdit(m)}
                      className="text-[11px] text-blue-700 hover:underline whitespace-nowrap"
                    >
                      {complete
                        ? tx('Edit ratio', 'ویرایش نسبت')
                        : tx('Set molar ratio', 'تنظیم نسبت مولی')}
                    </button>
                  )}
                </div>

                {/* Constituents HBA / HBD / Additional */}
                <div className="space-y-1 text-[11px]">
                  {(m.desSpec?.constituents ?? []).map((c, idx) => (
                    <div key={c.id} className="flex items-center justify-between gap-2 text-slate-700">
                      <span className="truncate">
                        <span className="font-mono text-[10px] text-slate-500 mr-1.5">[{c.role}]</span>
                        {c.name}
                      </span>
                      {isEditing ? (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={ratioDraft[idx] ?? ''}
                          onChange={(e) =>
                            setRatioDraft((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                          }
                          placeholder="?"
                          aria-label={`${m.name} ${c.name} molar part`}
                          className="w-16 border border-slate-300 rounded px-1.5 py-0.5 font-mono text-[11px] text-right tabular-nums"
                        />
                      ) : (
                        <span className="font-mono tabular-nums text-slate-900">
                          {c.molarPart !== null && Number.isFinite(c.molarPart) ? c.molarPart : '?'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {isEditing ? (
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingRatioId(null)}
                      className="text-[11px] text-slate-600 hover:text-slate-900 px-2 py-0.5"
                    >
                      {tx('Cancel', 'انصراف')}
                    </button>
                    <button
                      type="button"
                      onClick={() => commitQuickRatioEdit(m)}
                      className="bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-medium px-2.5 py-0.5 rounded"
                    >
                      {tx('Save Ratio', 'ذخیره نسبت')}
                    </button>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">{tx('Molar ratio:', 'نسبت مولی:')}</span>
                      <span className={`font-mono font-semibold tabular-nums ${complete ? 'text-slate-900' : 'text-amber-700'}`}>
                        {formatDesMolarRatio(m) === 'User-configurable (unspecified)'
                          ? tx('User-configurable (unspecified)', 'قابل تنظیم توسط کاربر (تعیین‌نشده)')
                          : formatDesMolarRatio(m)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">{tx('DES conc. in membrane:', 'غلظت DES در غشا:')}</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {m.desSpec?.desConcentration !== null && m.desSpec?.desConcentration !== undefined
                          ? `${m.desSpec.desConcentration} ${m.desSpec.desConcentrationUnit ?? '% w/v'}`
                          : tx('Not specified', 'ثبت نشده')}
                      </span>
                    </div>
                    {m.desSpec?.preparationConditions && (
                      <div className="text-[10.5px] text-slate-500 truncate" title={m.desSpec.preparationConditions}>
                        {tx('Prep:', 'آماده‌سازی:')} {m.desSpec.preparationConditions}
                      </div>
                    )}
                    {!complete && (
                      <div className="text-[10.5px] text-amber-800">
                        {tx('Intentionally unassumed — enter exact experimental molar ratio.', 'عمداً فرض نشده — نسبت مولی دقیق آزمایش را وارد کنید.')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Sub-mode switcher */}
      <div className="flex items-center gap-4 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setSubTab('concentration')}
          className={`pb-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            subTab === 'concentration'
              ? 'border-blue-700 text-blue-700 font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          {tx('DES Concentration Optimisation', 'بهینه‌سازی غلظت DES')}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('comparison')}
          className={`pb-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
            subTab === 'comparison'
              ? 'border-blue-700 text-blue-700 font-semibold'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          {tx('DES1 vs. DES3 vs. Conventional Gel', 'مقایسه DES1، DES3 و غشای ژلی مرسوم')}
        </button>
      </div>

      {!table ? (
        <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-2.5">
          <div className="text-sm font-semibold text-slate-900">
            {tx('Import a DES Experimental Dataset', 'یک مجموعه‌داده آزمایشگاهی DES وارد کنید')}
          </div>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            {tx(
              'You can already configure DES1, DES3, and custom DES stoichiometry above. To optimise DES concentration or statistically compare DES1 vs. DES3 vs. gel membranes, upload your Excel or CSV dataset.',
              'هم‌اکنون می‌توانید استوکیومتری DES1، DES3 و DESهای سفارشی را در بالا تنظیم کنید. برای بهینه‌سازی غلظت DES یا مقایسه آماری DES1، DES3 و غشاهای ژلی، فایل اکسل یا CSV خود را بارگذاری کنید.'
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
      ) : subTab === 'concentration' ? (
        <div className="space-y-4">
          {/* Controls */}
          <div className="bg-white border border-slate-200 rounded-md p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('DES Concentration Column', 'ستون غلظت DES')}
              </span>
              <select
                value={effConcCol}
                onChange={(e) => setDesConcCol(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
              >
                {numCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Concentration Unit', 'واحد غلظت')}
              </span>
              <select
                value={desConcUnit}
                onChange={(e) => setDesConcUnit(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
              >
                {['% w/v', '% w/w', '% v/v', 'mg/mL', 'mM', 'µL'].map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Response Variable', 'متغیر پاسخ')}
              </span>
              <select
                value={effRespCol}
                onChange={(e) => setRespCol(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
              >
                {numCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Filter by DES System', 'فیلتر بر اساس DES')}
              </span>
              <select
                value={effFilterCol ? desFilterVal : '__all__'}
                onChange={(e) => setDesFilterVal(e.target.value)}
                disabled={!effFilterCol}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white disabled:bg-slate-50"
              >
                <option value="__all__">{tx('All rows (combined)', 'همه ردیف‌ها')}</option>
                {filterValues.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Regression Model', 'مدل رگرسیون')}
              </span>
              <select
                value={modelKind}
                onChange={(e) => setModelKind(e.target.value as ConcModelKind | 'auto')}
                className="w-full border border-slate-300 rounded px-2 py-1 text-[11px] bg-white"
              >
                <option value="auto">{tx('Auto (AICc)', 'خودکار (AICc)')}</option>
                <option value="linear">{tx('Linear', 'خطی')}</option>
                <option value="quadratic">{tx('Quadratic', 'درجه دوم')}</option>
                <option value="cubic">{tx('Cubic', 'درجه سوم')}</option>
                <option value="gaussian_peak">{tx('Gaussian Peak', 'قله گاوسی')}</option>
              </select>
            </label>
          </div>

          {effFilterCol && filterValues.length > 1 && desFilterVal === '__all__' && (
            <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 text-[11px] text-slate-700">
              {tx(
                `Multiple categories detected in "${effFilterCol}" (${filterValues.join(', ')}). Select an individual DES system above before fitting a single concentration curve so chemically distinct DES systems are not pooled unintentionally.`,
                `چند دسته در «${effFilterCol}» شناسایی شد (${filterValues.join('، ')}). برای جلوگیری از ادغام سامانه‌های شیمیایی متفاوت، یک سامانه DES را در فیلتر بالا انتخاب کنید.`
              )}
            </div>
          )}

          {quickResponses.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-slate-500">{tx('Quick response:', 'پاسخ سریع:')}</span>
              {quickResponses.map((rc) => (
                <button
                  key={rc}
                  type="button"
                  onClick={() => setRespCol(rc)}
                  className={`px-2.5 py-1 rounded border font-mono ${
                    effRespCol === rc
                      ? 'border-blue-700 bg-blue-50 text-blue-800 font-semibold'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {rc}
                </button>
              ))}
            </div>
          )}

          {concAnalysis && activeModel ? (
            <>
              {/* Summary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-md p-3">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx('Observed Best DES Conc.', 'بهترین غلظت مشاهده‌شده')}
                  </div>
                  <div className="font-mono text-lg font-semibold text-emerald-700 tabular-nums mt-0.5">
                    {concAnalysis.observedBest.x} <span className="text-xs font-normal">{desConcUnit}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                    mean = {concAnalysis.observedBest.mean.toFixed(2)}
                    {concAnalysis.observedBest.n >= 2
                      ? ` · RSD ${concAnalysis.observedBest.rsd.toFixed(1)}%`
                      : ''}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-md p-3">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx('Model-Predicted Optimum', 'بهینه پیش‌بینی مدل')}
                  </div>
                  <div className="font-mono text-lg font-semibold text-amber-700 tabular-nums mt-0.5">
                    {activeModel.predictedOptimumX.toFixed(2)}{' '}
                    <span className="text-xs font-normal">{desConcUnit}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                    ŷ = {activeModel.predictedOptimumY.toFixed(2)} ({activeModel.kind})
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-md p-3">
                  <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                    {tx('Optimal Conc. Range', 'بازه غلظت بهینه')}
                  </div>
                  <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums mt-0.5">
                    {concAnalysis.optimalRange
                      ? `${concAnalysis.optimalRange.lowX}–${concAnalysis.optimalRange.highX} ${desConcUnit}`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tx('Within ±1 SD or 5% of peak', 'در محدوده ±1 SD یا ۵٪ قله')}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-col justify-between">
                  <div>
                    <div className="text-[10.5px] uppercase tracking-wide text-slate-500">
                      {tx('Model Fit', 'برازش مدل')}
                    </div>
                    <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
                      R² = {activeModel.r2.toFixed(4)} · Adj {activeModel.adjR2.toFixed(3)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const matched =
                        desFilterVal !== '__all__'
                          ? desSystems.find((d) => d.name.toLowerCase() === desFilterVal.toLowerCase())
                          : undefined;
                      onSelectDesOptimum(matched?.id, concAnalysis.observedBest.x, desConcUnit);
                      onNotify(
                        tx(
                          `Linked observed best DES concentration (${concAnalysis.observedBest.x} ${desConcUnit}) to EME workflow.`,
                          `بهترین غلظت مشاهده‌شده DES (${concAnalysis.observedBest.x} ${desConcUnit}) به جریان کار EME متصل شد.`
                        )
                      );
                    }}
                    className="mt-2 inline-flex items-center justify-center gap-1 bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-medium px-2.5 py-1 rounded"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {tx('Apply to EME Workflow', 'اعمال به جریان کار EME')}
                  </button>
                </div>
              </div>

              {concAnalysis.overConcentrationNote && (
                <div className="bg-rose-50 border border-rose-200 rounded-md px-3.5 py-2 text-xs text-rose-900">
                  {concAnalysis.overConcentrationNote}
                </div>
              )}

              {/* Chart card */}
              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1">
                      <span className="text-slate-600">{tx('Error:', 'خطا:')}</span>
                      <select
                        value={errMode}
                        onChange={(e) => setErrMode(e.target.value as ErrorBarKind)}
                        className="border border-slate-200 rounded px-1.5 py-0.5 bg-white"
                      >
                        <option value="sd">SD</option>
                        <option value="sem">SEM</option>
                        <option value="ci95">95% CI</option>
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1 text-slate-700">
                      <input type="checkbox" checked={showPts} onChange={(e) => setShowPts(e.target.checked)} />
                      {tx('Replicates', 'تکرارها')}
                    </label>
                    <label className="inline-flex items-center gap-1 text-slate-700">
                      <input type="checkbox" checked={showCi} onChange={(e) => setShowCi(e.target.checked)} />
                      {tx('95% CI ribbon', 'باند 95% CI')}
                    </label>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => concSvgRef.current && exportSvgFile(concSvgRef.current, `des_conc_${effRespCol}`)}
                      className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                    >
                      <Download className="w-3 h-3" /> SVG
                    </button>
                    <button
                      type="button"
                      onClick={() => concSvgRef.current && exportPngFile(concSvgRef.current, `des_conc_${effRespCol}`, 300)}
                      className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                    >
                      <Download className="w-3 h-3" /> PNG 300
                    </button>
                    <button
                      type="button"
                      onClick={() => concSvgRef.current && exportChartPdfFile(concSvgRef.current, `des_conc_${effRespCol}`, `DES Concentration Effect — ${effRespCol}`)}
                      className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                    >
                      <Download className="w-3 h-3" /> PDF
                    </button>
                  </div>
                </div>

                <ConcentrationCurveSvg
                  analysis={concAnalysis}
                  model={activeModel}
                  errorBarMode={errMode}
                  showPoints={showPts}
                  showCiBand={showCi}
                  title={`DES Concentration Effect${desFilterVal !== '__all__' ? ` (${desFilterVal})` : ''} — ${effRespCol}`}
                  xLabel={`${effConcCol} (${desConcUnit})`}
                  yLabel={effRespCol}
                  svgRef={concSvgRef}
                />
              </div>

              {/* Per-level summary including RSD% precision bar */}
              <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    {tx('Per-Level Performance & Reproducibility (RSD%)', 'عملکرد و تکرارپذیری (RSD%) در هر سطح غلظت')}
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveConcTable}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    {tx('Save to Tables', 'ذخیره در جدول‌ها')}
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                    <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                      <tr>
                        <th className="px-3 py-2 text-right">{`${effConcCol} (${desConcUnit})`}</th>
                        <th className="px-3 py-2 text-right">n</th>
                        <th className="px-3 py-2 text-right">Mean</th>
                        <th className="px-3 py-2 text-right">SD</th>
                        <th className="px-3 py-2 text-right">SEM</th>
                        <th className="px-3 py-2 text-right">RSD%</th>
                        <th className="px-3 py-2 text-left">Precision Bar</th>
                        <th className="px-3 py-2 text-right">95% CI</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {concAnalysis.levels.map((lv) => {
                        const rsdOk = lv.stats.n >= 2 && Number.isFinite(lv.stats.rsd);
                        const barPct = rsdOk ? Math.min(100, (lv.stats.rsd / 20) * 100) : 0;
                        const isBest = lv.level === concAnalysis.observedBest.x;
                        return (
                          <tr key={lv.level} className={isBest ? 'bg-emerald-50/50' : ''}>
                            <td className="px-3 py-1.5 text-right font-semibold text-slate-900">
                              {lv.level}
                              {isBest && (
                                <span className="ml-1.5 font-sans text-[10px] text-emerald-700">
                                  ({tx('max', 'بیشینه')})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 text-right">{lv.stats.n}</td>
                            <td className="px-3 py-1.5 text-right">{lv.stats.mean.toFixed(3)}</td>
                            <td className="px-3 py-1.5 text-right">{lv.stats.n >= 2 ? lv.stats.sd.toFixed(3) : '—'}</td>
                            <td className="px-3 py-1.5 text-right">{lv.stats.n >= 2 ? lv.stats.sem.toFixed(3) : '—'}</td>
                            <td className={`px-3 py-1.5 text-right ${rsdOk && lv.stats.rsd > 10 ? 'text-rose-700 font-semibold' : ''}`}>
                              {rsdOk ? `${lv.stats.rsd.toFixed(2)}%` : '—'}
                            </td>
                            <td className="px-3 py-1.5 w-32">
                              {rsdOk ? (
                                <div className="h-2 bg-slate-100 rounded overflow-hidden">
                                  <div
                                    className={`h-full ${lv.stats.rsd <= 5 ? 'bg-emerald-600' : lv.stats.rsd <= 10 ? 'bg-amber-500' : 'bg-rose-600'}`}
                                    style={{ width: `${Math.max(4, barPct)}%` }}
                                  />
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 text-right text-slate-600">
                              {lv.stats.n >= 2
                                ? `[${lv.stats.ci95Low.toFixed(2)}, ${lv.stats.ci95High.toFixed(2)}]`
                                : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
              {tx(
                'Select two distinct numeric columns (DES concentration and an analytical response) with at least 3 observations across ≥ 2 concentration levels.',
                'دو ستون عددی مجزا (غلظت DES و یک پاسخ تجزیه‌ای) با حداقل ۳ مشاهده در ۲ سطح غلظت انتخاب کنید.'
              )}
            </div>
          )}
        </div>
      ) : (
        /* DES1 vs DES3 vs Conventional Gel Comparison */
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-md p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Formulation / DES Column', 'ستون فرمولاسیون / DES')}
              </span>
              <select
                value={effCmpGroupCol}
                onChange={(e) => setCmpGroupCol(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
              >
                {catCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Response Variable', 'متغیر پاسخ')}
              </span>
              <select
                value={effCmpRespCol}
                onChange={(e) => setCmpRespCol(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
              >
                {numCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Comparison Scope', 'دامنه مقایسه')}
              </span>
              <select
                value={cmpScope}
                onChange={(e) => setCmpScope(e.target.value as typeof cmpScope)}
                className="w-full border border-slate-300 rounded px-2 py-1 text-[11px] bg-white"
              >
                <option value="all_with_des">{tx('All DES + Individual Gel', 'همه DES + غشاهای ژلی مجزا')}</option>
                <option value="des_only">{tx('DES Systems Only (e.g., DES1 vs DES3)', 'فقط سامانه‌های DES')}</option>
                <option value="des_vs_gel_pooled">{tx('Each DES vs. Pooled Gel', 'هر DES در برابر ژل تجمیع‌شده')}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Statistical Test', 'آزمون آماری')}
              </span>
              <select
                value={cmpMethod}
                onChange={(e) => setCmpMethod(e.target.value as ScreeningMethodMode)}
                className="w-full border border-slate-300 rounded px-2 py-1 text-[11px] bg-white"
              >
                <option value="auto">{tx('Auto (Assumption-guided)', 'خودکار (بر پایه مفروضات)')}</option>
                <option value="anova_tukey">ANOVA + Tukey HSD</option>
                <option value="welch_gh">Welch ANOVA + Games–Howell</option>
                <option value="kw_dunn">Kruskal–Wallis + Dunn</option>
                <option value="mw_pairwise">Mann–Whitney U</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="block text-[10.5px] font-medium text-slate-600">
                {tx('Multiplicity & Plot', 'تصحیح و نمودار')}
              </span>
              <div className="flex gap-1.5">
                <select
                  value={cmpCorr}
                  onChange={(e) => setCmpCorr(e.target.value as MultiplicityCorrection)}
                  className="flex-1 border border-slate-300 rounded px-1.5 py-1 text-[11px] bg-white"
                >
                  <option value="holm">Holm</option>
                  <option value="bonferroni">Bonf.</option>
                  <option value="bh">BH-FDR</option>
                </select>
                <select
                  value={cmpPlot}
                  onChange={(e) => setCmpPlot(e.target.value as MembranePlotKind)}
                  className="flex-1 border border-slate-300 rounded px-1.5 py-1 text-[11px] bg-white"
                >
                  <option value="bar">Bar</option>
                  <option value="box">Box</option>
                  <option value="violin">Violin</option>
                  <option value="replicate">Strip</option>
                </select>
              </div>
            </label>
          </div>

          {comparisonResult ? (
            <>
              <div className="bg-slate-50 border border-slate-200 rounded-md px-4 py-2.5 text-xs text-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{tx('Recommendation:', 'پیشنهاد:')}</strong> {comparisonResult.recommendationReason}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-700">
                  {comparisonResult.appliedMode === 'anova_tukey' && comparisonResult.anova
                    ? `ANOVA F = ${comparisonResult.anova.F.toFixed(2)}, p = ${formatP(comparisonResult.anova.p)}`
                    : comparisonResult.appliedMode === 'welch_gh' && comparisonResult.welch
                    ? `Welch F = ${comparisonResult.welch.F.toFixed(2)}, p = ${formatP(comparisonResult.welch.p)}`
                    : comparisonResult.kruskal
                    ? `KW H = ${comparisonResult.kruskal.H.toFixed(2)}, p = ${formatP(comparisonResult.kruskal.p)}`
                    : ''}
                </span>
              </div>

              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                <div className="flex items-center justify-end gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => cmpSvgRef.current && exportSvgFile(cmpSvgRef.current, `des_vs_gel_${effCmpRespCol}`)}
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                  >
                    <Download className="w-3 h-3" /> SVG
                  </button>
                  <button
                    type="button"
                    onClick={() => cmpSvgRef.current && exportPngFile(cmpSvgRef.current, `des_vs_gel_${effCmpRespCol}`, 300)}
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                  >
                    <Download className="w-3 h-3" /> PNG 300
                  </button>
                  <button
                    type="button"
                    onClick={() => cmpSvgRef.current && exportChartPdfFile(cmpSvgRef.current, `des_vs_gel_${effCmpRespCol}`, `DES vs. Conventional Membrane Comparison — ${effCmpRespCol}`)}
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                  >
                    <Download className="w-3 h-3" /> PDF
                  </button>
                </div>
                <MembraneScreeningSvg
                  groups={comparisonResult.groups}
                  plotKind={cmpPlot}
                  errorBarMode="sd"
                  showPoints={true}
                  showCld={true}
                  classicFrame={true}
                  title={`DES vs. Conventional Membrane Comparison — ${effCmpRespCol}`}
                  xLabel={effCmpGroupCol}
                  yLabel={effCmpRespCol}
                  svgRef={cmpSvgRef}
                />
              </div>

              <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                  {tx('Comparative Summary Statistics', 'آمار توصیفی مقایسه‌ای')}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                    <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                      <tr>
                        <th className="px-3 py-2 text-left">Formulation</th>
                        <th className="px-3 py-2 text-left">Class</th>
                        <th className="px-3 py-2 text-right">n</th>
                        <th className="px-3 py-2 text-right">Mean</th>
                        <th className="px-3 py-2 text-right">SD</th>
                        <th className="px-3 py-2 text-right">RSD%</th>
                        <th className="px-3 py-2 text-right">Median (IQR)</th>
                        <th className="px-3 py-2 text-center">CLD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {comparisonResult.groups.map((g) => (
                        <tr key={g.label}>
                          <td className="px-3 py-1.5 font-sans font-medium text-slate-900 flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-sm border border-slate-800 shrink-0"
                              style={{ backgroundColor: g.color }}
                            />
                            {g.label}
                          </td>
                          <td className="px-3 py-1.5 font-sans text-slate-600">
                            {g.isDes ? 'DES-modified' : 'Gel / Polymer'}
                          </td>
                          <td className="px-3 py-1.5 text-right">{g.stats.n}</td>
                          <td className="px-3 py-1.5 text-right font-semibold">{g.stats.mean.toFixed(3)}</td>
                          <td className="px-3 py-1.5 text-right">{g.stats.n >= 2 ? g.stats.sd.toFixed(3) : '—'}</td>
                          <td className="px-3 py-1.5 text-right">
                            {g.stats.n >= 2 && Number.isFinite(g.stats.rsd) ? `${g.stats.rsd.toFixed(2)}%` : '—'}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            {g.stats.median.toFixed(2)} ({g.stats.iqr.toFixed(2)})
                          </td>
                          <td className="px-3 py-1.5 text-center font-bold text-slate-800">{g.cld || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
              {tx(
                'Need at least 2 matching groups in the selected scope. Switch to a worksheet containing DES1, DES3, or conventional gel formulations (or change Comparison Scope).',
                'حداقل ۲ گروه منطبق در دامنه انتخاب‌شده لازم است. کاربرگی شامل DES1، DES3 یا غشاهای ژلی انتخاب کنید.'
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
