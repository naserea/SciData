import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlaskConical,
  Upload,
  PanelLeft,
  X,
  RotateCcw,
  Plus,
  FileText,
  FileSpreadsheet,
  Beaker,
  Layers,
  Sliders,
  BarChart3,
  LineChart,
  Table2,
  BookOpen,
  Archive,
  Trash2,
  Loader2,
  LayoutDashboard,
  Sparkles,
  UserRound,
  TableProperties,
} from 'lucide-react';
import type {
  ActiveNavSection,
  AiPaperAnalysisResult,
  DataTableAsset,
  DatasetRow,
  Discipline,
  PaperReconstructionResult,
  RecommendedChartSpec,
  ReconstructedTableAsset,
  ScientificTableOutput,
  SensitivityOptions,
  SequentialFigureItem,
  StudyProject,
} from './core/types';
import type { MembraneWorkspaceState } from './core/membrane/types';
import { DEFAULT_SENSITIVITY } from './core/benchmarks/benchmarkData';
import type { ParsedPdfResult } from './core/ingest/pdfParser';
import { profileColumns } from './core/ingest/csvParser';
import { generateAllRelevantFiguresAutomatically } from './core/viz/sequentialGenerator';
import { NewProjectView, buildValidationStudyProject } from './components/NewProjectView';
import { PaperReconstructionView } from './components/PaperReconstructionView';
import { DoeRsmView } from './components/DoeRsmView';
import { EmeOptimisationView } from './components/EmeOptimisationView';
import { AnalyticalChemView } from './components/AnalyticalChemView';
import { ScientificReportView } from './components/ScientificReportView';
import {
  ExportHubView,
  HiddenFigureCaptureHost,
  type BatchCaptureJob,
} from './components/ExportHubView';
import { OverviewView } from './components/OverviewView';
import { AiPaperAnalysisView } from './components/AiPaperAnalysisView';
import { DataAuditView } from './components/DataAuditView';
import { StatisticsView } from './components/StatisticsView';
import { FiguresView } from './components/FiguresView';
import { TablesExportView } from './components/TablesExportView';
import { DeveloperProfileView } from './components/DeveloperProfileView';
import { AdvancedMappingView } from './components/AdvancedMappingView';
import { ImportModal } from './components/ImportModal';
import { applyMappingToStudy } from './core/mapping/dataMappingEngine';
import type { WorksheetMappingConfig } from './core/mapping/types';
import {
  clearUserProjects,
  loadAndMigrateProjects,
  saveUserProjects,
} from './core/storage/projectStorage';

import { useI18n } from './core/i18n/I18nContext';
import type { TranslationKey } from './core/i18n/translations';

/** Top bar stays concise (single-line anchors) to prevent clutter or wrapping */
const TOP_NAV_ITEMS: { id: ActiveNavSection; labelKey: TranslationKey }[] = [
  { id: 'new_project', labelKey: 'nav.top.new_project' },
  { id: 'advanced', labelKey: 'nav.top.advanced' },
  { id: 'doe_rsm', labelKey: 'nav.top.doe_rsm' },
  { id: 'eme_opt', labelKey: 'nav.top.eme_opt' },
  { id: 'figures', labelKey: 'nav.top.figures' },
  { id: 'export', labelKey: 'nav.top.export' },
  { id: 'developer', labelKey: 'nav.top.developer' },
];

/** Complete scientific workspace navigation in the sidebar */
const SIDEBAR_NAV_GROUPS: {
  groupKey: TranslationKey;
  items: { id: ActiveNavSection; labelKey: TranslationKey; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    groupKey: 'nav.group.workspace',
    items: [
      { id: 'new_project', labelKey: 'nav.item.new_project', icon: Plus },
      { id: 'overview', labelKey: 'nav.item.overview', icon: LayoutDashboard },
      { id: 'import_paper', labelKey: 'nav.item.import_paper', icon: FileText },
      { id: 'ai_analysis', labelKey: 'nav.item.ai_analysis', icon: Sparkles },
      { id: 'import_data', labelKey: 'nav.item.import_data', icon: FileSpreadsheet },
      { id: 'advanced', labelKey: 'nav.item.advanced', icon: TableProperties },
    ],
  },
  {
    groupKey: 'nav.group.analytical',
    items: [
      { id: 'analytical_chem', labelKey: 'nav.item.analytical_chem', icon: Beaker },
      { id: 'eme_opt', labelKey: 'nav.item.eme_opt', icon: Layers },
      { id: 'doe_rsm', labelKey: 'nav.item.doe_rsm', icon: Sliders },
      { id: 'statistics', labelKey: 'nav.item.statistics', icon: BarChart3 },
    ],
  },
  {
    groupKey: 'nav.group.outputs',
    items: [
      { id: 'figures', labelKey: 'nav.item.figures', icon: LineChart },
      { id: 'tables', labelKey: 'nav.item.tables', icon: Table2 },
      { id: 'report', labelKey: 'nav.item.report', icon: BookOpen },
      { id: 'export', labelKey: 'nav.item.export', icon: Archive },
    ],
  },
  {
    groupKey: 'nav.group.about',
    items: [
      { id: 'developer', labelKey: 'nav.item.developer', icon: UserRound },
    ],
  },
];

function createEmptyProject(title: string, discipline: Discipline): StudyProject {
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    shortTitle: title.slice(0, 64),
    isBenchmark: false,
    createdAt: new Date().toISOString(),
    metadata: {
      title,
      authors: '',
      affiliation: '',
      discipline,
      studyDesign: '',
      abstract: '',
      keywords: [],
      objectives: [],
      instruments: [],
      independentVars: [],
      dependentVars: [],
      controlledVars: [],
      groups: [],
      statisticalMethods: [],
      equations: [],
      placeholdersFound: [],
      source: 'manual',
    },
    tables: [],
    activeTableId: '',
    missingSlots: [],
    referenceFigures: [],
    discrepancies: [],
    reconstructedTables: [],
    generatedTables: [],
    customCharts: [],
    sequentialFigures: [],
    roleConfig: {
      covariateCols: [],
      outcomeCols: [],
    },
  };
}

export default function App() {
  const { locale, setLocale, t } = useI18n();
  // Starts completely clean — zero preloaded benchmark papers; safely migrates legacy user projects
  const [initialLoad] = useState(() => loadAndMigrateProjects());
  const [studies, setStudies] = useState<StudyProject[]>(initialLoad.projects);
  const [activeStudyId, setActiveStudyId] = useState<string>('');
  const [nav, setNav] = useState<ActiveNavSection>('new_project');
  const [returnNav, setReturnNav] = useState<ActiveNavSection>('new_project');
  const [sens, setSens] = useState<SensitivityOptions>(DEFAULT_SENSITIVITY);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Modal, digitiser, figure jump, and toast state
  const [importOpen, setImportOpen] = useState(false);
  const [importSlotId, setImportSlotId] = useState<string | null>(null);
  const [digitiserInit, setDigitiserInit] = useState<{ url: string; title: string } | null>(null);
  const [pendingFigureId, setPendingFigureId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Offscreen batch SVG capture state (for All Figures ZIP & Complete Report PDF)
  const [captureJob, setCaptureJob] = useState<BatchCaptureJob | null>(null);
  const [captureProgress, setCaptureProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [nav]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  // Show quiet notice once if legacy user projects were safely migrated
  useEffect(() => {
    if (initialLoad.migratedCount > 0) {
      setToast(
        t(initialLoad.migratedCount === 1 ? 'toast.migratedOne' : 'toast.migratedMany', {
          count: initialLoad.migratedCount,
        })
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLoad.migratedCount]);

  // Persist user-created projects safely in localStorage (skip oversized raw PDF blobs if near quota)
  useEffect(() => {
    saveUserProjects(studies);
  }, [studies]);

  const activeStudy = useMemo(
    () => studies.find((s) => s.id === activeStudyId) ?? null,
    [studies, activeStudyId]
  );

  const ensureProjectAndNavigate = (target: ActiveNavSection) => {
    setSidebarOpen(false);
    if (target === 'developer') {
      if (nav !== 'developer') {
        setReturnNav(nav);
      }
      setNav('developer');
      return;
    }
    if (target === 'new_project') {
      setNav('new_project');
      return;
    }
    if (target === 'import_data') {
      if (!activeStudy && studies.length > 0) {
        setActiveStudyId(studies[0].id);
      }
      setNav('import_data');
      return;
    }
    if (!activeStudy) {
      if (studies.length > 0) {
        setActiveStudyId(studies[0].id);
        setNav(target);
      } else {
        const blank = createEmptyProject(t('default.untitledStudy'), 'Analytical Chemistry');
        setStudies([blank]);
        setActiveStudyId(blank.id);
        setNav(target);
      }
      return;
    }
    setNav(target);
  };

  const handleCreateBlankProject = (
    title: string,
    discipline: Discipline,
    goTo: ActiveNavSection = 'import_paper'
  ) => {
    const proj = createEmptyProject(title, discipline);
    setStudies((prev) => [proj, ...prev]);
    setActiveStudyId(proj.id);
    setSens(DEFAULT_SENSITIVITY);
    setNav(goTo);
    notify(t('toast.createdProject', { title: proj.shortTitle }));
  };

  const handleLoadValidationProject = (
    key: 'factorial' | 'ccd' | 'bbd' | 'membrane' | 'calibration',
    goTo: ActiveNavSection
  ) => {
    const proj = buildValidationStudyProject(key);
    setStudies((prev) => [proj, ...prev]);
    setActiveStudyId(proj.id);
    setSens(DEFAULT_SENSITIVITY);
    setNav(goTo);
    notify(t('toast.loadedValidation', { title: proj.shortTitle }));
  };

  const handleDeleteProject = (id: string) => {
    setStudies((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeStudyId === id) {
        setActiveStudyId(next[0]?.id ?? '');
        if (next.length === 0) setNav('new_project');
      }
      return next;
    });
    notify(t('toast.removedProject'));
  };

  const handleClearHistory = () => {
    setStudies([]);
    setActiveStudyId('');
    setNav('new_project');
    clearUserProjects();
    notify(t('toast.clearedHistory'));
  };

  const handleSwitchStudy = (id: string) => {
    setActiveStudyId(id);
    setSens(DEFAULT_SENSITIVITY);
    setDigitiserInit(null);
    setSidebarOpen(false);
    if (nav === 'new_project' || nav === 'developer') setNav('overview');
  };

  const handleSelectTable = (tableId: string) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) => (s.id === activeStudy.id ? { ...s, activeTableId: tableId } : s))
    );
  };

  const handleCreateStudyFromImport = (newStudy: StudyProject, openAiAnalysis = false) => {
    const prepared: StudyProject =
      (!newStudy.sequentialFigures || newStudy.sequentialFigures.length === 0) &&
      newStudy.tables.length > 0
        ? {
            ...newStudy,
            sequentialFigures: generateAllRelevantFiguresAutomatically(newStudy),
          }
        : newStudy;
    setStudies((prev) => [prepared, ...prev]);
    setActiveStudyId(prepared.id);
    setSens(DEFAULT_SENSITIVITY);
    setNav(openAiAnalysis ? 'ai_analysis' : 'overview');
    notify(
      t(prepared.tables.length === 1 ? 'toast.importedStudyOne' : 'toast.importedStudyMany', {
        title: prepared.shortTitle,
        count: prepared.tables.length,
      })
    );
  };

  const handleAddTablesToActiveStudy = (newTables: DataTableAsset[], slotId?: string | null) => {
    if (newTables.length === 0) return;
    if (!activeStudy) {
      const proj = createEmptyProject(newTables[0].name, 'Analytical Chemistry');
      proj.tables = newTables;
      proj.activeTableId = newTables[0].id;
      proj.sequentialFigures = generateAllRelevantFiguresAutomatically(proj);
      setStudies((prev) => [proj, ...prev]);
      setActiveStudyId(proj.id);
      notify(t('toast.createdWithSheets', { count: newTables.length }));
      return;
    }
    const firstId = newTables[0].id;
    setStudies((prev) =>
      prev.map((s) => {
        if (s.id !== activeStudy.id) return s;
        const updatedSlots = slotId
          ? s.missingSlots.map((sl) => (sl.id === slotId ? { ...sl, fulfilledByTableId: firstId } : sl))
          : s.missingSlots;
        const updated: StudyProject = {
          ...s,
          tables: [...s.tables, ...newTables],
          activeTableId: firstId,
          missingSlots: updatedSlots,
        };
        return {
          ...updated,
          sequentialFigures: generateAllRelevantFiguresAutomatically(updated),
        };
      })
    );
    notify(t('toast.addedSheets', { count: newTables.length, title: activeStudy.shortTitle }));
  };

  const handleUpdateWorksheetRows = (tableId: string, rows: DatasetRow[]) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) => {
        if (s.id !== activeStudy.id) return s;
        return {
          ...s,
          tables: s.tables.map((t) =>
            t.id === tableId
              ? { ...t, rows, profiles: profileColumns(t.columns, rows) }
              : t
          ),
        };
      })
    );
  };

  const handleSaveGeneratedTables = (newTables: ScientificTableOutput[]) => {
    if (!activeStudy || newTables.length === 0) return;
    setStudies((prev) =>
      prev.map((s) => {
        if (s.id !== activeStudy.id) return s;
        const existing = s.generatedTables ?? [];
        const incomingIds = new Set(newTables.map((t) => t.id));
        return {
          ...s,
          generatedTables: [...newTables, ...existing.filter((e) => !incomingIds.has(e.id))],
        };
      })
    );
  };

  const handleSaveCustomChart = (spec: RecommendedChartSpec) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) =>
        s.id === activeStudy.id
          ? { ...s, customCharts: [spec, ...(s.customCharts ?? [])] }
          : s
      )
    );
  };

  const handleUpdateMembraneWorkspace = (next: MembraneWorkspaceState) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) => (s.id === activeStudy.id ? { ...s, membraneWorkspace: next } : s))
    );
  };

  const handleSaveMapping = (
    tableId: string,
    mapping: WorksheetMappingConfig,
    silent = false
  ) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) => (s.id === activeStudy.id ? applyMappingToStudy(s, tableId, mapping) : s))
    );
    if (!silent) {
      notify(
        locale === 'fa'
          ? 'نگاشت کاربرگ و رنگ‌های گروه ذخیره و در تحلیل‌ها اعمال شد.'
          : 'Worksheet mapping & group palette saved and applied to downstream views.'
      );
    }
  };

  const handleReplaceTable = (updatedTable: DataTableAsset) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) => {
        if (s.id !== activeStudy.id) return s;
        const replaced: StudyProject = {
          ...s,
          tables: s.tables.map((t) => (t.id === updatedTable.id ? updatedTable : t)),
        };
        return updatedTable.mapping
          ? applyMappingToStudy(replaced, updatedTable.id, updatedTable.mapping)
          : replaced;
      })
    );
  };

  const handleSaveSequentialFigures = (items: SequentialFigureItem[]) => {
    if (!activeStudy) return;
    setStudies((prev) =>
      prev.map((s) => (s.id === activeStudy.id ? { ...s, sequentialFigures: items } : s))
    );
  };

  const handleUpdatePdfExtraction = (studyId: string, parsed: ParsedPdfResult) => {
    setStudies((prev) =>
      prev.map((s) =>
        s.id === studyId
          ? {
              ...s,
              metadata: {
                ...s.metadata,
                pageCount: parsed.pageCount,
                rawExtractedText: parsed.fullText.slice(0, 75000),
                sections: parsed.sections,
                detectedTableCaptions: parsed.detectedTables,
                detectedFigureCaptions: parsed.detectedFigures,
              },
            }
          : s
      )
    );
  };

  const handleSaveReconstruction = (studyId: string, result: PaperReconstructionResult) => {
    setStudies((prev) =>
      prev.map((s) =>
        s.id === studyId
          ? {
              ...s,
              reconstructedPaper: result,
              reconstructedTables: [...result.tables, ...(s.reconstructedTables ?? [])],
            }
          : s
      )
    );
  };

  const handleUpdateReconstructedTables = (studyId: string, tables: ReconstructedTableAsset[]) => {
    setStudies((prev) =>
      prev.map((s) => (s.id === studyId ? { ...s, reconstructedTables: tables } : s))
    );
  };

  const handleSaveAiAnalysis = (studyId: string, analysis: AiPaperAnalysisResult) => {
    setStudies((prev) =>
      prev.map((s) =>
        s.id === studyId
          ? {
              ...s,
              aiAnalysis: analysis,
              metadata: {
                ...s.metadata,
                discipline: (analysis.detectedDiscipline as Discipline) || s.metadata.discipline,
              },
            }
          : s
      )
    );
  };

  const handleToggleExcludeRows = (indices: number[], label?: string) => {
    setSens((prev) => {
      const current = new Set(prev.excludeRowIndices);
      const allExcluded = indices.every((i) => current.has(i));
      if (allExcluded) indices.forEach((i) => current.delete(i));
      else indices.forEach((i) => current.add(i));
      if (label) {
        notify(allExcluded ? t('toast.restoredRows', { label }) : t('toast.excludedRows', { label }));
      }
      return { ...prev, excludeRowIndices: Array.from(current).sort((a, b) => a - b) };
    });
  };

  const startFiguresZipJob = (
    items?: SequentialFigureItem[],
    opts?: { includePng300: boolean; includePng600: boolean; includePdf: boolean }
  ) => {
    if (!activeStudy || captureJob) return;
    const list =
      items && items.length > 0
        ? items
        : activeStudy.sequentialFigures && activeStudy.sequentialFigures.length > 0
        ? activeStudy.sequentialFigures
        : generateAllRelevantFiguresAutomatically(activeStudy);
    if (list.length === 0) {
      notify(t('toast.noFiguresZip'));
      return;
    }
    setCaptureJob({
      kind: 'figures_zip',
      items: list,
      includePng300: opts?.includePng300 ?? true,
      includePng600: opts?.includePng600 ?? false,
      includePdf: opts?.includePdf ?? true,
    });
  };

  const startReportPdfJob = (sections?: BatchCaptureJob['reportSections']) => {
    if (!activeStudy || captureJob) return;
    const list =
      sections?.includeFigures === false
        ? []
        : activeStudy.sequentialFigures && activeStudy.sequentialFigures.length > 0
        ? activeStudy.sequentialFigures
        : generateAllRelevantFiguresAutomatically(activeStudy);
    setCaptureJob({
      kind: 'report_pdf',
      items: list,
      reportSections: sections,
    });
  };

  const hasActiveSens =
    sens.excludeRowIndices.length > 0 ||
    sens.yatesCorrection ||
    sens.multiplicityMethod !== 'holm' ||
    (sens.ageMax !== null && sens.ageMax !== undefined) ||
    sens.simulateWithinGroupMeanImpute;

  const sidebarContent = (
    <div className="p-3.5 space-y-5 text-xs">
      {/* Structured Workspace Navigation (All legacy + EME/DOE modules directly reachable) */}
      {SIDEBAR_NAV_GROUPS.map((grp) => (
        <div key={grp.groupKey} className="space-y-0.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400 px-2 mb-1">
            {t(grp.groupKey)}
          </div>
          {grp.items.map((item) => {
            const Icon = item.icon;
            const active =
              nav === item.id ||
              (item.id === 'import_data' && nav === 'data');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => ensureProjectAndNavigate(item.id)}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-start transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800 font-semibold border border-blue-200'
                    : 'text-slate-700 hover:bg-slate-200/60 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t(item.labelKey)}</span>
              </button>
            );
          })}
        </div>
      ))}

      {/* Clean Project History (Empty on first startup!) */}
      <div className="border-t border-slate-200 pt-4">
        <div className="flex items-center justify-between px-1 mb-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            {t('sidebar.history', { count: studies.length })}
          </span>
          {studies.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="text-[10.5px] text-slate-400 hover:text-red-600"
            >
              {t('sidebar.clear')}
            </button>
          )}
        </div>
        {studies.length === 0 ? (
          <p className="px-2 py-2 text-[11px] text-slate-400 italic">
            {t('sidebar.noProjects')}
          </p>
        ) : (
          <div className="space-y-1">
            {studies.map((s) => {
              const isAct = s.id === activeStudy?.id;
              return (
                <div
                  key={s.id}
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-md border ${
                    isAct
                      ? 'bg-white border-slate-300 text-slate-900 font-medium'
                      : 'border-transparent text-slate-600 hover:bg-slate-200/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSwitchStudy(s.id)}
                    className="flex-1 text-start min-w-0"
                  >
                    <div className="truncate text-[11.5px]">{s.shortTitle}</div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                      {t(s.tables.length === 1 ? 'sidebar.sheetCountOne' : 'sidebar.sheetCountMany', {
                        count: s.tables.length,
                      })}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteProject(s.id)}
                    aria-label={t('sidebar.deleteProject', { title: s.shortTitle })}
                    className="p-0.5 text-slate-300 hover:text-red-600 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Study Worksheets */}
      {activeStudy && (
        <div className="border-t border-slate-200 pt-4">
          <div className="flex items-center justify-between px-1 mb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {t('sidebar.worksheets', { count: activeStudy.tables.length })}
            </span>
            <button
              type="button"
              onClick={() => {
                setImportSlotId(null);
                setImportOpen(true);
              }}
              className="text-[10.5px] font-medium text-blue-700 hover:text-blue-900"
            >
              {t('sidebar.addSheet')}
            </button>
          </div>
          {activeStudy.tables.length === 0 ? (
            <p className="px-2 text-[11px] text-slate-400">{t('sidebar.noSheets')}</p>
          ) : (
            <div className="space-y-1">
              {activeStudy.tables.map((tItem) => {
                const active = tItem.id === activeStudy.activeTableId;
                return (
                  <button
                    key={tItem.id}
                    type="button"
                    onClick={() => handleSelectTable(tItem.id)}
                    className={`w-full text-start px-2 py-1.5 rounded text-[11px] transition-colors ${
                      active
                        ? 'bg-white border border-slate-300 text-slate-900 font-medium'
                        : 'text-slate-600 hover:bg-slate-200/50'
                    }`}
                  >
                    <div className="truncate">{tItem.name}</div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums" data-ltr="true">
                      {tItem.rows.length}×{tItem.columns.length} · {tItem.provenance}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Compact Non-Destructive Test Options */}
      {activeStudy && (
        <div className="border-t border-slate-200 pt-4 space-y-2.5 px-1">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              {t('sidebar.testOptions')}
            </span>
            {hasActiveSens && (
              <button
                type="button"
                onClick={() => setSens(DEFAULT_SENSITIVITY)}
                className="inline-flex items-center gap-0.5 text-[10.5px] text-blue-700"
              >
                <RotateCcw className="w-2.5 h-2.5" /> {t('sidebar.reset')}
              </button>
            )}
          </div>
          <label className="block space-y-1">
            <span className="text-[10.5px] text-slate-600">{t('sidebar.multiplicity')}</span>
            <select
              value={sens.multiplicityMethod}
              onChange={(e) =>
                setSens((p) => ({
                  ...p,
                  multiplicityMethod: e.target.value as 'holm' | 'bh' | 'none',
                }))
              }
              className="w-full border border-slate-300 rounded px-2 py-1 text-[11px] bg-white font-mono"
            >
              <option value="holm">{t('sidebar.mult.holm')}</option>
              <option value="bh">{t('sidebar.mult.bh')}</option>
              <option value="none">{t('sidebar.mult.none')}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={sens.yatesCorrection}
              onChange={(e) => setSens((p) => ({ ...p, yatesCorrection: e.target.checked }))}
              className="accent-blue-700"
            />
            <span>{t('sidebar.yates')}</span>
          </label>
          <label className="block space-y-1">
            <span className="text-[10.5px] text-slate-600">{t('sidebar.maxAge')}</span>
            <input
              type="number"
              min={0}
              step={1}
              placeholder={t('sidebar.noLimit')}
              value={sens.ageMax ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const parsed = raw === '' ? null : Number(raw);
                setSens((p) => ({
                  ...p,
                  ageMax: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                }));
              }}
              className="w-full border border-slate-300 rounded px-2 py-1 text-[11px] bg-white font-mono tabular-nums"
            />
          </label>
          <label className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={sens.simulateWithinGroupMeanImpute}
              onChange={(e) =>
                setSens((p) => ({ ...p, simulateWithinGroupMeanImpute: e.target.checked }))
              }
              className="accent-blue-700 mt-0.5 shrink-0"
            />
            <span>{t('sidebar.meanImpute')}</span>
          </label>
          {sens.excludeRowIndices.length > 0 && (
            <div className="text-[10.5px] font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 tabular-nums">
              {t(
                sens.excludeRowIndices.length === 1
                  ? 'sidebar.rowsExcludedOne'
                  : 'sidebar.rowsExcludedMany',
                { count: sens.excludeRowIndices.length }
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Clean 3-Zone Top Bar (strictly single-line controls) */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={t('nav.toggleSidebar')}
            className="lg:hidden p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
          >
            <PanelLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setNav('new_project')}
            className="flex items-center gap-2 text-start whitespace-nowrap shrink-0"
          >
            <FlaskConical className="w-5 h-5 text-blue-700 shrink-0" />
            <span className="text-sm font-semibold tracking-tight text-slate-900">
              {locale === 'fa' ? 'وری‌استت لب' : 'VeriStat Lab'}
            </span>
          </button>
        </div>

        <nav aria-label={t('nav.quickNav')} className="hidden lg:flex items-center gap-1">
          {TOP_NAV_ITEMS.map((item) => {
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => ensureProjectAndNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`px-2 xl:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-100 text-slate-900 font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {t(item.labelKey)}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {captureProgress && (
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono text-blue-700 whitespace-nowrap" data-ltr="true">
              <Loader2 className="w-3 h-3 animate-spin" />
              {captureProgress.done}/{captureProgress.total}
            </span>
          )}
          <div
            role="group"
            aria-label={t('app.language.label')}
            dir="ltr"
            className="inline-flex items-center border border-slate-200 bg-slate-100 rounded-md p-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => setLocale('en')}
              aria-pressed={locale === 'en'}
              aria-label={t('app.language.switchToEn')}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap leading-none ${
                locale === 'en'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('app.language.en')}
            </button>
            <button
              type="button"
              onClick={() => setLocale('fa')}
              aria-pressed={locale === 'fa'}
              aria-label={t('app.language.switchToFa')}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap leading-none ${
                locale === 'fa'
                  ? 'bg-white text-blue-800 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('app.language.fa')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setImportSlotId(null);
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {t('nav.importFiles')}
          </button>
        </div>
      </header>

      {/* Main Split Shell */}
      <div className="flex-1 flex min-w-0">
        <aside
          aria-label={t('nav.sidebarLabel')}
          className="hidden lg:block lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] w-64 shrink-0 bg-slate-100/70 border-e border-slate-200 overflow-y-auto"
        >
          {sidebarContent}
        </aside>

        {sidebarOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div className="w-68 max-w-[85vw] bg-slate-50 border-e border-slate-200 h-full overflow-y-auto shadow-xl">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-white">
                <span className="text-xs font-semibold text-slate-900">
                  {locale === 'fa' ? 'وری‌استت لب' : 'VeriStat Lab'}
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label={t('nav.closeSidebar')}
                  className="p-1 text-slate-500 hover:text-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {sidebarContent}
            </div>
            <button
              type="button"
              aria-label={t('nav.dismissSidebar')}
              onClick={() => setSidebarOpen(false)}
              className="flex-1 bg-slate-900/30"
            />
          </div>
        )}

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-[1440px]">
          {nav === 'new_project' && (
            <NewProjectView
              projectCount={studies.length}
              hasActiveProject={Boolean(activeStudy)}
              onCreateBlankProject={handleCreateBlankProject}
              onOpenImportModal={(mode) => {
                if (mode === 'paper') {
                  ensureProjectAndNavigate('import_paper');
                } else {
                  setImportSlotId(null);
                  setImportOpen(true);
                }
              }}
              onLoadValidationProject={handleLoadValidationProject}
              onNavigate={ensureProjectAndNavigate}
            />
          )}

          {nav === 'developer' && (
            <DeveloperProfileView
              hasActiveProject={Boolean(activeStudy)}
              onReturn={() => {
                if (returnNav !== 'developer' && (returnNav === 'new_project' || activeStudy)) {
                  setNav(returnNav);
                } else {
                  setNav(activeStudy ? 'overview' : 'new_project');
                }
              }}
              onNotify={notify}
            />
          )}

          {nav !== 'new_project' && nav !== 'developer' && activeStudy && (
            <>
              {nav === 'import_paper' && (
                <PaperReconstructionView
                  study={activeStudy}
                  onUpdatePdfExtraction={handleUpdatePdfExtraction}
                  onSaveReconstruction={handleSaveReconstruction}
                  onUpdateReconstructedTables={handleUpdateReconstructedTables}
                  onAddWorksheet={(tbl) => handleAddTablesToActiveStudy([tbl], null)}
                  onOpenDigitiser={() => {
                    setDigitiserInit({ url: '', title: 'Published Figure Digitiser' });
                    setNav('figures');
                  }}
                  onNavigate={setNav}
                  onNotify={notify}
                />
              )}

              {(nav === 'import_data' || nav === 'data') && (
                <DataAuditView
                  study={activeStudy}
                  sens={sens}
                  onSelectTable={handleSelectTable}
                  onToggleExcludeRows={handleToggleExcludeRows}
                  onOpenImport={() => {
                    setImportSlotId(null);
                    setImportOpen(true);
                  }}
                  onOpenAdvanced={() => setNav('advanced')}
                />
              )}

              {nav === 'advanced' && (
                <AdvancedMappingView
                  study={activeStudy}
                  sens={sens}
                  onSelectTable={handleSelectTable}
                  onSaveMapping={handleSaveMapping}
                  onReplaceTable={handleReplaceTable}
                  onAddWorksheet={(tbl) => handleAddTablesToActiveStudy([tbl], null)}
                  onSaveGeneratedTables={handleSaveGeneratedTables}
                  onSaveCustomChart={handleSaveCustomChart}
                  onOpenImport={() => {
                    setImportSlotId(null);
                    setImportOpen(true);
                  }}
                  onNavigate={setNav}
                  onNotify={notify}
                />
              )}

              {nav === 'analytical_chem' && (
                <AnalyticalChemView
                  study={activeStudy}
                  onSaveGeneratedTables={handleSaveGeneratedTables}
                  onNotify={notify}
                />
              )}

              {nav === 'eme_opt' && (
                <EmeOptimisationView
                  study={activeStudy}
                  onNavigate={setNav}
                  onOpenImport={() => {
                    setImportSlotId(null);
                    setImportOpen(true);
                  }}
                  onSelectTable={handleSelectTable}
                  onAddWorksheet={(tbl) => handleAddTablesToActiveStudy([tbl], null)}
                  onSaveGeneratedTables={handleSaveGeneratedTables}
                  onSaveCustomChart={handleSaveCustomChart}
                  onUpdateMembraneWorkspace={handleUpdateMembraneWorkspace}
                  onNotify={notify}
                />
              )}

              {nav === 'doe_rsm' && (
                <DoeRsmView
                  study={activeStudy}
                  onAddWorksheet={(tbl) => handleAddTablesToActiveStudy([tbl], null)}
                  onUpdateWorksheetRows={handleUpdateWorksheetRows}
                  onSaveGeneratedTables={handleSaveGeneratedTables}
                  onSaveCustomChart={handleSaveCustomChart}
                  onNotify={notify}
                />
              )}

              {nav === 'overview' && (
                <OverviewView
                  study={activeStudy}
                  onNavigate={setNav}
                  onOpenImportForSlot={(slotId) => {
                    setImportSlotId(slotId);
                    setImportOpen(true);
                  }}
                  onOpenDigitiserWithImage={(url, title) => {
                    setDigitiserInit({ url, title });
                    setNav('figures');
                  }}
                  onUpdatePdfExtraction={handleUpdatePdfExtraction}
                  onNotify={notify}
                />
              )}

              {nav === 'ai_analysis' && (
                <AiPaperAnalysisView
                  study={activeStudy}
                  onSaveAiAnalysis={handleSaveAiAnalysis}
                  onUpdatePdfExtraction={handleUpdatePdfExtraction}
                  onJumpToFigure={(specId) => {
                    setDigitiserInit(null);
                    setPendingFigureId(specId);
                    setNav('figures');
                  }}
                  onOpenImport={(slotId) => {
                    setImportSlotId(slotId ?? null);
                    setImportOpen(true);
                  }}
                  onNotify={notify}
                />
              )}

              {nav === 'statistics' && (
                <StatisticsView
                  study={activeStudy}
                  sens={sens}
                  onSelectTable={handleSelectTable}
                  onOpenAdvanced={() => setNav('advanced')}
                />
              )}

              {nav === 'figures' && (
                <FiguresView
                  study={activeStudy}
                  sens={sens}
                  initialSelectedId={pendingFigureId}
                  onClearInitialSelectedId={() => setPendingFigureId(null)}
                  digitiserInit={digitiserInit}
                  onClearDigitiserInit={() => setDigitiserInit(null)}
                  onOpenImportForSlot={(slotId) => {
                    setImportSlotId(slotId);
                    setImportOpen(true);
                  }}
                  onSaveDigitisedTable={(tbl) => {
                    handleAddTablesToActiveStudy([tbl], null);
                    notify(t('toast.savedDigitised', { name: tbl.name, count: tbl.rows.length }));
                  }}
                  onSaveSequentialFigures={handleSaveSequentialFigures}
                  onStartDownloadAllFiguresZip={(items) => startFiguresZipJob(items)}
                  zipBusy={Boolean(captureJob)}
                  onNotify={notify}
                />
              )}

              {nav === 'tables' && (
                <TablesExportView
                  study={activeStudy}
                  sens={sens}
                  onOpenImportForSlot={(slotId) => {
                    setImportSlotId(slotId);
                    setImportOpen(true);
                  }}
                  onNotify={notify}
                />
              )}

              {nav === 'report' && (
                <ScientificReportView
                  study={activeStudy}
                  sens={sens}
                  busyProgress={captureProgress}
                  onGenerateReportPdf={(sections) => startReportPdfJob(sections)}
                  onNavigate={setNav}
                />
              )}

              {nav === 'export' && (
                <ExportHubView
                  study={activeStudy}
                  sens={sens}
                  busyProgress={captureProgress}
                  onStartFiguresZip={(opts) => startFiguresZipJob(undefined, opts)}
                  onStartReportPdf={() => startReportPdfJob()}
                  onNotify={notify}
                />
              )}
            </>
          )}

          {nav === 'import_data' && !activeStudy && (
            <div className="bg-white border border-slate-200 rounded-md p-10 text-center space-y-3 max-w-xl mx-auto mt-8">
              <FileSpreadsheet className="w-8 h-8 text-blue-700 mx-auto" />
              <h1 className="text-lg font-semibold text-slate-900">{t('emptyData.title')}</h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t('emptyData.desc')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setImportSlotId(null);
                  setImportOpen(true);
                }}
                className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-4 py-2 rounded-md"
              >
                <Upload className="w-3.5 h-3.5" />
                {t('emptyData.cta')}
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Offscreen Batch SVG Capture Host for All Figures ZIP & Complete Report PDF */}
      <HiddenFigureCaptureHost
        study={activeStudy}
        sens={sens}
        job={captureJob}
        onProgress={setCaptureProgress}
        onComplete={(msg) => {
          setCaptureJob(null);
          notify(msg);
        }}
        onError={(msg) => {
          setCaptureJob(null);
          notify(t('toast.exportError', { message: msg }));
        }}
      />

      {/* File Import Modal */}
      <ImportModal
        open={importOpen}
        activeStudy={activeStudy}
        targetSlotId={importSlotId}
        onClose={() => {
          setImportOpen(false);
          setImportSlotId(null);
        }}
        onCreateStudy={handleCreateStudyFromImport}
        onAddTablesToActiveStudy={handleAddTablesToActiveStudy}
      />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 end-4 z-50 bg-slate-900 text-white text-xs px-3.5 py-2.5 rounded-md shadow-lg max-w-sm"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
