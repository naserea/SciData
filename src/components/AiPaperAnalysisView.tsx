import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  Loader2,
  AlertCircle,
  ArrowUpRight,
  Upload,
  ShieldCheck,
  FileText,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Square,
  GitBranch,
  Layers,
} from 'lucide-react';
import type {
  AiPaperAnalysisResult,
  PaperSectionName,
  StudyProject,
} from '../core/types';
import {
  ALL_PAPER_SECTIONS,
  buildPrivacySafeTableSchemas,
  validateAiAnalysisAgainstTables,
} from '../core/ai/analysisSchema';
import {
  assembleSelectedSectionsText,
  segmentPaperSections,
} from '../core/ingest/sectionSegmenter';
import { parseScientificPdf, type ParsedPdfResult } from '../core/ingest/pdfParser';
import { detectDatasetSignals } from '../core/stats/advanced';
import { recommendChartsForStudy } from '../core/viz/recommender';
import { provenanceLabel, provenanceTone } from './OverviewView';
import { useI18n } from '../core/i18n/I18nContext';

interface AiPaperAnalysisViewProps {
  study: StudyProject;
  onSaveAiAnalysis: (studyId: string, analysis: AiPaperAnalysisResult) => void;
  onUpdatePdfExtraction: (studyId: string, parsed: ParsedPdfResult) => void;
  onJumpToFigure: (specId: string) => void;
  onOpenImport: (slotId?: string | null) => void;
  onNotify: (msg: string) => void;
}

const STRUCTURE_LABELS: Record<string, string> = {
  laboratory_experimental: 'Laboratory experimental',
  clinical_patient: 'Clinical / patient cohort',
  engineering_performance: 'Engineering performance',
  time_series: 'Time-series',
  survey_questionnaire: 'Survey / questionnaire',
  simulation_computational: 'Simulation / computational',
  multi_group_experimental: 'Multi-group experimental',
  longitudinal_repeated: 'Longitudinal / repeated measures',
  multivariable: 'Multivariable',
  spectral_chromatographic: 'Spectral / chromatographic',
  survival_time_to_event: 'Survival / time-to-event',
  summary_preaggregated: 'Pre-aggregated summary',
};

export const AiPaperAnalysisView: React.FC<AiPaperAnalysisViewProps> = ({
  study,
  onSaveAiAnalysis,
  onUpdatePdfExtraction,
  onJumpToFigure,
  onOpenImport,
  onNotify,
}) => {
  const { locale, tx, sectionLabel } = useI18n();
  const [scopeMode, setScopeMode] = useState<'complete' | 'individual'>('complete');
  const [selectedSections, setSelectedSections] = useState<PaperSectionName[]>([...ALL_PAPER_SECTIONS]);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [addSectionFilter, setAddSectionFilter] = useState<'all' | PaperSectionName>('all');
  const [running, setRunning] = useState(false);
  const [statusStep, setStatusStep] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveText = pastedText.trim() || study.metadata.rawExtractedText || '';

  const localSegments = useMemo(() => {
    if (pastedText.trim()) return segmentPaperSections(pastedText);
    if (study.metadata.sections && study.metadata.sections.length > 0) return study.metadata.sections;
    if (study.metadata.rawExtractedText) return segmentPaperSections(study.metadata.rawExtractedText);
    return [];
  }, [pastedText, study.metadata.sections, study.metadata.rawExtractedText]);

  const privacyAudit = useMemo(() => {
    const perTable = study.tables.map((t) => {
      const sig = detectDatasetSignals(t);
      const totalCells = t.rows.length * Math.max(1, t.columns.length);
      const missCells = t.profiles.reduce((a, p) => a + p.missing, 0);
      return {
        table: t,
        structures: sig.structures,
        piiCols: sig.potentialPiiColumns,
        missingPct: totalCells > 0 ? (missCells / totalCells) * 100 : 0,
      };
    });
    const allPii = perTable.flatMap((p) => p.piiCols);
    const allStructures = Array.from(new Set(perTable.flatMap((p) => p.structures)));
    return { perTable, allPii, allStructures };
  }, [study.tables]);

  const liveSpecs = useMemo(() => recommendChartsForStudy(study), [study]);
  const ai = study.aiAnalysis;

  const toggleSection = (sec: PaperSectionName) => {
    setSelectedSections((prev) =>
      prev.includes(sec) ? prev.filter((s) => s !== sec) : [...prev, sec]
    );
  };

  const handleRunAnalysis = async () => {
    setErrorMsg(null);
    const sectionsToAnalyze = scopeMode === 'complete' ? [...ALL_PAPER_SECTIONS] : selectedSections;
    if (sectionsToAnalyze.length === 0) {
      setErrorMsg(
        tx(
          'Select at least one paper section to analyse, or switch to Complete Paper.',
          'حداقل یک بخش از مقاله را برای تحلیل انتخاب کنید یا گزینه «مقاله کامل» را برگزینید.'
        )
      );
      return;
    }

    setRunning(true);
    try {
      let fullText = pastedText.trim() || study.metadata.rawExtractedText || '';
      let segments = localSegments;
      let tblCaps = study.metadata.detectedTableCaptions ?? [];
      let figCaps = study.metadata.detectedFigureCaptions ?? [];

      // Automatically parse attached PDF client-side via pdfjs-dist if not yet extracted
      if (!fullText && study.metadata.pdfUrl) {
        setStatusStep(
          tx(
            'Extracting text & sections from PDF locally via pdfjs-dist…',
            'در حال استخراج محلی متن و بخش‌های PDF…'
          )
        );
        const parsed = await parseScientificPdf(study.metadata.pdfUrl, study.metadata.title);
        onUpdatePdfExtraction(study.id, parsed);
        fullText = parsed.fullText;
        segments = parsed.sections;
        tblCaps = parsed.detectedTables;
        figCaps = parsed.detectedFigures;
      }

      setStatusStep(
        tx(
          'Building privacy-safe aggregate schemas (raw rows omitted)…',
          'در حال ساخت طرحواره تجمیعی امن (ردیف‌های خام حذف می‌شوند)…'
        )
      );
      const tableSchemas = buildPrivacySafeTableSchemas(study.tables);
      const sectionedText = fullText
        ? assembleSelectedSectionsText(fullText, segments, sectionsToAnalyze, 68000)
        : '';

      setStatusStep(
        scopeMode === 'complete'
          ? tx('Analysing complete paper with AI…', 'در حال تحلیل مقاله کامل با هوش مصنوعی…')
          : tx(
              `Analysing ${sectionsToAnalyze.length} selected section(s) with AI…`,
              `در حال تحلیل ${sectionsToAnalyze.length} بخش انتخاب‌شده با هوش مصنوعی…`
            )
      );

      const res = await fetch('/api/analyze-paper', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: study.metadata.title,
          abstract: study.metadata.abstract,
          paperText: sectionedText,
          tableCaptions: tblCaps,
          figureCaptions: figCaps,
          selectedSections: sectionsToAnalyze,
          tableSchemas,
          language: locale,
        }),
      });

      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === 'string'
            ? payload.error
            : tx(
                `Server returned HTTP ${res.status} while running AI paper analysis.`,
                `سرور هنگام اجرای تحلیل هوشمند خطای HTTP ${res.status} برگرداند.`
              )
        );
      }

      if (!payload?.analysis) {
        throw new Error(
          tx(
            'Server returned an empty analysis payload.',
            'سرور پاسخ تحلیل خالی برگرداند.'
          )
        );
      }

      setStatusStep(
        tx(
          'Validating every recommended figure against uploaded dataset columns…',
          'در حال اعتبارسنجی نمودارهای پیشنهادی با ستون‌های داده‌های بارگذاری‌شده…'
        )
      );
      const validated = validateAiAnalysisAgainstTables(
        payload.analysis as AiPaperAnalysisResult,
        study.tables
      );
      onSaveAiAnalysis(study.id, validated);
      onNotify(
        tx(
          `AI analysis complete: ${validated.detectedDiscipline} · ${validated.originalFiguresToReproduce.length} original & ${validated.additionalRecommendedFigures.length} additional figures mapped.`,
          `تحلیل هوشمند تکمیل شد: ${validated.detectedDiscipline} · ${validated.originalFiguresToReproduce.length} نمودار اصلی و ${validated.additionalRecommendedFigures.length} نمودار تکمیلی نگاشت شد.`
        )
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : tx('AI paper analysis failed.', 'تحلیل هوشمند مقاله با خطا مواجه شد.');
      setErrorMsg(msg);
    } finally {
      setRunning(false);
      setStatusStep('');
    }
  };

  const baselineOrigSpecs = useMemo(
    () => liveSpecs.filter((s) => s.isOriginalReproduction),
    [liveSpecs]
  );
  const baselineAddSpecs = useMemo(
    () => liveSpecs.filter((s) => !s.isOriginalReproduction),
    [liveSpecs]
  );

  const filteredAiAddFigs = useMemo(() => {
    if (!ai) return [];
    if (addSectionFilter === 'all') return ai.additionalRecommendedFigures;
    return ai.additionalRecommendedFigures.filter((f) => f.section === addSectionFilter);
  }, [ai, addSectionFilter]);

  const aiAddSectionsPresent = useMemo(() => {
    if (!ai) return [];
    return Array.from(new Set(ai.additionalRecommendedFigures.map((f) => f.section)));
  }, [ai]);

  const findLiveSpecForAi = (aiRecId: string, renderer: string): string | null => {
    if (renderer === 'diagram_workflow') return `sec_wf_${study.id}`;
    if (renderer === 'diagram_exp_design') return `sec_design_${study.id}`;
    if (renderer === 'adv_graphical_summary') return `sec_summary_${study.id}`;
    const direct = liveSpecs.find((s) => s.id === `ai_spec_${aiRecId}`);
    if (direct) return direct.id;
    const byRenderer = liveSpecs.find((s) => s.renderer === renderer);
    return byRenderer?.id ?? null;
  };

  return (
    <div className="space-y-6">
      {/* Header & Execution Controls */}
      <div className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1 max-w-3xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-blue-700 font-semibold">
              {tx(
                'Universal Interdisciplinary Engine · Section-by-Section Grounded Extraction',
                'موتور جامع میان‌رشته‌ای · استخراج مستند بخش‌به‌بخش'
              )}
            </div>
            <h1 className="text-xl font-semibold text-slate-900">
              {tx('AI-Powered Scientific Paper Analysis', 'تحلیل هوشمند مقاله علمی')}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              {tx(
                'Automatically identifies the scientific discipline, inspects every relevant manuscript section, validates statistical choices, separates original figure reproductions (Category A) from new recommended visualisations (Category B), and verifies every recommended variable against your uploaded datasets so missing measurements are never fabricated.',
                'رشته علمی مقاله را به‌صورت خودکار تشخیص می‌دهد، همه بخش‌های مرتبط را بررسی می‌کند، روش‌های آماری را اعتبارسنجی می‌نماید، بازتولید نمودارهای اصلی (دسته A) را از مصورسازی‌های پیشنهادی جدید (دسته B) تفکیک می‌کند و هر متغیر پیشنهادی را با داده‌های بارگذاری‌شده تطبیق می‌دهد تا هیچ اندازه‌گیری مفقودی جعل نشود.'
              )}
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <button
              type="button"
              disabled={running}
              onClick={handleRunAnalysis}
              className="inline-flex items-center gap-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium px-4 py-2.5 rounded-md transition-colors whitespace-nowrap"
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {running
                ? tx('Analysing Paper…', 'در حال تحلیل مقاله…')
                : ai
                ? tx('Re-Run AI Paper Analysis', 'اجرای مجدد تحلیل هوشمند')
                : tx('Run AI Paper Analysis', 'اجرای تحلیل هوشمند مقاله')}
            </button>
            <span className="text-[10.5px] font-mono text-slate-500">
              {ai
                ? tx(
                    `Last run ${new Date(ai.analyzedAt).toLocaleTimeString()} · ${ai.analyzedSections.length} sections`,
                    `آخرین اجرا ${new Date(ai.analyzedAt).toLocaleTimeString('fa-IR')} · ${ai.analyzedSections.length} بخش`
                  )
                : study.metadata.pdfUrl
                ? tx('Attached PDF ready for auto-extraction', 'فایل PDF پیوست آماده استخراج خودکار است')
                : effectiveText
                ? tx(
                    `${effectiveText.split(/\s+/).length.toLocaleString()} words loaded`,
                    `${effectiveText.split(/\s+/).length.toLocaleString()} واژه بارگذاری شده`
                  )
                : tx('Uses abstract + dataset schemas', 'از چکیده و طرحواره داده‌ها استفاده می‌شود')}
            </span>
          </div>
        </div>

        {/* Scope Selector: Complete Paper vs Individual Sections */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-700">
                {tx('Analysis Scope:', 'دامنه تحلیل:')}
              </span>
              <div className="inline-flex items-center gap-1 border border-slate-200 bg-slate-100 p-0.5 rounded-md" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeMode === 'complete'}
                  onClick={() => {
                    setScopeMode('complete');
                    setSelectedSections([...ALL_PAPER_SECTIONS]);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                    scopeMode === 'complete' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tx('Complete Paper (All 10 Sections)', 'مقاله کامل (هر ۱۰ بخش)')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeMode === 'individual'}
                  onClick={() => setScopeMode('individual')}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                    scopeMode === 'individual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tx(
                    `Individual Sections (${selectedSections.length})`,
                    `بخش‌های انتخابی (${selectedSections.length})`
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-3 text-[11px]">
              <button
                type="button"
                onClick={() => setShowPasteBox((v) => !v)}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-blue-700 font-medium"
              >
                <FileText className="w-3.5 h-3.5" />
                {showPasteBox
                  ? tx('Hide Paper Text / Excerpt', 'پنهان‌کردن متن / گزیده مقاله')
                  : tx('Paste Paper Text / Excerpt', 'جای‌گذاری متن / گزیده مقاله')}
                {showPasteBox ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => onOpenImport(null)}
                className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-medium"
              >
                <Upload className="w-3.5 h-3.5" />
                {tx('Upload PDF / Data', 'بارگذاری PDF / داده')}
              </button>
            </div>
          </div>

          {scopeMode === 'individual' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5 pt-1">
              {ALL_PAPER_SECTIONS.map((sec) => {
                const checked = selectedSections.includes(sec);
                const seg = localSegments.find((s) => s.section === sec);
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => toggleSection(sec)}
                    aria-pressed={checked}
                    className={`flex items-start gap-1.5 text-start px-2.5 py-1.5 rounded border text-[11px] transition-colors ${
                      checked
                        ? 'bg-blue-50/70 border-blue-300 text-slate-900 font-medium'
                        : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <span className="min-w-0 leading-tight">
                      <span className="block truncate">{sectionLabel(sec)}</span>
                      {seg && (
                        <span className="text-[9.5px] font-mono text-slate-500 tabular-nums">
                          {tx(
                            `${seg.wordCount}w · ${seg.numericTokenCount} num`,
                            `${seg.wordCount} واژه · ${seg.numericTokenCount} عدد`
                          )}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {showPasteBox && (
            <div className="space-y-1.5 pt-1">
              <label className="block text-[11px] font-medium text-slate-700">
                Optional manuscript text override (paste Abstract, Methods, Results, or full text in any discipline):
              </label>
              <textarea
                rows={5}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste sections of any scientific paper here (e.g., Abstract, 2. Materials and Methods, 3. Results, 4. Discussion, 5. Conclusion)…"
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-xs font-mono leading-relaxed focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          {/* Privacy Safeguard Inline Line */}
          <div className="flex items-start gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-100 leading-relaxed">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
            <span>
              <strong className="font-medium text-slate-700">Privacy &amp; integrity safeguard:</strong> Only aggregate column schemas (mean, SD, min, max, missing %) and paper text are transmitted to the server-side Gemini endpoint; raw individual patient/participant rows are never sent.
              {privacyAudit.allPii.length > 0 && (
                <span className="text-amber-800 font-mono">
                  {' '}· Redacted potential identifier column(s): {privacyAudit.allPii.join(', ')}.
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Running status line */}
        {running && statusStep && (
          <div className="text-xs font-mono text-blue-800 bg-blue-50 border border-blue-200 rounded px-3 py-2 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{statusStep}</span>
          </div>
        )}

        {/* Honest API / Key Error Banner (never masked as fake output) */}
        {errorMsg && (
          <div
            role="alert"
            className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md p-3.5 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
            <div className="space-y-1">
              <div className="font-semibold">AI Analysis Could Not Complete</div>
              <p className="text-red-700 leading-relaxed">{errorMsg}</p>
              <p className="text-[11px] text-slate-600">
                Local deterministic statistics, section segmentation, and dataset-driven figure recommendations remain fully operational below (clearly marked as baseline local extraction, not AI output).
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Local Detected Section Coverage Table (if PDF/text extracted) */}
      {localSegments.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              Detected Paper Sections ({localSegments.length} segmented locally)
            </h2>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {localSegments.reduce((a, s) => a + s.wordCount, 0).toLocaleString()} words ·{' '}
              {localSegments.reduce((a, s) => a + s.numericTokenCount, 0).toLocaleString()} numeric tokens
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[10.5px] font-mono uppercase text-slate-500">
                  <th className="py-2 px-4">Section</th>
                  <th className="py-2 px-3">Matched Heading</th>
                  <th className="py-2 px-3 text-right">Words</th>
                  <th className="py-2 px-3 text-right">Numeric Tokens</th>
                  <th className="py-2 px-3 text-right">p-Values</th>
                  <th className="py-2 px-4">Quantitative Signal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {localSegments.map((seg) => (
                  <tr key={seg.section} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 font-medium text-slate-900">{seg.section}</td>
                    <td className="py-2 px-3 text-slate-600 font-mono text-[11px]">{seg.heading}</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">{seg.wordCount.toLocaleString()}</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">{seg.numericTokenCount}</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">{seg.pValueCount}</td>
                    <td className="py-2 px-4 text-[11px] font-mono">
                      <span className={seg.hasQuantitativeContent ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                        {seg.hasQuantitativeContent ? 'QUANTITATIVE' : 'CONTEXTUAL'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Honest provenance banner when showing local baseline prior to Gemini run */}
      {!ai && (
        <div className="text-xs text-slate-600 bg-slate-100/80 border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-slate-800">Baseline Local Preview:</strong> Click{' '}
            <strong className="text-slate-900">Run AI Paper Analysis</strong> above to extract deep section-by-section intelligence, experimental workflow steps, method critiques, and discipline-specific recommendations via Gemini.
          </span>
          <span className="font-mono text-[10.5px] uppercase text-slate-500">LOCAL METADATA ONLY</span>
        </div>
      )}

      {/* =====================================================================
          10 REQUIRED NUMBERED SUBSECTIONS
         ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Detected Scientific Discipline */}
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
            1. Detected Scientific Discipline
          </div>
          <div className="text-lg font-semibold text-slate-900">
            {ai ? ai.detectedDiscipline : study.metadata.discipline}
          </div>
          <div className="text-[11px] font-mono text-slate-600 flex flex-wrap gap-x-2 gap-y-0.5">
            {ai ? (
              <>
                <span>{ai.subDiscipline}</span>
                <span className="text-slate-300">·</span>
                <span className="text-blue-700 font-semibold uppercase">Confidence: {ai.disciplineConfidence}</span>
                <span className="text-slate-300">·</span>
                <span>Independence: {ai.observationIndependence.replace(/_/g, ' ')}</span>
              </>
            ) : (
              <>
                <span>Auto-detected locally</span>
                <span className="text-slate-300">·</span>
                <span>{study.metadata.studyDesign}</span>
              </>
            )}
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            {ai
              ? ai.disciplineRationale
              : 'Classified via multi-discipline keyword scoring across 13+ quantitative research fields. Run AI Paper Analysis for full contextual rationale.'}
          </p>
          <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600">
            <span className="font-mono text-[10px] uppercase text-slate-400 block mb-0.5">
              Recognised Data Structures
            </span>
            <span className="font-mono text-slate-800">
              {(ai ? ai.detectedDataStructures : privacyAudit.allStructures)
                .map((s) => STRUCTURE_LABELS[s] ?? s.replace(/_/g, ' '))
                .join(' · ') || 'Awaiting dataset upload'}
            </span>
          </div>
          {ai?.privacyNotice && (
            <p className="text-[11px] text-slate-500 pt-1">{ai.privacyNotice}</p>
          )}
        </section>

        {/* 2. Research Objectives */}
        <section className="bg-white border border-slate-200 rounded-md p-4 space-y-2.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
            2. Research Objectives
          </div>
          {(ai ? ai.researchObjectives : study.metadata.objectives).length > 0 ? (
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-700 leading-relaxed">
              {(ai ? ai.researchObjectives : study.metadata.objectives).map((obj, idx) => (
                <li key={idx}>{obj}</li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-slate-500">
              No explicit objectives extracted yet. Run AI Paper Analysis on the Abstract &amp; Introduction to populate formal research objectives.
            </p>
          )}
        </section>
      </div>

      {/* 3. Experimental Methodology (+ Inline Jump to Workflow & Design Diagrams) */}
      <section className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              3. Experimental Methodology
            </div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5">
              {ai ? ai.experimentalMethodology.designType : study.metadata.studyDesign}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onJumpToFigure(`sec_wf_${study.id}`)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded bg-white hover:bg-slate-50 text-slate-800"
            >
              <GitBranch className="w-3.5 h-3.5 text-blue-700" />
              Open Workflow Diagram
            </button>
            <button
              type="button"
              onClick={() => onJumpToFigure(`sec_design_${study.id}`)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded bg-white hover:bg-slate-50 text-slate-800"
            >
              <Layers className="w-3.5 h-3.5 text-blue-700" />
              Open Design Schematic
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-700 leading-relaxed">
          {ai ? ai.experimentalMethodology.summary : study.metadata.abstract}
        </p>

        {ai && ai.experimentalMethodology.workflowSteps.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
            {ai.experimentalMethodology.workflowSteps.map((st, i) => (
              <div key={st.id || i} className="border border-slate-200 rounded bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[10px] font-mono uppercase text-blue-700 font-semibold">{st.stage}</div>
                <div className="text-xs font-semibold text-slate-900">{st.title}</div>
                <div className="text-[11px] text-slate-600 leading-snug">{st.detail}</div>
              </div>
            ))}
          </div>
        )}

        {(ai ? ai.experimentalMethodology.apparatusOrSoftware : study.metadata.instruments).length > 0 && (
          <div className="text-[11px] text-slate-600 pt-1">
            <span className="font-mono text-[10px] uppercase text-slate-400 mr-2">Instruments / Software:</span>
            <span className="font-mono text-slate-800">
              {(ai ? ai.experimentalMethodology.apparatusOrSoftware : study.metadata.instruments).join(' · ')}
            </span>
          </div>
        )}
      </section>

      {/* Section-by-Section Insights (when AI has run) */}
      {ai && ai.sectionAnalyses.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200">
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              Section-by-Section Quantitative Review ({ai.sectionAnalyses.length} sections)
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {ai.sectionAnalyses.map((sa) => (
              <div key={sa.section} className="p-4 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{sa.section}</span>
                  <span className={`font-mono text-[10px] uppercase ${sa.hasQuantitativeContent ? 'text-emerald-700 font-semibold' : 'text-slate-400'}`}>
                    {sa.hasQuantitativeContent ? 'QUANTITATIVE DATA PRESENT' : 'CONCEPTUAL / CONTEXTUAL'}
                  </span>
                </div>
                <p className="text-slate-700 leading-relaxed">{sa.summary}</p>
                {sa.keyQuantitativeClaims.length > 0 && (
                  <p className="text-[11px] text-slate-600">
                    <span className="font-mono text-[10px] uppercase text-slate-400 mr-1.5">Key values:</span>
                    {sa.keyQuantitativeClaims.join(' · ')}
                  </p>
                )}
                {sa.suggestedVisualFocus && (
                  <p className="text-[11px] text-blue-800">
                    <span className="font-mono text-[10px] uppercase text-slate-400 mr-1.5">Visual focus:</span>
                    {sa.suggestedVisualFocus}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 4. Identified Variables & 5. Available Datasets */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            4. Identified Variables
          </div>
          <div className="overflow-x-auto">
            {ai && ai.identifiedVariables.length > 0 ? (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[10.5px] font-mono uppercase text-slate-500">
                    <th className="py-2 px-3">Variable</th>
                    <th className="py-2 px-2">Role</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Unit</th>
                    <th className="py-2 px-3">Matched Column</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ai.identifiedVariables.map((v, i) => (
                    <tr key={`${v.name}_${i}`}>
                      <td className="py-1.5 px-3 font-medium text-slate-900">{v.name}</td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-slate-600">{v.role}</td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-slate-600">{v.dataType}</td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-slate-500">{v.unit || '—'}</td>
                      <td className="py-1.5 px-3 font-mono text-[11px]">
                        {v.matchedColumn ? (
                          <span className="text-emerald-700">{v.matchedColumn}</span>
                        ) : (
                          <span className="text-amber-700">Not in uploaded sheet</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-4 space-y-2 text-xs text-slate-700">
                <div>
                  <span className="font-mono text-[10px] uppercase text-slate-400 block">Independent / Factors</span>
                  <span>{study.metadata.independentVars.join(' · ') || 'Run AI analysis or inspect Data & Audit'}</span>
                </div>
                <div>
                  <span className="font-mono text-[10px] uppercase text-slate-400 block">Dependent / Outcomes</span>
                  <span>{study.metadata.dependentVars.join(' · ') || study.roleConfig.outcomeCols.join(' · ') || '—'}</span>
                </div>
                <div>
                  <span className="font-mono text-[10px] uppercase text-slate-400 block">Controlled / Covariates</span>
                  <span>{study.metadata.controlledVars.join(' · ') || study.roleConfig.covariateCols.join(' · ') || '—'}</span>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
              5. Available Datasets ({study.tables.length})
            </span>
            <button
              type="button"
              onClick={() => onOpenImport(null)}
              className="text-[11px] font-medium text-blue-700 hover:text-blue-900"
            >
              + Add sheet
            </button>
          </div>
          {privacyAudit.perTable.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              No tabular datasets uploaded yet. Quantitative plots remain marked as awaiting data until CSV or Excel files are imported.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {privacyAudit.perTable.map(({ table, missingPct, piiCols }) => (
                <div key={table.id} className="p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">{table.name}</span>
                    <span className={`font-mono text-[10px] font-semibold uppercase ${provenanceTone(table.provenance)}`}>
                      {provenanceLabel(table.provenance)}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {table.rows.length} rows × {table.columns.length} cols · {missingPct.toFixed(1)}% missing · {table.fileName}
                  </div>
                  {piiCols.length > 0 && (
                    <div className="text-[10.5px] font-mono text-amber-800">
                      PII redacted from AI prompt: {piiCols.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* 6. Statistical Methods Identified */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
          6. Statistical Methods Identified in the Paper
        </div>
        {ai && ai.statisticalMethodsIdentified.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-left text-[10.5px] font-mono uppercase text-slate-500">
                  <th className="py-2 px-4">Method</th>
                  <th className="py-2 px-3">Section</th>
                  <th className="py-2 px-3">Purpose</th>
                  <th className="py-2 px-3">Appropriateness Audit</th>
                  <th className="py-2 px-4">Suggested Alternative / Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ai.statisticalMethodsIdentified.map((m, i) => (
                  <tr key={`${m.method}_${i}`}>
                    <td className="py-2 px-4 font-medium text-slate-900">{m.method}</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-slate-600">{m.section}</td>
                    <td className="py-2 px-3 text-slate-700">{m.purpose}</td>
                    <td className="py-2 px-3 text-slate-700">{m.appropriatenessNote}</td>
                    <td className="py-2 px-4 text-slate-600">{m.recommendedAlternative || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 text-xs text-slate-700">
            {study.metadata.statisticalMethods.length > 0 ? (
              <span className="font-mono">{study.metadata.statisticalMethods.join(' · ')}</span>
            ) : (
              <span className="text-slate-500">No statistical methods listed yet — run AI Paper Analysis to audit methods and assumptions.</span>
            )}
          </div>
        )}
      </section>

      {/* 7. Category A: Original Figures Available for Reproduction */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-900 font-semibold">
              7. Category A — Original Figures Available for Reproduction
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Strictly published figures from the original manuscript. Never mixed with newly generated visualisations.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-600 tabular-nums">
            {ai ? ai.originalFiguresToReproduce.length : baselineOrigSpecs.length} figure(s)
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {ai ? (
            ai.originalFiguresToReproduce.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">
                No original published figures were detected in the provided text/captions.
              </p>
            ) : (
              ai.originalFiguresToReproduce.map((fig) => {
                const targetId = findLiveSpecForAi(fig.id, fig.renderer);
                const awaiting = fig.status === 'awaiting_data' || fig.renderer === 'awaiting_placeholder';
                return (
                  <div key={fig.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                    <div className="space-y-1 max-w-3xl min-w-0">
                      <div className="text-[10.5px] font-mono uppercase flex flex-wrap items-center gap-x-2">
                        <span className="font-semibold text-slate-900">{fig.refLabel || 'Original'}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-500">{fig.section}</span>
                        <span className="text-slate-300">·</span>
                        <span className={awaiting ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                          {fig.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900">{fig.title}</div>
                      <p className="text-slate-600">{fig.whyUseful}</p>
                      {awaiting && fig.missingVariables.length > 0 && (
                        <p className="text-[11px] font-mono text-amber-800">
                          Missing data: {fig.missingVariables.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">
                      {awaiting ? (
                        <button
                          type="button"
                          onClick={() => onOpenImport(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-amber-300 text-amber-900 bg-amber-50 hover:bg-amber-100 rounded"
                        >
                          <Upload className="w-3 h-3" />
                          Upload Data
                        </button>
                      ) : targetId ? (
                        <button
                          type="button"
                          onClick={() => onJumpToFigure(targetId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 rounded"
                        >
                          Open in Studio
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )
          ) : baselineOrigSpecs.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">
              No pre-mapped original figures for this uploaded dataset yet. Run AI Paper Analysis with a PDF to identify and link original published figures.
            </p>
          ) : (
            baselineOrigSpecs.map((spec) => (
              <div key={spec.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                <div className="space-y-1 max-w-3xl">
                  <div className="text-[10.5px] font-mono uppercase flex flex-wrap items-center gap-x-2">
                    <span className="font-semibold text-slate-900">{spec.originalRef || 'Original'}</span>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500">{spec.paperSection}</span>
                    <span className="text-slate-300">·</span>
                    <span className={provenanceTone(spec.provenance)}>{provenanceLabel(spec.provenance)}</span>
                  </div>
                  <div className="font-semibold text-slate-900">{spec.title}</div>
                  <p className="text-slate-600">{spec.scientificPurpose}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    spec.availability === 'awaiting_data' && spec.missingSlotId
                      ? onOpenImport(spec.missingSlotId)
                      : onJumpToFigure(spec.id)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 rounded shrink-0"
                >
                  {spec.availability === 'awaiting_data' ? 'Upload Data' : 'Open in Studio'}
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 8. Category B: Additional Recommended Figures by Paper Section */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-mono uppercase tracking-wider text-blue-800 font-semibold">
                8. Category B — Additional Recommended Scientific Visualisations
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Newly proposed statistical, diagnostic, multivariable, and conceptual figures NOT present in the original paper — each with a short scientific explanation of why it is useful.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-600 tabular-nums">
              {ai ? ai.additionalRecommendedFigures.length : baselineAddSpecs.length} recommended
            </span>
          </div>

          {ai && aiAddSectionsPresent.length > 1 && (
            <div className="flex flex-wrap gap-1.5 pt-1" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={addSectionFilter === 'all'}
                onClick={() => setAddSectionFilter('all')}
                className={`px-2 py-0.5 text-[11px] rounded border ${
                  addSectionFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Sections ({ai.additionalRecommendedFigures.length})
              </button>
              {aiAddSectionsPresent.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  role="tab"
                  aria-selected={addSectionFilter === sec}
                  onClick={() => setAddSectionFilter(sec)}
                  className={`px-2 py-0.5 text-[11px] rounded border ${
                    addSectionFilter === sec
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {sec}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="divide-y divide-slate-100">
          {ai
            ? filteredAiAddFigs.map((fig) => {
                const targetId = findLiveSpecForAi(fig.id, fig.renderer);
                const awaiting = fig.status === 'awaiting_data' || fig.renderer === 'awaiting_placeholder';
                return (
                  <div key={fig.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                    <div className="space-y-1 max-w-3xl min-w-0">
                      <div className="text-[10.5px] font-mono uppercase flex flex-wrap items-center gap-x-2">
                        <span className="text-blue-700 font-semibold">{fig.section}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-600">{fig.graphTypeLabel}</span>
                        <span className="text-slate-300">·</span>
                        <span className={awaiting ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                          {fig.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900">{fig.title}</div>
                      <p className="text-slate-700 leading-relaxed">
                        <span className="font-medium text-slate-900">Why useful: </span>
                        {fig.whyUseful}
                      </p>
                      {fig.statisticalMethod && (
                        <p className="text-[11px] font-mono text-slate-500">
                          Method: {fig.statisticalMethod}
                        </p>
                      )}
                      {awaiting && fig.missingVariables.length > 0 && (
                        <p className="text-[11px] font-mono text-amber-800">
                          Awaiting columns: {fig.missingVariables.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0">
                      {awaiting ? (
                        <button
                          type="button"
                          onClick={() => onOpenImport(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-amber-300 text-amber-900 bg-amber-50 hover:bg-amber-100 rounded"
                        >
                          <Upload className="w-3 h-3" />
                          Upload Data
                        </button>
                      ) : targetId ? (
                        <button
                          type="button"
                          onClick={() => onJumpToFigure(targetId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-blue-200 text-blue-800 bg-blue-50/50 hover:bg-blue-100/70 rounded"
                        >
                          Open in Studio
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            : baselineAddSpecs.map((spec) => (
                <div key={spec.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                  <div className="space-y-1 max-w-3xl">
                    <div className="text-[10.5px] font-mono uppercase flex flex-wrap items-center gap-x-2">
                      <span className="text-blue-700 font-semibold">{spec.paperSection}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">{spec.graphTypeLabel}</span>
                      <span className="text-slate-300">·</span>
                      <span className={provenanceTone(spec.provenance)}>{provenanceLabel(spec.provenance)}</span>
                    </div>
                    <div className="font-semibold text-slate-900">{spec.title}</div>
                    <p className="text-slate-700 leading-relaxed">
                      <span className="font-medium text-slate-900">Why useful: </span>
                      {spec.scientificPurpose}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToFigure(spec.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-slate-300 text-slate-800 bg-white hover:bg-slate-50 rounded shrink-0"
                  >
                    Open in Studio
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              ))}
        </div>
      </section>

      {/* 9. Reconstructable Tables & 10. Missing Data & Limitations */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            9. Tables That Can Be Reconstructed
          </div>
          {ai && ai.reconstructableTables.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {ai.reconstructableTables.map((t) => (
                <div key={t.id} className="p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono uppercase">
                    <span className="text-slate-700 font-semibold">
                      {t.refLabel} · {t.section}
                    </span>
                    <span
                      className={
                        t.status === 'reproducible'
                          ? 'text-emerald-700 font-semibold'
                          : t.status === 'partial'
                          ? 'text-amber-700 font-semibold'
                          : 'text-red-700 font-semibold'
                      }
                    >
                      {t.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-900">{t.title}</div>
                  <p className="text-slate-600">{t.description}</p>
                  {t.missingVariables.length > 0 && (
                    <p className="text-[11px] font-mono text-amber-800">
                      Missing: {t.missingVariables.join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="p-4 text-xs text-slate-600 space-y-1.5">
              {(study.metadata.detectedTableCaptions ?? []).length > 0 ? (
                study.metadata.detectedTableCaptions!.map((cap, i) => (
                  <p key={i} className="font-mono text-[11px] text-slate-700">
                    {cap}
                  </p>
                ))
              ) : (
                <p className="text-slate-500">
                  Run AI Paper Analysis to inventory original and new reconstructable tables, or visit Tables &amp; Export for live booktabs tables computed from your loaded sheets.
                </p>
              )}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-mono uppercase tracking-wider text-slate-700 font-semibold">
            10. Missing Data &amp; Limitations
          </div>
          <div className="divide-y divide-slate-100">
            {ai && ai.missingDataAndLimitations.length > 0 ? (
              ai.missingDataAndLimitations.map((lim, i) => (
                <div key={`${lim.title}_${i}`} className="p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono uppercase">
                    <span className="text-slate-600">{lim.section}</span>
                    <span
                      className={
                        lim.severity === 'critical'
                          ? 'text-red-700 font-semibold'
                          : lim.severity === 'major'
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-500 font-semibold'
                      }
                    >
                      {lim.severity}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-900">{lim.title}</div>
                  <p className="text-slate-600">{lim.impact}</p>
                  {lim.missingVariables.length > 0 && (
                    <p className="text-[11px] font-mono text-amber-800">
                      Missing: {lim.missingVariables.join(', ')}
                    </p>
                  )}
                </div>
              ))
            ) : study.missingSlots.filter((s) => !s.fulfilledByTableId).length > 0 ? (
              study.missingSlots
                .filter((s) => !s.fulfilledByTableId)
                .map((slot) => (
                  <div key={slot.id} className="p-3.5 text-xs flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900">{slot.title}</div>
                      <p className="text-slate-600">{slot.reason}</p>
                      <p className="text-[10.5px] font-mono text-slate-500">
                        Targets: {slot.targetRefs.join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenImport(slot.id)}
                      className="text-[11px] font-medium text-blue-700 hover:underline shrink-0"
                    >
                      Upload
                    </button>
                  </div>
                ))
            ) : (
              <p className="p-4 text-xs text-slate-500">
                No open missing raw slots flagged. Run AI Paper Analysis to audit methodological limitations and unmeasured variables from the manuscript text.
              </p>
            )}

            {ai && ai.validationNotes.length > 0 && (
              <div className="p-3.5 bg-amber-50/60 text-[11px] space-y-1">
                <div className="font-mono uppercase text-[10px] font-semibold text-amber-900">
                  Automatic Grounding Gate Notes (Anti-Fabrication Check)
                </div>
                {ai.validationNotes.map((n, i) => (
                  <p key={i} className="text-amber-900 font-mono">
                    · {n}
                  </p>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
