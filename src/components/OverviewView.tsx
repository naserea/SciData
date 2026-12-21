import React, { useState } from 'react';
import {
  FileText,
  Upload,
  Crosshair,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  BookOpen,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import type { ActiveNavSection, DataProvenance, StudyProject } from '../core/types';
import { parseScientificPdf, type ParsedPdfResult } from '../core/ingest/pdfParser';
import { useI18n } from '../core/i18n/I18nContext';

interface OverviewViewProps {
  study: StudyProject;
  onNavigate: (sec: ActiveNavSection) => void;
  onOpenImportForSlot: (slotId: string) => void;
  onOpenDigitiserWithImage: (imageUrl: string, title: string) => void;
  onUpdatePdfExtraction: (studyId: string, parsed: ParsedPdfResult) => void;
  onNotify: (msg: string) => void;
}

export function provenanceLabel(p: DataProvenance): string {
  switch (p) {
    case 'raw':
      return 'RAW MEASURED';
    case 'summary':
      return 'SUMMARY (PRE-AGGREGATED)';
    case 'extracted':
      return 'EXTRACTED [PUB]';
    case 'calculated':
      return 'RECALCULATED';
    case 'digitised':
      return 'DIGITISED [DIG]';
    case 'estimated':
      return 'ESTIMATED [EST]';
    case 'simulated':
      return 'SIMULATED [SIM]';
    case 'missing':
      return 'AWAITING DATA';
  }
}

export function provenanceTone(p: DataProvenance): string {
  switch (p) {
    case 'raw':
      return 'text-blue-700';
    case 'summary':
      return 'text-slate-700';
    case 'extracted':
      return 'text-blue-800';
    case 'calculated':
      return 'text-emerald-700';
    case 'digitised':
      return 'text-amber-700';
    case 'estimated':
      return 'text-violet-700';
    case 'simulated':
      return 'text-violet-700';
    case 'missing':
      return 'text-slate-500';
  }
}

export function severityTone(sev: string): string {
  switch (sev) {
    case 'critical':
      return 'text-red-700 font-semibold';
    case 'major':
      return 'text-amber-700 font-semibold';
    case 'minor':
      return 'text-slate-700 font-medium';
    case 'exact':
      return 'text-emerald-700 font-semibold';
    default:
      return 'text-slate-500 font-medium';
  }
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  study,
  onNavigate,
  onOpenImportForSlot,
  onOpenDigitiserWithImage,
  onUpdatePdfExtraction,
  onNotify,
}) => {
  const { tx, disciplineLabel } = useI18n();
  const { metadata } = study;
  const [parsingPdf, setParsingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [parsedResult, setParsedResult] = useState<ParsedPdfResult | null>(null);
  const [showExtractedText, setShowExtractedText] = useState(false);
  const [pageFilter, setPageFilter] = useState(1);

  const openSlots = study.missingSlots.filter((s) => !s.fulfilledByTableId);
  const critCount = study.discrepancies.filter((d) => d.severity === 'critical').length;
  const majorCount = study.discrepancies.filter((d) => d.severity === 'major').length;
  const totalRows = study.tables.reduce((acc, t) => acc + t.rows.length, 0);

  const handleRunLocalPdfParse = async () => {
    if (!metadata.pdfUrl) return;
    setParsingPdf(true);
    setPdfError(null);
    try {
      const res = await parseScientificPdf(metadata.pdfUrl, metadata.title);
      setParsedResult(res);
      setPageFilter(1);
      setShowExtractedText(true);
      onUpdatePdfExtraction(study.id, res);
      onNotify(`Parsed ${res.pageCount} PDF pages locally (${res.detectedTables.length} table, ${res.detectedFigures.length} figure captions).`);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'PDF parsing failed.');
    } finally {
      setParsingPdf(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Paper Title Header */}
      <header className="border-b border-slate-200 pb-6">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono uppercase tracking-wide text-slate-500 mb-2">
          <span className="text-blue-700 font-semibold">{disciplineLabel(metadata.discipline)}</span>
          <span aria-hidden="true">·</span>
          <span>
            {metadata.source === 'benchmark_verified'
              ? tx('Benchmark Study', 'مطالعه مرجع')
              : metadata.source === 'pdf_parsed'
              ? tx('PDF Parsed Locally', 'PDF پردازش‌شده محلی')
              : tx('Custom Study', 'مطالعه سفارشی')}
          </span>
          {metadata.pageCount ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{tx(`${metadata.pageCount} pp. PDF`, `${metadata.pageCount} صفحه PDF`)}</span>
            </>
          ) : null}
          {metadata.ethicsOrGrant ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{metadata.ethicsOrGrant}</span>
            </>
          ) : null}
        </div>

        <h1 className="text-2xl sm:text-[26px] font-semibold tracking-tight text-slate-900 leading-snug max-w-4xl">
          {metadata.title}
        </h1>

        <p className="mt-2 text-sm text-slate-600 max-w-4xl">
          {metadata.authors}
          {metadata.affiliation ? <span className="text-slate-400"> — {metadata.affiliation}</span> : null}
        </p>

        {/* Quiet inline summary metrics strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-slate-200 pt-4">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              {tx('Loaded Data', 'داده‌های بارگذاری‌شده')}
            </div>
            <div className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">
              {tx(
                `${study.tables.length} ${study.tables.length === 1 ? 'table' : 'tables'}`,
                `${study.tables.length} جدول`
              )}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {tx(`${totalRows.toLocaleString()} total rows`, `${totalRows.toLocaleString()} ردیف کل`)}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              {tx('Audit Findings', 'یافته‌های ممیزی')}
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
              {critCount > 0 ? (
                <span className="text-red-700">{tx(`${critCount} critical`, `${critCount} بحرانی`)}</span>
              ) : (
                <span className="text-emerald-700">{tx('0 critical', '۰ بحرانی')}</span>
              )}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {tx(
                `${majorCount} major · ${study.discrepancies.length} logged`,
                `${majorCount} عمده · ${study.discrepancies.length} ثبت‌شده`
              )}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              {tx('Missing Raw Data', 'داده‌های خام مفقود')}
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
              {tx(
                `${openSlots.length} ${openSlots.length === 1 ? 'slot' : 'slots'}`,
                `${openSlots.length} مورد`
              )}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {tx(
                `${study.missingSlots.length - openSlots.length} fulfilled`,
                `${study.missingSlots.length - openSlots.length} تکمیل‌شده`
              )}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              {tx('Equations / Methods', 'معادلات و روش‌ها')}
            </div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
              {tx(`${metadata.equations.length} eqs`, `${metadata.equations.length} معادله`)}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              {tx(
                `${metadata.statisticalMethods.length} methods indexed`,
                `${metadata.statisticalMethods.length} روش نمایه‌شده`
              )}
            </div>
          </div>
        </div>

        {/* Action row */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('figures')}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium px-3.5 py-2 rounded-md transition-colors whitespace-nowrap"
          >
            {tx('Explore Figures & Editor', 'مشاهده نمودارها و ویرایشگر')}
            <ArrowRight className="w-4 h-4 rtl:rotate-180" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('data')}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium px-3.5 py-2 rounded-md transition-colors whitespace-nowrap"
          >
            {tx('Inspect Data & Audit', 'بررسی داده و ممیزی')}
          </button>
          {metadata.pdfUrl && (
            <button
              type="button"
              onClick={handleRunLocalPdfParse}
              disabled={parsingPdf}
              className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium px-3.5 py-2 rounded-md transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {parsingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4 text-slate-500" />}
              {parsedResult
                ? tx('Re-parse PDF Locally', 'پردازش مجدد PDF')
                : tx('Parse Attached PDF Locally', 'پردازش محلی PDF پیوست')}
            </button>
          )}
        </div>
        {pdfError && (
          <p className="mt-2 text-xs text-red-700" role="alert">
            {pdfError}
          </p>
        )}
      </header>

      {/* Priority Discrepancy Highlights */}
      {study.discrepancies.length > 0 && (
        <section aria-labelledby="audit-highlights-heading">
          <div className="flex items-baseline justify-between mb-3">
            <h2 id="audit-highlights-heading" className="text-sm font-semibold uppercase tracking-wider text-slate-900">
              Key Numerical &amp; Integrity Findings
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('statistics')}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
            >
              Full discrepancy matrix →
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3 w-24">Severity</th>
                    <th className="py-2.5 px-3 w-44">Location</th>
                    <th className="py-2.5 px-3">Finding</th>
                    <th className="py-2.5 px-3 w-40">Delta</th>
                    <th className="py-2.5 px-3 w-28">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {study.discrepancies.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className={`py-2.5 px-3 font-mono uppercase text-[11px] ${severityTone(d.severity)}`}>
                        {d.severity}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 font-mono text-[11px]">{d.location}</td>
                      <td className="py-2.5 px-3 text-slate-800">
                        <div className="font-medium">{d.item}</div>
                        <div className="text-slate-500 mt-0.5 leading-relaxed">{d.recalculated}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 tabular-nums">{d.delta}</td>
                      <td className={`py-2.5 px-3 font-mono text-[10px] uppercase ${provenanceTone(d.provenance)}`}>
                        {d.provenance}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Abstract & Experimental Context (2-col clean grid) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-500">
            <BookOpen className="w-3.5 h-3.5" />
            Abstract &amp; Study Design
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">{metadata.abstract}</p>

          <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Design: </span>
            {metadata.studyDesign}
          </div>

          {metadata.objectives.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                Research Objectives
              </div>
              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-700 leading-relaxed">
                {metadata.objectives.map((obj, idx) => (
                  <li key={idx}>{obj}</li>
                ))}
              </ol>
            </div>
          )}

          {metadata.keywords.length > 0 && (
            <div className="pt-2 border-t border-slate-100 text-xs text-slate-600">
              <span className="font-mono uppercase text-[10px] tracking-wider text-slate-500 mr-2">Keywords: </span>
              {metadata.keywords.join(' · ')}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-slate-500">
            Variables, Groups &amp; Apparatus
          </div>
          <dl className="space-y-3 text-xs">
            {metadata.independentVars.length > 0 && (
              <div>
                <dt className="font-semibold text-slate-800">Independent Variables</dt>
                <dd className="text-slate-600 mt-0.5 leading-relaxed">{metadata.independentVars.join(' · ')}</dd>
              </div>
            )}
            {metadata.dependentVars.length > 0 && (
              <div>
                <dt className="font-semibold text-slate-800">Dependent Variables</dt>
                <dd className="text-slate-600 mt-0.5 leading-relaxed">{metadata.dependentVars.join(' · ')}</dd>
              </div>
            )}
            {metadata.controlledVars.length > 0 && (
              <div>
                <dt className="font-semibold text-slate-800">Controlled / Covariates</dt>
                <dd className="text-slate-600 mt-0.5 leading-relaxed">{metadata.controlledVars.join(' · ')}</dd>
              </div>
            )}
            {metadata.groups.length > 0 && (
              <div>
                <dt className="font-semibold text-slate-800">Experimental Groups</dt>
                <dd className="text-slate-600 mt-0.5 leading-relaxed">{metadata.groups.join(' · ')}</dd>
              </div>
            )}
            {metadata.instruments.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <dt className="font-semibold text-slate-800">Analytical Instruments</dt>
                <dd className="text-slate-600 mt-1 space-y-1">
                  {metadata.instruments.map((ins, i) => (
                    <div key={i}>{ins}</div>
                  ))}
                </dd>
              </div>
            )}
            {metadata.statisticalMethods.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <dt className="font-semibold text-slate-800">Statistical Methods Reported</dt>
                <dd className="text-slate-600 mt-0.5 leading-relaxed">
                  {metadata.statisticalMethods.join(' · ')}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </section>

      {/* Equations & Draft Placeholders */}
      {(metadata.equations.length > 0 || metadata.placeholdersFound.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {metadata.equations.length > 0 && (
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-5">
              <h2 className="text-xs font-mono uppercase tracking-wider text-slate-500 mb-3">
                Extracted Mathematical Equations &amp; Audit Identities
              </h2>
              <div className="divide-y divide-slate-100">
                {metadata.equations.map((eq) => (
                  <div key={eq.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-800">{eq.label}</span>
                      {eq.reportedValue && (
                        <span className="text-[11px] font-mono text-slate-600 tabular-nums">{eq.reportedValue}</span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 overflow-x-auto">
                      {eq.formula}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">{eq.variables}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {metadata.placeholdersFound.length > 0 && (
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-5">
              <div className="flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-amber-700 mb-3">
                <AlertTriangle className="w-3.5 h-3.5" />
                Unfilled Draft Placeholders ({metadata.placeholdersFound.length})
              </div>
              <ul className="space-y-2 text-xs text-slate-700 divide-y divide-slate-100">
                {metadata.placeholdersFound.map((ph, i) => (
                  <li key={i} className="pt-2 first:pt-0 font-mono text-[11px] leading-relaxed">
                    {ph}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-slate-500">
                VeriStat Lab never fabricates or estimates missing [●] entries. Upload the corresponding experimental sheet below to populate linked tables and figures automatically.
              </p>
            </div>
          )}
        </section>
      )}

      {/* Missing Data Slots Registry */}
      {study.missingSlots.length > 0 && (
        <section aria-labelledby="missing-slots-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h2 id="missing-slots-heading" className="text-sm font-semibold uppercase tracking-wider text-slate-900">
              Missing Raw Data &amp; Deferred Upload Registry
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {openSlots.length} awaiting upload · {study.missingSlots.length - openSlots.length} fulfilled
            </span>
          </div>
          <div className="bg-white border border-slate-200 rounded-md divide-y divide-slate-200">
            {study.missingSlots.map((slot) => {
              const fulfilled = Boolean(slot.fulfilledByTableId);
              return (
                <div
                  key={slot.id}
                  className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span
                        className={`font-mono uppercase text-[10px] font-semibold ${
                          fulfilled ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {fulfilled ? 'FULFILLED' : 'AWAITING DATA'}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-slate-500">{slot.targetRefs.join(', ')}</span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      {fulfilled && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />}
                      {slot.title}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{slot.reason}</p>
                    <div className="text-[11px] font-mono text-slate-500">
                      Expected columns: {slot.expectedColumns.join(', ')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenImportForSlot(slot.id)}
                      className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {fulfilled ? 'Replace Sheet' : 'Upload CSV / Excel'}
                    </button>
                    {slot.digitisedFallbackImage && (
                      <button
                        type="button"
                        onClick={() => onOpenDigitiserWithImage(slot.digitisedFallbackImage!, slot.title)}
                        className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-md transition-colors whitespace-nowrap"
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        Digitise Figure
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Local PDF Extracted Text & Captions Inspector */}
      {(parsedResult || metadata.rawExtractedText) && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <button
            type="button"
            onClick={() => setShowExtractedText((v) => !v)}
            aria-expanded={showExtractedText}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left bg-slate-50 hover:bg-slate-100/80 transition-colors border-b border-slate-200"
          >
            <div>
              <div className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
                Local PDF Text &amp; Caption Extraction (pdfjs-dist)
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {parsedResult
                  ? `${parsedResult.pageCount} pages · ${parsedResult.detectedTables.length} table captions · ${parsedResult.detectedFigures.length} figure captions · ${parsedResult.metadata.statisticalMethods.length} methods matched`
                  : `${metadata.pageCount ?? '?'} pages extracted`}
              </div>
            </div>
            {showExtractedText ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
          </button>

          {showExtractedText && (
            <div className="p-5 space-y-5">
              {parsedResult && (parsedResult.detectedTables.length > 0 || parsedResult.detectedFigures.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                      Detected Table Captions ({parsedResult.detectedTables.length})
                    </div>
                    <ul className="space-y-1.5 text-slate-700 max-h-40 overflow-y-auto pr-1">
                      {parsedResult.detectedTables.map((c, i) => (
                        <li key={i} className="leading-snug border-b border-slate-100 pb-1 last:border-0">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                      Detected Figure Captions ({parsedResult.detectedFigures.length})
                    </div>
                    <ul className="space-y-1.5 text-slate-700 max-h-40 overflow-y-auto pr-1">
                      {parsedResult.detectedFigures.map((c, i) => (
                        <li key={i} className="leading-snug border-b border-slate-100 pb-1 last:border-0">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                    Raw Page Text Preview
                  </span>
                  {parsedResult && parsedResult.pages.length > 1 && (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                      <span>Page</span>
                      <select
                        value={pageFilter}
                        onChange={(e) => setPageFilter(Number(e.target.value))}
                        className="border border-slate-300 rounded px-2 py-0.5 text-xs font-mono bg-white tabular-nums"
                      >
                        {parsedResult.pages.map((pg) => (
                          <option key={pg.pageNumber} value={pg.pageNumber}>
                            {pg.pageNumber} / {parsedResult.pageCount}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <pre className="text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded p-3 max-h-64 overflow-auto whitespace-pre-wrap leading-relaxed">
                  {parsedResult
                    ? parsedResult.pages[pageFilter - 1]?.text ?? ''
                    : (metadata.rawExtractedText ?? '').slice(0, 6000)}
                </pre>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
