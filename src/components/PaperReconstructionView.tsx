import React, { useRef, useState } from 'react';
import {
  FileText,
  Sparkles,
  Upload,
  Plus,
  Trash2,
  Table2,
  AlertTriangle,
  Loader2,
  Crosshair,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
} from 'lucide-react';
import type {
  ActiveNavSection,
  CellProvenance,
  DataTableAsset,
  PaperReconstructionResult,
  ReconstructedTableAsset,
  StudyProject,
} from '../core/types';
import { parseScientificPdf, type ParsedPdfResult } from '../core/ingest/pdfParser';
import {
  parsePastedScientificTable,
  reconstructedTableToWorksheet,
} from '../core/chem/analyticalChem';
import { useI18n } from '../core/i18n/I18nContext';

interface PaperReconstructionViewProps {
  study: StudyProject;
  onUpdatePdfExtraction: (studyId: string, parsed: ParsedPdfResult) => void;
  onSaveReconstruction: (studyId: string, result: PaperReconstructionResult) => void;
  onUpdateReconstructedTables: (studyId: string, tables: ReconstructedTableAsset[]) => void;
  onAddWorksheet: (table: DataTableAsset) => void;
  onOpenDigitiser: () => void;
  onNavigate: (sec: ActiveNavSection) => void;
  onNotify: (msg: string) => void;
}

const PROV_OPTIONS: { id: CellProvenance; label: string; tone: string }[] = [
  { id: 'extracted', label: 'EXTRACTED', tone: 'text-blue-700' },
  { id: 'recalculated', label: 'RECALCULATED', tone: 'text-emerald-700' },
  { id: 'digitised', label: 'DIGITISED', tone: 'text-amber-700' },
  { id: 'estimated', label: 'ESTIMATED', tone: 'text-violet-700' },
  { id: 'missing', label: 'MISSING', tone: 'text-slate-500' },
];

export const PaperReconstructionView: React.FC<PaperReconstructionViewProps> = ({
  study,
  onUpdatePdfExtraction,
  onSaveReconstruction,
  onUpdateReconstructedTables,
  onAddWorksheet,
  onOpenDigitiser,
  onNavigate,
  onNotify,
}) => {
  const { locale, tx } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [paperText, setPaperText] = useState(study.metadata.rawExtractedText ?? '');
  const [sourceLabel, setSourceLabel] = useState(study.shortTitle || 'Uploaded Article');
  const [pdfParsing, setPdfParsing] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Local direct pasted table parser
  const [pasteText, setPasteText] = useState('');
  const [pasteTitle, setPasteTitle] = useState('Table 1. Published Experimental Results');
  const [pasteProv, setPasteProv] = useState<CellProvenance>('extracted');

  const tables = study.reconstructedTables ?? [];
  const recon = study.reconstructedPaper;

  const handlePdfUpload = async (file: File) => {
    setPdfParsing(true);
    setErrorMsg(null);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseScientificPdf(buf, file.name);
      onUpdatePdfExtraction(study.id, parsed);
      setPaperText(parsed.fullText);
      setSourceLabel(file.name);
      onNotify(`Extracted ${parsed.pageCount} page(s) from "${file.name}" (${parsed.fullText.length.toLocaleString()} chars).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to parse PDF file.');
    } finally {
      setPdfParsing(false);
    }
  };

  const handleAiReconstruct = async () => {
    const clean = paperText.trim();
    if (clean.length < 40) {
      setErrorMsg('Upload a PDF or paste at least 40 characters of published text/tables first.');
      return;
    }
    setAiLoading(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/reconstruct-paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: study.metadata.title || study.shortTitle,
          sourceLabel,
          paperText: clean,
          language: locale,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        reconstruction?: PaperReconstructionResult;
        error?: string;
      };
      if (!resp.ok || !json.reconstruction) {
        setErrorMsg(json.error || `Reconstruction failed (HTTP ${resp.status}).`);
        return;
      }
      onSaveReconstruction(study.id, json.reconstruction);
      onNotify(
        `Reconstructed ${json.reconstruction.tables.length} editable table(s) and ${json.reconstruction.statisticalClaims.length} quantitative claim(s) from published text.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error calling reconstruction API.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleParsePastedTable = () => {
    const parsed = parsePastedScientificTable(pasteText, {
      title: pasteTitle.trim() || 'Reconstructed Table',
      refLabel: `Table ${tables.length + 1}`,
      provenance: pasteProv,
      section: 'Results',
    });
    if (!parsed) {
      setErrorMsg('Could not parse pasted table — include a header row and at least one data row separated by tabs, commas, pipes (|), or multiple spaces.');
      return;
    }
    setErrorMsg(null);
    onUpdateReconstructedTables(study.id, [parsed, ...tables]);
    setPasteText('');
    onNotify(`Parsed "${parsed.title}" (${parsed.rows.length} rows × ${parsed.headers.length} columns).`);
  };

  const updateTable = (tableId: string, updater: (t: ReconstructedTableAsset) => ReconstructedTableAsset) => {
    onUpdateReconstructedTables(
      study.id,
      tables.map((t) => (t.id === tableId ? updater(t) : t))
    );
  };

  const handleConvertToWorksheet = (t: ReconstructedTableAsset) => {
    const ws = reconstructedTableToWorksheet(t);
    onAddWorksheet(ws);
    updateTable(t.id, (prev) => ({ ...prev, linkedWorksheetId: ws.id }));
    onNotify(`Added "${ws.name}" as a live project worksheet (${ws.rows.length}×${ws.columns.length}). Mean ± SD columns split cleanly without inventing replicates.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-slate-200 pb-4 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx('Published Article Reconstruction · Zero Fabrication', 'بازسازی مقاله منتشرشده · بدون جعل داده')}
          </div>
          <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
            {tx('Import Scientific Paper & Reconstruct Tables / Figures', 'ورود مقاله علمی و بازسازی جدول‌ها و نمودارها')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Extract verbatim published tables, ANOVA outputs, regression equations, and numerical claims from PDF or pasted text. Missing replicates/SD/p-values are flagged — never inferred from means alone.',
              'جدول‌های منتشرشده، خروجی‌های ANOVA، معادلات رگرسیون و ادعاهای عددی را عیناً از PDF یا متن جای‌گذاری‌شده استخراج کنید. تکرارها، انحراف معیار و مقادیر p مفقود علامت‌گذاری شده و هرگز از میانگین تخمین زده نمی‌شوند.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenDigitiser}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5" />
            {tx('Open Figure Digitiser', 'دیجیتایزر نمودار')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ai_analysis')}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
          >
            {tx('Full-Section AI Analysis', 'تحلیل هوشمند بخش‌به‌بخش')}
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-md px-4 py-3 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Two Input Modes: PDF/AI Reconstruction + Direct Offline Pasted Table Parser */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-700" />
              {tx(
                '1. PDF / Article Text Extraction (AI-Assisted Table Reconstruction)',
                '۱. استخراج متن PDF / مقاله (بازسازی هوشمند جدول‌ها)'
              )}
            </h2>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePdfUpload(f);
                }}
              />
              <button
                type="button"
                disabled={pdfParsing}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-medium px-2.5 py-1 rounded whitespace-nowrap"
              >
                {pdfParsing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                {tx('Upload PDF', 'بارگذاری PDF')}
              </button>
            </div>
          </div>

          <textarea
            rows={7}
            value={paperText}
            onChange={(e) => setPaperText(e.target.value)}
            placeholder={tx(
              'Upload a scientific PDF above, or paste published Results prose, ANOVA tables, calibration parameters, regression equations, and captions here...',
              'فایل PDF مقاله را بارگذاری کنید یا متن بخش نتایج، جدول‌های ANOVA، پارامترهای کالیبراسیون، معادلات رگرسیون و زیرنویس‌ها را اینجا جای‌گذاری نمایید...'
            )}
            className="w-full border border-slate-300 rounded-md p-2.5 text-xs font-mono leading-relaxed focus:outline-none focus:border-blue-600"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {tx(
                `${paperText.trim().length.toLocaleString()} chars loaded`,
                `${paperText.trim().length.toLocaleString()} نویسه بارگذاری شده`
              )}
              {study.metadata.pageCount
                ? tx(` · ${study.metadata.pageCount} PDF pages`, ` · ${study.metadata.pageCount} صفحه PDF`)
                : ''}
            </span>
            <button
              type="button"
              disabled={aiLoading || paperText.trim().length < 40}
              onClick={handleAiReconstruct}
              className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium px-3.5 py-1.5 rounded-md whitespace-nowrap"
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {aiLoading
                ? tx('Reconstructing Published Tables...', 'در حال بازسازی جدول‌ها...')
                : tx('Reconstruct Tables & Equations', 'بازسازی جدول‌ها و معادلات')}
            </button>
          </div>
        </section>

        {/* Local Deterministic Pasted Table Parser (works 100% offline) */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-3">
          <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <ClipboardPaste className="w-3.5 h-3.5 text-slate-700" />
            2. Direct Pasted Table Parser (Instant / Offline)
          </h2>
          <div className="grid grid-cols-12 gap-2 text-xs">
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="Table title"
              className="col-span-8 border border-slate-300 rounded px-2 py-1 text-xs"
            />
            <select
              value={pasteProv}
              onChange={(e) => setPasteProv(e.target.value as CellProvenance)}
              className="col-span-4 border border-slate-300 rounded px-1.5 py-1 text-[11px] font-mono bg-white"
            >
              {PROV_OPTIONS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          <textarea
            rows={5}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={`Paste tab, CSV, or Markdown table rows, e.g.:\nVoltage_V\tRecovery_pct\tEF\n20\t48.2 ± 2.1\t9.6\n40\t88.4 ± 1.8\t17.7\n60\t81.0 ± 2.9\t16.2`}
            className="w-full border border-slate-300 rounded-md p-2 text-[11px] font-mono leading-relaxed focus:outline-none focus:border-blue-600"
          />
          <button
            type="button"
            disabled={!pasteText.trim()}
            onClick={handleParsePastedTable}
            className="w-full inline-flex items-center justify-center gap-1.5 border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-slate-900 text-xs font-medium px-3 py-1.5 rounded-md"
          >
            <Table2 className="w-3.5 h-3.5" />
            Parse Into Editable Table
          </button>
        </section>
      </div>

      {/* Extracted Metadata Summary (Equations + Missing Info + Claims) */}
      {recon && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Reported Equations ({recon.reportedEquations.length})
            </div>
            {recon.reportedEquations.length === 0 ? (
              <p className="text-xs text-slate-500">No explicit regression or mathematical equations found.</p>
            ) : (
              <div className="space-y-2">
                {recon.reportedEquations.map((eq, i) => (
                  <div key={i} className="border-t border-slate-100 pt-1.5 first:border-0 first:pt-0 text-xs">
                    <div className="font-medium text-slate-800">{eq.label} <span className="font-mono text-[10px] text-slate-400">({eq.basis})</span></div>
                    <div className="font-mono text-[11px] text-slate-900 break-words mt-0.5">{eq.equation}</div>
                    {eq.r2 && <div className="font-mono text-[10.5px] text-slate-500">{eq.r2}</div>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Detected Factors ({recon.detectedFactors.length}) &amp; Responses ({recon.detectedResponses.length})
            </div>
            <div className="text-xs space-y-1 max-h-40 overflow-y-auto">
              {recon.detectedFactors.map((f, i) => (
                <div key={`f${i}`} className="text-slate-700">
                  <span className="font-mono text-[10px] text-blue-700 mr-1">FACTOR</span>
                  <strong>{f.name}</strong> {f.unit ? `(${f.unit})` : ''} — {f.levelsOrRange}
                </div>
              ))}
              {recon.detectedResponses.map((r, i) => (
                <div key={`r${i}`} className="text-slate-700">
                  <span className="font-mono text-[10px] text-emerald-700 mr-1">RESP</span>
                  <strong>{r.name}</strong> {r.unit ? `(${r.unit})` : ''}{r.reportedOptimum ? ` · opt: ${r.reportedOptimum}` : ''}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2">
            <div className="font-mono text-[10px] uppercase tracking-wider text-amber-700">
              Missing Information Flagged ({recon.missingInformation.length})
            </div>
            {recon.missingInformation.length === 0 ? (
              <p className="text-xs text-slate-500">No missing items noted.</p>
            ) : (
              <div className="space-y-1.5 text-xs max-h-40 overflow-y-auto">
                {recon.missingInformation.map((m, i) => (
                  <div key={i} className="text-slate-700 border-t border-slate-100 pt-1 first:border-0 first:pt-0">
                    <span className="font-mono text-[10px] uppercase text-amber-700 mr-1">[{m.severity}]</span>
                    <strong>{m.item}</strong> ({m.affectedTarget}) — {m.reason}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Editable Reconstructed Tables */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Editable Reconstructed Tables ({tables.length})
          </h2>
          {tables.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('figures')}
              className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1"
            >
              Generate Figures from Converted Worksheets <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {tables.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-md p-8 text-center text-xs text-slate-500">
            No reconstructed tables yet. Upload a PDF article and click <strong>Reconstruct Tables &amp; Equations</strong>, or paste any table into the offline parser above.
          </div>
        ) : (
          tables.map((t) => (
            <section key={t.id} className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-900">
                    {t.refLabel}: {t.title}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 flex flex-wrap items-center gap-2">
                    <span className={PROV_OPTIONS.find((p) => p.id === t.provenance)?.tone ?? 'text-slate-600'}>
                      {t.provenance.toUpperCase()}
                    </span>
                    <span>· {t.tableKind} · {t.section}</span>
                    {t.unitsNote && <span>· Units: {t.unitsNote}</span>}
                    {t.sampleSizeNote && <span>· n: {t.sampleSizeNote}</span>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={t.provenance}
                    onChange={(e) =>
                      updateTable(t.id, (prev) => ({
                        ...prev,
                        provenance: e.target.value as CellProvenance,
                      }))
                    }
                    className="border border-slate-300 rounded px-2 py-1 text-[11px] font-mono bg-white"
                  >
                    {PROV_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      updateTable(t.id, (prev) => ({
                        ...prev,
                        rows: [...prev.rows, prev.headers.map(() => '—')],
                        rowProvenance: [...prev.rowProvenance, prev.provenance],
                      }))
                    }
                    className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded text-[11px]"
                  >
                    <Plus className="w-3 h-3" /> Row
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConvertToWorksheet(t)}
                    className="inline-flex items-center gap-1 bg-blue-700 hover:bg-blue-800 text-white px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap"
                  >
                    {t.linkedWorksheetId ? <CheckCircle2 className="w-3 h-3" /> : <Table2 className="w-3 h-3" />}
                    {t.linkedWorksheetId ? 'Re-Sync Worksheet' : 'Add as Worksheet'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateReconstructedTables(study.id, tables.filter((x) => x.id !== t.id))}
                    aria-label="Delete reconstructed table"
                    className="p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="border-b border-slate-200 bg-white font-mono text-[10.5px] text-slate-600">
                    <tr>
                      <th className="px-2 py-1.5 text-left w-28">Row Status</th>
                      {t.headers.map((h, hi) => (
                        <th key={hi} className="px-2 py-1.5 text-left">
                          <input
                            value={h}
                            onChange={(e) =>
                              updateTable(t.id, (prev) => {
                                const nextH = [...prev.headers];
                                nextH[hi] = e.target.value;
                                return { ...prev, headers: nextH };
                              })
                            }
                            className="w-full font-semibold bg-transparent border border-transparent hover:border-slate-200 focus:border-blue-600 rounded px-1 py-0.5 focus:outline-none"
                          />
                        </th>
                      ))}
                      <th className="w-7"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px] tabular-nums">
                    {t.rows.map((row, ri) => (
                      <tr key={ri}>
                        <td className="px-2 py-1">
                          <select
                            value={t.rowProvenance[ri] ?? t.provenance}
                            onChange={(e) =>
                              updateTable(t.id, (prev) => {
                                const rp = [...prev.rowProvenance];
                                rp[ri] = e.target.value as CellProvenance;
                                return { ...prev, rowProvenance: rp };
                              })
                            }
                            className="text-[10px] border border-slate-200 rounded px-1 py-0.5 bg-slate-50"
                          >
                            {PROV_OPTIONS.map((p) => (
                              <option key={p.id} value={p.id}>{p.label}</option>
                            ))}
                          </select>
                        </td>
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-1.5 py-1">
                            <input
                              value={cell}
                              onChange={(e) =>
                                updateTable(t.id, (prev) => {
                                  const nextRows = prev.rows.map((r, idx) =>
                                    idx === ri ? r.map((v, cIdx) => (cIdx === ci ? e.target.value : v)) : r
                                  );
                                  return { ...prev, rows: nextRows };
                                })
                              }
                              className="w-full min-w-[72px] px-1.5 py-0.5 border border-transparent hover:border-slate-300 focus:border-blue-600 rounded bg-transparent focus:bg-white focus:outline-none"
                            />
                          </td>
                        ))}
                        <td className="px-1 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              updateTable(t.id, (prev) => ({
                                ...prev,
                                rows: prev.rows.filter((_, idx) => idx !== ri),
                                rowProvenance: prev.rowProvenance.filter((_, idx) => idx !== ri),
                              }))
                            }
                            aria-label="Delete row"
                            className="p-0.5 text-slate-300 hover:text-red-600"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {t.footnote && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500">
                  {t.footnote}
                </div>
              )}
            </section>
          ))
        )}
      </div>
    </div>
  );
};
