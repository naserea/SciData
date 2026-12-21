/**
 * Publication-grade interactive SVG renderer driven directly by a user's
 * IntelligentChartConfig & WorksheetMappingConfig (Advanced tab).
 *
 * Guarantees:
 * - Persistent group colours & custom display labels shared across all charts.
 * - Explicit axis labels with units ("Display Name (unit)").
 * - Linear or guarded Log10 X/Y axis scaling (safely reports non-positive values).
 * - Selectable error bars: SD, SEM, 95% CI, or None.
 * - Independent overlay toggles: individual points, mean, median, fitted OLS curve.
 */

import React from 'react';
import type { ChartStyleConfig, DataTableAsset, DatasetRow, StudyProject } from '../../core/types';
import {
  JOURNAL_PRESETS,
  PALETTES,
  deterministicJitter,
  fontStackFor,
  formatTick,
  niceTicks,
} from '../../core/viz/palettes';
import { describe, mean, sd } from '../../core/stats/tests';
import { gaussianKde } from '../../core/stats/regression';
import { tCriticalTwoSided } from '../../core/stats/distributions';
import {
  getGroupIdentityMap,
  getRowGroupValue,
  resolveWorksheetMapping,
} from '../../core/mapping/dataMappingEngine';
import type { IntelligentChartConfig, MappedChartKind, WorksheetMappingConfig } from '../../core/mapping/types';

interface MappedChartSvgProps {
  renderer: MappedChartKind;
  study: StudyProject;
  table: DataTableAsset;
  rows: DatasetRow[];
  mappingOverride?: WorksheetMappingConfig;
  chartOverride?: Partial<IntelligentChartConfig>;
  style: ChartStyleConfig;
  svgRef?: React.Ref<SVGSVGElement>;
}

function errorHalfWidth(vals: number[], kind: IntelligentChartConfig['errorBarType']): number {
  if (kind === 'none' || vals.length < 2) return 0;
  const s = sd(vals);
  if (kind === 'sd') return s;
  const sem = s / Math.sqrt(vals.length);
  if (kind === 'sem') return sem;
  const tCrit = tCriticalTwoSided(0.05, vals.length - 1);
  return tCrit * sem;
}

function logTicks(lo: number, hi: number): number[] {
  const minExp = Math.floor(Math.log10(Math.max(lo, 1e-9)));
  const maxExp = Math.ceil(Math.log10(Math.max(hi, lo * 1.1, 1e-8)));
  const out: number[] = [];
  for (let e = minExp; e <= maxExp; e++) out.push(Math.pow(10, e));
  return out.length >= 2 ? out : [Math.pow(10, minExp), Math.pow(10, minExp + 1)];
}

function fitSimpleOls(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx <= 1e-12) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r2 = syy > 1e-12 ? (sxy * sxy) / (sxx * syy) : 1;
  return { slope, intercept, r2 };
}

function axisText(name: string, unit: string): string {
  const cleanName = name.trim();
  const cleanUnit = unit.trim();
  if (!cleanUnit) return cleanName;
  if (cleanName.includes(`(${cleanUnit})`)) return cleanName;
  return `${cleanName} (${cleanUnit})`;
}

export const MappedChartSvg: React.FC<MappedChartSvgProps> = ({
  renderer,
  study,
  table,
  rows,
  mappingOverride,
  chartOverride,
  style,
  svgRef,
}) => {
  const mapping = mappingOverride ?? resolveWorksheetMapping(table, study.groupPalette);
  const cfg: IntelligentChartConfig = {
    ...mapping.chartConfig,
    ...(chartOverride ?? {}),
    chartType: renderer,
  };

  const activeRows = rows.filter((r) => !mapping.rowAnnotations[r.__rowIndex]?.excluded);
  const groupIdMap = getGroupIdentityMap(study, { ...table, mapping });
  const fallbackPal = PALETTES[cfg.palette || style.palette]?.colors ?? PALETTES.okabe_ito.colors;
  const preset = JOURNAL_PRESETS[style.preset] ?? JOURNAL_PRESETS.nature;
  const font = fontStackFor(style.font);
  const fs = style.fontSize;
  const W = style.width;
  const H = style.height;
  const axisCol = preset.axisStroke;
  const titleText = style.title || cfg.title || table.name;
  const subText = style.subtitle ?? cfg.subtitle ?? '';
  const headerH = subText ? 58 : 40;

  const getGroupColor = (rawName: string, idx: number) =>
    groupIdMap[rawName]?.color ?? fallbackPal[idx % fallbackPal.length];
  const getGroupLabel = (rawName: string) => {
    const custom = cfg.seriesLabels?.[rawName]?.trim();
    const mapped = groupIdMap[rawName]?.displayLabel?.trim();
    const base = custom || mapped || rawName;
    return groupIdMap[rawName]?.isControl ? `${base} (Ctrl)` : base;
  };

  const xColCfg = mapping.columns[cfg.xCol];
  const yColCfg = mapping.columns[cfg.yCol];
  const xLabel =
    style.xLabel ||
    axisText(xColCfg?.displayName || cfg.xCol || 'Group', cfg.xUnit ?? xColCfg?.unit ?? '');
  const yLabel =
    style.yLabel ||
    axisText(yColCfg?.displayName || cfg.yCol || 'Value', cfg.yUnit ?? yColCfg?.unit ?? '');

  const wrap = (body: React.ReactNode) => (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block bg-white select-none"
      style={{ fontFamily: font }}
      role="img"
      aria-label={titleText}
    >
      <rect x={0} y={0} width={W} height={H} fill="#FFFFFF" />
      <text x={24} y={24} fontSize={fs + 3} fontWeight={700} fill="#0F172A">
        {titleText}
      </text>
      {subText && (
        <text x={24} y={42} fontSize={fs - 0.5} fill="#475569">
          {subText}
        </text>
      )}
      {body}
    </svg>
  );

  const empty = (msg: string) =>
    wrap(
      <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={fs + 0.5} fill="#64748B">
        {msg}
      </text>
    );

  if (!cfg.yCol || !table.columns.includes(cfg.yCol)) {
    return empty('Select a numerical Y-axis variable in Chart Configuration.');
  }

  // Ordered groups preserving configured order from groupIdMap
  const rawGroupSet = new Set<string>();
  if (cfg.groupCol) {
    for (const r of activeRows) {
      const gv = getRowGroupValue(r, cfg.groupCol, mapping.rowAnnotations);
      if (gv) rawGroupSet.add(gv);
    }
  }
  const orderedGroups = Array.from(rawGroupSet).sort((a, b) => {
    const oa = groupIdMap[a]?.order ?? 999;
    const ob = groupIdMap[b]?.order ?? 999;
    if (oa !== ob) return oa - ob;
    return a.localeCompare(b, undefined, { numeric: true });
  });

  // =========================================================================
  // 1. CATEGORICAL GROUP CHARTS: BOX / VIOLIN / BAR+ERROR
  // =========================================================================
  if (renderer === 'mapped_box' || renderer === 'mapped_violin' || renderer === 'mapped_bar') {
    const gKeys = orderedGroups.length > 0 ? orderedGroups.slice(0, 14) : ['All'];
    const groups = gKeys
      .map((gk, idx) => {
        const sub =
          cfg.groupCol && orderedGroups.length > 0
            ? activeRows.filter((r) => getRowGroupValue(r, cfg.groupCol, mapping.rowAnnotations) === gk)
            : activeRows;
        const pts = sub
          .map((r) => ({ v: r[cfg.yCol], rowIndex: r.__rowIndex }))
          .filter((p): p is { v: number; rowIndex: number } => typeof p.v === 'number' && Number.isFinite(p.v));
        const vals = pts.map((p) => p.v);
        return {
          rawName: gk,
          label: gk === 'All' ? 'All observations' : getGroupLabel(gk),
          color: getGroupColor(gk, idx),
          isControl: Boolean(groupIdMap[gk]?.isControl),
          pts,
          vals,
          desc: describe(vals),
          err: errorHalfWidth(vals, cfg.errorBarType),
        };
      })
      .filter((g) => g.pts.length > 0);

    if (groups.length === 0) {
      return empty(`No finite numeric observations found for "${cfg.yCol}".`);
    }

    const allVals = groups.flatMap((g) => g.vals);
    const isLogY = cfg.yScale === 'log10';
    if (isLogY && allVals.some((v) => v <= 0)) {
      return empty(`Log10 Y-axis cannot plot zero or negative values in "${yLabel}". Switch to Linear scale.`);
    }

    const maxWithErr = Math.max(
      ...groups.map((g) => Math.max(...g.vals, (cfg.showMean ? g.desc.mean : g.desc.median) + g.err))
    );
    const minWithErr = Math.min(
      ...groups.map((g) => Math.min(...g.vals, renderer === 'mapped_bar' && !isLogY ? 0 : g.desc.mean - g.err))
    );

    const yTicks = isLogY
      ? logTicks(Math.min(...allVals), maxWithErr)
      : niceTicks(
          renderer === 'mapped_bar' && minWithErr >= 0 ? 0 : minWithErr - (maxWithErr - minWithErr) * 0.08,
          maxWithErr + (maxWithErr - minWithErr) * 0.14 || 1,
          5
        );
    const yLo = yTicks[0];
    const yHi = yTicks[yTicks.length - 1];

    const px = 80;
    const py = headerH + 22;
    const pw = W - px - 32;
    const ph = H - py - 68;
    const yMap = (v: number) => {
      if (isLogY) {
        const lv = Math.log10(Math.max(v, 1e-12));
        const lLo = Math.log10(yLo);
        const lHi = Math.log10(yHi);
        return py + ph - ((lv - lLo) / Math.max(1e-9, lHi - lLo)) * ph;
      }
      return py + ph - ((v - yLo) / Math.max(1e-9, yHi - yLo)) * ph;
    };
    const slot = pw / groups.length;
    const boxW = Math.min(54, Math.max(20, slot * 0.48));
    const errTag =
      cfg.errorBarType === 'none'
        ? ''
        : cfg.errorBarType === 'ci95'
        ? '95% CI'
        : cfg.errorBarType.toUpperCase();
    const hasClippedLogLowerErr =
      isLogY &&
      cfg.errorBarType !== 'none' &&
      groups.some((g) => {
        if (g.err <= 0) return false;
        if (renderer === 'mapped_bar') return (cfg.showMean ? g.desc.mean : g.desc.median) - g.err <= 0;
        if (renderer === 'mapped_box' && cfg.showMean) return g.desc.mean - g.err <= 0;
        return false;
      });

    return wrap(
      <g>
        {/* Horizontal gridlines */}
        {style.showGrid &&
          yTicks.map((tv) => (
            <line
              key={`gy_${tv}`}
              x1={px}
              x2={px + pw}
              y1={yMap(tv)}
              y2={yMap(tv)}
              stroke="#E2E8F0"
              strokeWidth={1}
              strokeDasharray="3,3"
            />
          ))}

        {/* Axes */}
        <line x1={px} x2={px} y1={py} y2={py + ph} stroke={axisCol} strokeWidth={1.25} />
        <line x1={px} x2={px + pw} y1={py + ph} y2={py + ph} stroke={axisCol} strokeWidth={1.25} />
        {yTicks.map((tv) => (
          <g key={`yt_${tv}`}>
            <line x1={px - 4} x2={px} y1={yMap(tv)} y2={yMap(tv)} stroke={axisCol} strokeWidth={1.1} />
            <text x={px - 8} y={yMap(tv) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#475569">
              {isLogY ? formatTick(tv) : formatTick(tv)}
            </text>
          </g>
        ))}

        {/* Y axis title */}
        <text
          transform={`translate(22, ${py + ph / 2}) rotate(-90)`}
          textAnchor="middle"
          fontSize={fs}
          fontWeight={600}
          fill="#1E293B"
        >
          {yLabel}
          {isLogY ? ' [log₁₀]' : ''}
        </text>

        {/* Group series */}
        {groups.map((g, gi) => {
          const cx = px + slot * (gi + 0.5);
          const sorted = [...g.vals].sort((a, b) => a - b);
          const d = g.desc;
          const iqr = d.q3 - d.q1;
          const wLo = sorted.find((v) => v >= d.q1 - 1.5 * iqr) ?? sorted[0];
          const wHi = [...sorted].reverse().find((v) => v <= d.q3 + 1.5 * iqr) ?? sorted[sorted.length - 1];
          const centerVal = cfg.showMean ? d.mean : d.median;
          const barBaseY = isLogY ? py + ph : yMap(Math.max(yLo, Math.min(0, yHi)));
          const barTopY = yMap(centerVal);

          // KDE path for violin
          let violinPath = '';
          if (renderer === 'mapped_violin' && g.vals.length >= 3) {
            const kde = gaussianKde(g.vals, 28);
            const maxD = Math.max(...kde.map((k) => k.y), 1e-9);
            const half = boxW * 0.62;
            const rightPts = kde.map((k) => `${(cx + (k.y / maxD) * half).toFixed(1)},${yMap(Math.max(yLo, Math.min(yHi, k.x))).toFixed(1)}`);
            const leftPts = [...kde].reverse().map((k) => `${(cx - (k.y / maxD) * half).toFixed(1)},${yMap(Math.max(yLo, Math.min(yHi, k.x))).toFixed(1)}`);
            violinPath = `M ${rightPts.join(' L ')} L ${leftPts.join(' L ')} Z`;
          }

          return (
            <g key={g.rawName}>
              {/* BAR */}
              {renderer === 'mapped_bar' && (
                <>
                  <rect
                    x={cx - boxW / 2}
                    y={Math.min(barTopY, barBaseY)}
                    width={boxW}
                    height={Math.max(1.5, Math.abs(barBaseY - barTopY))}
                    fill={g.color}
                    fillOpacity={0.78}
                    stroke={g.color}
                    strokeWidth={1.3}
                    rx={2}
                  />
                  {cfg.errorBarType !== 'none' && g.err > 0 && (() => {
                    const lowerPos = !isLogY || centerVal - g.err > 0;
                    const yTop = yMap(centerVal + g.err);
                    const yBot = lowerPos ? yMap(isLogY ? Math.max(yLo, centerVal - g.err) : centerVal - g.err) : yMap(centerVal);
                    return (
                      <g stroke="#0F172A" strokeWidth={1.35}>
                        <line x1={cx} x2={cx} y1={yTop} y2={yBot} />
                        <line x1={cx - 6} x2={cx + 6} y1={yTop} y2={yTop} />
                        {lowerPos && <line x1={cx - 6} x2={cx + 6} y1={yBot} y2={yBot} />}
                      </g>
                    );
                  })()}
                </>
              )}

              {/* VIOLIN */}
              {renderer === 'mapped_violin' && violinPath && (
                <path d={violinPath} fill={g.color} fillOpacity={0.28} stroke={g.color} strokeWidth={1.5} />
              )}

              {/* BOXPLOT (also mini-box inside violin) */}
              {(renderer === 'mapped_box' || renderer === 'mapped_violin') && (
                <>
                  <line x1={cx} x2={cx} y1={yMap(wLo)} y2={yMap(wHi)} stroke="#334155" strokeWidth={1.2} />
                  {renderer === 'mapped_box' && (
                    <>
                      <line x1={cx - boxW * 0.28} x2={cx + boxW * 0.28} y1={yMap(wLo)} y2={yMap(wLo)} stroke="#334155" strokeWidth={1.2} />
                      <line x1={cx - boxW * 0.28} x2={cx + boxW * 0.28} y1={yMap(wHi)} y2={yMap(wHi)} stroke="#334155" strokeWidth={1.2} />
                    </>
                  )}
                  <rect
                    x={cx - (renderer === 'mapped_violin' ? 6 : boxW / 2)}
                    y={yMap(d.q3)}
                    width={renderer === 'mapped_violin' ? 12 : boxW}
                    height={Math.max(2, yMap(d.q1) - yMap(d.q3))}
                    fill={g.color}
                    fillOpacity={renderer === 'mapped_violin' ? 0.65 : 0.26}
                    stroke={g.color}
                    strokeWidth={1.5}
                    rx={1.5}
                  />
                  {cfg.showMedian && (
                    <line
                      x1={cx - (renderer === 'mapped_violin' ? 6 : boxW / 2)}
                      x2={cx + (renderer === 'mapped_violin' ? 6 : boxW / 2)}
                      y1={yMap(d.median)}
                      y2={yMap(d.median)}
                      stroke="#0F172A"
                      strokeWidth={2.2}
                    />
                  )}
                  {renderer === 'mapped_box' && cfg.errorBarType !== 'none' && g.err > 0 && cfg.showMean && (
                    <line
                      x1={cx + boxW * 0.58}
                      x2={cx + boxW * 0.58}
                      y1={yMap(d.mean + g.err)}
                      y2={
                        !isLogY || d.mean - g.err > 0
                          ? yMap(isLogY ? Math.max(yLo, d.mean - g.err) : d.mean - g.err)
                          : yMap(d.mean)
                      }
                      stroke={g.color}
                      strokeWidth={1.6}
                    />
                  )}
                </>
              )}

              {/* Individual points */}
              {cfg.showPoints &&
                g.pts.map((pt, pi) => {
                  const jx = cx + deterministicJitter(pt.rowIndex * 17 + gi * 31 + pi) * boxW * 0.42;
                  return (
                    <circle
                      key={`pt_${pt.rowIndex}_${pi}`}
                      cx={jx}
                      cy={yMap(pt.v)}
                      r={3.2}
                      fill={renderer === 'mapped_bar' ? '#FFFFFF' : g.color}
                      fillOpacity={0.9}
                      stroke="#0F172A"
                      strokeWidth={0.75}
                    />
                  );
                })}

              {/* Mean diamond */}
              {cfg.showMean && renderer !== 'mapped_bar' && (
                <polygon
                  points={`${cx},${yMap(d.mean) - 5} ${cx + 5},${yMap(d.mean)} ${cx},${yMap(d.mean) + 5} ${cx - 5},${yMap(d.mean)}`}
                  fill="#FFFFFF"
                  stroke="#0F172A"
                  strokeWidth={1.6}
                />
              )}

              {/* Median tick on bar */}
              {cfg.showMedian && renderer === 'mapped_bar' && (
                <line
                  x1={cx - boxW * 0.45}
                  x2={cx + boxW * 0.45}
                  y1={yMap(d.median)}
                  y2={yMap(d.median)}
                  stroke="#0F172A"
                  strokeWidth={2}
                  strokeDasharray="3,2"
                />
              )}

              {/* Group X label + n */}
              <text
                x={cx}
                y={py + ph + 17}
                textAnchor="middle"
                fontSize={fs - 1.2}
                fontWeight={g.isControl ? 700 : 500}
                fill="#0F172A"
              >
                {g.label.length > 18 ? `${g.label.slice(0, 17)}…` : g.label}
              </text>
              <text x={cx} y={py + ph + 31} textAnchor="middle" fontSize={fs - 2.3} fill="#64748B">
                n = {g.pts.length}
              </text>
            </g>
          );
        })}

        {/* Footer note */}
        <text x={px} y={H - 12} fontSize={fs - 2.4} fill="#64748B">
          {[
            renderer === 'mapped_bar' ? (cfg.showMean ? 'Bars: Mean' : 'Bars: Median') : 'Box: IQR (Q1–Q3)',
            errTag ? `Error bars: ± ${errTag}` : '',
            cfg.showMean && renderer !== 'mapped_bar' ? '◇ Mean' : '',
            cfg.showMedian ? '— Median' : '',
            cfg.showPoints ? '○ Individual replicates' : '',
            hasClippedLogLowerErr ? 'Lower log₁₀ error whisker ≤ 0 omitted (upper shown)' : '',
          ]
            .filter(Boolean)
            .join('  ·  ')}
        </text>
      </g>
    );
  }

  // =========================================================================
  // 2. CONTINUOUS X CHARTS: SCATTER & LINE PROFILE
  // =========================================================================
  if (!cfg.xCol || !table.columns.includes(cfg.xCol)) {
    return empty('Select a numerical X-axis variable for scatter or line plots.');
  }

  const allPts = activeRows
    .map((r) => ({
      x: r[cfg.xCol],
      y: r[cfg.yCol],
      g: cfg.groupCol ? getRowGroupValue(r, cfg.groupCol, mapping.rowAnnotations) ?? 'Unassigned' : 'All',
      rowIndex: r.__rowIndex,
    }))
    .filter(
      (p): p is { x: number; y: number; g: string; rowIndex: number } =>
        typeof p.x === 'number' && Number.isFinite(p.x) && typeof p.y === 'number' && Number.isFinite(p.y)
    );

  if (allPts.length < 2) {
    return empty(`Need at least 2 finite (X, Y) numeric pairs for "${cfg.xCol}" vs "${cfg.yCol}".`);
  }

  const isLogX = cfg.xScale === 'log10';
  const isLogY = cfg.yScale === 'log10';
  if (isLogX && allPts.some((p) => p.x <= 0)) {
    return empty(`Log10 X-axis cannot plot zero or negative values in "${xLabel}". Switch to Linear scale.`);
  }
  if (isLogY && allPts.some((p) => p.y <= 0)) {
    return empty(`Log10 Y-axis cannot plot zero or negative values in "${yLabel}". Switch to Linear scale.`);
  }

  const seriesNames =
    orderedGroups.length > 0 && cfg.groupCol
      ? orderedGroups.filter((g) => allPts.some((p) => p.g === g)).slice(0, 10)
      : ['All'];

  const xsAll = allPts.map((p) => p.x);
  const ysAll = allPts.map((p) => p.y);
  const xMin = Math.min(...xsAll);
  const xMax = Math.max(...xsAll);
  let yMin = Math.min(...ysAll);
  let yMax = Math.max(...ysAll);
  let lineClippedLogLowerErr = false;
  if (renderer === 'mapped_line' && cfg.errorBarType !== 'none') {
    for (const sn of seriesNames) {
      const pts = sn === 'All' ? allPts : allPts.filter((p) => p.g === sn);
      const xb = new Map<number, number[]>();
      for (const p of pts) {
        const arr = xb.get(p.x) ?? [];
        arr.push(p.y);
        xb.set(p.x, arr);
      }
      for (const yvs of xb.values()) {
        if (yvs.length < 2) continue;
        const d = describe(yvs);
        const c = cfg.showMean || !cfg.showMedian ? d.mean : d.median;
        const e = errorHalfWidth(yvs, cfg.errorBarType);
        if (e <= 0) continue;
        if (isLogY && c - e <= 0) lineClippedLogLowerErr = true;
        // Include sd/sem (and ci95 when n >= 3 so tiny df=1 tCrit=12.7 doesn't squash data)
        if (cfg.errorBarType !== 'ci95' || yvs.length >= 3) {
          yMax = Math.max(yMax, c + e);
          if (!isLogY || c - e > 0) yMin = Math.min(yMin, c - e);
        }
      }
    }
  }

  const xTicks = isLogX
    ? logTicks(xMin, xMax)
    : niceTicks(xMin - (xMax - xMin) * 0.05, xMax + (xMax - xMin) * 0.05 || 1, 6);
  const yTicks = isLogY
    ? logTicks(yMin, yMax)
    : niceTicks(yMin - (yMax - yMin) * 0.1, yMax + (yMax - yMin) * 0.14 || 1, 5);
  const xLo = xTicks[0];
  const xHi = xTicks[xTicks.length - 1];
  const yLo = yTicks[0];
  const yHi = yTicks[yTicks.length - 1];

  const showLegend = seriesNames.length > 1;
  const px = 80;
  const py = headerH + (showLegend ? 32 : 16);
  const pw = W - px - 32;
  const ph = H - py - 62;

  const xMap = (v: number) => {
    if (isLogX) {
      return px + ((Math.log10(v) - Math.log10(xLo)) / Math.max(1e-9, Math.log10(xHi) - Math.log10(xLo))) * pw;
    }
    return px + ((v - xLo) / Math.max(1e-9, xHi - xLo)) * pw;
  };
  const yMap = (v: number) => {
    if (isLogY) {
      return py + ph - ((Math.log10(v) - Math.log10(yLo)) / Math.max(1e-9, Math.log10(yHi) - Math.log10(yLo))) * ph;
    }
    return py + ph - ((v - yLo) / Math.max(1e-9, yHi - yLo)) * ph;
  };

  return wrap(
    <g>
      {/* Legend */}
      {showLegend && (
        <g>
          {seriesNames.map((sn, si) => {
            const slotW = Math.min(210, pw / Math.max(1, seriesNames.length));
            const maxChars = Math.max(12, Math.floor((slotW - 24) / Math.max(5.5, (fs - 1.8) * 0.58)));
            const lx = px + si * slotW;
            const col = getGroupColor(sn, si);
            const lbl = getGroupLabel(sn);
            return (
              <g key={`leg_${sn}`} transform={`translate(${lx}, ${headerH + 10})`}>
                <rect x={0} y={-5} width={11} height={11} rx={2} fill={col} />
                <text x={16} y={4} fontSize={fs - 1.8} fill="#1E293B">
                  <title>{lbl}</title>
                  {lbl.length > maxChars ? `${lbl.slice(0, maxChars - 1)}…` : lbl}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* Grid */}
      {style.showGrid && (
        <g stroke="#E2E8F0" strokeWidth={1} strokeDasharray="3,3">
          {yTicks.map((tv) => (
            <line key={`gy_${tv}`} x1={px} x2={px + pw} y1={yMap(tv)} y2={yMap(tv)} />
          ))}
          {xTicks.map((tv) => (
            <line key={`gx_${tv}`} x1={xMap(tv)} x2={xMap(tv)} y1={py} y2={py + ph} />
          ))}
        </g>
      )}

      {/* Axes */}
      <line x1={px} x2={px} y1={py} y2={py + ph} stroke={axisCol} strokeWidth={1.25} />
      <line x1={px} x2={px + pw} y1={py + ph} y2={py + ph} stroke={axisCol} strokeWidth={1.25} />
      {xTicks.map((tv) => (
        <g key={`xt_${tv}`}>
          <line x1={xMap(tv)} x2={xMap(tv)} y1={py + ph} y2={py + ph + 4} stroke={axisCol} strokeWidth={1.1} />
          <text x={xMap(tv)} y={py + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#475569">
            {formatTick(tv)}
          </text>
        </g>
      ))}
      {yTicks.map((tv) => (
        <g key={`yt_${tv}`}>
          <line x1={px - 4} x2={px} y1={yMap(tv)} y2={yMap(tv)} stroke={axisCol} strokeWidth={1.1} />
          <text x={px - 8} y={yMap(tv) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#475569">
            {formatTick(tv)}
          </text>
        </g>
      ))}

      {/* Axis labels */}
      <text x={px + pw / 2} y={py + ph + 38} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">
        {xLabel}
        {isLogX ? ' [log₁₀]' : ''}
      </text>
      <text
        transform={`translate(22, ${py + ph / 2}) rotate(-90)`}
        textAnchor="middle"
        fontSize={fs}
        fontWeight={600}
        fill="#1E293B"
      >
        {yLabel}
        {isLogY ? ' [log₁₀]' : ''}
      </text>

      {/* Series data */}
      {seriesNames.map((sn, si) => {
        const pts = sn === 'All' ? allPts : allPts.filter((p) => p.g === sn);
        const col = getGroupColor(sn, si);

        // Group by unique X for line profile
        const xBuckets = new Map<number, number[]>();
        for (const p of pts) {
          const arr = xBuckets.get(p.x) ?? [];
          arr.push(p.y);
          xBuckets.set(p.x, arr);
        }
        const agg = Array.from(xBuckets.entries())
          .sort(([a], [b]) => a - b)
          .map(([xv, yvs]) => {
            const d = describe(yvs);
            return {
              x: xv,
              center: cfg.showMean || !cfg.showMedian ? d.mean : d.median,
              err: errorHalfWidth(yvs, cfg.errorBarType),
              n: yvs.length,
            };
          });

        // OLS fit on linear space (or log-transformed space if axes are log)
        const fit = cfg.showFittedCurve
          ? fitSimpleOls(
              pts.map((p) => (isLogX ? Math.log10(p.x) : p.x)),
              pts.map((p) => (isLogY ? Math.log10(p.y) : p.y))
            )
          : null;

        let fitLine: React.ReactNode = null;
        if (fit) {
          const fx1 = Math.min(...pts.map((p) => p.x));
          const fx2 = Math.max(...pts.map((p) => p.x));
          const tx1 = isLogX ? Math.log10(fx1) : fx1;
          const tx2 = isLogX ? Math.log10(fx2) : fx2;
          const py1 = isLogY ? Math.pow(10, fit.intercept + fit.slope * tx1) : fit.intercept + fit.slope * tx1;
          const py2 = isLogY ? Math.pow(10, fit.intercept + fit.slope * tx2) : fit.intercept + fit.slope * tx2;
          fitLine = (
            <g>
              <line
                x1={xMap(fx1)}
                y1={Math.max(py, Math.min(py + ph, yMap(py1)))}
                x2={xMap(fx2)}
                y2={Math.max(py, Math.min(py + ph, yMap(py2)))}
                stroke={col}
                strokeWidth={1.8}
                strokeDasharray={renderer === 'mapped_line' ? '5,4' : undefined}
              />
              {seriesNames.length <= 3 && (
                <text
                  x={px + pw - 6}
                  y={py + 14 + si * 14}
                  textAnchor="end"
                  fontSize={fs - 2.2}
                  fill={col}
                  fontWeight={600}
                >
                  {seriesNames.length > 1 ? `${getGroupLabel(sn)}: ` : ''}R² = {fit.r2.toFixed(3)}
                </text>
              )}
            </g>
          );
        }

        return (
          <g key={`ser_${sn}`}>
            {renderer === 'mapped_line' && agg.length >= 2 && (
              <path
                d={`M ${agg.map((a) => `${xMap(a.x).toFixed(1)},${yMap(a.center).toFixed(1)}`).join(' L ')}`}
                fill="none"
                stroke={col}
                strokeWidth={2.2}
              />
            )}
            {renderer === 'mapped_line' &&
              agg.map((a) => (
                <g key={`ag_${sn}_${a.x}`}>
                  {cfg.errorBarType !== 'none' && a.err > 0 && (() => {
                    const lowerPos = !isLogY || a.center - a.err > 0;
                    const yTop = yMap(Math.min(yHi, a.center + a.err));
                    const yBot = lowerPos ? yMap(Math.max(yLo, a.center - a.err)) : yMap(a.center);
                    return (
                      <g stroke={col} strokeWidth={1.25}>
                        <line x1={xMap(a.x)} x2={xMap(a.x)} y1={yTop} y2={yBot} />
                        <line x1={xMap(a.x) - 4} x2={xMap(a.x) + 4} y1={yTop} y2={yTop} />
                        {lowerPos && <line x1={xMap(a.x) - 4} x2={xMap(a.x) + 4} y1={yBot} y2={yBot} />}
                      </g>
                    );
                  })()}
                  <circle cx={xMap(a.x)} cy={yMap(a.center)} r={4.2} fill={col} stroke="#FFFFFF" strokeWidth={1.2} />
                </g>
              ))}
            {fitLine}
            {cfg.showPoints &&
              pts.map((p, pi) => (
                <circle
                  key={`sp_${sn}_${p.rowIndex}_${pi}`}
                  cx={xMap(p.x)}
                  cy={yMap(p.y)}
                  r={renderer === 'mapped_line' ? 2.6 : 4}
                  fill={col}
                  fillOpacity={renderer === 'mapped_line' ? 0.45 : 0.85}
                  stroke="#FFFFFF"
                  strokeWidth={0.7}
                />
              ))}
          </g>
        );
      })}
      {lineClippedLogLowerErr && (
        <text x={px} y={H - 8} fontSize={fs - 2.6} fill="#64748B">
          Lower log₁₀ error whisker ≤ 0 omitted (upper shown)
        </text>
      )}
    </g>
  );
};
