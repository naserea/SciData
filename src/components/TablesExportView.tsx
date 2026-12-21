import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  FileJson,
  Download,
  Copy,
  Check,
  Code2,
  Upload,
  Archive,
  Loader2,
} from 'lucide-react';
import type { ScientificTableOutput, SensitivityOptions, StudyProject } from '../core/types';
import { buildTablesForStudy } from '../core/tables/tableBuilder';
import {
  exportStudyAuditPdf,
  exportStudyJson,
  exportStudyWorkbookXlsx,
  exportTableCsv,
  tableToLatex,
  tableToMarkdown,
} from '../core/export/exporters';
import { downloadAllTablesZip } from '../core/export/bulkExporter';
import { reconstructedToScientificTable } from '../core/chem/analyticalChem';
import { provenanceLabel, provenanceTone } from './OverviewView';
import { useI18n } from '../core/i18n/I18nContext';

interface TablesExportViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  onOpenImportForSlot: (slotId: string) => void;
  onNotify: (msg: string) => void;
}

export const TablesExportView: React.FC<TablesExportViewProps> = ({
  study,
  sens,
  onOpenImportForSlot,
  onNotify,
}) => {
  const { tx, t } = useI18n();
  const tables: ScientificTableOutput[] = useMemo(() => {
    const computed = buildTablesForStudy(study, sens);
    const recon = (study.reconstructedTables ?? []).map(reconstructedToScientificTable);
    return [...computed, ...recon];
  }, [study, sens]);

  const [codePreview, setCodePreview] = useState<Record<string, 'latex' | 'md' | null>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);

  const handleDownloadAllTablesZip = async () => {
    setZipBusy(true);
    try {
      const computed = buildTablesForStudy(study, sens);
      const res = await downloadAllTablesZip(study, computed, study.reconstructedTables ?? []);
      onNotify(`Downloaded All Tables ZIP (${res.tableCount} tables, ${res.fileCount} files).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to build Tables ZIP.');
    } finally {
      setZipBusy(false);
    }
  };

  const handleCopy = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onNotify(`Copied ${label} to clipboard.`);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      onNotify('Clipboard unavailable — use the code preview box to copy manually.');
    }
  };

  return (
    <div className="space-y-7">
      {/* Header + Global Export Centre */}
      <div className="border-b border-slate-200 pb-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-xl font-semibold text-slate-900">
            {tx('Reconstructed Tables & Publication Exports', 'جدول‌های بازسازی‌شده و خروجی آماده انتشار')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {tx(
              `${tables.length} tables independently recomputed from source rows. Every table respects sidebar sensitivity toggles and carries explicit provenance & equation footnotes.`,
              `${tables.length} جدول به‌صورت مستقل از ردیف‌های منبع بازمحاسبه شد. تمام جدول‌ها تنظیمات حساسیت نوار کناری را اعمال کرده و دارای پاورقی منشأ و معادله هستند.`
            )}
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={zipBusy || tables.length === 0}
            onClick={handleDownloadAllTablesZip}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-2 rounded-md whitespace-nowrap"
          >
            {zipBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
            {tx('Download All Tables (.zip)', 'دانلود همه جدول‌ها (.zip)')}
          </button>
          <button
            type="button"
            disabled={tables.length === 0}
            onClick={async () => {
              try {
                await exportStudyWorkbookXlsx(study, tables);
                onNotify(tx('Downloaded multi-sheet Excel workbook (.xlsx).', 'فایل اکسل چندکاربرگه (.xlsx) دانلود شد.'));
              } catch (err) {
                onNotify(err instanceof Error ? err.message : tx('Failed to export Excel workbook.', 'خروجی فایل اکسل ناموفق بود.'));
              }
            }}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-medium px-3 py-2 rounded-md whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {tx('Excel (.xlsx)', 'اکسل (.xlsx)')}
          </button>
          <button
            type="button"
            onClick={() => {
              exportStudyAuditPdf(study, tables);
              onNotify(tx('Downloaded study audit report (.pdf).', 'گزارش ممیزی مطالعه (.pdf) دانلود شد.'));
            }}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-2 rounded-md whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            {tx('Audit PDF', 'گزارش PDF')}
          </button>
          <button
            type="button"
            onClick={() => {
              exportStudyJson(study, tables);
              onNotify(tx('Downloaded JSON provenance bundle.', 'بسته JSON منشأ داده دانلود شد.'));
            }}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-2 rounded-md whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" />
            {tx('JSON Bundle', 'بسته JSON')}
          </button>
        </div>
      </div>

      {/* Rendered Tables */}
      {tables.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
          {tx(
            'No tables available for the current study. Import a CSV or Excel dataset to generate scientific summary and comparison tables automatically.',
            'هیچ جدولی برای مطالعه فعلی موجود نیست. یک فایل داده CSV یا اکسل وارد کنید تا جدول‌های خلاصه و مقایسه آماری به‌صورت خودکار ساخته شوند.'
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {tables.map((tItem) => {
            const previewMode = codePreview[tItem.id] ?? null;
            const latexText = previewMode === 'latex' ? tableToLatex(tItem) : '';
            const mdText = previewMode === 'md' ? tableToMarkdown(tItem) : '';

            return (
              <section key={tItem.id} className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-[10px] font-mono uppercase">
                      <span className={`font-semibold ${provenanceTone(tItem.provenance)}`}>
                        {provenanceLabel(tItem.provenance)}
                      </span>
                      {tItem.originalRef && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-600">{tItem.originalRef}</span>
                        </>
                      )}
                      {tItem.isOriginalReproduction && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-500">{tx('Original Reproduction', 'بازتولید اصلی مقاله')}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-sm font-semibold text-slate-900 mt-0.5">{tItem.title}</h2>
                    {tItem.subtitle && <p className="text-xs text-slate-500 mt-0.5">{tItem.subtitle}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {tItem.missingSlotId && (
                      <button
                        type="button"
                        onClick={() => onOpenImportForSlot(tItem.missingSlotId!)}
                        className="inline-flex items-center gap-1 bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-medium px-2.5 py-1 rounded whitespace-nowrap"
                      >
                        <Upload className="w-3 h-3" />
                        {t('common.uploadMissing')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        exportTableCsv(tItem);
                        onNotify(tx(`Exported "${tItem.title}" as CSV.`, `جدول «${tItem.title}» با قالب CSV ذخیره شد.`));
                      }}
                      className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-mono px-2 py-1 rounded whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(`${tItem.id}_tex`, tableToLatex(tItem), 'LaTeX (booktabs)')}
                      className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-mono px-2 py-1 rounded whitespace-nowrap"
                    >
                      {copiedId === `${tItem.id}_tex` ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                      LaTeX
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopy(`${tItem.id}_md`, tableToMarkdown(tItem), 'Markdown')}
                      className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-mono px-2 py-1 rounded whitespace-nowrap"
                    >
                      {copiedId === `${tItem.id}_md` ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                      MD
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCodePreview((prev) => ({
                          ...prev,
                          [tItem.id]: prev[tItem.id] === 'latex' ? 'md' : prev[tItem.id] === 'md' ? null : 'latex',
                        }))
                      }
                      aria-label={tx(`Toggle markup preview for ${tItem.title}`, `نمایش کد جدول ${tItem.title}`)}
                      className={`inline-flex items-center gap-1 border text-[11px] font-mono px-2 py-1 rounded whitespace-nowrap ${
                        previewMode
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Code2 className="w-3 h-3" />
                      {previewMode === 'latex' ? 'TeX' : previewMode === 'md' ? 'MD' : t('common.view')}
                    </button>
                  </div>
                </div>

                {/* Classic booktabs-inspired scientific table */}
                <div className="overflow-x-auto" dir="ltr">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b-2 border-slate-800 bg-white text-[11px] font-semibold text-slate-800">
                        {tItem.headers.map((h, i) => (
                          <th
                            key={i}
                            className={`py-2.5 px-3 whitespace-nowrap ${
                              tItem.numericColIndices.includes(i) ? 'text-right' : 'text-left'
                            }`}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tItem.rows.map((row, rIdx) => {
                        const hl = tItem.highlightRows?.[rIdx];
                        const rowCls =
                          hl === 'critical'
                            ? 'bg-red-50/50 text-red-950'
                            : hl === 'warning'
                            ? 'bg-amber-50/50 text-amber-950'
                            : hl === 'ok'
                            ? 'bg-emerald-50/40'
                            : 'hover:bg-slate-50/70';
                        return (
                          <tr key={rIdx} className={rowCls}>
                            {row.map((cell, cIdx) => {
                              const str = String(cell);
                              const isMissingCell = str.includes('[●]');
                              return (
                                <td
                                  key={cIdx}
                                  className={`py-2 px-3 ${
                                    tItem.numericColIndices.includes(cIdx) ? 'text-right font-mono text-[11px]' : 'text-left text-slate-800'
                                  } ${isMissingCell ? 'text-amber-700 font-mono font-semibold' : ''}`}
                                >
                                  {str}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Footnote & Equation Traceability */}
                <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/50 text-[11px] text-slate-600 space-y-0.5 leading-relaxed">
                  <div>{tItem.footnote}</div>
                  {tItem.equationNote && (
                    <div className="font-mono text-[10.5px] text-slate-500">
                      {t('common.formula')} <span data-ltr="true">{tItem.equationNote}</span>
                    </div>
                  )}
                </div>

                {previewMode && (
                  <div className="px-5 py-3 border-t border-slate-200 bg-slate-900 text-slate-100">
                    <div className="text-[10px] font-mono uppercase text-slate-400 mb-1.5">
                      {previewMode === 'latex' ? 'LaTeX (booktabs) Source' : 'Markdown Table Source'}
                    </div>
                    <pre className="text-[11px] font-mono overflow-x-auto max-h-56 whitespace-pre">
                      {previewMode === 'latex' ? latexText : mdText}
                    </pre>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
