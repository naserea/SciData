import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Beaker,
  Calculator,
  Check,
  CheckCircle2,
  Download,
  FileText,
  FlaskConical,
  Layers,
  Library,
  TrendingUp,
  Upload,
} from 'lucide-react';
import type {
  ActiveNavSection,
  DataTableAsset,
  RecommendedChartSpec,
  ScientificTableOutput,
  StudyProject,
} from '../core/types';
import type {
  MembraneLibraryStore,
  MembraneSubSection,
  MembraneWorkspaceState,
} from '../core/membrane/types';
import {
  formatDesMolarRatio,
  isDesLabel,
  loadMembraneLibrary,
  matchMembraneLabel,
  resolveMembraneColor,
  saveMembraneLibrary,
  sortMembraneLabels,
} from '../core/membrane/membraneLibrary';
import {
  analyseConcentrationEffect,
  autoDetectMembraneMapping,
  fitScheffeModel,
  rankMembranes,
} from '../core/membrane/membraneModels';
import { runMembraneScreening } from '../core/membrane/membraneStats';
import {
  classifyEmeColumns,
  type EmeVariableClassification,
} from '../core/chem/analyticalChem';
import {
  compareDoeModels,
  type DesirabilityGoal,
  fitDoeModel,
  optimiseDesirability,
} from '../core/doe/doeEngine';
import { kruskalWallis, mean, oneWayAnovaRaw, sd } from '../core/stats/tests';
import { defaultChartStyle, formatP } from '../core/viz/palettes';
import { exportPngFile, exportSvgFile } from '../core/export/exporters';
import { DoeChartSvg } from './charts/DoeCharts';
import { MembraneLibrarySection } from './membrane/MembraneLibrarySection';
import { MembraneScreeningSection } from './membrane/MembraneScreeningSection';
import { MembraneCompositionSection } from './membrane/MembraneCompositionSection';
import { TotalMembranePctSection } from './membrane/TotalMembranePctSection';
import { DesOptimisationSection } from './membrane/DesOptimisationSection';
import {
  buildDefaultRankingCriteria,
  MembraneRankingSection,
} from './membrane/MembraneRankingSection';
import { RecoveryCalculatorSection } from './membrane/RecoveryCalculatorSection';
import { MembraneReportSection } from './membrane/MembraneReportSection';
import { ScientificStudioView } from './plotting/ScientificStudioView';
import { useI18n } from '../core/i18n/I18nContext';

interface EmeOptimisationViewProps {
  study: StudyProject;
  onNavigate: (sec: ActiveNavSection) => void;
  onOpenImport: () => void;
  onSelectTable?: (tableId: string) => void;
  onAddWorksheet?: (table: DataTableAsset) => void;
  onSaveGeneratedTables?: (tables: ScientificTableOutput[]) => void;
  onSaveCustomChart?: (spec: RecommendedChartSpec) => void;
  onUpdateMembraneWorkspace?: (next: MembraneWorkspaceState) => void;
  onNotify?: (msg: string) => void;
}

const EME_12_STEPS: { id: string; en: string; fa: string; target?: MembraneSubSection }[] = [
  { id: 's01_register', en: '1. Register membrane models & DES', fa: '۱. ثبت مدل‌های غشا و DES', target: 'library' },
  { id: 's02_screen', en: '2. Screen gel & DES membranes', fa: '۲. غربالگری غشاهای ژلی و DES', target: 'screening' },
  { id: 's03_total_pct', en: '3. Optimise total membrane %', fa: '۳. بهینه‌سازی درصد کل غشا', target: 'total_pct' },
  { id: 's04_components', en: '4. Optimise individual components', fa: '۴. بهینه‌سازی اجزای غشا', target: 'composition' },
  { id: 's05_des', en: '5. Optimise DES system & conc.', fa: '۵. بهینه‌سازی سامانه و غلظت DES', target: 'des_opt' },
  { id: 's06_rank', en: '6. Multi-response membrane rank', fa: '۶. رتبه‌بندی چندپاسخی غشا', target: 'ranking' },
  { id: 's07_donor_ph', en: '7. Donor phase pH', fa: '۷. بهینه‌سازی pH فاز دهنده' },
  { id: 's08_acc_ph', en: '8. Acceptor phase pH', fa: '۸. بهینه‌سازی pH فاز پذیرنده' },
  { id: 's09_voltage', en: '9. Applied voltage (V)', fa: '۹. بهینه‌سازی ولتاژ (V)' },
  { id: 's10_time', en: '10. Extraction time (min)', fa: '۱۰. بهینه‌سازی زمان استخراج' },
  { id: 's11_volumes', en: '11. Donor & acceptor volumes', fa: '۱۱. تنظیم حجم دهنده و پذیرنده', target: 'calculator' },
  { id: 's12_validate', en: '12. Lab confirmation & report', fa: '۱۲. تأیید آزمایشگاهی و گزارش', target: 'report' },
];

export const EmeOptimisationView: React.FC<EmeOptimisationViewProps> = ({
  study,
  onNavigate,
  onOpenImport,
  onSelectTable,
  onAddWorksheet,
  onSaveGeneratedTables,
  onSaveCustomChart,
  onUpdateMembraneWorkspace,
  onNotify,
}) => {
  const { tx } = useI18n();
  const notify = (msg: string) => onNotify?.(msg);

  const activeTable =
    study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0] ?? null;

  // Persistent membrane library (localStorage `veristat_membrane_library_v1`)
  const [library, setLibrary] = useState<MembraneLibraryStore>(() => loadMembraneLibrary());
  const updateLibrary = (next: MembraneLibraryStore) => {
    setLibrary(next);
    saveMembraneLibrary(next);
  };

  // Fallback local workspace state if parent does not pass onUpdateMembraneWorkspace
  const [localWs, setLocalWs] = useState<MembraneWorkspaceState>(() => ({
    columnMapping: autoDetectMembraneMapping(activeTable),
  }));

  const autoMap = useMemo(() => autoDetectMembraneMapping(activeTable), [activeTable]);

  const workspace: MembraneWorkspaceState = useMemo(() => {
    const base = study.membraneWorkspace ?? localWs;
    const mappingMatchesTable = base.columnMapping?.tableId === activeTable?.id;
    return {
      ...base,
      columnMapping: mappingMatchesTable
        ? { ...autoMap, ...base.columnMapping }
        : autoMap,
    };
  }, [study.membraneWorkspace, localWs, autoMap, activeTable?.id]);

  const patchWorkspace = (patch: Partial<MembraneWorkspaceState>) => {
    const next: MembraneWorkspaceState = {
      ...workspace,
      ...patch,
      columnMapping: patch.columnMapping
        ? { ...workspace.columnMapping, ...patch.columnMapping, tableId: activeTable?.id }
        : workspace.columnMapping,
    };
    setLocalWs(next);
    onUpdateMembraneWorkspace?.(next);
  };

  // Default to Membrane Library when no dataset is loaded yet, else Library (or user's chosen section)
  const [section, setSection] = useState<MembraneSubSection | 'originpro'>('library');

  const selectedMembrane = useMemo(
    () => library.formulations.find((m) => m.id === workspace.selectedMembraneId) ?? null,
    [library.formulations, workspace.selectedMembraneId]
  );

  const handleSelectMembraneByName = (label: string) => {
    const matched = matchMembraneLabel(label, library.formulations);
    if (matched) {
      patchWorkspace({ selectedMembraneId: matched.id });
      notify(
        tx(
          `Selected "${matched.id} (${matched.name})" as active membrane for EME optimisation.`,
          `«${matched.id} (${matched.name})» به عنوان غشای فعال برای بهینه‌سازی EME انتخاب شد.`
        )
      );
    } else {
      notify(
        tx(
          `Formulation "${label}" is not registered in Membrane Library yet — add it in the Library tab to link metadata.`,
          `فرمولاسیون «${label}» هنوز در کتابخانه غشا ثبت نشده است — برای اتصال فراداده آن را در تب کتابخانه بیفزایید.`
        )
      );
    }
  };

  const handleQuickSaveDesMolarRatio = (id: string, parts: (number | null)[]) => {
    const now = new Date().toISOString();
    const nextFormulations = library.formulations.map((f) => {
      if (f.id !== id || !f.desSpec) return f;
      const nextConst = f.desSpec.constituents.map((c, idx) => ({
        ...c,
        molarPart: parts[idx] ?? null,
      }));
      const complete =
        nextConst.length > 0 &&
        nextConst.every((c) => c.molarPart !== null && Number.isFinite(c.molarPart) && c.molarPart > 0);
      return {
        ...f,
        desSpec: {
          ...f.desSpec,
          constituents: nextConst,
          molarRatioConfigured: complete,
          molarRatioNote: complete
            ? undefined
            : 'Exact molar ratio is user-configurable and intentionally not assumed.',
        },
        updatedAt: now,
      };
    });
    updateLibrary({ ...library, formulations: nextFormulations });
  };

  // ---------------------------------------------------------------------------
  // Shared live report analyses (auto-computed for Section 9: Results & Report).
  // Checks activeTable first, then falls back across sibling worksheets in a multi-sheet study
  // so switching to an EME process sheet does not blank out Screening / Concentration sections.
  const reportCandidates = useMemo(() => {
    if (section !== 'report') return [];
    const ordered = activeTable
      ? [activeTable, ...study.tables.filter((t) => t.id !== activeTable.id)]
      : study.tables;
    return ordered.map((tbl) => {
      const auto = autoDetectMembraneMapping(tbl);
      const map =
        tbl.id === activeTable?.id
          ? {
              ...auto,
              ...workspace.columnMapping,
              componentCols:
                workspace.columnMapping.componentCols && workspace.columnMapping.componentCols.length > 0
                  ? workspace.columnMapping.componentCols
                  : auto.componentCols,
            }
          : auto;
      return { tbl, map };
    });
  }, [section, activeTable, study.tables, workspace.columnMapping]);

  const reportScreening = useMemo(() => {
    for (const { tbl, map } of reportCandidates) {
      const gCol = map.membraneCol;
      const rCol = map.recoveryCol ?? map.efficiencyCol ?? map.efCol ?? map.signalCol;
      if (!gCol || !rCol || !tbl.columns.includes(gCol) || !tbl.columns.includes(rCol)) continue;
      const byGrp = new Map<string, { values: number[]; rowIndices: number[] }>();
      let missing = 0;
      for (const r of tbl.rows) {
        const g = r[gCol];
        if (g === null || g === undefined || String(g).trim() === '') continue;
        const y = r[rCol];
        if (typeof y !== 'number' || !Number.isFinite(y)) {
          missing++;
          continue;
        }
        const key = String(g).trim();
        const entry = byGrp.get(key) ?? { values: [], rowIndices: [] };
        entry.values.push(y);
        entry.rowIndices.push(r.__rowIndex);
        byGrp.set(key, entry);
      }
      const sorted = sortMembraneLabels(Array.from(byGrp.keys()), library.formulations);
      if (sorted.length < 2) continue;
      return runMembraneScreening({
        groups: sorted.map((label, i) => ({
          label,
          values: byGrp.get(label)!.values,
          rowIndices: byGrp.get(label)!.rowIndices,
          color: resolveMembraneColor(label, library.formulations, i),
          isDes: isDesLabel(label, library.formulations),
        })),
        responseCol: rCol,
        groupCol: gCol,
        missingCount: missing,
      });
    }
    return null;
  }, [reportCandidates, library.formulations]);

  const reportConc = useMemo(() => {
    for (const { tbl, map } of reportCandidates) {
      const xCol = map.membraneConcCol;
      const yCol = map.recoveryCol ?? map.efCol ?? map.signalCol;
      if (!xCol || !yCol || xCol === yCol || !tbl.columns.includes(xCol) || !tbl.columns.includes(yCol)) continue;
      const obs = tbl.rows
        .filter((r) => typeof r[xCol] === 'number' && typeof r[yCol] === 'number')
        .map((r) => ({ x: r[xCol] as number, y: r[yCol] as number, rowIndex: r.__rowIndex }));
      if (obs.length < 3) continue;
      const res = analyseConcentrationEffect({
        obs,
        xCol,
        yCol,
        unit: map.membraneConcUnit ?? '% w/v',
      });
      if (res) return res;
    }
    return null;
  }, [reportCandidates]);

  const reportDesConc = useMemo(() => {
    for (const { tbl, map } of reportCandidates) {
      const xCol = map.desConcCol;
      const yCol = map.recoveryCol ?? map.efCol ?? map.signalCol;
      if (!xCol || !yCol || xCol === yCol || !tbl.columns.includes(xCol) || !tbl.columns.includes(yCol)) continue;
      const obs = tbl.rows
        .filter((r) => typeof r[xCol] === 'number' && typeof r[yCol] === 'number')
        .map((r) => ({ x: r[xCol] as number, y: r[yCol] as number, rowIndex: r.__rowIndex }));
      if (obs.length < 3) continue;
      const res = analyseConcentrationEffect({
        obs,
        xCol,
        yCol,
        unit: map.desConcUnit ?? '% w/v',
      });
      if (res) return res;
    }
    return null;
  }, [reportCandidates]);

  const reportRanking = useMemo(() => {
    for (const { tbl, map } of reportCandidates) {
      const gCol = map.membraneCol;
      if (!gCol || !tbl.columns.includes(gCol)) continue;
      const numCols = tbl.profiles
        .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 2)
        .map((p) => p.name);
      const crit =
        workspace.rankingCriteria && workspace.rankingCriteria.some((c) => numCols.includes(c.column))
          ? workspace.rankingCriteria.filter((c) => numCols.includes(c.column))
          : buildDefaultRankingCriteria(numCols, map.recoveryCol, map.efCol, map.signalCol);
      if (crit.length === 0) continue;
      const res = rankMembranes({
        rows: tbl.rows,
        groupCol: gCol,
        criteria: crit,
        library: library.formulations,
      });
      if (res && res.rows.length >= 2) return res;
    }
    return null;
  }, [reportCandidates, workspace.rankingCriteria, library.formulations]);

  const reportScheffe = useMemo(() => {
    for (const { tbl, map } of reportCandidates) {
      const comps = (map.componentCols ?? []).filter((c) => tbl.columns.includes(c));
      const rCol = map.recoveryCol ?? map.efCol ?? map.signalCol;
      if (comps.length < 2 || !rCol || !tbl.columns.includes(rCol)) continue;
      const quad = fitScheffeModel({
        rows: tbl.rows,
        componentCols: comps,
        responseCol: rCol,
        order: 'quadratic',
      });
      if (quad.fit) return quad.fit;
      const lin = fitScheffeModel({
        rows: tbl.rows,
        componentCols: comps,
        responseCol: rCol,
        order: 'linear',
      });
      if (lin.fit) return lin.fit;
    }
    return null;
  }, [reportCandidates]);

  // ---------------------------------------------------------------------------
  // Section 8 (Integrated EME Optimisation) — preserves ALL legacy features!
  // ---------------------------------------------------------------------------
  const [legacyTab, setLegacyTab] = useState<'variables' | 'ofat' | 'membranes' | 'multianalyte'>('multianalyte');
  const [roleOverrides, setRoleOverrides] = useState<
    Record<string, { role: EmeVariableClassification['role']; unit: string }>
  >({});
  const [goalOverrides, setGoalOverrides] = useState<
    Record<string, { goal: DesirabilityGoal['goal']; importance: number }>
  >({});

  const classified = useMemo(() => {
    if (!activeTable) return [];
    return classifyEmeColumns(activeTable.columns).map((c) => {
      const ov = roleOverrides[c.column];
      return ov ? { ...c, role: ov.role, defaultUnit: ov.unit } : c;
    });
  }, [activeTable, roleOverrides]);

  const numericCols = useMemo(
    () =>
      activeTable
        ? activeTable.profiles
            .filter(
              (p) =>
                (p.kind === 'continuous' || p.kind === 'ordinal') &&
                p.nonMissing >= 3 &&
                p.uniqueCount >= 2 &&
                (p.max === undefined || p.min === undefined || p.max > p.min)
            )
            .map((p) => p.name)
        : [],
    [activeTable]
  );

  const factorCols = useMemo(() => {
    const f = classified
      .filter((c) => c.role === 'factor' && numericCols.includes(c.column))
      .map((c) => c.column);
    return f.length > 0 ? f : numericCols.slice(0, Math.min(3, Math.max(0, numericCols.length - 1)));
  }, [classified, numericCols]);

  const responseCols = useMemo(() => {
    const r = classified
      .filter((c) => c.role === 'response' && numericCols.includes(c.column))
      .map((c) => c.column);
    return r.length > 0 ? r : numericCols.filter((c) => !factorCols.includes(c));
  }, [classified, numericCols, factorCols]);

  const categoricalCols = useMemo(() => {
    if (!activeTable) return [];
    return activeTable.profiles
      .filter((p) => (p.kind === 'categorical' || p.kind === 'binary') && p.uniqueCount >= 2 && p.uniqueCount <= 20)
      .filter((p) => classified.find((c) => c.column === p.name)?.role !== 'meta')
      .map((p) => p.name);
  }, [activeTable, classified]);

  const [ofatFactor, setOfatFactor] = useState('');
  const [ofatResponse, setOfatResponse] = useState('');
  const effOfatFactor = factorCols.includes(ofatFactor) ? ofatFactor : factorCols[0] ?? '';
  const effOfatResp = responseCols.includes(ofatResponse) ? ofatResponse : responseCols[0] ?? '';

  const ofatSummary = useMemo(() => {
    if (!activeTable || !effOfatFactor || !effOfatResp) return [];
    const grouped = new Map<number, number[]>();
    for (const r of activeTable.rows) {
      const x = r[effOfatFactor];
      const y = r[effOfatResp];
      if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
        const key = Math.round(x * 10000) / 10000;
        const arr = grouped.get(key) ?? [];
        arr.push(y);
        grouped.set(key, arr);
      }
    }
    return Array.from(grouped.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([level, vals]) => ({
        level,
        n: vals.length,
        mean: mean(vals),
        sd: vals.length > 1 ? sd(vals) : 0,
        rsd:
          vals.length > 1 && Math.abs(mean(vals)) > 1e-12
            ? (sd(vals) / Math.abs(mean(vals))) * 100
            : 0,
      }));
  }, [activeTable, effOfatFactor, effOfatResp]);

  const [memCol, setMemCol] = useState('');
  const effMemCol = categoricalCols.includes(memCol) ? memCol : categoricalCols[0] ?? '';
  const memSvgRef = useRef<SVGSVGElement>(null);

  const membraneTests = useMemo(() => {
    if (!activeTable || !effMemCol || responseCols.length === 0) return [];
    return responseCols.slice(0, 5).map((rc) => {
      const byGrp = new Map<string, number[]>();
      for (const r of activeTable.rows) {
        const g = r[effMemCol];
        const y = r[rc];
        if (g !== null && g !== undefined && typeof y === 'number' && Number.isFinite(y)) {
          const k = String(g);
          const arr = byGrp.get(k) ?? [];
          arr.push(y);
          byGrp.set(k, arr);
        }
      }
      const groups = Array.from(byGrp.entries()).map(([label, values]) => ({ label, values }));
      const anova =
        groups.length >= 2 && groups.every((g) => g.values.length >= 2) ? oneWayAnovaRaw(groups) : null;
      const kw =
        groups.length >= 2 && groups.every((g) => g.values.length >= 2)
          ? kruskalWallis(groups.map((g) => g.values))
          : null;
      const best = [...groups].sort((a, b) => mean(b.values) - mean(a.values))[0];
      return {
        response: rc,
        groups,
        anova,
        kw,
        bestGroup: best?.label ?? '—',
        bestMean: best ? mean(best.values) : NaN,
      };
    });
  }, [activeTable, effMemCol, responseCols]);

  const [intX, setIntX] = useState('');
  const [intY, setIntY] = useState('');
  const effIntX = factorCols.includes(intX) ? intX : factorCols[0] ?? '';
  const effIntY =
    factorCols.includes(intY) && intY !== effIntX
      ? intY
      : factorCols.find((f) => f !== effIntX) ?? factorCols[0] ?? '';

  const analyteModels = useMemo(() => {
    if (section !== 'integrated' || !activeTable || factorCols.length < 2 || responseCols.length < 1) {
      return [];
    }
    return responseCols.slice(0, 4).map((rc) => {
      const cmp = compareDoeModels(activeTable.rows, factorCols, rc);
      const fit = fitDoeModel(activeTable.rows, factorCols, rc, cmp.suggestedOrder);
      const isMin = /(rsd|cv|lod|loq|current|error|bias|loss)/i.test(rc);
      const ov = goalOverrides[rc];
      const prof = activeTable.profiles.find((p) => p.name === rc);
      const goal: DesirabilityGoal = {
        responseCol: rc,
        goal: ov?.goal ?? (isMin ? 'minimize' : 'maximize'),
        lower: prof?.min ?? 0,
        upper: prof?.max ?? 100,
        weightLow: 1,
        weightHigh: 1,
        importance: ov?.importance ?? 3,
      };
      const solo = fit ? optimiseDesirability([fit], [goal], 1)[0] ?? null : null;
      return { rc, fit, goal, solo };
    });
  }, [section, activeTable, factorCols, responseCols, goalOverrides]);

  const simultaneousSol = useMemo(() => {
    const valid = analyteModels.filter((m) => m.fit !== null);
    if (valid.length < 2) return null;
    return (
      optimiseDesirability(
        valid.map((v) => v.fit!),
        valid.map((v) => v.goal),
        1
      )[0] ?? null
    );
  }, [analyteModels]);

  const completedSteps = useMemo(
    () => new Set(workspace.completedWorkflowSteps ?? []),
    [workspace.completedWorkflowSteps]
  );

  const toggleWorkflowStep = (stepId: string) => {
    const next = new Set(completedSteps);
    if (next.has(stepId)) next.delete(stepId);
    else next.add(stepId);
    patchWorkspace({ completedWorkflowSteps: Array.from(next) });
  };

  const navItems: {
    id: MembraneSubSection;
    label: string;
    fullTitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'library', label: tx('Library', 'کتابخانه غشا'), fullTitle: tx('Membrane Library', 'کتابخانه غشا'), icon: Library },
    { id: 'screening', label: tx('Screening', 'غربالگری غشا'), fullTitle: tx('Membrane Screening', 'غربالگری غشا'), icon: BarChart3 },
    { id: 'composition', label: tx('Composition', 'ترکیب غشا'), fullTitle: tx('Membrane Composition', 'ترکیب غشا'), icon: Beaker },
    { id: 'total_pct', label: tx('Total Membrane %', 'درصد کل غشا'), fullTitle: tx('Total Membrane % Optimisation', 'بهینه‌سازی درصد کل غشا'), icon: TrendingUp },
    { id: 'des_opt', label: tx('DES Optimisation', 'بهینه‌سازی DES'), fullTitle: tx('DES Optimisation', 'بهینه‌سازی DES'), icon: FlaskConical },
    { id: 'ranking', label: tx('Ranking', 'رتبه‌بندی عملکرد'), fullTitle: tx('Performance Ranking', 'رتبه‌بندی عملکرد'), icon: Award },
    { id: 'calculator', label: tx('Recovery & EF', 'بازیابی و EF'), fullTitle: tx('Recovery & Enrichment Factor Calculator', 'ماشین‌حساب بازیابی و EF'), icon: Calculator },
    { id: 'integrated', label: tx('Integrated EME', 'EME یکپارچه'), fullTitle: tx('Integrated EME Optimisation', 'بهینه‌سازی یکپارچه EME'), icon: Layers },
    { id: 'report', label: tx('Results & Report', 'نتایج و گزارش'), fullTitle: tx('Results & Scientific Report', 'نتایج و گزارش علمی'), icon: FileText },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="border-b border-slate-200 pb-4 flex flex-col xl:flex-row xl:items-end xl:justify-between gap-3">
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-wider text-blue-700">
            {tx(
              'Analytical Chemistry · Sample Preparation · Membrane Engine',
              'شیمی تجزیه · آماده‌سازی نمونه · موتور بهینه‌سازی غشا'
            )}
          </div>
          <h1 className="text-xl font-semibold text-slate-900 mt-0.5">
            {tx(
              'EME & Advanced Membrane Optimisation',
              'بهینه‌سازی EME و کتابخانه پیشرفته غشا'
            )}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {activeTable
              ? tx(
                  `Active worksheet: ${activeTable.name} (${activeTable.rows.length} rows, ${activeTable.columns.length} cols) · ${library.formulations.length} registered membrane formulations.`,
                  `کاربرگ فعال: ${activeTable.name} (${activeTable.rows.length} ردیف، ${activeTable.columns.length} ستون) · ${library.formulations.length} فرمولاسیون غشای ثبت‌شده.`
                )
              : tx(
                  `${library.formulations.length} registered membrane formulations (12 predefined gel + DES1 + DES3). Import an Excel/CSV dataset or generate a Simplex mixture matrix.`,
                  `${library.formulations.length} فرمولاسیون غشای ثبت‌شده (۱۲ ژلی پیش‌فرض + DES1 + DES3). فایل اکسل/CSV وارد کنید یا ماتریس سیمپلکس بسازید.`
                )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {study.tables.length > 0 && onSelectTable && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span className="text-[11px] whitespace-nowrap">{tx('Sheet:', 'کاربرگ:')}</span>
              <select
                value={activeTable?.id ?? ''}
                onChange={(e) => onSelectTable(e.target.value)}
                aria-label="Active EME worksheet"
                className="border border-slate-300 bg-white rounded-md px-2.5 py-1.5 font-mono text-[11px] text-slate-900 max-w-[220px]"
              >
                {study.tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.rows.length})
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {tx('Import Data', 'ورود داده')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('doe_rsm')}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap shrink-0"
          >
            {tx('Full DOE & 3D RSM', 'DOE کامل و RSM')}
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
          </button>
        </div>
      </div>

      {/* Persistent Active Selected Membrane Link Bar */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-[11px] font-mono uppercase tracking-wide text-slate-500">
            {tx('Active EME Membrane:', 'غشای فعال EME:')}
          </span>
          {selectedMembrane ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
              <span
                className="w-2.5 h-2.5 rounded-sm border border-slate-900 shrink-0"
                style={{ backgroundColor: selectedMembrane.color }}
              />
              {selectedMembrane.id} — {selectedMembrane.name}
              {selectedMembrane.isDesSystem && selectedMembrane.desSpec && (
                <span className="font-mono text-[10.5px] font-normal text-slate-600">
                  ({formatDesMolarRatio(selectedMembrane)})
                </span>
              )}
            </span>
          ) : (
            <span className="text-slate-500 italic">
              {tx('None selected — choose in Library, Screening, or Ranking', 'انتخاب نشده — از کتابخانه، غربالگری یا رتبه‌بندی انتخاب کنید')}
            </span>
          )}
          {workspace.selectedTotalPct != null && (
            <span className="font-mono text-[11px] text-slate-700 tabular-nums">
              {tx('Total:', 'کل:')} <strong>{workspace.selectedTotalPct}</strong>{' '}
              {workspace.selectedTotalPctUnit ?? '% w/v'}
            </span>
          )}
          {workspace.selectedDesConc != null && (
            <span className="font-mono text-[11px] text-slate-700 tabular-nums">
              DES: <strong>{workspace.selectedDesConc}</strong>{' '}
              {workspace.selectedDesConcUnit ?? '% w/v'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="font-mono tabular-nums text-slate-500">
            {tx(`Workflow: ${completedSteps.size}/12`, `مراحل: ${completedSteps.size}/12`)}
          </span>
          {section !== 'report' && (
            <button
              type="button"
              onClick={() => setSection('report')}
              className="text-blue-700 hover:underline font-medium whitespace-nowrap"
            >
              {tx('Open Report', 'مشاهده گزارش')}
            </button>
          )}
        </div>
      </div>

      {/* 9-Section Horizontal Module Navigation */}
      <nav
        aria-label="EME Membrane Optimisation Sections"
        className="border-b border-slate-200 flex flex-wrap items-center gap-x-1 gap-y-0.5 pb-px"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.fullTitle}
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[11.5px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-blue-700 text-blue-700 font-semibold bg-blue-50/40'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          title={tx('OriginPro Scientific Plots, Multi-Sheet Analysis & Multi-Panel Figures', 'نمودارهای علمی OriginPro، تحلیل چندبرگه‌ای و شکل چندپنله')}
          onClick={() => setSection('originpro')}
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-[11.5px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
            section === 'originpro'
              ? 'border-blue-700 text-blue-700 font-semibold bg-blue-50/40'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 font-medium'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5 shrink-0" />
          {tx('OriginPro Plots', 'نمودارهای OriginPro')}
        </button>
      </nav>

      {/* SECTION 1: MEMBRANE LIBRARY */}
      {section === 'library' && (
        <MembraneLibrarySection
          library={library}
          onUpdateLibrary={updateLibrary}
          selectedMembraneId={workspace.selectedMembraneId}
          onSelectMembrane={(id) => {
            patchWorkspace({ selectedMembraneId: id });
            const m = library.formulations.find((f) => f.id === id);
            if (m) {
              notify(
                tx(
                  `Active EME membrane set to ${m.id} (${m.name}).`,
                  `غشای فعال EME روی ${m.id} (${m.name}) تنظیم شد.`
                )
              );
            }
          }}
          tables={study.tables}
          onNotify={notify}
        />
      )}

      {/* SECTION 2: MEMBRANE SCREENING */}
      {section === 'screening' && (
        <MembraneScreeningSection
          table={activeTable}
          library={library.formulations}
          defaultMembraneCol={workspace.columnMapping.membraneCol}
          defaultResponseCol={
            workspace.columnMapping.recoveryCol ??
            workspace.columnMapping.efficiencyCol ??
            workspace.columnMapping.efCol ??
            workspace.columnMapping.signalCol
          }
          defaultAnalyteCol={workspace.columnMapping.analyteCol}
          defaultBatchCol={workspace.columnMapping.batchCol}
          onUpdateMapping={(patch) => patchWorkspace({ columnMapping: patch })}
          onSaveTable={(tbl) => onSaveGeneratedTables?.([tbl])}
          onSaveFigure={(spec) => onSaveCustomChart?.(spec)}
          onSelectMembraneByName={handleSelectMembraneByName}
          onOpenImport={onOpenImport}
          onNotify={notify}
        />
      )}

      {/* SECTION 3: MEMBRANE COMPOSITION (Mixture + Individual + Simplex Generator) */}
      {section === 'composition' && (
        <MembraneCompositionSection
          table={activeTable}
          defaultComponentCols={workspace.columnMapping.componentCols}
          defaultResponseCol={
            workspace.columnMapping.recoveryCol ??
            workspace.columnMapping.efCol ??
            workspace.columnMapping.signalCol
          }
          onAddWorksheet={(tbl) => onAddWorksheet?.(tbl)}
          onOpenImport={onOpenImport}
          onNotify={notify}
        />
      )}

      {/* SECTION 4: TOTAL MEMBRANE PERCENTAGE */}
      {section === 'total_pct' && (
        <TotalMembranePctSection
          table={activeTable}
          defaultConcCol={workspace.columnMapping.membraneConcCol}
          defaultUnit={workspace.columnMapping.membraneConcUnit ?? '% w/v'}
          defaultResponseCol={
            workspace.columnMapping.recoveryCol ??
            workspace.columnMapping.efCol ??
            workspace.columnMapping.signalCol
          }
          onSelectOptimalPct={(pct, unit) =>
            patchWorkspace({ selectedTotalPct: pct, selectedTotalPctUnit: unit })
          }
          onSaveTable={(tbl) => onSaveGeneratedTables?.([tbl])}
          onOpenImport={onOpenImport}
          onNotify={notify}
        />
      )}

      {/* SECTION 5: DES MEMBRANE OPTIMISATION */}
      {section === 'des_opt' && (
        <DesOptimisationSection
          table={activeTable}
          library={library.formulations}
          defaultDesConcCol={workspace.columnMapping.desConcCol}
          defaultDesConcUnit={workspace.columnMapping.desConcUnit ?? '% w/v'}
          defaultDesTypeCol={workspace.columnMapping.desTypeCol}
          defaultMembraneCol={workspace.columnMapping.membraneCol}
          defaultRecoveryCol={workspace.columnMapping.recoveryCol}
          defaultEfCol={workspace.columnMapping.efCol}
          defaultSignalCol={workspace.columnMapping.signalCol}
          onEditInLibrary={() => setSection('library')}
          onQuickSaveDesMolarRatio={handleQuickSaveDesMolarRatio}
          onSelectDesOptimum={(desId, conc, unit) =>
            patchWorkspace({
              selectedDesId: desId ?? workspace.selectedDesId,
              selectedDesConc: conc,
              selectedDesConcUnit: unit,
            })
          }
          onSaveTable={(tbl) => onSaveGeneratedTables?.([tbl])}
          onOpenImport={onOpenImport}
          onNotify={notify}
        />
      )}

      {/* SECTION 6: MEMBRANE PERFORMANCE RANKING */}
      {section === 'ranking' && (
        <MembraneRankingSection
          table={activeTable}
          library={library.formulations}
          defaultGroupCol={workspace.columnMapping.membraneCol}
          defaultRecoveryCol={workspace.columnMapping.recoveryCol}
          defaultEfCol={workspace.columnMapping.efCol}
          defaultSignalCol={workspace.columnMapping.signalCol}
          savedCriteria={workspace.rankingCriteria}
          onSaveCriteria={(next) => patchWorkspace({ rankingCriteria: next })}
          onSelectMembraneByName={handleSelectMembraneByName}
          onSaveTable={(tbl) => onSaveGeneratedTables?.([tbl])}
          onOpenImport={onOpenImport}
          onNotify={notify}
        />
      )}

      {/* SECTION 7: EXTRACTION RECOVERY & ENRICHMENT CALCULATOR */}
      {section === 'calculator' && (
        <RecoveryCalculatorSection
          table={activeTable}
          defaultCInitialCol={workspace.columnMapping.cInitialCol}
          defaultCAcceptorCol={workspace.columnMapping.cAcceptorCol}
          defaultVDonorCol={workspace.columnMapping.vDonorCol}
          defaultVAcceptorCol={workspace.columnMapping.vAcceptorCol}
          onAddWorksheet={(tbl) => onAddWorksheet?.(tbl)}
          onNotify={notify}
        />
      )}

      {/* SECTION 8: INTEGRATED EME OPTIMISATION (12-step tracker + 100% legacy tabs preserved!) */}
      {section === 'integrated' && (
        <div className="space-y-5">
          {/* 12-Step Complete EME Research Workflow Tracker */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-slate-900">
                {tx(
                  '12-Step Integrated EME Optimisation Workflow (Membrane + Process Variables)',
                  'جریان کار ۱۲ مرحله‌ای بهینه‌سازی یکپارچه EME (غشا + متغیرهای فرآیندی)'
                )}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-600">
                {completedSteps.size} / 12 {tx('completed', 'تکمیل‌شده')}
              </span>
            </div>
            <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 text-[11px]">
              {EME_12_STEPS.map((st) => {
                const done = completedSteps.has(st.id);
                return (
                  <div
                    key={st.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border ${
                      done
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleWorkflowStep(st.id)}
                      className="flex items-center gap-2 text-left min-w-0 flex-1"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          done
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {done && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className={`truncate ${done ? 'font-medium' : ''}`}>
                        {tx(st.en, st.fa)}
                      </span>
                    </button>
                    {st.target && (
                      <button
                        type="button"
                        onClick={() => setSection(st.target!)}
                        className="text-[10px] text-blue-700 hover:underline shrink-0"
                      >
                        {tx('Open', 'باز')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {!activeTable ? (
            <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-3">
              <Layers className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900">
                {tx('No EME Process Dataset Loaded', 'هیچ مجموعه‌داده فرآیندی EME بارگذاری نشده است')}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {tx(
                  'Import an Excel or CSV experimental dataset containing EME factors (voltage, time, donor/acceptor pH, membrane/DES concentration) to run multi-analyte simultaneous desirability, OFAT profiles, and factor interaction contours.',
                  'یک مجموعه‌داده آزمایشگاهی اکسل یا CSV شامل عوامل EME (ولتاژ، زمان، pH فاز دهنده/پذیرنده، غلظت غشا/DES) وارد کنید.'
                )}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onOpenImport}
                  className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-2 rounded-md"
                >
                  {tx('Import CSV / Excel', 'ورود CSV / اکسل')}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('doe_rsm')}
                  className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3.5 py-2 rounded-md"
                >
                  {tx('Open DOE Generator', 'باز کردن مولد DOE')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Preserved Legacy 4 Sub-tabs */}
              <div className="border-b border-slate-200 flex items-center gap-5 overflow-x-auto">
                {[
                  {
                    id: 'multianalyte' as const,
                    label: tx('Multi-Analyte & Interactions', 'چندآنالیتی و برهم‌کنش‌ها'),
                  },
                  {
                    id: 'ofat' as const,
                    label: tx('OFAT Factor Profiles', 'پروفایل تک‌عاملی (OFAT)'),
                  },
                  {
                    id: 'membranes' as const,
                    label: tx('Membrane Formulation Compare', 'مقایسه فرمولاسیون غشا'),
                  },
                  {
                    id: 'variables' as const,
                    label: tx(
                      `Factor & Response Roles (${classified.length})`,
                      `نقش عوامل و پاسخ‌ها (${classified.length})`
                    ),
                  },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLegacyTab(t.id)}
                    className={`pb-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                      legacyTab === t.id
                        ? 'border-blue-700 text-blue-700 font-semibold'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* LEGACY TAB: MULTI-ANALYTE INDEPENDENT VS SIMULTANEOUS */}
              {legacyTab === 'multianalyte' && (
                <div className="space-y-5">
                  {analyteModels.length > 0 && analyteModels.some((m) => m.solo) ? (
                    <>
                      <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          <strong>Analyte-Specific Optima Preserved:</strong> Each response/analyte is
                          optimised independently alongside the simultaneous Derringer–Suich compromise
                          condition (using your goals &amp; weights below)
                          {selectedMembrane ? ` for selected membrane ${selectedMembrane.id} (${selectedMembrane.name})` : ''}.
                          All optima are model-predicted and require laboratory confirmation.
                        </span>
                      </div>

                      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                          Independent Per-Response Optima vs Simultaneous Multi-Response Compromise
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                            <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                              <tr>
                                <th className="px-3 py-2 text-left">Optimisation Target</th>
                                <th className="px-3 py-2 text-left">Goal</th>
                                <th className="px-3 py-2 text-center">Weight</th>
                                {factorCols.map((f) => (
                                  <th key={f} className="px-3 py-2 text-right">
                                    {f}
                                  </th>
                                ))}
                                <th className="px-3 py-2 text-right">Predicted ŷ</th>
                                <th className="px-3 py-2 text-right">Model R²</th>
                                <th className="px-3 py-2 text-right">D</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {analyteModels.map(({ rc, fit, goal, solo }) => (
                                <tr key={rc}>
                                  <td className="px-3 py-2 font-sans font-medium text-slate-900">
                                    {rc} (independent)
                                  </td>
                                  <td className="px-3 py-2 font-sans">
                                    <select
                                      value={goal.goal}
                                      onChange={(e) =>
                                        setGoalOverrides((prev) => ({
                                          ...prev,
                                          [rc]: {
                                            goal: e.target.value as DesirabilityGoal['goal'],
                                            importance: goal.importance,
                                          },
                                        }))
                                      }
                                      className="border border-slate-200 rounded px-1.5 py-0.5 text-[11px] bg-white"
                                    >
                                      <option value="maximize">maximize</option>
                                      <option value="minimize">minimize</option>
                                      <option value="target">target</option>
                                    </select>
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    <select
                                      value={goal.importance}
                                      onChange={(e) =>
                                        setGoalOverrides((prev) => ({
                                          ...prev,
                                          [rc]: {
                                            goal: goal.goal,
                                            importance: Number(e.target.value),
                                          },
                                        }))
                                      }
                                      className="border border-slate-200 rounded px-1 py-0.5 text-[11px] bg-white font-mono"
                                    >
                                      {[1, 2, 3, 4, 5].map((w) => (
                                        <option key={w} value={w}>
                                          {w}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  {factorCols.map((f) => (
                                    <td key={f} className="px-3 py-2 text-right">
                                      {solo ? solo.actualFactors[f]?.toFixed(2) : '—'}
                                    </td>
                                  ))}
                                  <td className="px-3 py-2 text-right font-semibold text-blue-700">
                                    {solo ? solo.responses[0]?.predicted.toFixed(2) : '—'}
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    {fit ? fit.r2.toFixed(3) : '—'}
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    {solo ? solo.compositeDesirability.toFixed(3) : '—'}
                                  </td>
                                </tr>
                              ))}
                              {simultaneousSol && (
                                <tr className="bg-emerald-50/70 font-semibold">
                                  <td className="px-3 py-2 font-sans text-emerald-900">
                                    <CheckCircle2 className="w-3.5 h-3.5 inline mr-1 text-emerald-700" />
                                    Simultaneous Compromise
                                  </td>
                                  <td className="px-3 py-2 font-sans text-emerald-800">joint D</td>
                                  <td className="px-3 py-2 text-center text-emerald-700">—</td>
                                  {factorCols.map((f) => (
                                    <td key={f} className="px-3 py-2 text-right text-emerald-900">
                                      {simultaneousSol.actualFactors[f]?.toFixed(2)}
                                    </td>
                                  ))}
                                  <td className="px-3 py-2 text-right text-[10.5px] text-emerald-900">
                                    {simultaneousSol.responses
                                      .map((r) => `${r.predicted.toFixed(1)}`)
                                      .join(' / ')}
                                  </td>
                                  <td className="px-3 py-2 text-right text-slate-500">multi</td>
                                  <td className="px-3 py-2 text-right text-emerald-700">
                                    {simultaneousSol.compositeDesirability.toFixed(3)}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>

                      {/* Membrane × Process Interaction Contour Pair */}
                      <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap items-center gap-3 text-xs">
                        <span className="font-semibold text-slate-800">
                          {tx(
                            'Inspect Membrane / Process Pairwise Interaction:',
                            'بررسی برهم‌کنش دوبه‌دوی غشا / فرآیند:'
                          )}
                        </span>
                        <select
                          value={effIntX}
                          onChange={(e) => setIntX(e.target.value)}
                          className="border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
                        >
                          {factorCols.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                        <span className="text-slate-400">×</span>
                        <select
                          value={effIntY}
                          onChange={(e) => setIntY(e.target.value)}
                          className="border border-slate-300 rounded px-2 py-1 font-mono text-[11px] bg-white"
                        >
                          {factorCols.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {analyteModels.slice(0, 2).map(({ rc, fit }) => (
                          <div key={rc} className="bg-white border border-slate-200 rounded-md p-3">
                            <DoeChartSvg
                              renderer="doe_contour_2d"
                              table={activeTable}
                              rows={activeTable.rows}
                              params={{
                                factorCols,
                                responseCol: rc,
                                order: fit?.order ?? 'quadratic',
                                xFactor: effIntX,
                                yFactor: effIntY,
                              }}
                              precomputedFit={fit}
                              style={defaultChartStyle({
                                title: `Contour: ${rc} (${effIntX} × ${effIntY})`,
                                xLabel: effIntX,
                                yLabel: effIntY,
                                width: 820,
                                height: 430,
                              })}
                            />
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
                      Multi-analyte quadratic optimisation requires at least 2 numeric EME factors and
                      1 numeric response with sufficient distinct runs. Switch to{' '}
                      <strong>Membrane Screening</strong>, <strong>OFAT Factor Profiles</strong>, or
                      select a multi-factor EME worksheet in the header dropdown.
                    </div>
                  )}
                </div>
              )}

              {/* LEGACY TAB: OFAT PROFILES */}
              {legacyTab === 'ofat' && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap items-center gap-4 text-xs">
                    <label className="flex items-center gap-2">
                      <span className="font-medium text-slate-700">EME Factor:</span>
                      <select
                        value={effOfatFactor}
                        onChange={(e) => setOfatFactor(e.target.value)}
                        className="border border-slate-300 rounded px-2.5 py-1 bg-white font-mono text-[11px]"
                      >
                        {factorCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="font-medium text-slate-700">Analytical Response:</span>
                      <select
                        value={effOfatResp}
                        onChange={(e) => setOfatResponse(e.target.value)}
                        className="border border-slate-300 rounded px-2.5 py-1 bg-white font-mono text-[11px]"
                      >
                        {responseCols.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md p-3">
                      <DoeChartSvg
                        renderer="doe_main_effects"
                        table={activeTable}
                        rows={activeTable.rows}
                        params={{ factorCols, responseCol: effOfatResp }}
                        style={defaultChartStyle({
                          title: `EME Main-Effects / OFAT Profiles — ${effOfatResp}`,
                          yLabel: effOfatResp,
                          width: 860,
                          height: 410,
                        })}
                      />
                    </div>
                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                        Level Summary: {effOfatFactor} → {effOfatResp}
                      </div>
                      <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                        <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                          <tr>
                            <th className="px-3 py-2 text-right">Level</th>
                            <th className="px-3 py-2 text-right">n</th>
                            <th className="px-3 py-2 text-right">Mean</th>
                            <th className="px-3 py-2 text-right">SD</th>
                            <th className="px-3 py-2 text-right">RSD%</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {ofatSummary.map((row) => (
                            <tr key={row.level}>
                              <td className="px-3 py-1.5 text-right font-semibold text-slate-900">
                                {row.level}
                              </td>
                              <td className="px-3 py-1.5 text-right">{row.n}</td>
                              <td className="px-3 py-1.5 text-right">{row.mean.toFixed(2)}</td>
                              <td className="px-3 py-1.5 text-right">
                                {row.n > 1 ? row.sd.toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                {row.n > 1 ? `${row.rsd.toFixed(1)}%` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* LEGACY TAB: MEMBRANE FORMULATION COMPARATOR */}
              {legacyTab === 'membranes' && (
                <div className="space-y-4">
                  {categoricalCols.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
                      No categorical membrane formulation column detected in{' '}
                      <strong>{activeTable.name}</strong>. Use the dedicated{' '}
                      <button
                        type="button"
                        onClick={() => setSection('screening')}
                        className="text-blue-700 underline font-medium"
                      >
                        Membrane Screening
                      </button>{' '}
                      tab on a screening worksheet for full assumption-guided Welch / Kruskal–Wallis /
                      Dunn / Games–Howell testing.
                    </div>
                  ) : (
                    <>
                      <div className="bg-white border border-slate-200 rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <label className="flex items-center gap-2">
                          <span className="font-medium text-slate-700">
                            Grouping / Membrane Column:
                          </span>
                          <select
                            value={effMemCol}
                            onChange={(e) => setMemCol(e.target.value)}
                            className="border border-slate-300 rounded px-2.5 py-1 bg-white font-mono text-[11px]"
                          >
                            {categoricalCols.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              memSvgRef.current &&
                              exportSvgFile(memSvgRef.current, `eme_membrane_${effMemCol}`)
                            }
                            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-[11px]"
                          >
                            <Download className="w-3 h-3" /> SVG
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              memSvgRef.current &&
                              exportPngFile(memSvgRef.current, `eme_membrane_${effMemCol}`, 300)
                            }
                            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 rounded text-[11px]"
                          >
                            <Download className="w-3 h-3" /> PNG 300 DPI
                          </button>
                        </div>
                      </div>

                      <div className="bg-white border border-slate-200 rounded-md p-3">
                        <DoeChartSvg
                          renderer="eme_multi_analyte"
                          table={activeTable}
                          rows={activeTable.rows}
                          params={{ groupCol: effMemCol, responseCols: responseCols.slice(0, 4) }}
                          style={defaultChartStyle({
                            title: `Membrane Formulation Performance Comparison (${effMemCol})`,
                            xLabel: effMemCol,
                            width: 900,
                            height: 430,
                          })}
                          svgRef={memSvgRef}
                        />
                      </div>

                      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                          Between-Formulation Hypothesis Tests (One-Way ANOVA &amp; Kruskal–Wallis)
                        </div>
                        <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                          <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                            <tr>
                              <th className="px-3 py-2 text-left">Response</th>
                              <th className="px-3 py-2 text-left">Highest Mean Formulation</th>
                              <th className="px-3 py-2 text-right">Best Mean</th>
                              <th className="px-3 py-2 text-right">ANOVA F</th>
                              <th className="px-3 py-2 text-right">ANOVA p</th>
                              <th className="px-3 py-2 text-right">Kruskal–Wallis p</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {membraneTests.map((mt) => (
                              <tr key={mt.response}>
                                <td className="px-3 py-2 font-sans font-medium text-slate-900">
                                  {mt.response}
                                </td>
                                <td className="px-3 py-2 font-sans text-slate-700">
                                  {mt.bestGroup}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  {Number.isFinite(mt.bestMean) ? mt.bestMean.toFixed(2) : '—'}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  {mt.anova ? mt.anova.F.toFixed(2) : '—'}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  {mt.anova ? formatP(mt.anova.p) : '—'}
                                </td>
                                <td className="px-3 py-2 text-right">
                                  {mt.kw ? formatP(mt.kw.p) : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </section>
                    </>
                  )}
                </div>
              )}

              {/* LEGACY TAB: VARIABLE ROLE RECOGNITION */}
              {legacyTab === 'variables' && (
                <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                    Recognised EME Experimental Factors &amp; Analytical Responses (Editable Overrides)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead className="border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-left">Column Name</th>
                          <th className="px-3 py-2 text-left">Detected EME Concept</th>
                          <th className="px-3 py-2 text-left">Role</th>
                          <th className="px-3 py-2 text-left">Unit</th>
                          <th className="px-3 py-2 text-right">Range / Levels</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {classified.map((c) => {
                          const prof = activeTable.profiles.find((p) => p.name === c.column);
                          return (
                            <tr key={c.column}>
                              <td className="px-3 py-2 font-mono text-[11px] font-medium text-slate-900">
                                {c.column}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{c.canonicalType}</td>
                              <td className="px-3 py-2">
                                <select
                                  value={c.role}
                                  onChange={(e) =>
                                    setRoleOverrides((prev) => ({
                                      ...prev,
                                      [c.column]: {
                                        role: e.target.value as EmeVariableClassification['role'],
                                        unit: c.defaultUnit,
                                      },
                                    }))
                                  }
                                  className="border border-slate-200 rounded px-2 py-0.5 text-[11px] bg-white font-mono"
                                >
                                  <option value="factor">factor</option>
                                  <option value="response">response</option>
                                  <option value="meta">meta</option>
                                  <option value="unclassified">unclassified</option>
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  value={c.defaultUnit}
                                  onChange={(e) =>
                                    setRoleOverrides((prev) => ({
                                      ...prev,
                                      [c.column]: { role: c.role, unit: e.target.value },
                                    }))
                                  }
                                  className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-[11px] font-mono"
                                />
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums text-slate-600">
                                {prof?.min !== undefined && prof?.max !== undefined
                                  ? `${prof.min.toFixed(2)} – ${prof.max.toFixed(2)}`
                                  : `${prof?.uniqueCount ?? 0} levels`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* SECTION 9: RESULTS & SCIENTIFIC REPORT */}
      {section === 'report' && (
        <MembraneReportSection
          projectTitle={study.metadata.title || study.shortTitle}
          datasetName={activeTable?.name ?? ''}
          library={library.formulations}
          workspace={workspace}
          screening={reportScreening}
          concAnalysis={reportConc}
          desConcAnalysis={reportDesConc}
          ranking={reportRanking}
          scheffeFit={reportScheffe}
          onUpdateWorkspace={patchWorkspace}
          onSaveTables={(tbls) => onSaveGeneratedTables?.(tbls)}
          onNotify={notify}
        />
      )}

      {/* SECTION 10: ORIGINPRO SCIENTIFIC PLOTS & MULTI-SHEET ANALYSIS */}
      {section === 'originpro' && (
        <ScientificStudioView
          study={study}
          initialTab="plots"
          onOpenImport={onOpenImport}
          onNotify={notify}
        />
      )}
    </div>
  );
};
