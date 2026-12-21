import React, { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  CheckCircle2,
  Download,
  FileText,
  Save,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import type { ScientificTableOutput } from '../../core/types';
import type {
  MembraneFormulation,
  MembraneWorkspaceState,
  SavedValidationRecord,
} from '../../core/membrane/types';
import { formatDesMolarRatio, matchMembraneLabel } from '../../core/membrane/membraneLibrary';
import {
  buildMembraneScientificReport,
  type ConcentrationAnalysisResult,
  type MembraneRankingResult,
  type ScheffeModelFit,
} from '../../core/membrane/membraneModels';
import type { MembraneScreeningResult } from '../../core/membrane/membraneStats';
import { useI18n } from '../../core/i18n/I18nContext';

interface MembraneReportSectionProps {
  projectTitle: string;
  datasetName: string;
  library: MembraneFormulation[];
  workspace: MembraneWorkspaceState;
  screening: MembraneScreeningResult | null;
  concAnalysis: ConcentrationAnalysisResult | null;
  desConcAnalysis: ConcentrationAnalysisResult | null;
  ranking: MembraneRankingResult | null;
  scheffeFit: ScheffeModelFit | null;
  onUpdateWorkspace: (patch: Partial<MembraneWorkspaceState>) => void;
  onSaveTables: (tables: ScientificTableOutput[]) => void;
  onNotify: (msg: string) => void;
}

const parseNum = (s: string): number | null => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export const MembraneReportSection: React.FC<MembraneReportSectionProps> = ({
  projectTitle,
  datasetName,
  library,
  workspace,
  screening,
  concAnalysis,
  desConcAnalysis,
  ranking,
  scheffeFit,
  onUpdateWorkspace,
  onSaveTables,
  onNotify,
}) => {
  const { tx } = useI18n();

  const selected = useMemo(
    () =>
      library.find((m) => m.id === workspace.selectedMembraneId) ??
      (screening ? matchMembraneLabel(screening.highestMeanGroup, library) : null),
    [library, workspace.selectedMembraneId, screening]
  );

  const vr = workspace.validationRecord ?? {};
  const [valDate, setValDate] = useState(vr.experimentDate ?? '');
  const [valRec, setValRec] = useState(vr.observedRecovery != null ? String(vr.observedRecovery) : '');
  const [valSd, setValSd] = useState(vr.observedRecoverySd != null ? String(vr.observedRecoverySd) : '');
  const [valEf, setValEf] = useState(vr.observedEf != null ? String(vr.observedEf) : '');
  const [valRsd, setValRsd] = useState(vr.observedRsd != null ? String(vr.observedRsd) : '');
  const [valN, setValN] = useState(vr.replicateN != null ? String(vr.replicateN) : '');
  const [valCond, setValCond] = useState(vr.conditionsNote ?? '');
  const [notes, setNotes] = useState(workspace.reportNotes ?? '');

  const bundle = useMemo(
    () =>
      buildMembraneScientificReport({
        projectTitle,
        datasetName,
        library,
        workspace,
        screening,
        concAnalysis,
        desConcAnalysis,
        ranking,
        scheffeFit,
      }),
    [projectTitle, datasetName, library, workspace, screening, concAnalysis, desConcAnalysis, ranking, scheffeFit]
  );

  const handleSaveValidation = () => {
    const nextVr: SavedValidationRecord = {
      validatedMembraneId: selected?.id,
      validatedMembraneName: selected?.name,
      experimentDate: valDate.trim() || undefined,
      observedRecovery: parseNum(valRec),
      observedRecoverySd: parseNum(valSd),
      observedEf: parseNum(valEf),
      observedRsd: parseNum(valRsd),
      replicateN: parseNum(valN),
      conditionsNote: valCond.trim() || undefined,
    };
    onUpdateWorkspace({ validationRecord: nextVr, reportNotes: notes });
    onNotify(
      tx(
        'Saved experimental confirmation run & report notes.',
        'نتایج اجرای تأییدی آزمایشگاهی و یادداشت‌های گزارش ذخیره شد.'
      )
    );
  };

  const handleDownloadMarkdown = () => {
    const blob = new Blob([bundle.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `veristat_membrane_report_${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    onNotify(tx('Downloaded Markdown scientific report.', 'گزارش علمی Markdown دانلود شد.'));
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 42;
    const maxW = pageW - margin * 2;
    let y = margin;

    const ensureSpace = (needed: number) => {
      if (y + needed > pageH - margin) {
        doc.addPage();
        y = margin;
      }
    };

    const lines = bundle.markdown.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.replace(/\*\*/g, '').replace(/`/g, '').replace(/\*/g, '');
      if (line.startsWith('# ')) {
        ensureSpace(30);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(15, 23, 42);
        const wrapped = doc.splitTextToSize(line.slice(2), maxW);
        doc.text(wrapped, margin, y);
        y += wrapped.length * 19 + 6;
      } else if (line.startsWith('## ')) {
        ensureSpace(26);
        y += 6;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(29, 78, 216);
        doc.text(line.slice(3), margin, y);
        y += 4;
        doc.setDrawColor(203, 213, 225);
        doc.line(margin, y, pageW - margin, y);
        y += 14;
      } else if (line.startsWith('### ')) {
        ensureSpace(20);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(30, 41, 59);
        doc.text(line.slice(4), margin, y);
        y += 15;
      } else if (line.startsWith('---')) {
        y += 4;
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y, pageW - margin, y);
        y += 10;
      } else if (line.trim() === '') {
        y += 6;
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 41, 59);
        const wrapped = doc.splitTextToSize(line, maxW);
        ensureSpace(wrapped.length * 13 + 4);
        doc.text(wrapped, margin, y);
        y += wrapped.length * 13 + 2;
      }
    }

    // Append concise summary tables if present
    for (const tbl of bundle.tables) {
      ensureSpace(90);
      y += 10;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text(tbl.title, margin, y);
      y += 14;
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.2);
      const colW = maxW / tbl.headers.length;
      doc.text(
        tbl.headers.map((h) => String(h).slice(0, 12)).join(' | '),
        margin,
        y
      );
      y += 10;
      for (const row of tbl.rows.slice(0, 24)) {
        ensureSpace(12);
        const txt = row
          .map((cell) => String(cell ?? '').slice(0, Math.max(8, Math.floor(colW / 4.5))))
          .join(' | ');
        doc.text(txt, margin, y);
        y += 10;
      }
      if (tbl.footnote) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        const fn = doc.splitTextToSize(tbl.footnote, maxW);
        ensureSpace(fn.length * 10);
        doc.text(fn, margin, y + 4);
        y += fn.length * 10 + 8;
      }
    }

    doc.save(`veristat_membrane_report_${new Date().toISOString().slice(0, 10)}.pdf`);
    onNotify(tx('Exported Membrane Scientific Report PDF.', 'فایل PDF گزارش علمی غشا صادر شد.'));
  };

  const recConcModel = concAnalysis
    ? concAnalysis.models.find((m) => m.kind === concAnalysis.recommendedModelKind) ?? concAnalysis.models[0]
    : null;
  const hasConfirmation =
    workspace.validationRecord?.observedRecovery !== null &&
    workspace.validationRecord?.observedRecovery !== undefined;

  return (
    <div className="space-y-5">
      {/* Export toolbar */}
      <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-blue-700" />
          <div>
            <div className="text-xs font-semibold text-slate-900">
              {tx('4-Part Membrane Optimisation Scientific Report', 'گزارش علمی ۴بخشی بهینه‌سازی غشا')}
            </div>
            <div className="text-[11px] text-slate-500">
              {tx(
                'Auto-assembled from live screening, composition, ranking & confirmation records.',
                'گردآوری خودکار از غربالگری، ترکیب، رتبه‌بندی و رکوردهای تأییدی زنده.'
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white font-medium px-3 py-1.5 rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            {tx('Download Report PDF', 'دانلود PDF گزارش')}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-medium px-3 py-1.5 rounded-md"
          >
            <Download className="w-3.5 h-3.5" />
            {tx('Download Markdown (.md)', 'دانلود Markdown')}
          </button>
          <button
            type="button"
            disabled={bundle.tables.length === 0}
            onClick={() => {
              onSaveTables(bundle.tables);
              onNotify(
                tx(
                  `Saved ${bundle.tables.length} report table(s) to Project Tables.`,
                  `${bundle.tables.length} جدول گزارش در جدول‌های پروژه ذخیره شد.`
                )
              );
            }}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 font-medium px-3 py-1.5 rounded-md"
          >
            <Table2 className="w-3.5 h-3.5" />
            {tx(`Save Tables (${bundle.tables.length})`, `ذخیره جدول‌ها (${bundle.tables.length})`)}
          </button>
        </div>
      </div>

      {/* 4 Structured Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Part A: Screening */}
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2 text-xs">
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx('Section A · Membrane Screening', 'بخش الف · غربالگری غشا')}
          </div>
          {screening && screening.groups.length > 0 ? (
            <dl className="space-y-1.5 text-[11.5px]">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Formulations / Total n:', 'فرمولاسیون‌ها / کل n:')}</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {screening.groups.length} (n = {screening.totalN})
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Primary Response:', 'پاسخ اصلی:')}</dt>
                <dd className="font-mono text-slate-900">{screening.responseCol}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Applied Test:', 'آزمون اعمال‌شده:')}</dt>
                <dd className="font-mono text-slate-900">{screening.appliedMode}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Highest Observed Mean:', 'بیشترین میانگین مشاهده‌شده:')}</dt>
                <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {screening.highestMeanGroup} ({screening.highestMean.toFixed(2)})
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Lowest Observed RSD%:', 'کمترین RSD% مشاهده‌شده:')}</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {screening.lowestRsdGroup}{' '}
                  {Number.isFinite(screening.lowestRsd) ? `(${screening.lowestRsd.toFixed(2)}%)` : ''}
                </dd>
              </div>
              <p className="text-[11px] text-slate-600 pt-1 border-t border-slate-100">
                {screening.topGroupStatisticallyTiedWith.length > 0
                  ? `Not statistically separated (α=${screening.alpha}) from: ${screening.topGroupStatisticallyTiedWith.join(', ')}.`
                  : `Statistically separated from all compared formulations at α=${screening.alpha}.`}
              </p>
            </dl>
          ) : (
            <p className="text-slate-500 text-[11.5px]">
              {tx('No screening dataset mapped yet.', 'هنوز مجموعه‌داده غربالگری نگاشت نشده است.')}
            </p>
          )}
        </section>

        {/* Part B: Composition Optimisation */}
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2 text-xs">
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx('Section B · Composition Optimisation', 'بخش ب · بهینه‌سازی ترکیب')}
          </div>
          <div className="space-y-2 text-[11.5px]">
            {concAnalysis && recConcModel ? (
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900">
                  {tx('Total Membrane %:', 'درصد کل غشا:')} {concAnalysis.xCol} → {concAnalysis.yCol}
                </div>
                <div className="font-mono text-[11px] tabular-nums text-slate-700">
                  Observed max: {concAnalysis.observedBest.x} {concAnalysis.unit} ({concAnalysis.observedBest.mean.toFixed(2)})
                </div>
                <div className="font-mono text-[11px] tabular-nums text-amber-800">
                  Model-predicted ({recConcModel.label}): {recConcModel.predictedOptimumX.toFixed(2)} {concAnalysis.unit} (ŷ = {recConcModel.predictedOptimumY.toFixed(2)}, R² = {recConcModel.r2.toFixed(3)})
                </div>
              </div>
            ) : (
              <div className="text-slate-500">{tx('Total Membrane %: not yet fitted on active worksheet.', 'درصد کل غشا روی کاربرگ فعال برازش نشده است.')}</div>
            )}

            {desConcAnalysis && (
              <div className="pt-1.5 border-t border-slate-100 space-y-0.5">
                <div className="font-semibold text-slate-900">
                  DES Conc.: {desConcAnalysis.xCol} → {desConcAnalysis.yCol}
                </div>
                <div className="font-mono text-[11px] tabular-nums text-slate-700">
                  Observed max: {desConcAnalysis.observedBest.x} {desConcAnalysis.unit} ({desConcAnalysis.observedBest.mean.toFixed(2)})
                </div>
              </div>
            )}

            {scheffeFit && (
              <div className="pt-1.5 border-t border-slate-100 space-y-0.5">
                <div className="font-semibold text-slate-900">
                  Scheffé {scheffeFit.order} Mixture (Σ = {scheffeFit.total})
                </div>
                <div className="font-mono text-[11px] tabular-nums text-slate-700">
                  Predicted blend: {Object.entries(scheffeFit.predictedOptimum.proportions).map(([k, v]) => `${k}=${v.toFixed(1)}`).join(', ')} (ŷ={scheffeFit.predictedOptimum.predictedY.toFixed(2)}, R²={scheffeFit.r2.toFixed(3)})
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Part C: Final Selected Membrane */}
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2 text-xs">
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx('Section C · Final Selected Membrane', 'بخش ج · غشای نهایی انتخاب‌شده')}
          </div>
          {selected ? (
            <dl className="space-y-1.5 text-[11.5px]">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Formulation:', 'فرمولاسیون:')}</dt>
                <dd className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm border border-slate-800"
                    style={{ backgroundColor: selected.color }}
                  />
                  {selected.id} — {selected.name}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Base Matrix:', 'ماتریس پایه:')}</dt>
                <dd className="font-mono text-slate-900">{selected.baseMatrix || '—'}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Total Membrane Conc.:', 'غلظت کل غشا:')}</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {workspace.selectedTotalPct ?? selected.totalMembraneConcentration ?? tx('Not set', 'تنظیم نشده')}{' '}
                  {workspace.selectedTotalPct != null || selected.totalMembraneConcentration != null
                    ? workspace.selectedTotalPctUnit ?? selected.totalMembraneUnit ?? '% w/v'
                    : ''}
                </dd>
              </div>
              {selected.isDesSystem && selected.desSpec && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">{tx('DES Molar Ratio:', 'نسبت مولی DES:')}</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{formatDesMolarRatio(selected)}</dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500">{tx('Linked DES Conc.:', 'غلظت DES متصل:')}</dt>
                <dd className="font-mono tabular-nums text-slate-900">
                  {workspace.selectedDesConc != null
                    ? `${workspace.selectedDesConc} ${workspace.selectedDesConcUnit ?? '% w/v'}`
                    : '—'}
                </dd>
              </div>
              <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-600">
                {tx('Constituents:', 'اجزا:')} {selected.constituents.map((c) => c.name).join(' · ')}
              </div>
            </dl>
          ) : (
            <p className="text-slate-500 text-[11.5px]">
              {tx('No formulation selected yet. Select one from Library, Screening, or Ranking.', 'هنوز فرمولاسیونی انتخاب نشده است.')}
            </p>
          )}
        </section>

        {/* Part D: Scientific Validation (3-tier separation!) */}
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2.5 text-xs">
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            {tx('Section D · Scientific Validation (3-Tier Separation)', 'بخش د · اعتبارسنجی علمی (تفکیک سه‌سطحی)')}
          </div>
          <div className="space-y-2 text-[11.5px]">
            <div className="p-2 rounded bg-emerald-50/70 border border-emerald-200">
              <div className="font-semibold text-emerald-950">
                1. {tx('Experimentally Observed Optimum', 'بهینه مشاهده‌شده در آزمایش')}
              </div>
              <div className="font-mono text-[11px] text-emerald-900 tabular-nums mt-0.5">
                {screening
                  ? `${screening.highestMeanGroup}: ${screening.highestMean.toFixed(2)}`
                  : tx('Not yet evaluated', 'ارزیابی نشده')}
                {concAnalysis ? ` · Total conc.: ${concAnalysis.observedBest.x} ${concAnalysis.unit}` : ''}
              </div>
            </div>

            <div className="p-2 rounded bg-amber-50/70 border border-amber-200">
              <div className="font-semibold text-amber-950">
                2. {tx('Model-Predicted Optimum (Unconfirmed Interpolation)', 'بهینه پیش‌بینی مدل (تأییدنشده)')}
              </div>
              <div className="font-mono text-[11px] text-amber-900 tabular-nums mt-0.5">
                {concAnalysis && recConcModel
                  ? `${recConcModel.predictedOptimumX.toFixed(3)} ${concAnalysis.unit} (ŷ = ${recConcModel.predictedOptimumY.toFixed(2)})`
                  : tx('No regression model fitted', 'مدل رگرسیون برازش نشده')}
                {scheffeFit ? ` · Scheffé ŷ = ${scheffeFit.predictedOptimum.predictedY.toFixed(2)}` : ''}
              </div>
            </div>

            <div className={`p-2 rounded border ${hasConfirmation ? 'bg-blue-50/70 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                {hasConfirmation && <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" />}
                3. {tx('Experimentally Validated Optimum (Confirmation Run)', 'بهینه تأییدشده آزمایشگاهی (اجرای تأییدی)')}
              </div>
              <div className="font-mono text-[11px] text-slate-700 tabular-nums mt-0.5">
                {hasConfirmation
                  ? `${workspace.validationRecord?.validatedMembraneName || selected?.name || 'Membrane'}: ER = ${workspace.validationRecord?.observedRecovery?.toFixed(2)}%${
                      workspace.validationRecord?.observedRecoverySd != null
                        ? ` ± ${workspace.validationRecord.observedRecoverySd.toFixed(2)}%`
                        : ''
                    }${workspace.validationRecord?.replicateN ? ` (n=${workspace.validationRecord.replicateN})` : ''}${
                      workspace.validationRecord?.observedEf != null
                        ? `, EF = ${workspace.validationRecord.observedEf.toFixed(2)}`
                        : ''
                    }${
                      workspace.validationRecord?.observedRsd != null
                        ? `, RSD = ${workspace.validationRecord.observedRsd.toFixed(2)}%`
                        : ''
                    }`
                  : tx('Pending independent laboratory confirmation run.', 'در انتظار انجام و ثبت آزمایش تأییدی مستقل.')}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Confirmation run entry form */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
          {tx('Record Independent Laboratory Confirmation Run', 'ثبت نتایج آزمایش تأییدی مستقل')}
        </div>
        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">{tx('Date', 'تاریخ')}</span>
              <input
                type="date"
                value={valDate}
                onChange={(e) => setValDate(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px]"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">{tx('Confirmed ER (%)', 'بازیابی تأییدشده (٪)')}</span>
              <input
                type="number"
                step="any"
                value={valRec}
                onChange={(e) => setValRec(e.target.value)}
                placeholder="blank"
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">{tx('SD (%)', 'انحراف معیار')}</span>
              <input
                type="number"
                step="any"
                value={valSd}
                onChange={(e) => setValSd(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">{tx('Confirmed EF', 'ضریب تغلیظ')}</span>
              <input
                type="number"
                step="any"
                value={valEf}
                onChange={(e) => setValEf(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">{tx('RSD (%)', 'RSD (٪)')}</span>
              <input
                type="number"
                step="any"
                value={valRsd}
                onChange={(e) => setValRsd(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">{tx('Replicates (n)', 'تعداد تکرار (n)')}</span>
              <input
                type="number"
                min="1"
                step="1"
                value={valN}
                onChange={(e) => setValN(e.target.value)}
                className="w-full border border-slate-300 rounded px-2 py-1 font-mono text-[11px] tabular-nums"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">
                {tx('Validation Conditions (voltage, time, pH, volumes)', 'شرایط اعتبارسنجی (ولتاژ، زمان، pH، حجم‌ها)')}
              </span>
              <input
                type="text"
                value={valCond}
                onChange={(e) => setValCond(e.target.value)}
                placeholder={tx('e.g. 40 V, 15 min, donor pH 4.0, acceptor pH 10.0', 'مثلاً ۴۰ ولت، ۱۵ دقیقه، pH دهنده ۴')}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10.5px] text-slate-600">
                {tx('Researcher Discussion & Limitations Notes', 'یادداشت‌های بحث و محدودیت‌های پژوهشگر')}
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tx('Optional experimental notes included in exported report...', 'یادداشت‌های اختیاری برای درج در گزارش...')}
                className="w-full border border-slate-300 rounded px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveValidation}
              className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium px-3.5 py-1.5 rounded-md"
            >
              <Save className="w-3.5 h-3.5" />
              {tx('Save Confirmation Record', 'ذخیره رکورد تأییدی')}
            </button>
          </div>
        </div>
      </section>

      {/* Live Markdown preview */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
          {tx('Report Markdown Preview', 'پیش‌نمایش Markdown گزارش')}
        </div>
        <pre className="p-4 text-[11px] font-mono text-slate-800 whitespace-pre-wrap overflow-x-auto max-h-80 leading-relaxed">
          {bundle.markdown}
        </pre>
      </section>
    </div>
  );
};
