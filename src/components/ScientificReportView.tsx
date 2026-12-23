import React, { useMemo, useState } from 'react';
import { FileText, Archive, Loader2, ArrowRight } from 'lucide-react';
import type { ActiveNavSection, SensitivityOptions, StudyProject } from '../core/types';
import { buildTablesForStudy } from '../core/tables/tableBuilder';
import { isPlottableTable } from '../core/viz/recommender';
import { generateAllRelevantFiguresAutomatically } from '../core/viz/sequentialGenerator';
import { useI18n } from '../core/i18n/I18nContext';

interface ScientificReportViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  busyProgress: { done: number; total: number; label: string } | null;
  onGenerateReportPdf: (sections: {
    includeAbstract: boolean;
    includeMethods: boolean;
    includeFigures: boolean;
    includeTables: boolean;
    includeDiscrepancies: boolean;
    includeLimitations: boolean;
  }) => void;
  onNavigate: (sec: ActiveNavSection) => void;
}

export const ScientificReportView: React.FC<ScientificReportViewProps> = ({
  study,
  sens,
  busyProgress,
  onGenerateReportPdf,
  onNavigate,
}) => {
  const { tx, disciplineLabel } = useI18n();
  const [sections, setSections] = useState({
    includeAbstract: true,
    includeMethods: true,
    includeFigures: true,
    includeTables: true,
    includeDiscrepancies: true,
    includeLimitations: true,
  });

  const tables = useMemo(() => buildTablesForStudy(study, sens), [study, sens]);
  const reconTables = study.reconstructedTables ?? [];
  const figures = useMemo(
    () =>
      study.sequentialFigures && study.sequentialFigures.length > 0
        ? study.sequentialFigures
        : generateAllRelevantFiguresAutomatically(study),
    [study]
  );
  const uncoveredPlottableCount = useMemo(() => {
    const covered = new Set(figures.map((f) => f.spec.tableId).filter(Boolean));
    return study.tables.filter((t) => isPlottableTable(t) && !covered.has(t.id)).length;
  }, [study.tables, figures]);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="border-b border-slate-200 pb-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx('Publication Dossier & Audit Report', 'پرونده انتشار و گزارش ممیزی علمی')}
          </div>
          <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
            {tx('Complete Scientific Report', 'گزارش علمی کامل')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Review included sections, sequential figures, tables, equations, and provenance footnotes before compiling the paginated A4 PDF.',
              'پیش از تولید فایل PDF صفحه‌بندی‌شده A4، بخش‌های شامل‌شده، نمودارهای ترتیبی، جدول‌ها، معادلات و پاورقی‌های منشأ را بررسی کنید.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('export')}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5" />
            {tx('Bulk ZIP Exports', 'خروجی‌های گروهی ZIP')}
          </button>
          <button
            type="button"
            disabled={Boolean(busyProgress)}
            onClick={() => onGenerateReportPdf(sections)}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-1.5 rounded-md whitespace-nowrap"
          >
            {busyProgress ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
            {tx('Download Complete Report (.pdf)', 'دانلود گزارش کامل (.pdf)')}
          </button>
        </div>
      </div>

      {/* Section Toggles */}
      <section className="bg-white border border-slate-200 rounded-md p-4">
        <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500 mb-2.5">
          {tx('Included Report Sections', 'بخش‌های موجود در گزارش')}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs text-slate-700">
          {[
            { k: 'includeAbstract' as const, label: tx('Abstract & Objectives', 'چکیده و اهداف') },
            { k: 'includeMethods' as const, label: tx('Methods, Datasets & Equations', 'روش‌ها، داده‌ها و معادلات') },
            { k: 'includeFigures' as const, label: tx(`Embedded Figures (${figures.length})`, `نمودارهای درج‌شده (${figures.length})`) },
            { k: 'includeTables' as const, label: tx(`Formatted Tables (${tables.length + reconTables.length})`, `جدول‌های قالب‌بندی‌شده (${tables.length + reconTables.length})`) },
            { k: 'includeDiscrepancies' as const, label: tx(`Discrepancies (${study.discrepancies.length})`, `مغایرت‌ها (${study.discrepancies.length})`) },
            { k: 'includeLimitations' as const, label: tx('Missing Data & Provenance Notes', 'داده‌های مفقود و یادداشت‌های منشأ') },
          ].map((item) => (
            <label key={item.k} className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={sections[item.k]}
                onChange={(e) => setSections((p) => ({ ...p, [item.k]: e.target.checked }))}
                className="accent-blue-700"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Live Document Preview */}
      <article className="bg-white border border-slate-200 rounded-md p-6 sm:p-8 space-y-6">
        <header className="border-b border-slate-200 pb-5 space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-blue-700">
            {tx('VeriStat Lab · Scientific Analysis Report', 'وری‌استت لب · گزارش تحلیل علمی')}
          </div>
          <h2 className="text-xl font-semibold text-slate-900 font-serif leading-snug">
            {study.metadata.title || study.shortTitle}
          </h2>
          <p className="text-xs text-slate-600">
            {disciplineLabel(study.metadata.discipline)} · {study.metadata.studyDesign || tx('Quantitative Research Study', 'مطالعه پژوهشی کمی')}
          </p>
          <p className="text-[11px] font-mono text-slate-400 tabular-nums">
            {tx(
              `Worksheets: ${study.tables.length} · Sequential Figures: ${figures.length} · Tables: ${tables.length + reconTables.length}`,
              `کاربرگ‌ها: ${study.tables.length} · نمودارهای ترتیبی: ${figures.length} · جدول‌ها: ${tables.length + reconTables.length}`
            )}
          </p>
        </header>

        {sections.includeAbstract && (
          <section className="space-y-1.5">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500">
              {tx('1. Summary & Abstract', '۱. خلاصه و چکیده')}
            </h3>
            <p className="text-xs text-slate-700 leading-relaxed">
              {study.metadata.abstract ||
                tx(
                  'No abstract entered. Add a paper PDF via Import Scientific Paper to populate this section automatically.',
                  'چکیده‌ای وارد نشده است. برای تکمیل خودکار این بخش، فایل PDF مقاله را از بخش ورود مقاله علمی اضافه کنید.'
                )}
            </p>
          </section>
        )}

        {sections.includeMethods && (
          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500">
              {tx('2. Datasets & Provenance', '۲. مجموعه‌داده‌ها و منشأ')}
            </h3>
            {study.tables.length === 0 ? (
              <p className="text-xs text-slate-500">
                {tx('No experimental worksheets attached yet.', 'هنوز کاربرگ آزمایشگاهی پیوست نشده است.')}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {study.tables.map((tItem) => (
                  <div key={tItem.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">{tItem.name}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums" data-ltr="true">
                      {tItem.rows.length} × {tItem.columns.length} · {tItem.provenance.toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {sections.includeFigures && (
          <section className="space-y-2 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500">
                {tx(`3. Sequential Figure Index (${figures.length})`, `۳. فهرست ترتیبی نمودارها (${figures.length})`)}
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('figures')}
                className="text-[11px] text-blue-700 hover:text-blue-900 inline-flex items-center gap-0.5"
              >
                {tx('Reorder / edit in Figures', 'مرتب‌سازی / ویرایش در نمودارها')} <ArrowRight className="w-3 h-3 rtl:rotate-180" />
              </button>
            </div>
            {uncoveredPlottableCount > 0 && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                <span>
                  {tx(
                    `${uncoveredPlottableCount} plottable worksheet(s) above are not yet included in this saved figure sequence.`,
                    `${uncoveredPlottableCount} کاربرگ قابل ترسیم در بالا هنوز در این فهرست ذخیره‌شده نمودارها قرار ندارند.`
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('figures')}
                  className="font-medium text-amber-900 underline hover:text-amber-950 whitespace-nowrap"
                >
                  {tx('Regenerate all figures', 'بازتولید همه نمودارها')}
                </button>
              </div>
            )}
            {figures.length === 0 ? (
              <p className="text-xs text-slate-500">{tx('No figures generated yet.', 'هنوز نموداری تولید نشده است.')}</p>
            ) : (
              <ol className="space-y-1.5 text-xs">
                {figures.map((f) => (
                  <li key={f.id} className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] font-semibold text-blue-700 shrink-0 tabular-nums">
                      {tx(`Figure ${f.figureNumber}.`, `شکل ${f.figureNumber}.`)}
                    </span>
                    <span className="text-slate-800">{f.title}</span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">[{f.sectionGroup}]</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {sections.includeTables && (
          <section className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500">
              {tx(`4. Tables Included (${tables.length + reconTables.length})`, `۴. جدول‌های شامل‌شده (${tables.length + reconTables.length})`)}
            </h3>
            {tables.length + reconTables.length === 0 ? (
              <p className="text-xs text-slate-500">{tx('No tables generated yet.', 'هنوز جدولی تولید نشده است.')}</p>
            ) : (
              <ol className="space-y-1 text-xs">
                {tables.map((tItem, i) => (
                  <li key={tItem.id} className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-800">
                      <span className="font-mono text-[11px] font-semibold text-slate-600 me-1.5">
                        {tx(`Table ${i + 1}.`, `جدول ${i + 1}.`)}
                      </span>
                      {tItem.title}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 uppercase">{tItem.provenance}</span>
                  </li>
                ))}
                {reconTables.map((rt, i) => (
                  <li key={rt.id} className="flex items-baseline justify-between gap-2">
                    <span className="text-slate-800">
                      <span className="font-mono text-[11px] font-semibold text-slate-600 me-1.5">
                        {tx(`Table ${tables.length + i + 1}.`, `جدول ${tables.length + i + 1}.`)}
                      </span>
                      {rt.refLabel}: {rt.title}
                    </span>
                    <span className="font-mono text-[10px] text-blue-700 uppercase">{rt.provenance}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}

        {sections.includeLimitations && (
          <section className="space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-500">
              {tx('5. Integrity & Limitations Notice', '۵. یادداشت صحت علمی و محدودیت‌ها')}
            </h3>
            <p className="leading-relaxed">
              {tx(
                'All calculations are reproducible directly from attached source worksheets. Missing experimental data remain explicitly unpopulated and are never fabricated. Model-predicted DOE/RSM and multi-response desirability optima are bounded inside the experimental design space and require experimental confirmation.',
                'تمامی محاسبات مستقیماً از کاربرگ‌های منبع پیوست‌شده قابل بازتولید هستند. داده‌های آزمایشگاهی مفقود به‌صورت صریح خالی باقی می‌مانند و هرگز جعل نمی‌شوند. نقاط بهینه پیش‌بینی‌شده توسط مدل‌های DOE/RSM و تابع مطلوبیت چندپاسخه در داخل فضای طراحی آزمایش محدود بوده و نیازمند تأیید آزمایشگاهی هستند.'
              )}
            </p>
          </section>
        )}
      </article>
    </div>
  );
};
