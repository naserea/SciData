/**
 * Publication-Quality SVG Visualisations for the Membrane Library & Optimisation Engine.
 *
 * Includes:
 *  1. MembraneScreeningSvg — Bar (incl. Classic Framed 12-Membrane style with angled labels,
 *     family colour coding & black bar strokes), Box, Violin (KDE), and Replicate Strip /
 *     Mean ± Error Point-Range plots. Retains individual experimental observations and
 *     explicitly states error-bar type (SD, SEM, 95% CI).
 *  2. ConcentrationCurveSvg — Observed means ± error bars, raw replicate points, fitted
 *     polynomial / nonlinear curve, 95% CI/PI ribbon, distinct markers for Observed Maximum
 *     vs Model-Predicted Optimum, and over-concentration region annotation.
 *  3. MembraneRankingSvg — Horizontal composite desirability / weighted score chart with
 *     CLD grouping & Pareto indicators.
 *  4. TernaryMixtureSvg — 3-component equilateral simplex contour heatmap + iso-contours +
 *     experimental points + Scheffé predicted optimal blend marker.
 *  5. PredVsActualSvg — Predicted vs. Actual response diagnostic plot with 45° identity line.
 */

import React from 'react';
import type { ScreeningGroupSummary } from '../../core/membrane/membraneStats';
import type {
  ConcModelFit,
  ConcentrationAnalysisResult,
  RankedMembraneRow,
  ScheffeModelFit,
} from '../../core/membrane/membraneModels';

export type MembranePlotKind = 'bar' | 'box' | 'violin' | 'replicate' | 'point_range';
export type ErrorBarKind = 'sd' | 'sem' | 'ci95';

function niceTicks(minVal: number, maxVal: number, count = 5): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 50, 100];
  if (Math.abs(maxVal - minVal) < 1e-12) return [minVal];
  const rawStep = (maxVal - minVal) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = norm <= 1 ? mag : norm <= 2 ? 2 * mag : norm <= 5 ? 5 * mag : 10 * mag;
  const start = Math.floor(minVal / step) * step;
  const out: number[] = [];
  for (let v = start; v <= maxVal + step * 0.5; v += step) {
    out.push(Number(v.toPrecision(10)));
    if (out.length > 14) break;
  }
  return out;
}

function fmtTick(v: number): string {
  if (Math.abs(v) >= 1e5 || (Math.abs(v) > 0 && Math.abs(v) < 1e-3)) return v.toExponential(1);
  if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
  return v.toFixed(Math.abs(v) < 10 ? 2 : 1);
}

function deterministicJitter(groupIdx: number, ptIdx: number, count: number, halfWidth: number): number {
  if (count <= 1) return 0;
  // Deterministic symmetric van der Corput / golden-ratio jitter for reproducible SVG exports
  const frac = ((ptIdx * 0.61803398875 + groupIdx * 0.271828) % 1) - 0.5;
  return frac * 2 * halfWidth;
}

// ---------------------------------------------------------------------------
// 1. Comparative Screening Chart (Bar / Box / Violin / Replicate / Point-Range)
// ---------------------------------------------------------------------------

export interface MembraneScreeningSvgProps {
  groups: ScreeningGroupSummary[];
  plotKind: MembranePlotKind;
  errorBarMode: ErrorBarKind;
  showPoints: boolean;
  showCld: boolean;
  classicFrame?: boolean;
  title: string;
  xLabel: string;
  yLabel: string;
  yUnit?: string;
  showLegend?: boolean;
  fontFamily?: 'sans' | 'serif';
  width?: number;
  height?: number;
  svgRef?: React.Ref<SVGSVGElement>;
}

export const MembraneScreeningSvg: React.FC<MembraneScreeningSvgProps> = ({
  groups,
  plotKind,
  errorBarMode,
  showPoints,
  showCld,
  classicFrame = true,
  title,
  xLabel,
  yLabel,
  yUnit,
  showLegend = true,
  fontFamily = 'serif',
  width = 960,
  height = 460,
  svgRef,
}) => {
  const font =
    fontFamily === 'serif'
      ? 'Georgia, "Times New Roman", Cambria, serif'
      : 'ui-sans-serif, system-ui, -apple-system, sans-serif';
  const errLabel = errorBarMode === 'sd' ? 'Mean ± SD' : errorBarMode === 'sem' ? 'Mean ± SEM' : 'Mean ± 95% CI';

  if (groups.length === 0) {
    return (
      <svg
        ref={svgRef}
        role="img"
        aria-label={title || 'Membrane screening chart'}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto bg-white"
      >
        <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
        <text x={width / 2} y={height / 2} textAnchor="middle" fill="#64748b" fontSize={13}>
          No numeric experimental measurements mapped for membrane comparison yet.
        </text>
      </svg>
    );
  }

  const getErr = (g: ScreeningGroupSummary): number => {
    if (g.stats.n < 2) return 0;
    if (errorBarMode === 'sd') return g.stats.sd;
    if (errorBarMode === 'sem') return g.stats.sem;
    return Math.max(0, g.stats.ci95High - g.stats.mean);
  };

  const allValues: number[] = [];
  for (const g of groups) {
    const e = getErr(g);
    allValues.push(g.stats.mean + e, g.stats.mean - e, ...g.values);
  }
  const rawMax = Math.max(...allValues, 0);
  const rawMin = Math.min(...allValues, 0);
  const isPct = (yUnit ?? '').includes('%') || /recovery|efficiency|\(%\)/i.test(yLabel);

  const yMin = plotKind === 'bar' && rawMin >= 0 ? 0 : Math.min(0, rawMin * 1.08);
  const topPad = showCld ? 1.15 : 1.08;
  const yMax =
    isPct && rawMax <= 100 && rawMax >= 35
      ? showCld && rawMax > 88
        ? Math.ceil((rawMax * 1.14) / 10) * 10
        : 100
      : rawMax > 0
      ? rawMax * topPad
      : 10;

  const ticks = niceTicks(yMin, yMax, 5).filter((t) => t >= yMin - 1e-9 && t <= yMax * 1.02);
  const yLo = ticks.length > 0 ? Math.min(yMin, ticks[0]) : yMin;
  const yHi = ticks.length > 0 ? Math.max(yMax, ticks[ticks.length - 1]) : yMax;

  const angleLabels = groups.length > 5 || groups.some((g) => g.label.length > 8);
  const padL = 78;
  const padR = 28;
  const padT = title ? 48 : 24;
  const padB = angleLabels ? 112 : 76;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const yScale = (v: number) => padT + plotH - ((v - yLo) / Math.max(1e-12, yHi - yLo)) * plotH;
  const stepX = plotW / groups.length;
  const barW = Math.min(46, Math.max(12, stepX * 0.58));

  const yAxisText = yUnit && !yLabel.includes(yUnit) ? `${yLabel} (${yUnit})` : yLabel;
  const baseLineY = yScale(Math.max(yLo, 0));

  // Build concise family legend from unique colors present
  const colorSet = new Map<string, string>();
  for (const g of groups) {
    if (colorSet.has(g.color)) continue;
    if (g.color === '#7cb9cc') colorSet.set(g.color, 'AG series');
    else if (g.color === '#a4c0a8') colorSet.set(g.color, 'AG/ST series');
    else if (g.color === '#e26b68') colorSet.set(g.color, 'AG/PA series');
    else if (g.color === '#4674a6') colorSet.set(g.color, 'DES1 / DES');
    else if (g.color === '#7c5ea8') colorSet.set(g.color, 'DES3');
    else if (g.isDes) colorSet.set(g.color, 'DES-modified');
    else colorSet.set(g.color, 'Custom');
  }
  const legendEntries = Array.from(colorSet.entries());

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={title || 'Membrane comparative chart'}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white select-none"
      style={{ fontFamily: font }}
    >
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />

      {/* Title */}
      {title && (
        <text
          x={padL + plotW / 2}
          y={24}
          textAnchor="middle"
          fontSize={14}
          fontWeight={700}
          fill="#0f172a"
        >
          {title}
        </text>
      )}
      <text
        x={padL + plotW / 2}
        y={title ? 39 : 16}
        textAnchor="middle"
        fontSize={10}
        fill="#475569"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {plotKind === 'bar' || plotKind === 'point_range'
          ? `Error bars: ${errLabel}${showPoints ? ' · Individual replicate points overlaid' : ''}`
          : plotKind === 'box'
          ? 'Box: Q1–Q3 (IQR), line: median, diamond: mean, whiskers: 1.5×IQR · Replicates shown'
          : plotKind === 'violin'
          ? 'Violin: Gaussian KDE distribution, bar: IQR, dot: median · Replicates shown'
          : `Individual experimental replicates · Horizontal bar: mean (${errLabel})`}
      </text>

      {/* Subtle horizontal grid (only if not classic journal frame) */}
      {!classicFrame &&
        ticks.map((tk) => (
          <line
            key={`g_${tk}`}
            x1={padL}
            x2={padL + plotW}
            y1={yScale(tk)}
            y2={yScale(tk)}
            stroke="#e2e8f0"
            strokeWidth={0.8}
          />
        ))}

      {/* Zero baseline if negative values exist */}
      {yLo < 0 && (
        <line
          x1={padL}
          x2={padL + plotW}
          y1={yScale(0)}
          y2={yScale(0)}
          stroke="#64748b"
          strokeWidth={0.9}
          strokeDasharray="4,3"
        />
      )}

      {/* Groups */}
      {groups.map((g, i) => {
        const cx = padL + stepX * (i + 0.5);
        const err = getErr(g);
        const topVal =
          plotKind === 'bar' || plotKind === 'point_range'
            ? Math.max(g.stats.mean + err, showPoints ? g.stats.max : g.stats.mean + err)
            : g.stats.max;

        return (
          <g key={g.label}>
            {/* BAR PLOT */}
            {plotKind === 'bar' && (
              <>
                <rect
                  x={cx - barW / 2}
                  y={Math.min(yScale(g.stats.mean), baseLineY)}
                  width={barW}
                  height={Math.max(0.5, Math.abs(baseLineY - yScale(g.stats.mean)))}
                  fill={g.color}
                  stroke="#111827"
                  strokeWidth={classicFrame ? 1.4 : 1.0}
                />
                {g.stats.n >= 2 && err > 0 && (
                  <g stroke="#111827" strokeWidth={1.35}>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yScale(g.stats.mean - err)}
                      y2={yScale(g.stats.mean + err)}
                    />
                    <line
                      x1={cx - Math.min(8, barW * 0.28)}
                      x2={cx + Math.min(8, barW * 0.28)}
                      y1={yScale(g.stats.mean + err)}
                      y2={yScale(g.stats.mean + err)}
                    />
                    <line
                      x1={cx - Math.min(8, barW * 0.28)}
                      x2={cx + Math.min(8, barW * 0.28)}
                      y1={yScale(g.stats.mean - err)}
                      y2={yScale(g.stats.mean - err)}
                    />
                  </g>
                )}
              </>
            )}

            {/* BOX PLOT */}
            {plotKind === 'box' && (() => {
              const s = [...g.values].sort((a, b) => a - b);
              const loFence = g.stats.q1 - 1.5 * g.stats.iqr;
              const hiFence = g.stats.q3 + 1.5 * g.stats.iqr;
              const wLo = s.find((v) => v >= loFence) ?? g.stats.min;
              const wHi = [...s].reverse().find((v) => v <= hiFence) ?? g.stats.max;
              const bw = Math.min(38, stepX * 0.52);
              return (
                <g>
                  <line x1={cx} x2={cx} y1={yScale(wLo)} y2={yScale(g.stats.q1)} stroke="#111827" strokeWidth={1.2} />
                  <line x1={cx} x2={cx} y1={yScale(g.stats.q3)} y2={yScale(wHi)} stroke="#111827" strokeWidth={1.2} />
                  <line x1={cx - bw * 0.28} x2={cx + bw * 0.28} y1={yScale(wLo)} y2={yScale(wLo)} stroke="#111827" strokeWidth={1.2} />
                  <line x1={cx - bw * 0.28} x2={cx + bw * 0.28} y1={yScale(wHi)} y2={yScale(wHi)} stroke="#111827" strokeWidth={1.2} />
                  <rect
                    x={cx - bw / 2}
                    y={yScale(g.stats.q3)}
                    width={bw}
                    height={Math.max(1.5, yScale(g.stats.q1) - yScale(g.stats.q3))}
                    fill={g.color}
                    fillOpacity={0.82}
                    stroke="#111827"
                    strokeWidth={1.2}
                  />
                  <line
                    x1={cx - bw / 2}
                    x2={cx + bw / 2}
                    y1={yScale(g.stats.median)}
                    y2={yScale(g.stats.median)}
                    stroke="#0f172a"
                    strokeWidth={2}
                  />
                  {/* Mean diamond */}
                  <polygon
                    points={`${cx},${yScale(g.stats.mean) - 4} ${cx + 4},${yScale(g.stats.mean)} ${cx},${yScale(g.stats.mean) + 4} ${cx - 4},${yScale(g.stats.mean)}`}
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth={1.2}
                  />
                </g>
              );
            })()}

            {/* VIOLIN PLOT (Gaussian KDE) */}
            {plotKind === 'violin' && (() => {
              const vals = g.values;
              const halfMax = Math.min(26, stepX * 0.36);
              if (vals.length >= 2 && g.stats.sd > 1e-12) {
                const bw = Math.max(1e-6, 1.06 * g.stats.sd * Math.pow(vals.length, -0.2));
                const lo = Math.max(yLo, g.stats.min - bw * 1.5);
                const hi = Math.min(yHi, g.stats.max + bw * 1.5);
                const steps = 28;
                const pts: { y: number; d: number }[] = [];
                let maxD = 0;
                for (let k = 0; k <= steps; k++) {
                  const yv = lo + ((hi - lo) * k) / steps;
                  let dens = 0;
                  for (const x of vals) {
                    const u = (yv - x) / bw;
                    dens += Math.exp(-0.5 * u * u);
                  }
                  if (dens > maxD) maxD = dens;
                  pts.push({ y: yScale(yv), d: dens });
                }
                const right = pts.map((p) => `${(cx + (p.d / maxD) * halfMax).toFixed(1)},${p.y.toFixed(1)}`);
                const left = [...pts].reverse().map((p) => `${(cx - (p.d / maxD) * halfMax).toFixed(1)},${p.y.toFixed(1)}`);
                return (
                  <g>
                    <path
                      d={`M ${right[0]} L ${right.join(' L ')} L ${left.join(' L ')} Z`}
                      fill={g.color}
                      fillOpacity={0.72}
                      stroke="#111827"
                      strokeWidth={1.1}
                    />
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yScale(g.stats.q1)}
                      y2={yScale(g.stats.q3)}
                      stroke="#0f172a"
                      strokeWidth={3.5}
                      strokeLinecap="round"
                    />
                    <circle cx={cx} cy={yScale(g.stats.median)} r={2.8} fill="#ffffff" stroke="#0f172a" strokeWidth={1.1} />
                  </g>
                );
              }
              return (
                <circle cx={cx} cy={yScale(g.stats.mean)} r={4} fill={g.color} stroke="#111827" strokeWidth={1.2} />
              );
            })()}

            {/* POINT-RANGE (Mean ± SD / SEM / 95% CI) */}
            {(plotKind === 'point_range' || plotKind === 'replicate') && (
              <g>
                {g.stats.n >= 2 && err > 0 && (
                  <g stroke="#0f172a" strokeWidth={1.4}>
                    <line x1={cx} x2={cx} y1={yScale(g.stats.mean - err)} y2={yScale(g.stats.mean + err)} />
                    <line x1={cx - 7} x2={cx + 7} y1={yScale(g.stats.mean + err)} y2={yScale(g.stats.mean + err)} />
                    <line x1={cx - 7} x2={cx + 7} y1={yScale(g.stats.mean - err)} y2={yScale(g.stats.mean - err)} />
                  </g>
                )}
                {plotKind === 'point_range' ? (
                  <circle cx={cx} cy={yScale(g.stats.mean)} r={5.2} fill={g.color} stroke="#0f172a" strokeWidth={1.4} />
                ) : (
                  <line
                    x1={cx - Math.min(18, stepX * 0.28)}
                    x2={cx + Math.min(18, stepX * 0.28)}
                    y1={yScale(g.stats.mean)}
                    y2={yScale(g.stats.mean)}
                    stroke="#0f172a"
                    strokeWidth={2.4}
                  />
                )}
              </g>
            )}

            {/* INDIVIDUAL EXPERIMENTAL REPLICATE DOTS (always shown for replicate plot, or when showPoints=true) */}
            {(showPoints || plotKind === 'replicate') &&
              g.values.map((v, pi) => {
                const jx = cx + deterministicJitter(i, pi, g.values.length, Math.min(11, barW * 0.28));
                return (
                  <circle
                    key={`p_${i}_${pi}`}
                    cx={jx}
                    cy={yScale(v)}
                    r={plotKind === 'replicate' ? 3.8 : 2.6}
                    fill={plotKind === 'replicate' ? g.color : '#0f172a'}
                    fillOpacity={plotKind === 'replicate' ? 0.9 : 0.72}
                    stroke="#ffffff"
                    strokeWidth={0.7}
                  >
                    <title>{`${g.label} · row #${g.rowIndices[pi] ?? pi + 1}: ${v.toFixed(3)}`}</title>
                  </circle>
                );
              })}

            {/* Compact Letter Display (CLD) */}
            {showCld && g.cld && (
              <text
                x={cx}
                y={Math.max(padT + 11, yScale(topVal) - 7)}
                textAnchor="middle"
                fontSize={10}
                fontWeight={700}
                fill="#1e293b"
                fontFamily="ui-sans-serif, system-ui, sans-serif"
              >
                {g.cld}
              </text>
            )}

            {/* X-axis tick label */}
            {angleLabels ? (
              <text
                x={cx}
                y={padT + plotH + 14}
                textAnchor="end"
                fontSize={11.5}
                fill="#0f172a"
                transform={`rotate(-40 ${cx} ${padT + plotH + 14})`}
              >
                {g.label}
              </text>
            ) : (
              <text
                x={cx}
                y={padT + plotH + 19}
                textAnchor="middle"
                fontSize={11.5}
                fill="#0f172a"
              >
                {g.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Axes / Classic 4-sided publication frame */}
      {classicFrame ? (
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="#162816"
          strokeWidth={1.7}
        />
      ) : (
        <>
          <line x1={padL} x2={padL} y1={padT} y2={padT + plotH} stroke="#111827" strokeWidth={1.4} />
          <line x1={padL} x2={padL + plotW} y1={padT + plotH} y2={padT + plotH} stroke="#111827" strokeWidth={1.4} />
        </>
      )}

      {/* Y-axis ticks & labels */}
      {ticks.map((tk) => (
        <g key={`yt_${tk}`}>
          <line x1={padL - 5} x2={padL} y1={yScale(tk)} y2={yScale(tk)} stroke="#162816" strokeWidth={1.2} />
          <text x={padL - 10} y={yScale(tk) + 4} textAnchor="end" fontSize={12} fill="#0f172a">
            {fmtTick(tk)}
          </text>
        </g>
      ))}

      {/* Axis Titles */}
      <text
        x={22}
        y={padT + plotH / 2}
        textAnchor="middle"
        fontSize={13}
        fontWeight={700}
        fill="#0f172a"
        transform={`rotate(-90 22 ${padT + plotH / 2})`}
      >
        {yAxisText}
      </text>
      <text
        x={padL + plotW / 2}
        y={height - 16}
        textAnchor="middle"
        fontSize={13}
        fontWeight={700}
        fill="#0f172a"
      >
        {xLabel}
      </text>

      {/* Clean inline family legend (top-right inside/above plot) */}
      {showLegend && legendEntries.length > 1 && legendEntries.length <= 6 && (
        <g fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize={9.5}>
          {legendEntries.map(([color, label], idx) => {
            const lx = padL + 10 + idx * 104;
            const ly = height - 4;
            return (
              <g key={color} transform={`translate(${lx}, ${ly - 2})`}>
                <rect x={0} y={-8} width={9} height={9} fill={color} stroke="#111827" strokeWidth={0.8} />
                <text x={13} y={0} fill="#334155">
                  {label}
                </text>
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
};

// ---------------------------------------------------------------------------
// 2. Total Membrane % / DES Concentration Regression Curve
// ---------------------------------------------------------------------------

export interface ConcentrationCurveSvgProps {
  analysis: ConcentrationAnalysisResult;
  model: ConcModelFit;
  errorBarMode: ErrorBarKind;
  showPoints: boolean;
  showCiBand: boolean;
  showPiBand?: boolean;
  title: string;
  xLabel: string;
  yLabel: string;
  width?: number;
  height?: number;
  svgRef?: React.Ref<SVGSVGElement>;
}

export const ConcentrationCurveSvg: React.FC<ConcentrationCurveSvgProps> = ({
  analysis,
  model,
  errorBarMode,
  showPoints,
  showCiBand,
  showPiBand = false,
  title,
  xLabel,
  yLabel,
  width = 860,
  height = 420,
  svgRef,
}) => {
  const padL = 74;
  const padR = 30;
  const padT = 50;
  const padB = 64;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const xSpan = Math.max(1e-9, analysis.maxX - analysis.minX);
  const xLo = analysis.minX - xSpan * 0.06;
  const xHi = analysis.maxX + xSpan * 0.06;

  const getErr = (s: ConcentrationAnalysisResult['levels'][number]['stats']) => {
    if (s.n < 2) return 0;
    if (errorBarMode === 'sd') return s.sd;
    if (errorBarMode === 'sem') return s.sem;
    return Math.max(0, s.ci95High - s.mean);
  };

  const yVals: number[] = [];
  for (const lv of analysis.levels) {
    const e = getErr(lv.stats);
    yVals.push(lv.stats.mean - e, lv.stats.mean + e, ...lv.values);
  }
  for (const pt of model.curve) {
    yVals.push(pt.yHat);
    if (showCiBand && Number.isFinite(pt.ciLow) && Number.isFinite(pt.ciHigh)) {
      yVals.push(pt.ciLow, pt.ciHigh);
    }
    if (showPiBand && Number.isFinite(pt.piLow) && Number.isFinite(pt.piHigh)) {
      yVals.push(pt.piLow, pt.piHigh);
    }
  }
  const finiteY = yVals.filter((v) => Number.isFinite(v));
  const rMin = Math.min(...finiteY);
  const rMax = Math.max(...finiteY);
  const yPad = Math.max(1e-3, (rMax - rMin) * 0.12);
  const yTicks = niceTicks(rMin - yPad, rMax + yPad, 5);
  const yLo = yTicks[0] ?? rMin - yPad;
  const yHi = yTicks[yTicks.length - 1] ?? rMax + yPad;
  const xTicks = niceTicks(analysis.minX, analysis.maxX, Math.min(8, Math.max(4, analysis.distinctLevels)));

  const xS = (x: number) => padL + ((x - xLo) / (xHi - xLo)) * plotW;
  const yS = (y: number) => padT + plotH - ((y - yLo) / Math.max(1e-12, yHi - yLo)) * plotH;

  const linePath = model.curve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xS(pt.x).toFixed(1)},${yS(pt.yHat).toFixed(1)}`)
    .join(' ');

  const ciPath =
    showCiBand && model.curve.every((pt) => Number.isFinite(pt.ciLow) && Number.isFinite(pt.ciHigh))
      ? 'M ' +
        model.curve.map((pt) => `${xS(pt.x).toFixed(1)},${yS(pt.ciHigh).toFixed(1)}`).join(' L ') +
        ' L ' +
        [...model.curve]
          .reverse()
          .map((pt) => `${xS(pt.x).toFixed(1)},${yS(pt.ciLow).toFixed(1)}`)
          .join(' L ') +
        ' Z'
      : '';

  const piPath =
    showPiBand && model.curve.every((pt) => Number.isFinite(pt.piLow) && Number.isFinite(pt.piHigh))
      ? 'M ' +
        model.curve.map((pt) => `${xS(pt.x).toFixed(1)},${yS(pt.piHigh).toFixed(1)}`).join(' L ') +
        ' L ' +
        [...model.curve]
          .reverse()
          .map((pt) => `${xS(pt.x).toFixed(1)},${yS(pt.piLow).toFixed(1)}`)
          .join(' L ') +
        ' Z'
      : '';

  const overRegions = analysis.regions.filter((r) => r.kind === 'over_concentration');
  const errName = errorBarMode === 'sd' ? 'SD' : errorBarMode === 'sem' ? 'SEM' : '95% CI';

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={title}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white select-none"
      style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}
    >
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />

      <text x={padL + plotW / 2} y={22} textAnchor="middle" fontSize={13.5} fontWeight={700} fill="#0f172a">
        {title}
      </text>
      <text x={padL + plotW / 2} y={38} textAnchor="middle" fontSize={10} fill="#475569">
        {`${model.label} · R² = ${model.r2.toFixed(4)} · Adj R² = ${model.adjR2.toFixed(4)}${
          model.predR2 !== null ? ` · Pred R² = ${model.predR2.toFixed(4)}` : ''
        } · Error bars: Mean ± ${errName}`}
      </text>

      {/* Shaded over-concentration zone if detected */}
      {overRegions.map((reg, idx) => (
        <rect
          key={`ov_${idx}`}
          x={xS(reg.fromX)}
          y={padT}
          width={Math.max(1, xS(reg.toX) - xS(reg.fromX))}
          height={plotH}
          fill="#fef2f2"
          fillOpacity={0.85}
        />
      ))}

      {/* Gridlines */}
      {yTicks.map((t) => (
        <line key={`gy_${t}`} x1={padL} x2={padL + plotW} y1={yS(t)} y2={yS(t)} stroke="#e2e8f0" strokeWidth={0.8} />
      ))}

      {/* 95% PI & CI ribbons */}
      {piPath && <path d={piPath} fill="#93c5fd" fillOpacity={0.14} stroke="#93c5fd" strokeWidth={0.6} strokeDasharray="3,3" />}
      {ciPath && <path d={ciPath} fill="#2563eb" fillOpacity={0.14} stroke="none" />}

      {/* Fitted regression curve */}
      <path d={linePath} fill="none" stroke="#1d4ed8" strokeWidth={2.2} />

      {/* Observed level means + error bars + individual points */}
      {analysis.levels.map((lv, li) => {
        const cx = xS(lv.level);
        const e = getErr(lv.stats);
        return (
          <g key={`lv_${lv.level}`}>
            {lv.stats.n >= 2 && e > 0 && (
              <g stroke="#0f172a" strokeWidth={1.3}>
                <line x1={cx} x2={cx} y1={yS(lv.stats.mean - e)} y2={yS(lv.stats.mean + e)} />
                <line x1={cx - 5} x2={cx + 5} y1={yS(lv.stats.mean + e)} y2={yS(lv.stats.mean + e)} />
                <line x1={cx - 5} x2={cx + 5} y1={yS(lv.stats.mean - e)} y2={yS(lv.stats.mean - e)} />
              </g>
            )}
            {showPoints &&
              lv.values.map((v, pi) => (
                <circle
                  key={`rp_${li}_${pi}`}
                  cx={cx + deterministicJitter(li, pi, lv.values.length, 4.5)}
                  cy={yS(v)}
                  r={2.8}
                  fill="#475569"
                  fillOpacity={0.7}
                  stroke="#ffffff"
                  strokeWidth={0.6}
                >
                  <title>{`x = ${lv.level}, row #${lv.rowIndices[pi]}: ${v.toFixed(3)}`}</title>
                </circle>
              ))}
            <circle cx={cx} cy={yS(lv.stats.mean)} r={4.6} fill="#0f172a" stroke="#ffffff" strokeWidth={1.2} />
          </g>
        );
      })}

      {/* Marker: Experimentally Observed Maximum (emerald ring) */}
      <g>
        <line
          x1={xS(analysis.observedBest.x)}
          x2={xS(analysis.observedBest.x)}
          y1={padT}
          y2={padT + plotH}
          stroke="#059669"
          strokeWidth={1.1}
          strokeDasharray="3,3"
        />
        <circle
          cx={xS(analysis.observedBest.x)}
          cy={yS(analysis.observedBest.mean)}
          r={8}
          fill="none"
          stroke="#059669"
          strokeWidth={2}
        />
      </g>

      {/* Marker: Model-Predicted Interpolated Optimum (amber diamond) */}
      <g>
        <polygon
          points={`${xS(model.predictedOptimumX)},${yS(model.predictedOptimumY) - 7} ${xS(model.predictedOptimumX) + 7},${yS(model.predictedOptimumY)} ${xS(model.predictedOptimumX)},${yS(model.predictedOptimumY) + 7} ${xS(model.predictedOptimumX) - 7},${yS(model.predictedOptimumY)}`}
          fill="#d97706"
          stroke="#ffffff"
          strokeWidth={1.3}
        />
      </g>

      {/* Frame */}
      <rect x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke="#1e293b" strokeWidth={1.4} />

      {/* Ticks */}
      {yTicks.map((t) => (
        <g key={`ty_${t}`}>
          <line x1={padL - 4} x2={padL} y1={yS(t)} y2={yS(t)} stroke="#1e293b" strokeWidth={1} />
          <text x={padL - 8} y={yS(t) + 3.5} textAnchor="end" fontSize={10.5} fill="#0f172a">
            {fmtTick(t)}
          </text>
        </g>
      ))}
      {xTicks.map((t) => (
        <g key={`tx_${t}`}>
          <line x1={xS(t)} x2={xS(t)} y1={padT + plotH} y2={padT + plotH + 4} stroke="#1e293b" strokeWidth={1} />
          <text x={xS(t)} y={padT + plotH + 17} textAnchor="middle" fontSize={10.5} fill="#0f172a">
            {fmtTick(t)}
          </text>
        </g>
      ))}

      {/* Axis labels */}
      <text x={padL + plotW / 2} y={height - 24} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#0f172a">
        {xLabel}
      </text>
      <text
        x={20}
        y={padT + plotH / 2}
        textAnchor="middle"
        fontSize={11.5}
        fontWeight={600}
        fill="#0f172a"
        transform={`rotate(-90 20 ${padT + plotH / 2})`}
      >
        {yLabel}
      </text>

      {/* Compact legend row at bottom */}
      <g fontSize={9.5} fill="#334155" transform={`translate(${padL}, ${height - 6})`}>
        <circle cx={6} cy={-3} r={3.5} fill="#0f172a" />
        <text x={14} y={0}>Observed mean</text>

        <line x1={110} x2={128} y1={-3} y2={-3} stroke="#1d4ed8" strokeWidth={2.2} />
        <text x={133} y={0}>Fitted model</text>

        <circle cx={218} cy={-3} r={5} fill="none" stroke="#059669" strokeWidth={1.8} />
        <text x={227} y={0}>{`Observed max (${analysis.observedBest.x})`}</text>

        <polygon points="365,-8 370,-3 365,2 360,-3" fill="#d97706" />
        <text x={375} y={0}>{`Predicted opt. (${model.predictedOptimumX.toFixed(2)})`}</text>

        {overRegions.length > 0 && (
          <>
            <rect x={520} y={-8} width={11} height={9} fill="#fef2f2" stroke="#fca5a5" strokeWidth={0.8} />
            <text x={535} y={0}>Over-conc. decline</text>
          </>
        )}
      </g>
    </svg>
  );
};

// ---------------------------------------------------------------------------
// 3. Membrane Performance Ranking Chart (Horizontal Desirability Bars)
// ---------------------------------------------------------------------------

export const MembraneRankingSvg: React.FC<{
  rows: RankedMembraneRow[];
  mode: 'desirability' | 'weighted';
  title: string;
  width?: number;
  svgRef?: React.Ref<SVGSVGElement>;
}> = ({ rows, mode, title, width = 840, svgRef }) => {
  const rowH = 29;
  const padL = 148;
  const padR = 110;
  const padT = 46;
  const padB = 40;
  const height = Math.max(220, padT + padB + rows.length * rowH);
  const plotW = width - padL - padR;
  const maxVal = mode === 'desirability' ? 1 : 100;
  const xS = (v: number) => padL + (Math.max(0, Math.min(maxVal, v)) / maxVal) * plotW;

  const ticks = mode === 'desirability' ? [0, 0.2, 0.4, 0.6, 0.8, 1.0] : [0, 20, 40, 60, 80, 100];

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={title}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white select-none"
      style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}
    >
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
      <text x={padL + plotW / 2} y={24} textAnchor="middle" fontSize={13} fontWeight={700} fill="#0f172a">
        {title}
      </text>

      {ticks.map((t) => (
        <g key={`rt_${t}`}>
          <line x1={xS(t)} x2={xS(t)} y1={padT} y2={height - padB} stroke="#e2e8f0" strokeWidth={0.8} />
          <text x={xS(t)} y={height - padB + 15} textAnchor="middle" fontSize={10} fill="#475569">
            {mode === 'desirability' ? t.toFixed(1) : `${t}%`}
          </text>
        </g>
      ))}

      {rows.map((r, i) => {
        const y = padT + i * rowH + 4;
        const bh = rowH - 8;
        const val = mode === 'desirability' ? r.compositeDesirability : r.weightedScore;
        return (
          <g key={r.label}>
            <text x={padL - 10} y={y + bh / 2 + 4} textAnchor="end" fontSize={11} fontWeight={i === 0 ? 700 : 500} fill="#0f172a">
              {`#${r.overallRank}  ${r.label}`}
            </text>
            <rect
              x={padL}
              y={y}
              width={Math.max(1.5, xS(val) - padL)}
              height={bh}
              fill={r.color}
              stroke="#1e293b"
              strokeWidth={1}
            />
            <text x={xS(val) + 6} y={y + bh / 2 + 3.5} fontSize={10} fill="#0f172a" fontFamily="ui-monospace, monospace">
              {mode === 'desirability' ? `D=${val.toFixed(3)}` : `${val.toFixed(1)}%`}
              {r.primaryCld && r.primaryCld !== '—' ? ` [${r.primaryCld}]` : ''}
              {r.isParetoOptimal ? ' ★' : ''}
            </text>
          </g>
        );
      })}

      <rect x={padL} y={padT} width={plotW} height={height - padT - padB} fill="none" stroke="#1e293b" strokeWidth={1.3} />
      <text x={padL + plotW / 2} y={height - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#0f172a">
        {mode === 'desirability'
          ? 'Composite Derringer–Suich Desirability (D)  ·  ★ Pareto-optimal  ·  [letters] Primary CLD'
          : 'Weighted Multi-Response Score (%)  ·  ★ Pareto-optimal  ·  [letters] Primary CLD'}
      </text>
    </svg>
  );
};

// ---------------------------------------------------------------------------
// 4. Ternary Mixture Contour Plot (3-component equilateral simplex)
// ---------------------------------------------------------------------------

function viridisLite(t: number): string {
  const c = Math.max(0, Math.min(1, t));
  // Scientific blue-teal-yellow palette with high legibility
  const stops: [number, number, number][] = [
    [34, 62, 114],
    [41, 128, 152],
    [98, 182, 134],
    [224, 211, 86],
    [217, 107, 67],
  ];
  const pos = c * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const f = pos - i;
  const r = Math.round(stops[i][0] + f * (stops[i + 1][0] - stops[i][0]));
  const g = Math.round(stops[i][1] + f * (stops[i + 1][1] - stops[i][1]));
  const b = Math.round(stops[i][2] + f * (stops[i + 1][2] - stops[i][2]));
  return `rgb(${r},${g},${b})`;
}

export const TernaryMixtureSvg: React.FC<{
  fit: ScheffeModelFit;
  title?: string;
  width?: number;
  height?: number;
  svgRef?: React.Ref<SVGSVGElement>;
}> = ({ fit, title, width = 620, height = 470, svgRef }) => {
  if (fit.components.length !== 3) {
    return (
      <svg ref={svgRef} role="img" aria-label="Ternary mixture plot" viewBox={`0 0 ${width} ${height}`} className="w-full h-auto bg-white">
        <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
        <text x={width / 2} y={height / 2} textAnchor="middle" fontSize={12} fill="#64748b">
          Ternary simplex contour plot requires exactly 3 mixture components (currently {fit.components.length}).
        </text>
      </svg>
    );
  }

  const side = 350;
  const triH = (side * Math.sqrt(3)) / 2;
  const ox = (width - side) / 2 - 20;
  const oy = height - 66;

  // Vertices: A (top), B (bottom-left), C (bottom-right)
  const vA = { x: ox + side / 2, y: oy - triH };
  const vB = { x: ox, y: oy };
  const vC = { x: ox + side, y: oy };
  const toXY = (a: number, b: number, c: number) => ({
    x: a * vA.x + b * vB.x + c * vC.x,
    y: a * vA.y + b * vB.y + c * vC.y,
  });

  // Evaluate fine triangular mesh (N = 24 subdivisions)
  const N = 24;
  const tiles: { pts: string; val: number }[] = [];
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N - i; j++) {
      const k = N - i - j;
      // Upward triangle
      const a1 = i / N, b1 = j / N, c1 = k / N;
      const a2 = (i + 1) / N, b2 = j / N, c2 = (k - 1) / N;
      const a3 = i / N, b3 = (j + 1) / N, c3 = (k - 1) / N;
      const val = fit.predictFraction([(a1 + a2 + a3) / 3, (b1 + b2 + b3) / 3, (c1 + c2 + c3) / 3]);
      if (val < minY) minY = val;
      if (val > maxY) maxY = val;
      const p1 = toXY(a1, b1, c1);
      const p2 = toXY(a2, b2, c2);
      const p3 = toXY(a3, b3, c3);
      tiles.push({ pts: `${p1.x.toFixed(1)},${p1.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)} ${p3.x.toFixed(1)},${p3.y.toFixed(1)}`, val });

      // Downward triangle
      if (j + 1 < N - i) {
        const d1 = toXY((i + 1) / N, j / N, (k - 1) / N);
        const d2 = toXY((i + 1) / N, (j + 1) / N, (k - 2) / N);
        const d3 = toXY(i / N, (j + 1) / N, (k - 1) / N);
        const dv = fit.predictFraction([(3 * i + 2) / (3 * N), (3 * j + 2) / (3 * N), (3 * k - 4) / (3 * N)]);
        if (dv < minY) minY = dv;
        if (dv > maxY) maxY = dv;
        tiles.push({ pts: `${d1.x.toFixed(1)},${d1.y.toFixed(1)} ${d2.x.toFixed(1)},${d2.y.toFixed(1)} ${d3.x.toFixed(1)},${d3.y.toFixed(1)}`, val: dv });
      }
    }
  }

  const span = Math.max(1e-9, maxY - minY);
  const optXY = toXY(
    fit.predictedOptimum.fractions[0],
    fit.predictedOptimum.fractions[1],
    fit.predictedOptimum.fractions[2]
  );

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={title || `Ternary mixture contour: ${fit.responseCol}`}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white select-none"
      style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}
    >
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
      <text x={width / 2} y={24} textAnchor="middle" fontSize={13} fontWeight={700} fill="#0f172a">
        {title || `Scheffé ${fit.order} Mixture Contour — ${fit.responseCol}`}
      </text>
      <text x={width / 2} y={40} textAnchor="middle" fontSize={9.8} fill="#475569">
        {`Σ = ${fit.total} · R² = ${fit.r2.toFixed(4)} · Adj R² = ${fit.adjR2.toFixed(4)} · Predicted opt. ŷ = ${fit.predictedOptimum.predictedY.toFixed(2)}`}
      </text>

      {/* Filled heatmap triangles */}
      {tiles.map((t, idx) => {
        const col = viridisLite((t.val - minY) / span);
        return <polygon key={idx} points={t.pts} fill={col} stroke={col} strokeWidth={0.4} />;
      })}

      {/* 20% internal simplex gridlines */}
      {[0.2, 0.4, 0.6, 0.8].map((f) => {
        const aL = toXY(f, 1 - f, 0), aR = toXY(f, 0, 1 - f);
        const bT = toXY(1 - f, f, 0), bR = toXY(0, f, 1 - f);
        const cT = toXY(1 - f, 0, f), cL = toXY(0, 1 - f, f);
        return (
          <g key={f} stroke="#ffffff" strokeOpacity={0.35} strokeWidth={0.7}>
            <line x1={aL.x} y1={aL.y} x2={aR.x} y2={aR.y} />
            <line x1={bT.x} y1={bT.y} x2={bR.x} y2={bR.y} />
            <line x1={cT.x} y1={cT.y} x2={cL.x} y2={cL.y} />
          </g>
        );
      })}

      {/* Triangle border */}
      <polygon
        points={`${vA.x},${vA.y} ${vB.x},${vB.y} ${vC.x},${vC.y}`}
        fill="none"
        stroke="#0f172a"
        strokeWidth={1.8}
      />

      {/* Vertex labels */}
      <text x={vA.x} y={vA.y - 12} textAnchor="middle" fontSize={11.5} fontWeight={700} fill="#0f172a">
        {`${fit.components[0]} (${fit.total})`}
      </text>
      <text x={vB.x - 6} y={vB.y + 20} textAnchor="middle" fontSize={11.5} fontWeight={700} fill="#0f172a">
        {`${fit.components[1]} (${fit.total})`}
      </text>
      <text x={vC.x + 6} y={vC.y + 20} textAnchor="middle" fontSize={11.5} fontWeight={700} fill="#0f172a">
        {`${fit.components[2]} (${fit.total})`}
      </text>

      {/* Experimental observations */}
      {fit.fitted.map((pt, i) => {
        const xy = toXY(pt.fractions[0], pt.fractions[1], pt.fractions[2]);
        return (
          <circle key={i} cx={xy.x} cy={xy.y} r={4} fill="#ffffff" stroke="#0f172a" strokeWidth={1.5}>
            <title>{`Row #${pt.rowIndex}: obs = ${pt.actual.toFixed(2)}, pred = ${pt.predicted.toFixed(2)}`}</title>
          </circle>
        );
      })}

      {/* Predicted optimal blend (star / diamond) */}
      <polygon
        points={`${optXY.x},${optXY.y - 8} ${optXY.x + 8},${optXY.y} ${optXY.x},${optXY.y + 8} ${optXY.x - 8},${optXY.y}`}
        fill="#dc2626"
        stroke="#ffffff"
        strokeWidth={1.6}
      />

      {/* Colorbar */}
      <g transform={`translate(${width - 82}, ${vA.y + 20})`}>
        {Array.from({ length: 30 }, (_, i) => {
          const frac = 1 - i / 29;
          return <rect key={i} x={0} y={i * 7.5} width={16} height={8} fill={viridisLite(frac)} />;
        })}
        <rect x={0} y={0} width={16} height={225} fill="none" stroke="#1e293b" strokeWidth={0.9} />
        <text x={22} y={8} fontSize={9.5} fill="#0f172a">{fmtTick(maxY)}</text>
        <text x={22} y={116} fontSize={9.5} fill="#0f172a">{fmtTick((minY + maxY) / 2)}</text>
        <text x={22} y={225} fontSize={9.5} fill="#0f172a">{fmtTick(minY)}</text>
        <text x={8} y={-8} textAnchor="middle" fontSize={9} fontWeight={600} fill="#334155">ŷ</text>
      </g>

      <text x={width / 2} y={height - 12} textAnchor="middle" fontSize={9.5} fill="#475569">
        ○ Experimental design points  ·  ◆ Model-predicted optimum (requires laboratory confirmation)
      </text>
    </svg>
  );
};

// ---------------------------------------------------------------------------
// 5. Experimental vs. Predicted Response Diagnostic Plot
// ---------------------------------------------------------------------------

export const PredVsActualSvg: React.FC<{
  points: { actual: number; predicted: number; rowIndex?: number }[];
  r2: number;
  rmse: number;
  responseLabel: string;
  title?: string;
  width?: number;
  height?: number;
  svgRef?: React.Ref<SVGSVGElement>;
}> = ({ points, r2, rmse, responseLabel, title, width = 460, height = 360, svgRef }) => {
  const padL = 62;
  const padR = 24;
  const padT = 44;
  const padB = 52;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const all = points.flatMap((p) => [p.actual, p.predicted]).filter((v) => Number.isFinite(v));
  const lo = all.length ? Math.min(...all) : 0;
  const hi = all.length ? Math.max(...all) : 1;
  const pad = Math.max(1e-3, (hi - lo) * 0.08);
  const ticks = niceTicks(lo - pad, hi + pad, 5);
  const vLo = ticks[0] ?? lo - pad;
  const vHi = ticks[ticks.length - 1] ?? hi + pad;
  const xS = (v: number) => padL + ((v - vLo) / Math.max(1e-12, vHi - vLo)) * plotW;
  const yS = (v: number) => padT + plotH - ((v - vLo) / Math.max(1e-12, vHi - vLo)) * plotH;

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={title || 'Predicted vs Actual'}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-auto bg-white select-none"
      style={{ fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}
    >
      <rect x={0} y={0} width={width} height={height} fill="#ffffff" />
      <text x={padL + plotW / 2} y={20} textAnchor="middle" fontSize={12} fontWeight={700} fill="#0f172a">
        {title || `Experimental vs. Predicted — ${responseLabel}`}
      </text>
      <text x={padL + plotW / 2} y={34} textAnchor="middle" fontSize={9.5} fill="#475569">
        {`R² = ${r2.toFixed(4)} · RMSE = ${rmse.toFixed(4)} · n = ${points.length}`}
      </text>

      {ticks.map((t) => (
        <g key={`d_${t}`}>
          <line x1={padL} x2={padL + plotW} y1={yS(t)} y2={yS(t)} stroke="#e2e8f0" strokeWidth={0.7} />
          <line x1={xS(t)} x2={xS(t)} y1={padT} y2={padT + plotH} stroke="#e2e8f0" strokeWidth={0.7} />
          <text x={padL - 7} y={yS(t) + 3.5} textAnchor="end" fontSize={9.5} fill="#334155">{fmtTick(t)}</text>
          <text x={xS(t)} y={padT + plotH + 15} textAnchor="middle" fontSize={9.5} fill="#334155">{fmtTick(t)}</text>
        </g>
      ))}

      {/* 45-degree identity line */}
      <line x1={xS(vLo)} y1={yS(vLo)} x2={xS(vHi)} y2={yS(vHi)} stroke="#dc2626" strokeWidth={1.3} strokeDasharray="4,3" />

      {points.map((p, i) => (
        <circle key={i} cx={xS(p.actual)} cy={yS(p.predicted)} r={4} fill="#1d4ed8" fillOpacity={0.82} stroke="#ffffff" strokeWidth={0.8}>
          <title>{`Row #${p.rowIndex ?? i + 1}: actual = ${p.actual.toFixed(3)}, pred = ${p.predicted.toFixed(3)}`}</title>
        </circle>
      ))}

      <rect x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke="#1e293b" strokeWidth={1.3} />
      <text x={padL + plotW / 2} y={height - 12} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#0f172a">
        {`Experimental ${responseLabel}`}
      </text>
      <text
        x={18}
        y={padT + plotH / 2}
        textAnchor="middle"
        fontSize={10.5}
        fontWeight={600}
        fill="#0f172a"
        transform={`rotate(-90 18 ${padT + plotH / 2})`}
      >
        {`Predicted ${responseLabel}`}
      </text>
    </svg>
  );
};
