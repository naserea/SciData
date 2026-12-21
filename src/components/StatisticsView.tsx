import React, { useMemo, useState } from 'react';
import type { SensitivityOptions, StudyProject } from '../core/types';
import { applySensitivityToRows } from '../core/benchmarks/benchmarkData';
import {
  compareTwoGroups,
  kruskalWallis,
  oneWayAnovaFromSummary,
  oneWayAnovaRaw,
  pearsonCorr,
  spearmanCorr,
  test2x2,
} from '../core/stats/tests';
import {
  checkLodLoqConsistency,
  fitCalibrationCurve,
  fitPseudoFirstOrder,
} from '../core/stats/regression';
import { formatP } from '../core/viz/palettes';
import { provenanceTone, severityTone } from './OverviewView';
import { useI18n } from '../core/i18n/I18nContext';
import { getColumnDisplayLabel } from '../core/mapping/dataMappingEngine';

interface StatisticsViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  onSelectTable: (id: string) => void;
  onOpenAdvanced?: () => void;
}

type TestMode = 'two_group' | 'anova' | 'contingency' | 'correlation' | 'calibration' | 'lod_audit';

function fmt(v: number, d = 3): string {
  return Number.isFinite(v) ? v.toFixed(d) : '—';
}

export const StatisticsView: React.FC<StatisticsViewProps> = ({
  study,
  sens,
  onSelectTable,
  onOpenAdvanced,
}) => {
  const { tx } = useI18n();
  const activeTable = useMemo(
    () => study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0],
    [study.tables, study.activeTableId]
  );

  const isSummary = Boolean(activeTable?.summarySpec);
  const [testMode, setTestMode] = useState<TestMode>(isSummary ? 'anova' : 'two_group');
  const [sevFilter, setSevFilter] = useState<string>('all');

  // Interactive test column selections (skip columns explicitly excluded in Advanced mapping)
  const contCols = useMemo(
    () =>
      activeTable?.profiles
        .filter(
          (p) =>
            (p.kind === 'continuous' || p.kind === 'ordinal') &&
            activeTable.mapping?.columns?.[p.name]?.role !== 'excluded'
        )
        .map((p) => p.name) ?? [],
    [activeTable]
  );
  const catCols = useMemo(
    () =>
      activeTable?.profiles
        .filter(
          (p) =>
            (p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal') &&
            activeTable.mapping?.columns?.[p.name]?.role !== 'excluded'
        )
        .map((p) => p.name) ?? [],
    [activeTable]
  );
  const binCols = useMemo(
    () =>
      activeTable?.profiles
        .filter(
          (p) =>
            p.kind === 'binary' && activeTable.mapping?.columns?.[p.name]?.role !== 'excluded'
        )
        .map((p) => p.name) ?? [],
    [activeTable]
  );

  const defaultGroup =
    (study.roleConfig.groupCol && activeTable?.columns.includes(study.roleConfig.groupCol)
      ? study.roleConfig.groupCol
      : catCols[0]) ?? '';
  const defaultOutcome =
    (study.roleConfig.outcomeCols.find((c) => activeTable?.columns.includes(c)) ?? contCols[0]) ?? '';

  const [yCol, setYCol] = useState<string>(defaultOutcome);
  const [xCol, setXCol] = useState<string>(contCols[1] ?? contCols[0] ?? '');
  const [gCol, setGCol] = useState<string>(defaultGroup);
  const [binOutCol, setBinOutCol] = useState<string>(binCols.find((c) => c !== defaultGroup) ?? binCols[0] ?? '');
  const [calWeight, setCalWeight] = useState<'ols' | 'wls_1x' | 'wls_1x2'>('ols');

  // ICH LOD/LOQ consistency audit calculator state (neutral synthetic defaults)
  const [lodInput, setLodInput] = useState<string>('1.0');
  const [loqInput, setLoqInput] = useState<string>('3.0');
  const [slopeInput, setSlopeInput] = useState<string>('2.5');
  const [decInput, setDecInput] = useState<number>(1);

  React.useEffect(() => {
    if (!activeTable) return;
    if (activeTable.summarySpec) {
      setTestMode('anova');
    }
    const dg =
      (study.roleConfig.groupCol && activeTable.columns.includes(study.roleConfig.groupCol)
        ? study.roleConfig.groupCol
        : activeTable.profiles.find((p) => p.kind === 'binary' || p.kind === 'categorical')?.name) ?? '';
    const cs = activeTable.profiles.filter((p) => p.kind === 'continuous' || p.kind === 'ordinal').map((p) => p.name);
    const bs = activeTable.profiles.filter((p) => p.kind === 'binary').map((p) => p.name);
    setGCol(dg);
    setYCol(study.roleConfig.outcomeCols.find((c) => activeTable.columns.includes(c)) ?? cs[0] ?? '');
    setXCol(cs.find((c) => c !== (study.roleConfig.outcomeCols[0] ?? cs[0])) ?? cs[0] ?? '');
    setBinOutCol(bs.find((c) => c !== dg) ?? bs[0] ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [study.id, activeTable?.id]);

  const activeRows = useMemo(() => {
    if (!activeTable) return [];
    const base = applySensitivityToRows(activeTable.rows, sens, {
      groupCol: study.roleConfig.groupCol,
      ageCol: study.roleConfig.ageCol,
      imputeCols: sens.simulateWithinGroupMeanImpute
        ? activeTable.profiles.filter((p) => p.kind === 'continuous').map((p) => p.name)
        : [],
    });
    const rowAnn = activeTable.mapping?.rowAnnotations;
    return rowAnn ? base.filter((r) => !rowAnn[r.__rowIndex]?.excluded) : base;
  }, [activeTable, sens, study.roleConfig.groupCol, study.roleConfig.ageCol]);

  const varLabel = (col: string) => (activeTable ? getColumnDisplayLabel(activeTable, col) : col);

  // 1. Two-group comparison
  const twoGroupRes = useMemo(() => {
    if (!activeTable || !yCol || !gCol || testMode !== 'two_group') return null;
    const keys = Array.from(
      new Set(activeRows.map((r) => r[gCol]).filter((v) => v !== null && v !== undefined && v !== '').map(String))
    ).sort();
    if (keys.length < 2) return null;
    const ordered = keys.includes('1') && keys.includes('0') ? ['1', '0'] : keys.slice(0, 2);
    const x1 = activeRows
      .filter((r) => String(r[gCol]) === ordered[0])
      .map((r) => r[yCol])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const x2 = activeRows
      .filter((r) => String(r[gCol]) === ordered[1])
      .map((r) => r[yCol])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (x1.length < 2 || x2.length < 2) return null;
    const label1 = `${gCol}=${ordered[0]}`;
    const label2 = `${gCol}=${ordered[1]}`;
    return { label1, label2, comp: compareTwoGroups(x1, x2, sens.alpha) };
  }, [activeTable, activeRows, yCol, gCol, sens.alpha, testMode]);

  // 2. One-way ANOVA + Tukey HSD (handles both summarySpec tables AND raw tables)
  const anovaRes = useMemo(() => {
    if (!activeTable || testMode !== 'anova') return null;
    if (activeTable.summarySpec) {
      const sp = activeTable.summarySpec;
      const labels: string[] = [];
      const means: number[] = [];
      const sds: number[] = [];
      const ns: number[] = [];
      const times: number[] = [];
      for (const r of activeRows) {
        const xv = r[sp.xCol];
        const mv = r[sp.meanCol];
        const sv = r[sp.sdCol];
        if (xv !== null && typeof mv === 'number' && typeof sv === 'number') {
          labels.push(String(xv));
          means.push(mv);
          sds.push(sv);
          ns.push(sp.n);
          if (typeof xv === 'number') times.push(xv);
        }
      }
      if (labels.length < 2) return null;
      const aov = oneWayAnovaFromSummary(labels, means, sds, ns);
      const kinetic = sp.isTimeSeries && times.length >= 3 ? fitPseudoFirstOrder(times, means) : null;
      return { mode: 'summary' as const, aov, kw: null, kinetic, title: `${sp.panelTitle} (n = ${sp.n} per level)` };
    }
    if (!yCol || !gCol) return null;
    const map = new Map<string, number[]>();
    for (const r of activeRows) {
      const g = r[gCol];
      const y = r[yCol];
      if (g !== null && g !== undefined && g !== '' && typeof y === 'number' && Number.isFinite(y)) {
        const key = String(g);
        const arr = map.get(key) ?? [];
        arr.push(y);
        map.set(key, arr);
      }
    }
    const groups = Array.from(map.entries())
      .filter(([, vals]) => vals.length >= 2)
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([label, values]) => ({ label, values }));
    if (groups.length < 2 || groups.length > 15) return null;
    const aov = oneWayAnovaRaw(groups);
    const kw = kruskalWallis(groups.map((g) => g.values));
    return { mode: 'raw' as const, aov, kw, kinetic: null, title: `${yCol} by ${gCol}` };
  }, [activeTable, activeRows, yCol, gCol, testMode]);

  // 3. 2x2 Contingency
  const cont2x2Res = useMemo(() => {
    if (!activeTable || !gCol || !binOutCol || testMode !== 'contingency') return null;
    const gKeys = Array.from(
      new Set(activeRows.map((r) => r[gCol]).filter((v) => v !== null && v !== undefined && v !== '').map(String))
    ).sort();
    const oKeys = Array.from(
      new Set(activeRows.map((r) => r[binOutCol]).filter((v) => v !== null && v !== undefined && v !== '').map(String))
    ).sort();
    if (gKeys.length < 2 || oKeys.length < 2) return null;
    const g1 = gKeys.includes('1') ? '1' : gKeys[0];
    const g2 = gKeys.includes('0') ? '0' : gKeys[1];
    const pos = oKeys.includes('1') ? '1' : oKeys[oKeys.length - 1];
    const neg = oKeys.includes('0') ? '0' : oKeys[0];
    let a = 0, b = 0, c = 0, d = 0;
    for (const r of activeRows) {
      const gv = r[gCol] === null || r[gCol] === undefined ? '' : String(r[gCol]);
      const ov = r[binOutCol] === null || r[binOutCol] === undefined ? '' : String(r[binOutCol]);
      if (gv === g1 && ov === pos) a++;
      else if (gv === g1 && ov === neg) b++;
      else if (gv === g2 && ov === pos) c++;
      else if (gv === g2 && ov === neg) d++;
    }
    return {
      g1Label: `${gCol}=${g1}`,
      g2Label: `${gCol}=${g2}`,
      posLabel: `${binOutCol}=${pos}`,
      res: test2x2(a, b, c, d, sens.yatesCorrection, sens.alpha),
    };
  }, [activeTable, activeRows, gCol, binOutCol, sens.yatesCorrection, sens.alpha, testMode]);

  // 4. Correlation
  const corrRes = useMemo(() => {
    if (!activeTable || !xCol || !yCol || testMode !== 'correlation') return null;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of activeRows) {
      const xv = r[xCol];
      const yv = r[yCol];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
        xs.push(xv);
        ys.push(yv);
      }
    }
    if (xs.length < 4) return null;
    return {
      n: xs.length,
      pearson: pearsonCorr(xs, ys),
      spearman: spearmanCorr(xs, ys, sens.alpha),
    };
  }, [activeTable, activeRows, xCol, yCol, sens.alpha, testMode]);

  // 5. Calibration OLS / WLS
  const calRes = useMemo(() => {
    if (!activeTable || !xCol || !yCol || testMode !== 'calibration') return null;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of activeRows) {
      const xv = r[xCol];
      const yv = r[yCol];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
        xs.push(xv);
        ys.push(yv);
      }
    }
    if (xs.length < 3) return null;
    return fitCalibrationCurve(xs, ys, calWeight);
  }, [activeTable, activeRows, xCol, yCol, calWeight, testMode]);

  // 6. LOD/LOQ Consistency Calculator
  const lodCheck = useMemo(() => {
    const lod = Number(lodInput);
    const loq = Number(loqInput);
    const slope = Number(slopeInput);
    if (!(lod > 0 && loq > 0 && slope > 0)) return null;
    return checkLodLoqConsistency(lod, loq, slope, decInput);
  }, [lodInput, loqInput, slopeInput, decInput]);

  const filteredDisc = useMemo(
    () =>
      sevFilter === 'all'
        ? study.discrepancies
        : study.discrepancies.filter((d) => d.severity === sevFilter),
    [study.discrepancies, sevFilter]
  );

  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              {tx('Statistical Workbench & Discrepancy Audit', 'میز کار آماری و ممیزی مغایرت‌ها')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Run independent assumption-checked calculations on any column in any loaded worksheet. All tests respect sidebar sensitivity toggles.',
                'محاسبات مستقل همراه با بررسی پیش‌فرض‌ها را روی هر ستون از هر کاربرگ بارگذاری‌شده اجرا کنید. همه آزمون‌ها از تنظیمات حساسیت نوار کناری پیروی می‌کنند.'
              )}
            </p>
          </div>
          {onOpenAdvanced && (
            <button
              type="button"
              onClick={onOpenAdvanced}
              className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
            >
              {tx('Edit Mapping (Advanced)', 'ویرایش نگاشت (پیشرفته)')}
            </button>
          )}
        </div>

        {activeTable?.mapping && (() => {
          const cols = Object.values(activeTable.mapping.columns);
          const confirmedCount = cols.filter((c) => c.roleSource === 'user_confirmed').length;
          const missingUnits = cols.filter((c) => c.dataType === 'numerical' && c.role !== 'excluded' && !c.unit.trim()).length;
          const excludedRowCount = Object.values(activeTable.mapping.rowAnnotations).filter((a) => a.excluded).length;
          const controlGrp = activeTable.mapping.groups.find((g) => g.isControl);
          const mappedGrpCol =
            cols.find((c) => c.role === 'grouping' && c.roleSource === 'user_confirmed')?.columnKey ??
            cols.find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey;
          return (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-md px-3 py-1.5 text-slate-700">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-slate-900">
                  {tx('MAPPING', 'نگاشت')}
                </span>
                <span>{confirmedCount}/{cols.length} {tx('confirmed', 'تأییدشده')}</span>
                {mappedGrpCol && (
                  <span>{tx('Group', 'گروه')}: {varLabel(mappedGrpCol)}</span>
                )}
                {controlGrp && (
                  <span>{tx('Control', 'کنترل')}: {controlGrp.displayLabel}</span>
                )}
                {excludedRowCount > 0 && (
                  <span className="text-amber-700">{excludedRowCount} {tx('rows excluded', 'ردیف حذف‌شده')}</span>
                )}
                {missingUnits > 0 && (
                  <span className="text-amber-700">{missingUnits} {tx('missing units', 'واحد نامشخص')}</span>
                )}
              </div>
              {onOpenAdvanced && (
                <button
                  type="button"
                  onClick={onOpenAdvanced}
                  className="text-blue-700 hover:underline font-medium"
                >
                  {tx('Open guarded comparisons →', 'باز کردن مقایسه‌های پیشرفته ←')}
                </button>
              )}
            </div>
          );
        })()}

        {study.tables.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {study.tables.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTable(t.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md border whitespace-nowrap ${
                  t.id === activeTable?.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
        )}

        {/* Active sensitivity note */}
        {(sens.excludeRowIndices.length > 0 || sens.ageMax || sens.simulateWithinGroupMeanImpute) && (
          <div className="text-xs font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-1.5">
            {tx(
              `Active sensitivity cohort (${activeRows.length} rows):`,
              `زیرگروه تحلیل حساسیت فعال (${activeRows.length} ردیف):`
            )}
            {sens.excludeRowIndices.length > 0
              ? tx(
                  ` Excludes R${sens.excludeRowIndices.join(', R')}.`,
                  ` حذف ردیف‌های R${sens.excludeRowIndices.join('، R')}.`
                )
              : ''}
            {sens.ageMax
              ? tx(` Age ≤ ${sens.ageMax} y.`, ` سن ≤ ${sens.ageMax} سال.`)
              : ''}
            {sens.simulateWithinGroupMeanImpute
              ? tx(
                  ' SIMULATED within-group mean imputation [SIM].',
                  ' جایگزینی شبیه‌سازی‌شده میانگین درون‌گروهی [SIM].'
                )
              : ''}
          </div>
        )}
      </div>

      {/* Interactive Statistical Test Runner */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-1"
            role="tablist"
            aria-label={tx('Statistical test selector', 'انتخاب آزمون آماری')}
          >
            {(
              [
                ['two_group', tx('Two-Group Test', 'آزمون دو گروه')],
                ['anova', tx('One-Way ANOVA + Tukey', 'ANOVA یک‌طرفه + توکی')],
                ['contingency', tx('2×2 Contingency / OR', 'جدول توافقی ۲×۲ / OR')],
                ['correlation', tx('Correlation (ρ & r)', 'همبستگی (ρ و r)')],
                ['calibration', tx('OLS / WLS Calibration', 'کالیبراسیون OLS / WLS')],
                ['lod_audit', tx('ICH LOD / LOQ Audit', 'ممیزی LOD / LOQ (ICH)')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={testMode === id}
                onClick={() => setTestMode(id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  testMode === id
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums" dir="ltr">
            α = {sens.alpha} · {tx('Multiplicity', 'تعدیل چندگانه')}: {sens.multiplicityMethod.toUpperCase()}
          </span>
        </div>

        <div className="p-5 space-y-5">
          {/* Controls bar */}
          {testMode !== 'lod_audit' && !(testMode === 'anova' && activeTable?.summarySpec) && (
            <div className="flex flex-wrap items-end gap-4 pb-4 border-b border-slate-100 text-xs">
              {(testMode === 'two_group' || testMode === 'anova' || testMode === 'contingency') && (
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Group / Factor</span>
                  <select
                    value={gCol}
                    onChange={(e) => setGCol(e.target.value)}
                    className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-mono min-w-[150px]"
                  >
                    {catCols.map((c) => (
                      <option key={c} value={c}>{varLabel(c)}</option>
                    ))}
                  </select>
                </label>
              )}

              {(testMode === 'two_group' || testMode === 'anova' || testMode === 'correlation' || testMode === 'calibration') && (
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">
                    {testMode === 'calibration' ? 'Response (Y)' : 'Outcome / Y Variable'}
                  </span>
                  <select
                    value={yCol}
                    onChange={(e) => setYCol(e.target.value)}
                    className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-mono min-w-[160px]"
                  >
                    {contCols.map((c) => (
                      <option key={c} value={c}>{varLabel(c)}</option>
                    ))}
                  </select>
                </label>
              )}

              {(testMode === 'correlation' || testMode === 'calibration') && (
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">
                    {testMode === 'calibration' ? 'Concentration (X)' : 'X Variable'}
                  </span>
                  <select
                    value={xCol}
                    onChange={(e) => setXCol(e.target.value)}
                    className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-mono min-w-[160px]"
                  >
                    {contCols.map((c) => (
                      <option key={c} value={c}>{varLabel(c)}</option>
                    ))}
                  </select>
                </label>
              )}

              {testMode === 'contingency' && (
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Binary Endpoint</span>
                  <select
                    value={binOutCol}
                    onChange={(e) => setBinOutCol(e.target.value)}
                    className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-mono min-w-[160px]"
                  >
                    {binCols.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
              )}

              {testMode === 'calibration' && (
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Regression Weighting</span>
                  <select
                    value={calWeight}
                    onChange={(e) => setCalWeight(e.target.value as 'ols' | 'wls_1x' | 'wls_1x2')}
                    className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-mono"
                  >
                    <option value="ols">Unweighted OLS (w = 1)</option>
                    <option value="wls_1x">WLS (w = 1/x)</option>
                    <option value="wls_1x2">WLS (w = 1/x²)</option>
                  </select>
                </label>
              )}
            </div>
          )}

          {/* TWO-GROUP OUTPUT */}
          {testMode === 'two_group' && (
            twoGroupRes ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div className="border border-slate-200 rounded p-3">
                    <div className="font-mono text-[10px] uppercase text-slate-500">Recommended Test</div>
                    <div className="text-sm font-semibold text-blue-700 mt-0.5">{twoGroupRes.comp.recommendedTest}</div>
                    <div className="text-[11px] text-slate-500">
                      {twoGroupRes.comp.bothNormal ? 'Both groups Shapiro p ≥ 0.05' : 'Non-normal in ≥1 group'}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded p-3">
                    <div className="font-mono text-[10px] uppercase text-slate-500">Primary p-value</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      p = {formatP(twoGroupRes.comp.primaryP, 4)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Welch: {formatP(twoGroupRes.comp.welchP, 4)} · MW: {formatP(twoGroupRes.comp.mannWhitneyP, 4)}
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded p-3">
                    <div className="font-mono text-[10px] uppercase text-slate-500">Hedges&apos; g (95% CI)</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {fmt(twoGroupRes.comp.hedgesG, 2)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      ({fmt(twoGroupRes.comp.hedgesGLow, 2)} to {fmt(twoGroupRes.comp.hedgesGHigh, 2)})
                    </div>
                  </div>
                  <div className="border border-slate-200 rounded p-3">
                    <div className="font-mono text-[10px] uppercase text-slate-500">Mean Difference</div>
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums mt-0.5">
                      {fmt(twoGroupRes.comp.meanDiff, 2)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      95% CI ({fmt(twoGroupRes.comp.ciLow, 2)}, {fmt(twoGroupRes.comp.ciHigh, 2)})
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded">
                  <table className="w-full text-xs border-collapse font-mono tabular-nums">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                        <th className="py-2 px-3 text-left">Group</th>
                        <th className="py-2 px-3 text-right">n</th>
                        <th className="py-2 px-3 text-right">Mean ± SD</th>
                        <th className="py-2 px-3 text-right">Median (Q1–Q3)</th>
                        <th className="py-2 px-3 text-right">Min–Max</th>
                        <th className="py-2 px-3 text-right">Shapiro–Wilk W (p)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[
                        [twoGroupRes.label1, twoGroupRes.comp.desc1],
                        [twoGroupRes.label2, twoGroupRes.comp.desc2],
                      ].map(([lbl, d]) => {
                        const ds = d as typeof twoGroupRes.comp.desc1;
                        return (
                          <tr key={String(lbl)}>
                            <td className="py-2 px-3 font-sans font-medium text-slate-900">{String(lbl)}</td>
                            <td className="py-2 px-3 text-right">{ds.n}</td>
                            <td className="py-2 px-3 text-right">{fmt(ds.mean, 2)} ± {fmt(ds.sd, 2)}</td>
                            <td className="py-2 px-3 text-right">{fmt(ds.median, 2)} ({fmt(ds.q1, 2)}–{fmt(ds.q3, 2)})</td>
                            <td className="py-2 px-3 text-right">{fmt(ds.min, 1)}–{fmt(ds.max, 1)}</td>
                            <td className="py-2 px-3 text-right">
                              {fmt(ds.shapiroW, 3)} (p={formatP(ds.shapiroP, 3)})
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  Traceability: Welch t = {fmt(twoGroupRes.comp.welchT, 3)} (df = {fmt(twoGroupRes.comp.welchDf, 1)}) · Student t = {fmt(twoGroupRes.comp.studentT, 3)} (p = {formatP(twoGroupRes.comp.studentP, 4)}) · Mann–Whitney U₁ = {fmt(twoGroupRes.comp.mannWhitneyU1, 1)} · Royston AS R94 normality gate.
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Select a grouping column with ≥2 groups and a continuous outcome column (not applicable to pre-aggregated summary tables — switch to One-Way ANOVA).</p>
            )
          )}

          {/* ONE-WAY ANOVA + TUKEY HSD */}
          {testMode === 'anova' && (
            anovaRes ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900">{anovaRes.title}</div>
                  <div className="text-xs font-mono text-slate-600 tabular-nums">
                    F({anovaRes.aov.dfBetween}, {anovaRes.aov.dfWithin}) = {fmt(anovaRes.aov.F, 4)} · p ={' '}
                    {anovaRes.aov.p < 1e-4 ? anovaRes.aov.p.toExponential(2) : formatP(anovaRes.aov.p, 4)} · η² ={' '}
                    {fmt(anovaRes.aov.eta2, 3)} · ω² = {fmt(anovaRes.aov.omega2, 3)}
                    {anovaRes.kw ? ` · Kruskal–Wallis H = ${fmt(anovaRes.kw.H, 2)} (p = ${formatP(anovaRes.kw.p, 4)})` : ''}
                  </div>
                </div>

                {anovaRes.kinetic && (
                  <div className="text-xs font-mono bg-slate-50 border border-slate-200 rounded p-3 text-slate-800 tabular-nums">
                    Pseudo-first-order kinetic fit: ER(t) = ER_max · (1 − e^(−k·t)) → ER_max = {fmt(anovaRes.kinetic.erMax, 2)}% · k = {fmt(anovaRes.kinetic.k, 4)} min⁻¹ · t₁/₂ = {fmt(anovaRes.kinetic.tHalf, 2)} min · R² = {fmt(anovaRes.kinetic.r2, 4)} · RMSE = {fmt(anovaRes.kinetic.rmse, 2)}%
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="overflow-x-auto border border-slate-200 rounded">
                    <table className="w-full text-xs font-mono tabular-nums border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-1.5 px-2.5 text-left">Level</th>
                          <th className="py-1.5 px-2.5 text-right">n</th>
                          <th className="py-1.5 px-2.5 text-right">Mean ± SD</th>
                          <th className="py-1.5 px-2.5 text-right">RSD%</th>
                          <th className="py-1.5 px-2.5 text-center">CLD</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {anovaRes.aov.groups.map((g) => (
                          <tr key={g.label}>
                            <td className="py-1.5 px-2.5 font-sans font-medium text-slate-800">{g.label}</td>
                            <td className="py-1.5 px-2.5 text-right">{g.n}</td>
                            <td className="py-1.5 px-2.5 text-right">{fmt(g.mean, 2)} ± {fmt(g.sd, 2)}</td>
                            <td className="py-1.5 px-2.5 text-right">{fmt(g.rsd, 1)}%</td>
                            <td className="py-1.5 px-2.5 text-center font-semibold text-blue-700">{g.cld}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded max-h-60">
                    <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                      <thead className="sticky top-0 bg-slate-50">
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1.5 px-2.5 text-left">Tukey Pair</th>
                          <th className="py-1.5 px-2.5 text-right">Diff</th>
                          <th className="py-1.5 px-2.5 text-right">95% CI</th>
                          <th className="py-1.5 px-2.5 text-right">q</th>
                          <th className="py-1.5 px-2.5 text-center">Sig</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {anovaRes.aov.pairs.map((pr, idx) => (
                          <tr key={idx} className={pr.sig05 ? 'bg-blue-50/40' : ''}>
                            <td className="py-1 px-2.5 text-slate-800">{pr.labelA} vs {pr.labelB}</td>
                            <td className="py-1 px-2.5 text-right">{fmt(pr.diff, 2)}</td>
                            <td className="py-1 px-2.5 text-right">({fmt(pr.ciLow, 1)}, {fmt(pr.ciHigh, 1)})</td>
                            <td className="py-1 px-2.5 text-right">{fmt(pr.q, 2)}</td>
                            <td className={`py-1 px-2.5 text-center font-semibold ${pr.sig05 ? 'text-blue-700' : 'text-slate-400'}`}>
                              {pr.sig01 ? '**' : pr.sig05 ? '*' : 'ns'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  Groups sharing a Compact Letter Display (CLD) letter are not significantly different by Tukey–Kramer HSD (q₀.₀₅ = {fmt(anovaRes.aov.qCrit05, 3)}, q₀.₀₁ = {fmt(anovaRes.aov.qCrit01, 3)}, MS_within = {fmt(anovaRes.aov.msWithin, 3)}).
                </p>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Select a factor with 2–15 levels and a continuous outcome column.</p>
            )
          )}

          {/* 2x2 CONTINGENCY */}
          {testMode === 'contingency' && (
            cont2x2Res ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <table className="w-full text-xs font-mono tabular-nums border border-slate-200 rounded border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <th className="py-2 px-3 text-left">Group</th>
                        <th className="py-2 px-3 text-right">{cont2x2Res.posLabel}</th>
                        <th className="py-2 px-3 text-right">Negative</th>
                        <th className="py-2 px-3 text-right">Total (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="py-2 px-3 font-sans font-medium text-slate-900">{cont2x2Res.g1Label}</td>
                        <td className="py-2 px-3 text-right">{cont2x2Res.res.a}</td>
                        <td className="py-2 px-3 text-right">{cont2x2Res.res.b}</td>
                        <td className="py-2 px-3 text-right">{cont2x2Res.res.n1} ({fmt(cont2x2Res.res.pct1, 1)}%)</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans font-medium text-slate-900">{cont2x2Res.g2Label}</td>
                        <td className="py-2 px-3 text-right">{cont2x2Res.res.c}</td>
                        <td className="py-2 px-3 text-right">{cont2x2Res.res.d}</td>
                        <td className="py-2 px-3 text-right">{cont2x2Res.res.n2} ({fmt(cont2x2Res.res.pct2, 1)}%)</td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="border border-slate-200 rounded p-3 text-xs space-y-1 font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500">Odds Ratio (Woolf 95% CI): </span>
                      <span className="font-semibold text-slate-900">
                        {fmt(cont2x2Res.res.or, 2)} ({fmt(cont2x2Res.res.orLow, 2)}–{fmt(cont2x2Res.res.orHigh, 2)})
                      </span>
                      {cont2x2Res.res.haldaneApplied && <span className="text-amber-700 ml-1">[Haldane +0.5]</span>}
                    </div>
                    <div><span className="text-slate-500">Recommended: </span><span className="text-blue-700 font-semibold">{cont2x2Res.res.recommendedTest} (p = {formatP(cont2x2Res.res.primaryP, 4)})</span></div>
                    <div><span className="text-slate-500">Pearson χ²: </span>{fmt(cont2x2Res.res.chi2, 3)} (p = {formatP(cont2x2Res.res.chi2P, 4)} · Yates p = {formatP(cont2x2Res.res.chi2YatesP, 4)})</div>
                    <div><span className="text-slate-500">Fisher exact (2-sided): </span>p = {formatP(cont2x2Res.res.fisherP, 4)} · Min expected = {fmt(cont2x2Res.res.minExpected, 2)}</div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No binary columns available on the active table for a 2×2 contingency test.</p>
            )
          )}

          {/* CORRELATION */}
          {testMode === 'correlation' && (
            corrRes ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono tabular-nums">
                <div className="border border-slate-200 rounded p-3">
                  <div className="text-[10px] uppercase text-slate-500">Paired Observations</div>
                  <div className="text-lg font-semibold text-slate-900 mt-0.5">n = {corrRes.n}</div>
                  <div className="text-[11px] text-slate-500">{xCol} vs {yCol}</div>
                </div>
                <div className="border border-slate-200 rounded p-3">
                  <div className="text-[10px] uppercase text-slate-500">Spearman ρ (Bonett–Wright 95% CI)</div>
                  <div className="text-lg font-semibold text-blue-700 mt-0.5">{fmt(corrRes.spearman.rho, 3)}</div>
                  <div className="text-[11px] text-slate-500">
                    ({fmt(corrRes.spearman.ciLow, 3)} to {fmt(corrRes.spearman.ciHigh, 3)}) · p = {formatP(corrRes.spearman.p, 4)}
                  </div>
                </div>
                <div className="border border-slate-200 rounded p-3">
                  <div className="text-[10px] uppercase text-slate-500">Pearson r</div>
                  <div className="text-lg font-semibold text-slate-900 mt-0.5">{fmt(corrRes.pearson.r, 3)}</div>
                  <div className="text-[11px] text-slate-500">
                    R² = {fmt(corrRes.pearson.r ** 2, 3)} · p = {formatP(corrRes.pearson.p, 4)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Need at least 4 paired numeric values to compute correlation.</p>
            )
          )}

          {/* CALIBRATION OLS / WLS */}
          {testMode === 'calibration' && (
            calRes ? (
              <div className="space-y-3 text-xs font-mono tabular-nums">
                <div className="bg-slate-50 border border-slate-200 rounded p-3 text-slate-900">
                  y = {fmt(calRes.slope, 4)} (±{fmt(calRes.seSlope, 4)}) · x {calRes.intercept >= 0 ? '+' : '−'}{' '}
                  {fmt(Math.abs(calRes.intercept), 4)} (±{fmt(calRes.seIntercept, 4)}) · R² = {fmt(calRes.r2, 5)} · RMSE = {fmt(calRes.rmse, 4)}
                </div>
                <div className="text-slate-600">
                  Residual-based ICH estimates: LOD (3.3σ/m) = <strong className="text-slate-900">{fmt(calRes.lod33, 3)}</strong> · LOQ (10σ/m) = <strong className="text-slate-900">{fmt(calRes.loq10, 3)}</strong> · Weighting: {calRes.weighting.toUpperCase()}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Need at least 3 paired numeric points (X, Y) to fit a linear calibration curve.</p>
            )
          )}

          {/* ICH LOD/LOQ CONSISTENCY AUDITOR */}
          {testMode === 'lod_audit' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3 text-xs">
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Reported LOD</span>
                  <input type="number" step="any" value={lodInput} onChange={(e) => setLodInput(e.target.value)} className="border border-slate-300 rounded px-2.5 py-1.5 font-mono w-28" />
                </label>
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Reported LOQ</span>
                  <input type="number" step="any" value={loqInput} onChange={(e) => setLoqInput(e.target.value)} className="border border-slate-300 rounded px-2.5 py-1.5 font-mono w-28" />
                </label>
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Slope (m)</span>
                  <input type="number" step="any" value={slopeInput} onChange={(e) => setSlopeInput(e.target.value)} className="border border-slate-300 rounded px-2.5 py-1.5 font-mono w-28" />
                </label>
                <label className="space-y-1">
                  <span className="block font-mono uppercase text-[10px] text-slate-500">Rounding decimals</span>
                  <select value={decInput} onChange={(e) => setDecInput(Number(e.target.value))} className="border border-slate-300 rounded px-2.5 py-1.5 font-mono bg-white">
                    <option value={1}>1 decimal (±0.05)</option>
                    <option value={2}>2 decimals (±0.005)</option>
                    <option value={3}>3 decimals (±0.0005)</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => { setLodInput('1.0'); setLoqInput('3.0'); setSlopeInput('2.5'); setDecInput(1); }}
                  className="border border-slate-300 rounded px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  Example: Consistent (1.0 / 3.0)
                </button>
                <button
                  type="button"
                  onClick={() => { setLodInput('1.0'); setLoqInput('3.6'); setSlopeInput('2.5'); setDecInput(1); }}
                  className="border border-slate-300 rounded px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
                >
                  Example: Disjoint (1.0 / 3.6)
                </button>
              </div>
              {lodCheck && (
                <div className="border border-slate-200 rounded p-4 text-xs font-mono tabular-nums space-y-1.5 bg-slate-50">
                  <div>
                    Observed LOQ / LOD ratio: <strong>{fmt(lodCheck.ratioObserved, 3)}</strong> (ICH 10/3.3 theory = 3.030; 10/3.0 theory = 3.333)
                  </div>
                  <div>
                    Implied σ from LOD (3.3σ/m): <strong>{fmt(lodCheck.sigmaLodPoint, 3)}</strong> [{fmt(lodCheck.sigmaLod[0], 3)}, {fmt(lodCheck.sigmaLod[1], 3)}]
                  </div>
                  <div>
                    Implied σ from LOQ (10σ/m): <strong>{fmt(lodCheck.sigmaLoqPoint, 3)}</strong> [{fmt(lodCheck.sigmaLoq[0], 3)}, {fmt(lodCheck.sigmaLoq[1], 3)}]
                  </div>
                  <div className={lodCheck.consistentWith33 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    Verdict (3.3σ/m): {lodCheck.consistentWith33 ? 'CONSISTENT — σ rounding intervals overlap' : `INCONSISTENT — disjoint σ intervals! If LOD=${lodInput}, LOQ should be ${fmt(lodCheck.expectedLoqFromLod33, 2)}; if LOQ=${loqInput}, LOD should be ${fmt(lodCheck.expectedLodFromLoq33, 2)}.`}
                  </div>
                  <div className="text-slate-600">
                    Alternative check under 3σ/m: {lodCheck.consistentWith30 ? 'Consistent (overlaps)' : 'Disjoint'}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Published vs Recalculated Discrepancy Audit Matrix */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-900">
            Published vs Recalculated Discrepancy Matrix ({filteredDisc.length})
          </h2>
          <div className="flex flex-wrap items-center gap-1 border border-slate-200 bg-slate-100 p-0.5 rounded-md">
            {(['all', 'critical', 'major', 'minor', 'exact', 'missing'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSevFilter(s)}
                className={`px-2.5 py-1 text-[11px] font-mono uppercase rounded transition-colors ${
                  sevFilter === s ? 'bg-white text-slate-900 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {filteredDisc.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-500 text-center">
            No discrepancy records match the selected severity filter.
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[11px] text-slate-500">
                    <th className="py-2.5 px-3 text-left w-24">Severity</th>
                    <th className="py-2.5 px-3 text-left w-40">Location</th>
                    <th className="py-2.5 px-3 text-left">Published Claim</th>
                    <th className="py-2.5 px-3 text-left">Recalculated Value</th>
                    <th className="py-2.5 px-3 text-left w-32">Delta</th>
                    <th className="py-2.5 px-3 text-left w-24">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredDisc.map((d) => (
                    <tr key={d.id} className="align-top hover:bg-slate-50/70">
                      <td className={`py-3 px-3 font-mono uppercase text-[11px] ${severityTone(d.severity)}`}>
                        {d.severity}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono text-[11px] text-slate-800">{d.location}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{d.item}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 leading-relaxed">{d.published}</td>
                      <td className="py-3 px-3 text-slate-900 leading-relaxed">
                        <div>{d.recalculated}</div>
                        <div className="text-[11px] text-slate-500 mt-1">{d.explanation}</div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-700 tabular-nums">{d.delta}</td>
                      <td className={`py-3 px-3 font-mono text-[10px] uppercase ${provenanceTone(d.provenance)}`}>
                        {d.provenance}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
