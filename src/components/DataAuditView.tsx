import React, { useMemo, useState } from 'react';
import { Search, ShieldAlert, CheckCircle2, ChevronLeft, ChevronRight, Upload, TableProperties } from 'lucide-react';
import type { SensitivityOptions, StudyProject } from '../core/types';
import { auditDataset } from '../core/stats/audit';
import { provenanceLabel, provenanceTone } from './OverviewView';
import { useI18n } from '../core/i18n/I18nContext';

interface DataAuditViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  onSelectTable: (tableId: string) => void;
  onToggleExcludeRows: (rowIndices: number[], label?: string) => void;
  onOpenImport: () => void;
  onOpenAdvanced?: () => void;
}

const PAGE_SIZE = 20;

export const DataAuditView: React.FC<DataAuditViewProps> = ({
  study,
  sens,
  onSelectTable,
  onToggleExcludeRows,
  onOpenImport,
  onOpenAdvanced,
}) => {
  const { tx } = useI18n();
  const [subTab, setSubTab] = useState<'audit' | 'spreadsheet' | 'profile'>('audit');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const activeTable = useMemo(
    () => study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0],
    [study.tables, study.activeTableId]
  );

  const audit = useMemo(() => {
    if (!activeTable) return null;
    const gCol =
      study.roleConfig.groupCol && activeTable.columns.includes(study.roleConfig.groupCol)
        ? study.roleConfig.groupCol
        : activeTable.profiles.find((p) => p.kind === 'binary' || p.kind === 'categorical')?.name;
    return auditDataset(activeTable, gCol, sens.excludeRowIndices);
  }, [activeTable, study.roleConfig.groupCol, sens.excludeRowIndices]);

  const rawAudit = useMemo(() => {
    if (!activeTable) return null;
    const gCol =
      study.roleConfig.groupCol && activeTable.columns.includes(study.roleConfig.groupCol)
        ? study.roleConfig.groupCol
        : undefined;
    return auditDataset(activeTable, gCol, []);
  }, [activeTable, study.roleConfig.groupCol]);

  const filteredRows = useMemo(() => {
    if (!activeTable) return [];
    const q = search.trim().toLowerCase();
    if (!q) return activeTable.rows;
    return activeTable.rows.filter(
      (r) =>
        String(r.__rowIndex).includes(q) ||
        activeTable.columns.some((c) => {
          const v = r[c];
          return v !== null && v !== undefined && String(v).toLowerCase().includes(q);
        })
    );
  }, [activeTable, search]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = filteredRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const excludedSet = useMemo(() => new Set(sens.excludeRowIndices), [sens.excludeRowIndices]);

  if (!activeTable || !audit) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          {tx('No dataset tables loaded for this study yet.', 'هنوز هیچ جدول داده‌ای برای این مطالعه بارگذاری نشده است.')}
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium px-4 py-2 rounded-md"
        >
          <Upload className="w-4 h-4" />
          {tx('Upload CSV or Excel File', 'بارگذاری فایل CSV یا اکسل')}
        </button>
      </div>
    );
  }

  const duplicateRowIndices = rawAudit ? rawAudit.exactDuplicates.flatMap((g) => g.rowIndices.slice(1)) : [];
  const duplicatesExcluded =
    duplicateRowIndices.length > 0 && duplicateRowIndices.every((i) => excludedSet.has(i));

  return (
    <div className="space-y-6">
      {/* Header & Table Switcher */}
      <div className="border-b border-slate-200 pb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              {tx('Data Explorer & Integrity Audit', 'کاوشگر داده و ممیزی صحت داده‌ها')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Raw source rows are never mutated. Missing cells are kept blank (never coerced to zero).',
                'ردیف‌های خام منبع هرگز تغییر داده نمی‌شوند. سلول‌های مفقود خالی می‌مانند و هرگز به صفر تبدیل نمی‌شوند.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenAdvanced && (
              <button
                type="button"
                onClick={onOpenAdvanced}
                className="inline-flex items-center gap-1.5 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
              >
                <TableProperties className="w-3.5 h-3.5" />
                {tx('Configure Mapping', 'پیکربندی نگاشت')}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {tx('Add Sheet / CSV', 'افزودن کاربرگ / CSV')}
            </button>
          </div>
        </div>

        {/* Sheet / block tabs when multiple tables exist */}
        {study.tables.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Dataset worksheets">
            {study.tables.map((t) => {
              const active = t.id === activeTable.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    onSelectTable(t.id);
                    setPage(0);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {t.name} ({t.rows.length}×{t.columns.length})
                </button>
              );
            })}
          </div>
        )}

        {/* Active table provenance metadata line */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 font-mono">
          <span className={`font-semibold ${provenanceTone(activeTable.provenance)}`}>
            {provenanceLabel(activeTable.provenance)}
          </span>
          <span className="text-slate-300">·</span>
          <span>{activeTable.fileName}</span>
          <span className="text-slate-300">·</span>
          <span className="tabular-nums">
            {audit.rowCount} active / {activeTable.rows.length} total rows × {activeTable.columns.length} cols
          </span>
          {activeTable.encodingNote && (
            <>
              <span className="text-slate-300">·</span>
              <span className={activeTable.encodingNote.includes('MacRoman') ? 'text-amber-700' : 'text-slate-500'}>
                {activeTable.encodingNote}
              </span>
            </>
          )}
          {activeTable.lineEndingNote && (
            <>
              <span className="text-slate-300">·</span>
              <span className="text-slate-500">{activeTable.lineEndingNote}</span>
            </>
          )}
        </div>

        {/* Sub-view segmented tabs */}
        <div className="flex items-center gap-1 border border-slate-200 bg-slate-100 p-0.5 rounded-md w-fit" role="tablist">
          {(
            [
              ['audit', tx('Automated Integrity Audit', 'ممیزی خودکار صحت داده')],
              ['profile', tx(`Column Profiles (${activeTable.profiles.length})`, `نمایه ستون‌ها (${activeTable.profiles.length})`)],
              ['spreadsheet', tx(`Raw Spreadsheet (${activeTable.rows.length})`, `جدول خام (${activeTable.rows.length})`)],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                subTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* SUBTAB 1: AUTOMATED INTEGRITY AUDIT */}
      {subTab === 'audit' && (
        <div className="space-y-6">
          {/* Top KPI audit check summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-md p-4">
              <div className="text-[11px] font-mono uppercase text-slate-500">
                {tx('Exact Duplicates', 'ردیف‌های تکراری دقیق')}
              </div>
              <div className={`text-xl font-semibold tabular-nums mt-1 ${audit.exactDuplicates.length > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                {audit.exactDuplicates.length}
              </div>
              <div className="text-xs text-slate-500">
                {audit.exactDuplicates.length > 0
                  ? tx(`Rows ${audit.exactDuplicates[0].rowIndices.join(' & ')}`, `ردیف‌های ${audit.exactDuplicates[0].rowIndices.join(' و ')}`)
                  : rawAudit && rawAudit.exactDuplicates.length > 0
                  ? tx('Excluded via sensitivity', 'حذف موقت شده در حساسیت')
                  : tx('None detected', 'موردی یافت نشد')}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-4">
              <div className="text-[11px] font-mono uppercase text-slate-500">
                {tx('Cols With Missing', 'ستون‌های دارای داده مفقود')}
              </div>
              <div className="text-xl font-semibold tabular-nums mt-1 text-slate-900">
                {audit.missingness.length}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {tx(
                  `${audit.missingness.filter((m) => m.isDifferential).length} differential across groups`,
                  `${audit.missingness.filter((m) => m.isDifferential).length} متفاوت بین گروه‌ها`
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-4">
              <div className="text-[11px] font-mono uppercase text-slate-500">
                {tx('Tukey Outlier Series', 'سری‌های دارای داده پرت (Tukey)')}
              </div>
              <div className="text-xl font-semibold tabular-nums mt-1 text-slate-900">
                {audit.outliers.length}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {tx(
                  `${audit.outliers.reduce((a, o) => a + o.extremeCount, 0)} extreme (>3×IQR)`,
                  `${audit.outliers.reduce((a, o) => a + o.extremeCount, 0)} شدید (>3×IQR)`
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-4">
              <div className="text-[11px] font-mono uppercase text-slate-500">
                {audit.friedewald ? 'HDL + LDL > TC' : tx('Constant Columns', 'ستون‌های ثابت')}
              </div>
              <div
                className={`text-xl font-semibold tabular-nums mt-1 ${
                  audit.friedewald
                    ? audit.friedewald.impossibleCount > 0
                      ? 'text-red-700'
                      : 'text-emerald-700'
                    : 'text-slate-900'
                }`}
              >
                {audit.friedewald ? audit.friedewald.impossibleCount : audit.constantColumns.length}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {audit.friedewald
                  ? `${audit.friedewald.within1}/${audit.friedewald.checked} within ±1 mg/dL`
                  : 'Zero-variance fields'}
              </div>
            </div>
          </div>

          {/* Exact Duplicate Rows */}
          <section className="bg-white border border-slate-200 rounded-md p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                {audit.exactDuplicates.length > 0 ? (
                  <ShieldAlert className="w-4 h-4 text-red-700" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                )}
                Exact Duplicate Row Detector
              </h2>
              {rawAudit && rawAudit.exactDuplicates.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onToggleExcludeRows(
                      rawAudit.exactDuplicates.flatMap((g) => g.rowIndices.slice(1)),
                      'duplicate row(s)'
                    )
                  }
                  className="text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 px-2.5 py-1 rounded-md whitespace-nowrap"
                >
                  {duplicatesExcluded
                    ? 'Restore Duplicate Row(s)'
                    : `Exclude Duplicate Row ${duplicateRowIndices.join(', ')}`}
                </button>
              )}
            </div>
            {audit.exactDuplicates.length === 0 ? (
              <p className="text-xs text-slate-600">
                {rawAudit && rawAudit.exactDuplicates.length > 0
                  ? `No active duplicates. Non-destructive sensitivity filter currently excludes row(s): ${sens.excludeRowIndices.join(', ')}.`
                  : 'All active rows have unique value signatures across all columns.'}
              </p>
            ) : (
              <div className="space-y-2 mt-2">
                {audit.exactDuplicates.map((dup, i) => (
                  <div key={i} className="text-xs bg-red-50/50 border border-red-200 rounded p-3">
                    <div className="font-mono font-semibold text-red-800">
                      Identical across all {activeTable.columns.length} columns: Rows {dup.rowIndices.join(' & ')}
                    </div>
                    <div className="font-mono text-[11px] text-slate-600 mt-1 break-all">{dup.preview}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Friedewald Lipid Audit (auto-activated whenever TC, TG, HDL, LDL exist) */}
          {audit.friedewald && (
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Friedewald Identity &amp; Hard Biological Bound Check (TC vs HDL + LDL + TG/5)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Checked {audit.friedewald.checked} complete panels · {audit.friedewald.within1} within ±1 mg/dL ·{' '}
                    {audit.friedewald.over2} differ &gt;2 mg/dL ·{' '}
                    <span className={audit.friedewald.impossibleCount > 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'}>
                      {audit.friedewald.impossibleCount} violate HDL + LDL ≤ TC
                    </span>
                  </p>
                </div>
              </div>

              {audit.friedewald.impossibleRows.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[11px] text-slate-500">
                        <th className="py-2 px-3 text-left">Row</th>
                        <th className="py-2 px-3 text-left">Group</th>
                        <th className="py-2 px-3 text-right">TC</th>
                        <th className="py-2 px-3 text-right">HDL</th>
                        <th className="py-2 px-3 text-right">LDL</th>
                        <th className="py-2 px-3 text-right">TG</th>
                        <th className="py-2 px-3 text-right">HDL + LDL</th>
                        <th className="py-2 px-3 text-right">Excess (mg/dL)</th>
                        <th className="py-2 px-3 text-right">TC − Friedewald</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {audit.friedewald.impossibleRows.map((rec) => (
                        <tr key={rec.rowIndex} className="bg-red-50/30">
                          <td className="py-2 px-3 font-semibold text-red-800">R{rec.rowIndex}</td>
                          <td className="py-2 px-3 text-slate-700">{rec.group}</td>
                          <td className="py-2 px-3 text-right">{rec.tc.toFixed(0)}</td>
                          <td className="py-2 px-3 text-right">{rec.hdl.toFixed(0)}</td>
                          <td className="py-2 px-3 text-right">{rec.ldl.toFixed(0)}</td>
                          <td className="py-2 px-3 text-right">{rec.tg.toFixed(0)}</td>
                          <td className="py-2 px-3 text-right font-semibold text-red-700">{rec.hdlPlusLdl.toFixed(0)}</td>
                          <td className="py-2 px-3 text-right font-semibold text-red-700">
                            +{(rec.hdlPlusLdl - rec.tc).toFixed(0)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700">{rec.diff.toFixed(1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Missingness by Group */}
          {audit.missingness.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Missingness &amp; Differential Missingness Audit ({audit.missingness.length} columns)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[11px] text-slate-500">
                      <th className="py-2 px-3 text-left">Column</th>
                      <th className="py-2 px-3 text-right">Total Missing</th>
                      <th className="py-2 px-3 text-left">By Group (Missing / N)</th>
                      <th className="py-2 px-3 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {audit.missingness.slice(0, 18).map((m) => (
                      <tr key={m.column}>
                        <td className="py-1.5 px-3 font-mono font-medium text-slate-800">{m.column}</td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {m.totalMissing} ({m.totalPct.toFixed(1)}%)
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600 tabular-nums">
                          {Object.entries(m.byGroup)
                            .map(([g, info]) => `${g}: ${info.missing}/${info.total} (${info.pct.toFixed(0)}%)`)
                            .join('  ·  ')}
                        </td>
                        <td className={`py-1.5 px-3 font-mono text-[11px] uppercase ${m.isDifferential ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>
                          {m.isDifferential ? 'Differential (≥10%)' : 'Balanced / Structural'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Legacy SPSS Raw vs Derived Flag Mismatches */}
          {audit.flagMismatches.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Legacy Raw vs Protocol-Derived Flag Discrepancies
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[11px] text-slate-500">
                      <th className="py-2 px-3 text-left">Raw Col</th>
                      <th className="py-2 px-3 text-left">Derived Col</th>
                      <th className="py-2 px-3 text-right">Mismatches</th>
                      <th className="py-2 px-3 text-right">Populated When Missing</th>
                      <th className="py-2 px-3 text-left">Diagnostic Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {audit.flagMismatches.map((fm) => (
                      <tr key={`${fm.rawCol}_${fm.derivedCol}`}>
                        <td className="py-2 px-3 font-mono text-slate-800">{fm.rawCol}</td>
                        <td className="py-2 px-3 font-mono text-blue-700">{fm.derivedCol}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700 font-semibold">
                          {fm.mismatchCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                          {fm.extraWhenMissing}
                        </td>
                        <td className="py-2 px-3 text-slate-600">{fm.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Tukey Outliers */}
          {audit.outliers.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-md p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Tukey Boxplot Outlier Diagnostics (1.5×IQR &amp; 3.0×IQR)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[11px] text-slate-500">
                      <th className="py-2 px-3 text-left">Column</th>
                      <th className="py-2 px-3 text-left">Group</th>
                      <th className="py-2 px-3 text-right">n</th>
                      <th className="py-2 px-3 text-right">Q1–Q3 (IQR)</th>
                      <th className="py-2 px-3 text-right">Mild / Extreme</th>
                      <th className="py-2 px-3 text-left">Flagged Rows</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                    {audit.outliers.map((o, i) => (
                      <tr key={i}>
                        <td className="py-1.5 px-3 font-semibold text-slate-800">{o.column}</td>
                        <td className="py-1.5 px-3 text-slate-600">{o.group}</td>
                        <td className="py-1.5 px-3 text-right">{o.n}</td>
                        <td className="py-1.5 px-3 text-right">
                          {o.q1.toFixed(1)}–{o.q3.toFixed(1)} ({o.iqr.toFixed(1)})
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          {o.mildCount} /{' '}
                          <span className={o.extremeCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'}>
                            {o.extremeCount}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-slate-600">
                          {o.mildValues
                            .slice(0, 5)
                            .map((mv) => `R${mv.rowIndex}:${mv.value.toFixed(1)}`)
                            .join(', ')}
                          {o.mildValues.length > 5 ? ` +${o.mildValues.length - 5}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Non-ASCII / Encoding & Constant columns */}
          {(audit.nonAsciiColumns.length > 0 || audit.constantColumns.length > 0) && (
            <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {audit.nonAsciiColumns.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-4">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2">
                    Non-ASCII String Variants Detected
                  </h3>
                  <div className="space-y-2 text-xs">
                    {audit.nonAsciiColumns.map((nc) => (
                      <div key={nc.column}>
                        <span className="font-mono font-semibold text-slate-800">{nc.column}: </span>
                        <span className="text-slate-600">
                          {nc.uniqueNonAscii.map((u) => `"${u.value}" (${u.count})`).join(' · ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {audit.constantColumns.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-md p-4">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-2">
                    Constant (Zero-Variance) Columns
                  </h3>
                  <p className="text-xs font-mono text-slate-700">{audit.constantColumns.join(' · ')}</p>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* SUBTAB 2: COLUMN PROFILER */}
      {subTab === 'profile' && (
        <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 font-mono text-[11px] text-slate-500">
                  <th className="py-2.5 px-3 text-left">Column</th>
                  <th className="py-2.5 px-3 text-left">Type</th>
                  <th className="py-2.5 px-3 text-right">Valid</th>
                  <th className="py-2.5 px-3 text-right">Missing</th>
                  <th className="py-2.5 px-3 text-right">Unique</th>
                  <th className="py-2.5 px-3 text-right">Mean ± SD</th>
                  <th className="py-2.5 px-3 text-right">Median (IQR)</th>
                  <th className="py-2.5 px-3 text-right">Min – Max</th>
                  <th className="py-2.5 px-3 text-right">Skew</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {activeTable.profiles.map((p) => (
                  <tr key={p.name} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono font-medium text-slate-900">{p.name}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-600">{p.kind}</td>
                    <td className="py-2 px-3 text-right font-mono">{p.nonMissing}</td>
                    <td className={`py-2 px-3 text-right font-mono ${p.missing > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                      {p.missing} ({p.missingPct.toFixed(0)}%)
                    </td>
                    <td className="py-2 px-3 text-right font-mono">{p.uniqueCount}</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">
                      {p.mean !== undefined && p.sd !== undefined
                        ? `${p.mean.toFixed(2)} ± ${p.sd.toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">
                      {p.median !== undefined && p.q1 !== undefined && p.q3 !== undefined
                        ? `${p.median.toFixed(2)} (${p.q1.toFixed(1)}–${p.q3.toFixed(1)})`
                        : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-600">
                      {p.min !== undefined && p.max !== undefined
                        ? `${p.min.toFixed(1)} – ${p.max.toFixed(1)}`
                        : p.sampleValues.slice(0, 2).join(', ')}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-600">
                      {p.skewness !== undefined ? p.skewness.toFixed(2) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 3: RAW SPREADSHEET VIEWER */}
      {subTab === 'spreadsheet' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                placeholder="Search row index or value..."
                aria-label="Search dataset rows"
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white w-64 focus:outline-none focus:border-blue-600"
              />
            </label>
            <div className="flex items-center gap-2 text-xs text-slate-600 font-mono tabular-nums">
              <span>
                Showing {filteredRows.length === 0 ? 0 : safePage * PAGE_SIZE + 1}–
                {Math.min((safePage + 1) * PAGE_SIZE, filteredRows.length)} of {filteredRows.length}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
                aria-label="Previous page"
                className="p-1 border border-slate-300 rounded bg-white disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                disabled={safePage >= pageCount - 1}
                aria-label="Next page"
                className="p-1 border border-slate-300 rounded bg-white disabled:opacity-40 hover:bg-slate-50"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-[11px] font-mono border-collapse tabular-nums">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-2.5 text-left sticky left-0 bg-slate-50 border-r border-slate-200">
                      Row
                    </th>
                    {activeTable.columns.map((c) => (
                      <th key={c} className="py-2 px-2.5 text-left whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((row) => {
                    const isExcl = excludedSet.has(row.__rowIndex);
                    return (
                      <tr key={row.__rowIndex} className={isExcl ? 'bg-slate-100/80 text-slate-400 line-through' : 'hover:bg-slate-50'}>
                        <td className="py-1.5 px-2.5 sticky left-0 bg-white border-r border-slate-200 font-semibold text-slate-700 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onToggleExcludeRows([row.__rowIndex], `row ${row.__rowIndex}`)}
                            title={isExcl ? 'Click to restore row' : 'Click to exclude row (non-destructive)'}
                            className="hover:text-blue-700"
                          >
                            R{row.__rowIndex}
                          </button>
                        </td>
                        {activeTable.columns.map((c) => {
                          const v = row[c];
                          if (v === null || v === undefined || v === '') {
                            return (
                              <td key={c} className="py-1.5 px-2.5 text-slate-300 italic whitespace-nowrap">
                                missing
                              </td>
                            );
                          }
                          return (
                            <td key={c} className="py-1.5 px-2.5 text-slate-800 whitespace-nowrap">
                              {typeof v === 'number'
                                ? Number.isInteger(v)
                                  ? v
                                  : Number(v.toPrecision(6))
                                : v}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
