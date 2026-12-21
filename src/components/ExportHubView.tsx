import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  FileSpreadsheet,
  FileText,
  FileJson,
  Loader2,
  CheckCircle2,
  Layers,
  Table2,
} from 'lucide-react';
import type {
  SensitivityOptions,
  SequentialFigureItem,
  StudyProject,
} from '../core/types';
import { buildTablesForStudy } from '../core/tables/tableBuilder';
import { generateAllRelevantFiguresAutomatically } from '../core/viz/sequentialGenerator';
import { defaultChartStyle } from '../core/viz/palettes';
import {
  exportStudyJson,
  exportStudyWorkbookXlsx,
  serializeSvgElement,
} from '../core/export/exporters';
import {
  downloadAllFiguresZip,
  downloadAllTablesZip,
  downloadCompleteScientificReportPdf,
  type RenderedFigurePayload,
} from '../core/export/bulkExporter';
import { ChartDispatcher } from './charts/ChartDispatcher';
import { useI18n } from '../core/i18n/I18nContext';

export interface BatchCaptureJob {
  kind: 'figures_zip' | 'report_pdf';
  items: SequentialFigureItem[];
  includePng300?: boolean;
  includePng600?: boolean;
  includePdf?: boolean;
  reportSections?: {
    includeAbstract: boolean;
    includeMethods: boolean;
    includeFigures: boolean;
    includeTables: boolean;
    includeDiscrepancies: boolean;
    includeLimitations: boolean;
  };
}

interface HiddenFigureCaptureHostProps {
  study: StudyProject | null;
  sens: SensitivityOptions;
  job: BatchCaptureJob | null;
  onProgress: (info: { done: number; total: number; label: string } | null) => void;
  onComplete: (message: string) => void;
  onError: (message: string) => void;
}

/**
 * Offscreen sequential SVG capture host.
 * Mounts one real ChartDispatcher SVG at a time inside a visually hidden container,
 * serialises the live vector DOM via serializeSvgElement(), and delegates to JSZip / jsPDF.
 */
export const HiddenFigureCaptureHost: React.FC<HiddenFigureCaptureHostProps> = ({
  study,
  sens,
  job,
  onProgress,
  onComplete,
  onError,
}) => {
  const [cursor, setCursor] = useState(0);
  const collectedRef = useRef<RenderedFigurePayload[]>([]);
  const svgRef = useRef<SVGSVGElement>(null);
  const finishingRef = useRef(false);

  useEffect(() => {
    if (!job) {
      setCursor(0);
      collectedRef.current = [];
      finishingRef.current = false;
      return;
    }
    setCursor(0);
    collectedRef.current = [];
    finishingRef.current = false;
  }, [job]);

  useEffect(() => {
    if (!job || !study) return;

    const total = job.items.length;
    if (cursor >= total) {
      if (finishingRef.current) return;
      finishingRef.current = true;
      const payloads = collectedRef.current;

      const runFinish = async () => {
        try {
          if (job.kind === 'figures_zip') {
            const res = await downloadAllFiguresZip(study, payloads, {
              includePng300: job.includePng300 ?? true,
              includePng600: job.includePng600 ?? false,
              includePdf: job.includePdf ?? true,
              onProgress: (done, tot, label) => onProgress({ done, total: tot, label }),
            });
            onProgress(null);
            onComplete(`Downloaded All Figures ZIP (${res.figureCount} figures, ${res.fileCount} files).`);
          } else {
            const tables = buildTablesForStudy(study, sens);
            await downloadCompleteScientificReportPdf(
              study,
              tables,
              study.reconstructedTables ?? [],
              payloads,
              job.reportSections ?? {
                includeAbstract: true,
                includeMethods: true,
                includeFigures: true,
                includeTables: true,
                includeDiscrepancies: true,
                includeLimitations: true,
              },
              (msg) => onProgress({ done: total, total, label: msg })
            );
            onProgress(null);
            onComplete(`Downloaded Complete Scientific Report PDF (${payloads.length} embedded figures, ${tables.length} tables).`);
          }
        } catch (err) {
          onProgress(null);
          onError(err instanceof Error ? err.message : 'Bulk export failed.');
        }
      };
      void runFinish();
      return;
    }

    const item = job.items[cursor];
    onProgress({
      done: cursor + 1,
      total,
      label: `Rendering Figure ${item.figureNumber}/${total}: ${item.title.slice(0, 42)}`,
    });

    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => {
        const el = svgRef.current;
        if (el) {
          const style = defaultChartStyle({ ...item.spec.defaultStyle, ...item.styleOverrides });
          collectedRef.current.push({
            figureNumber: item.figureNumber,
            id: item.id,
            title: item.title,
            caption: item.caption,
            interpretation: item.interpretation,
            sectionGroup: item.sectionGroup,
            provenance: item.spec.provenance,
            isOriginalReproduction: item.spec.isOriginalReproduction,
            renderer: item.spec.renderer,
            sourceLabel: item.sourceLabel,
            analysisLabel: item.analysisLabel,
            svgXml: serializeSvgElement(el),
            width: style.width,
            height: style.height,
          });
        }
        setCursor((c) => c + 1);
      });
      return () => cancelAnimationFrame(raf2);
    });
    return () => cancelAnimationFrame(raf1);
  }, [job, study, sens, cursor, onProgress, onComplete, onError]);

  if (!job || !study || cursor >= job.items.length) return null;
  const current = job.items[cursor];
  const style = defaultChartStyle({ ...current.spec.defaultStyle, ...current.styleOverrides });

  return (
    <div
      aria-hidden="true"
      className="fixed -left-[9999px] top-0 w-[960px] pointer-events-none opacity-0"
    >
      <ChartDispatcher
        spec={current.spec}
        study={study}
        sens={sens}
        style={style}
        paramsOverride={current.paramsOverrides}
        svgRef={svgRef}
      />
    </div>
  );
};

interface ExportHubViewProps {
  study: StudyProject;
  sens: SensitivityOptions;
  busyProgress: { done: number; total: number; label: string } | null;
  onStartFiguresZip: (opts: { includePng300: boolean; includePng600: boolean; includePdf: boolean }) => void;
  onStartReportPdf: () => void;
  onNotify: (msg: string) => void;
}

export const ExportHubView: React.FC<ExportHubViewProps> = ({
  study,
  sens,
  busyProgress,
  onStartFiguresZip,
  onStartReportPdf,
  onNotify,
}) => {
  const { t, tx } = useI18n();
  const [includePng300, setIncludePng300] = useState(true);
  const [includePng600, setIncludePng600] = useState(false);
  const [includePdf, setIncludePdf] = useState(true);
  const [tablesZipBusy, setTablesZipBusy] = useState(false);

  const tables = useMemo(() => buildTablesForStudy(study, sens), [study, sens]);
  const reconCount = study.reconstructedTables?.length ?? 0;
  const totalTables = tables.length + reconCount;

  const figureItems = useMemo(
    () =>
      study.sequentialFigures && study.sequentialFigures.length > 0
        ? study.sequentialFigures
        : generateAllRelevantFiguresAutomatically(study),
    [study]
  );

  const handleTablesZip = async () => {
    setTablesZipBusy(true);
    try {
      const res = await downloadAllTablesZip(study, tables, study.reconstructedTables ?? []);
      onNotify(
        tx(
          `Downloaded All Tables ZIP (${res.tableCount} tables, ${res.fileCount} files inside archive).`,
          `بسته ZIP همه جدول‌ها دانلود شد (${res.tableCount} جدول، ${res.fileCount} فایل).`
        )
      );
    } catch (err) {
      onNotify(
        err instanceof Error
          ? err.message
          : tx('Failed to build Tables ZIP.', 'ساخت بسته ZIP جدول‌ها ناموفق بود.')
      );
    } finally {
      setTablesZipBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
          {t('export.eyebrow')}
        </div>
        <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
          {t('export.title')}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
          {t('export.subtitle', {
            title: study.shortTitle,
            figures: figureItems.length,
            tables: totalTables,
          })}
        </p>
      </div>

      {busyProgress && (
        <div className="bg-blue-50 border border-blue-200 rounded-md p-4 space-y-2 text-xs text-blue-900">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {busyProgress.label}
            </span>
            <span className="font-mono tabular-nums" data-ltr="true">
              {busyProgress.done} / {busyProgress.total}
            </span>
          </div>
          <div className="w-full h-1.5 bg-blue-100 rounded overflow-hidden">
            <div
              className="h-full bg-blue-700 transition-all duration-150"
              style={{
                width: `${busyProgress.total > 0 ? Math.min(100, (busyProgress.done / busyProgress.total) * 100) : 10}%`,
              }}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Download All Figures (.zip) */}
        <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Layers className="w-5 h-5 text-blue-700" />
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {t('export.figures.count', { count: figureItems.length })}
              </span>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t('export.figures.title')}</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {t('export.figures.desc')}
              </p>
            </div>
            <div className="space-y-1.5 pt-2 border-t border-slate-100 text-xs text-slate-700">
              <div className="flex items-center gap-2 text-slate-500">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{t('export.figures.svg')}</span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={includePng300} onChange={(e) => setIncludePng300(e.target.checked)} className="accent-blue-700" />
                <span>{t('export.figures.png300')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={includePng600} onChange={(e) => setIncludePng600(e.target.checked)} className="accent-blue-700" />
                <span>{t('export.figures.png600')}</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={includePdf} onChange={(e) => setIncludePdf(e.target.checked)} className="accent-blue-700" />
                <span>{t('export.figures.pdf')}</span>
              </label>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(busyProgress) || figureItems.length === 0}
            onClick={() => onStartFiguresZip({ includePng300, includePng600, includePdf })}
            className="w-full inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium px-4 py-2 rounded-md whitespace-nowrap"
          >
            <Archive className="w-3.5 h-3.5" />
            {t('export.figures.title')}
          </button>
        </section>

        {/* 2. Download All Tables (.zip) */}
        <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Table2 className="w-5 h-5 text-emerald-700" />
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {t('export.tables.count', { count: totalTables })}
              </span>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t('export.tables.title')}</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {t('export.tables.desc')}
              </p>
            </div>
            <ul className="space-y-1 pt-2 border-t border-slate-100 text-xs text-slate-700">
              <li>• {t('export.tables.item1')}</li>
              <li>• {t('export.tables.item2')}</li>
              <li>• {t('export.tables.item3')}</li>
              <li>• {t('export.tables.item4')}</li>
              <li>• {t('export.tables.item5')}</li>
            </ul>
          </div>
          <button
            type="button"
            disabled={tablesZipBusy || totalTables === 0}
            onClick={handleTablesZip}
            className="w-full inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium px-4 py-2 rounded-md whitespace-nowrap"
          >
            {tablesZipBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Archive className="w-3.5 h-3.5" />}
            {t('export.tables.title')}
          </button>
        </section>

        {/* 3. Complete Scientific Report (.pdf) */}
        <section className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <FileText className="w-5 h-5 text-slate-700" />
              <span className="font-mono text-[11px] text-slate-500" data-ltr="true">A4 PDF</span>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t('export.report.title')}</h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {t('export.report.desc')}
              </p>
            </div>
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await exportStudyWorkbookXlsx(study, tables);
                    onNotify(tx('Downloaded standalone Excel workbook (.xlsx).', 'فایل اکسل مستقل (.xlsx) دانلود شد.'));
                  } catch (err) {
                    onNotify(
                      err instanceof Error
                        ? err.message
                        : tx('Failed to export Excel workbook.', 'خروجی گرفتن فایل اکسل ناموفق بود.')
                    );
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> {t('export.report.xlsx')}
              </button>
              <button
                type="button"
                onClick={() => {
                  exportStudyJson(study, tables);
                  onNotify(tx('Downloaded JSON provenance & audit bundle.', 'بسته JSON ممیزی و منشأ داده دانلود شد.'));
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md"
              >
                <FileJson className="w-3.5 h-3.5" /> {t('export.report.json')}
              </button>
            </div>
          </div>
          <button
            type="button"
            disabled={Boolean(busyProgress)}
            onClick={onStartReportPdf}
            className="w-full inline-flex items-center justify-center gap-1.5 border border-blue-700 text-blue-700 hover:bg-blue-50 disabled:opacity-50 text-xs font-medium px-4 py-2 rounded-md whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            {t('export.report.cta')}
          </button>
        </section>
      </div>
    </div>
  );
};
