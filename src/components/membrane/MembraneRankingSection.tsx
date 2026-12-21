import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Download,
  Plus,
  RotateCcw,
  Table2,
  Trash2,
} from 'lucide-react';
import type { DataTableAsset, ScientificTableOutput } from '../../core/types';
import type {
  MembraneFormulation,
  MultiplicityCorrection,
  RankingCriterionConfig,
} from '../../core/membrane/types';
import { rankMembranes } from '../../core/membrane/membraneModels';
import { MembraneRankingSvg } from '../charts/MembraneCharts';
import { exportChartPdfFile, exportPngFile, exportSvgFile } from '../../core/export/exporters';
import { useI18n } from '../../core/i18n/I18nContext';

interface MembraneRankingSectionProps {
  table: DataTableAsset | null;
  library: MembraneFormulation[];
  defaultGroupCol?: string;
  defaultRecoveryCol?: string;
  defaultEfCol?: string;
  defaultSignalCol?: string;
  savedCriteria?: RankingCriterionConfig[];
  onSaveCriteria: (next: RankingCriterionConfig[]) => void;
  onSelectMembraneByName: (label: string) => void;
  onSaveTable: (tbl: ScientificTableOutput) => void;
  onOpenImport: () => void;
  onNotify: (msg: string) => void;
}

export function buildDefaultRankingCriteria(
  numCols: string[],
  recoveryCol?: string,
  efCol?: string,
  signalCol?: string
): RankingCriterionConfig[] {
  const list: RankingCriterionConfig[] = [];
  const primary = recoveryCol && numCols.includes(recoveryCol) ? recoveryCol : numCols[0];
  if (primary) {
    list.push({
      id: `crit_rec_mean`,
      column: primary,
      label: `${primary} (mean)`,
      metric: 'mean',
      goal: /(rsd|cv|error|loss|lod|loq)/i.test(primary) ? 'minimize' : 'maximize',
      weight: 3,
      enabled: true,
    });
    list.push({
      id: `crit_rec_rsd`,
      column: primary,
      label: `${primary} RSD%`,
      metric: 'rsd',
      goal: 'minimize',
      weight: 2,
      enabled: true,
    });
  }
  if (efCol && numCols.includes(efCol) && efCol !== primary) {
    list.push({
      id: `crit_ef_mean`,
      column: efCol,
      label: `${efCol} (mean)`,
      metric: 'mean',
      goal: 'maximize',
      weight: 2,
      enabled: true,
    });
  }
  if (signalCol && numCols.includes(signalCol) && signalCol !== primary && signalCol !== efCol) {
    list.push({
      id: `crit_sig_mean`,
      column: signalCol,
      label: `${signalCol} (mean)`,
      metric: 'mean',
      goal: 'maximize',
      weight: 1,
      enabled: true,
    });
  }
  return list;
}

export const MembraneRankingSection: React.FC<MembraneRankingSectionProps> = ({
  table,
  library,
  defaultGroupCol,
  defaultRecoveryCol,
  defaultEfCol,
  defaultSignalCol,
  savedCriteria,
  onSaveCriteria,
  onSelectMembraneByName,
  onSaveTable,
  onOpenImport,
  onNotify,
}) => {
  const { tx } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);

  const catCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter(
        (p) =>
          (p.kind === 'categorical' || p.kind === 'binary' || p.kind === 'text') &&
          p.uniqueCount >= 2 &&
          p.uniqueCount <= 40
      )
      .map((p) => p.name);
  }, [table]);

  const numCols = useMemo(() => {
    if (!table) return [];
    return table.profiles
      .filter((p) => (p.kind === 'continuous' || p.kind === 'ordinal') && p.nonMissing >= 2)
      .map((p) => p.name);
  }, [table]);

  const [groupCol, setGroupCol] = useState(defaultGroupCol ?? '');
  const [chartMode, setChartMode] = useState<'desirability' | 'weighted'>('desirability');
  const [correction, setCorrection] = useState<MultiplicityCorrection>('holm');
  const [newCol, setNewCol] = useState('');
  const [newMetric, setNewMetric] = useState<RankingCriterionConfig['metric']>('mean');

  const effGroupCol = catCols.includes(groupCol)
    ? groupCol
    : defaultGroupCol && catCols.includes(defaultGroupCol)
    ? defaultGroupCol
    : catCols[0] ?? '';

  const criteria = useMemo(() => {
    if (savedCriteria && savedCriteria.length > 0) {
      const valid = savedCriteria.filter((c) => numCols.includes(c.column));
      if (valid.length > 0) return valid;
    }
    return buildDefaultRankingCriteria(numCols, defaultRecoveryCol, defaultEfCol, defaultSignalCol);
  }, [savedCriteria, numCols, defaultRecoveryCol, defaultEfCol, defaultSignalCol]);

  const updateCrit = (id: string, patch: Partial<RankingCriterionConfig>) => {
    onSaveCriteria(criteria.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCrit = (id: string) => {
    onSaveCriteria(criteria.filter((c) => c.id !== id));
  };

  const addCriterion = () => {
    const col = newCol && numCols.includes(newCol) ? newCol : numCols[0];
    if (!col) return;
    const isSpread = newMetric === 'rsd' || newMetric === 'sd';
    const next: RankingCriterionConfig = {
      id: `crit_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      column: col,
      label: isSpread ? `${col} ${newMetric.toUpperCase()}` : `${col} (${newMetric})`,
      metric: newMetric,
      goal: isSpread || /(rsd|cv|error|loss|lod|loq)/i.test(col) ? 'minimize' : 'maximize',
      weight: 2,
      enabled: true,
    };
    onSaveCriteria([...criteria, next]);
  };

  const resetCriteria = () => {
    onSaveCriteria(buildDefaultRankingCriteria(numCols, defaultRecoveryCol, defaultEfCol, defaultSignalCol));
  };

  const ranking = useMemo(() => {
    if (!table || !effGroupCol || criteria.length === 0) return null;
    return rankMembranes({
      rows: table.rows,
      groupCol: effGroupCol,
      criteria,
      library,
      correction,
    });
  }, [table, effGroupCol, criteria, library, correction]);

  const handleSaveRankingTable = () => {
    if (!ranking || !table) return;
    const tbl: ScientificTableOutput = {
      id: `tbl_mem_rank_${Date.now()}`,
      title: 'Multi-Response Membrane Performance Ranking',
      subtitle: `${table.name} · Group: ${effGroupCol} · Derringer–Suich Desirability (${correction})`,
      footnote: `${ranking.practicalNote} Pareto = Yes indicates non-dominated formulations across active criteria.`,
      provenance: 'calculated',
      isOriginalReproduction: false,
      paperSection: 'Results',
      headers: [
        'Rank',
        'Formulation',
        'Composite D',
        'Weighted Score (%)',
        'Pareto',
        'Primary CLD',
        ...ranking.criteria.map((c) => `${c.label} (w=${c.weight})`),
        'Trade-off Note',
      ],
      numericColIndices: [0, 2, 3],
      rows: ranking.rows.map((r) => [
        r.overallRank,
        r.label,
        r.compositeDesirability.toFixed(4),
        r.weightedScore.toFixed(2),
        r.isParetoOptimal ? 'Yes' : 'No',
        r.primaryCld,
        ...ranking.criteria.map((c) => {
          const cv = r.criteriaValues[c.id];
          return cv && Number.isFinite(cv.rawValue)
            ? `${cv.rawValue.toFixed(2)} (#${cv.individualRank}, d=${cv.desirability.toFixed(2)})`
            : '—';
        }),
        r.tradeoffNote,
      ]),
    };
    onSaveTable(tbl);
    onNotify(tx('Saved membrane ranking table to Project Tables.', 'جدول رتبه‌بندی غشا در جدول‌های پروژه ذخیره شد.'));
  };

  if (!table) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-2.5">
        <Award className="w-6 h-6 text-slate-400 mx-auto" />
        <div className="text-sm font-semibold text-slate-900">
          {tx('No Dataset Loaded for Performance Ranking', 'مجموعه‌داده‌ای برای رتبه‌بندی عملکرد بارگذاری نشده است')}
        </div>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          {tx(
            'Upload an experimental Excel or CSV dataset with membrane formulations and replicate measurements to compute weighted Derringer–Suich desirability rankings and Pareto optimality.',
            'برای محاسبه رتبه‌بندی مطلوبیت وزن‌دار درینگر-سوئیچ و بهینگی پارتو، فایل اکسل یا CSV حاوی فرمولاسیون‌های غشا و تکرارها را بارگذاری کنید.'
          )}
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-2 rounded-md"
        >
          {tx('Import CSV / Excel', 'ورود CSV / اکسل')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Criteria Builder */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-slate-900">
              {tx('Multi-Response Ranking Criteria & Weights', 'معیارها و وزن‌های رتبه‌بندی چندپاسخی')}
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
              <span>{tx('Group:', 'گروه:')}</span>
              <select
                value={effGroupCol}
                onChange={(e) => setGroupCol(e.target.value)}
                className="border border-slate-300 rounded px-2 py-0.5 bg-white font-mono text-[11px] text-slate-900"
              >
                {catCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
              <span>{tx('CLD adjustment:', 'تصحیح CLD:')}</span>
              <select
                value={correction}
                onChange={(e) => setCorrection(e.target.value as MultiplicityCorrection)}
                className="border border-slate-300 rounded px-1.5 py-0.5 bg-white text-[11px] text-slate-900"
              >
                <option value="holm">Holm</option>
                <option value="bonferroni">Bonferroni</option>
                <option value="bh">BH-FDR</option>
                <option value="none">None</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={resetCriteria}
            className="inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-900"
          >
            <RotateCcw className="w-3 h-3" />
            {tx('Reset defaults', 'بازنشانی پیش‌فرض')}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="border-b border-slate-200 text-[10.5px] text-slate-500 font-mono">
              <tr>
                <th className="px-3 py-2 text-center w-10">On</th>
                <th className="px-3 py-2 text-left">Criterion</th>
                <th className="px-3 py-2 text-left">Metric</th>
                <th className="px-3 py-2 text-left">Goal</th>
                <th className="px-3 py-2 text-right">Lower Bound</th>
                <th className="px-3 py-2 text-right">Upper Bound</th>
                <th className="px-3 py-2 text-right">Target</th>
                <th className="px-3 py-2 text-left w-40">Weight (0–5)</th>
                <th className="px-3 py-2 text-center w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[11px]">
              {criteria.map((c) => {
                const resolved = ranking?.criteria.find((rc) => rc.id === c.id);
                return (
                  <tr key={c.id} className={!c.enabled ? 'opacity-50' : ''}>
                    <td className="px-3 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={c.enabled}
                        onChange={(e) => updateCrit(c.id, { enabled: e.target.checked })}
                        aria-label={`Enable ${c.label}`}
                      />
                    </td>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{c.label}</td>
                    <td className="px-3 py-1.5">
                      <select
                        value={c.metric}
                        onChange={(e) =>
                          updateCrit(c.id, {
                            metric: e.target.value as RankingCriterionConfig['metric'],
                            label:
                              e.target.value === 'rsd' || e.target.value === 'sd'
                                ? `${c.column} ${e.target.value.toUpperCase()}`
                                : `${c.column} (${e.target.value})`,
                          })
                        }
                        className="border border-slate-200 rounded px-1.5 py-0.5 bg-white font-mono"
                      >
                        <option value="mean">mean</option>
                        <option value="median">median</option>
                        <option value="rsd">rsd%</option>
                        <option value="sd">sd</option>
                      </select>
                    </td>
                    <td className="px-3 py-1.5">
                      <select
                        value={c.goal}
                        onChange={(e) =>
                          updateCrit(c.id, { goal: e.target.value as RankingCriterionConfig['goal'] })
                        }
                        className="border border-slate-200 rounded px-1.5 py-0.5 bg-white"
                      >
                        <option value="maximize">{tx('Maximize', 'بیشینه‌سازی')}</option>
                        <option value="minimize">{tx('Minimize', 'کمینه‌سازی')}</option>
                        <option value="target">{tx('Target', 'هدف')}</option>
                      </select>
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <input
                        type="number"
                        step="any"
                        value={c.lower ?? ''}
                        placeholder={resolved ? resolved.effLower.toFixed(2) : 'auto'}
                        onChange={(e) =>
                          updateCrit(c.id, {
                            lower: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                        className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <input
                        type="number"
                        step="any"
                        value={c.upper ?? ''}
                        placeholder={resolved ? resolved.effUpper.toFixed(2) : 'auto'}
                        onChange={(e) =>
                          updateCrit(c.id, {
                            upper: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                        className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <input
                        type="number"
                        step="any"
                        disabled={c.goal !== 'target'}
                        value={c.target ?? ''}
                        placeholder={c.goal === 'target' ? 'target' : '—'}
                        onChange={(e) =>
                          updateCrit(c.id, {
                            target: e.target.value === '' ? undefined : Number(e.target.value),
                          })
                        }
                        className="w-20 border border-slate-200 rounded px-1.5 py-0.5 text-right font-mono tabular-nums disabled:bg-slate-50"
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0}
                          max={5}
                          step={0.5}
                          value={c.weight}
                          onChange={(e) => updateCrit(c.id, { weight: Number(e.target.value) })}
                          className="w-24 accent-blue-700"
                        />
                        <span className="font-mono font-semibold tabular-nums w-6 text-right">
                          {c.weight}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeCrit(c.id)}
                        aria-label={`Remove ${c.label}`}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Add criterion bar */}
        <div className="px-4 py-2 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-slate-600 font-medium">{tx('Add criterion:', 'افزودن معیار:')}</span>
          <select
            value={newCol || numCols[0] || ''}
            onChange={(e) => setNewCol(e.target.value)}
            className="border border-slate-300 rounded px-2 py-1 bg-white font-mono"
          >
            {numCols.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={newMetric}
            onChange={(e) => setNewMetric(e.target.value as RankingCriterionConfig['metric'])}
            className="border border-slate-300 rounded px-2 py-1 bg-white font-mono"
          >
            <option value="mean">mean</option>
            <option value="median">median</option>
            <option value="rsd">rsd%</option>
            <option value="sd">sd</option>
          </select>
          <button
            type="button"
            onClick={addCriterion}
            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-medium px-2.5 py-1 rounded"
          >
            <Plus className="w-3 h-3" /> {tx('Add', 'افزودن')}
          </button>
        </div>
      </section>

      {ranking ? (
        <>
          {/* Practical vs Statistical disclosure */}
          <div className="bg-amber-50/80 border border-amber-200 rounded-md px-4 py-2.5 text-xs text-amber-950 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <div className="space-y-0.5">
              <div>{ranking.practicalNote}</div>
              {ranking.statisticalTiesWithTop.length > 0 && (
                <div className="text-[11px] text-amber-900">
                  <strong>{tx('Statistical ties on primary response:', 'برابری آماری در پاسخ اصلی:')}</strong>{' '}
                  {ranking.statisticalTiesWithTop.join(', ')}
                </div>
              )}
            </div>
          </div>

          {/* Ranking Chart */}
          <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1 border border-slate-200 rounded p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setChartMode('desirability')}
                  className={`px-2.5 py-1 rounded font-medium ${
                    chartMode === 'desirability'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tx('Composite Desirability (D)', 'مطلوبیت ترکیبی (D)')}
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('weighted')}
                  className={`px-2.5 py-1 rounded font-medium ${
                    chartMode === 'weighted'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tx('Weighted Score (%)', 'امتیاز وزن‌دار (٪)')}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => svgRef.current && exportSvgFile(svgRef.current, `membrane_ranking_${chartMode}`)}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                >
                  <Download className="w-3 h-3" /> SVG
                </button>
                <button
                  type="button"
                  onClick={() => svgRef.current && exportPngFile(svgRef.current, `membrane_ranking_${chartMode}`, 300)}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                >
                  <Download className="w-3 h-3" /> PNG 300
                </button>
                <button
                  type="button"
                  onClick={() => svgRef.current && exportChartPdfFile(svgRef.current, `membrane_ranking_${chartMode}`, `Membrane Performance Ranking (${chartMode})`)}
                  className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 rounded"
                >
                  <Download className="w-3 h-3" /> PDF
                </button>
              </div>
            </div>

            <MembraneRankingSvg
              rows={ranking.rows}
              mode={chartMode}
              title={`Multi-Response Membrane Performance Ranking (${table.name})`}
              svgRef={svgRef}
            />
          </div>

          {/* Full Ranking Table */}
          <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                {tx(`Ranked Formulations (${ranking.rows.length})`, `فرمولاسیون‌های رتبه‌بندی‌شده (${ranking.rows.length})`)}
              </span>
              <button
                type="button"
                onClick={handleSaveRankingTable}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
              >
                <Table2 className="w-3.5 h-3.5" />
                {tx('Save Ranking Table', 'ذخیره جدول رتبه‌بندی')}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse font-mono text-[11px] tabular-nums">
                <thead className="border-b border-slate-200 text-[10.5px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-center">Rank</th>
                    <th className="px-3 py-2 text-left">Formulation</th>
                    <th className="px-3 py-2 text-right">D</th>
                    <th className="px-3 py-2 text-right">Score %</th>
                    <th className="px-3 py-2 text-center">Pareto</th>
                    <th className="px-3 py-2 text-center">CLD</th>
                    {ranking.criteria.map((c) => (
                      <th key={c.id} className="px-3 py-2 text-right whitespace-nowrap">
                        {c.label}
                        <span className="block text-[9.5px] text-slate-400">
                          {c.goal} · w={c.weight}
                        </span>
                      </th>
                    ))}
                    <th className="px-3 py-2 text-left">Trade-off Note</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ranking.rows.map((r) => (
                    <tr key={r.label} className={r.overallRank === 1 ? 'bg-emerald-50/50' : ''}>
                      <td className="px-3 py-2 text-center font-bold text-slate-900">#{r.overallRank}</td>
                      <td className="px-3 py-2 font-sans font-medium text-slate-900 whitespace-nowrap">
                        <span
                          className="inline-block w-2.5 h-2.5 rounded-sm border border-slate-800 mr-1.5 align-middle"
                          style={{ backgroundColor: r.color }}
                        />
                        {r.label}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-blue-700">
                        {r.compositeDesirability.toFixed(3)}
                      </td>
                      <td className="px-3 py-2 text-right">{r.weightedScore.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-center text-amber-600 font-sans">
                        {r.isParetoOptimal ? '★' : '—'}
                      </td>
                      <td className="px-3 py-2 text-center font-bold text-slate-700">{r.primaryCld}</td>
                      {ranking.criteria.map((c) => {
                        const cv = r.criteriaValues[c.id];
                        return (
                          <td key={c.id} className="px-3 py-2 text-right whitespace-nowrap">
                            {cv && Number.isFinite(cv.rawValue) ? (
                              <div>
                                <div className="text-slate-900">{cv.rawValue.toFixed(2)}</div>
                                <div className="text-[9.5px] text-slate-500">
                                  #{cv.individualRank} · d={cv.desirability.toFixed(2)}
                                </div>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 font-sans text-[11px] text-slate-600 max-w-xs">
                        {r.tradeoffNote}
                      </td>
                      <td className="px-3 py-2 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => onSelectMembraneByName(r.label)}
                          className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-400 hover:text-blue-800 px-2 py-0.5 rounded text-[10.5px] font-medium whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {tx('Select for EME', 'انتخاب برای EME')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-md p-6 text-xs text-slate-600">
          {tx(
            'Enable at least one criterion with weight > 0 and select a categorical membrane column to rank formulations.',
            'حداقل یک معیار با وزن بزرگ‌تر از صفر فعال کنید و یک ستون دسته‌ای غشا انتخاب کنید.'
          )}
        </div>
      )}
    </div>
  );
};
