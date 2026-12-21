/**
 * Complete Publication-Quality Vector SVG Chart Library for:
 * - Response Surface Methodology (3D Interactive Surface, 2D Contour + Iso-Lines,
 *   Multi-Response Overlay Sweet-Spot, Derringer–Suich Desirability Surface)
 * - Factor Effects & Interactions (Main Effects, Interaction, Pareto |t|, Normal/Half-Normal
 *   Probability of Effects, % Contribution, Coded Coefficients + 95% CI, Perturbation, 3D Cube)
 * - Model Diagnostics (Predicted vs Actual, Residuals vs Predicted, Residuals vs Run Order,
 *   Normal Prob of Residuals, Residual Histogram, Externally Studentised, Cook's D, Leverage, DFFITS)
 * - DOE Design Visualisations (Design-Space & Replicates, Run-Order Randomisation)
 * - Analytical Chemistry & EME (Calibration Suite OLS/WLS/Poly + %Bias, PLS1 VIP + CV, Multi-Analyte EME)
 *
 * 100% pure vector SVG with full ChartStyleConfig & svgRef support for SVG / 300-600 DPI PNG / PDF / ZIP export.
 */

import React from 'react';
import type {
  ChartRendererKind,
  ChartStyleConfig,
  DataTableAsset,
  DatasetRow,
} from '../../core/types';
import {
  fontStackFor,
  formatP,
  formatTick,
  JOURNAL_PRESETS,
  niceTicks,
  PALETTES,
} from '../../core/viz/palettes';
import {
  compositeDesirabilityScore,
  computeEffectsProbCoords,
  type DesirabilityGoal,
  type DoeModelFit,
  type DoeModelOrder,
  fitDoeModel,
  individualDesirability,
} from '../../core/doe/doeEngine';
import {
  type CalibrationWeightMode,
  fitCalibrationSuite,
  fitPls1,
} from '../../core/chem/analyticalChem';
import { autoDetectFactorsAndResponses } from '../../core/viz/sequentialGenerator';
import { normInv } from '../../core/stats/distributions';
import { mean, sd } from '../../core/stats/tests';

interface DoeChartSvgProps {
  renderer: ChartRendererKind;
  table?: DataTableAsset;
  rows: DatasetRow[];
  params: Record<string, unknown>;
  style: ChartStyleConfig;
  precomputedFit?: DoeModelFit | null;
  svgRef?: React.Ref<SVGSVGElement>;
}

/** Viridis-inspired colourblind-safe perceptually smooth ramp [0..1] */
function viridisRamp(tRaw: number): string {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops: [number, number, number][] = [
    [68, 1, 84],
    [59, 82, 139],
    [33, 145, 140],
    [94, 201, 98],
    [253, 231, 37],
  ];
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - idx;
  const r = Math.round(stops[idx][0] + f * (stops[idx + 1][0] - stops[idx][0]));
  const g = Math.round(stops[idx][1] + f * (stops[idx + 1][1] - stops[idx][1]));
  const b = Math.round(stops[idx][2] + f * (stops[idx + 1][2] - stops[idx][2]));
  return `rgb(${r},${g},${b})`;
}

/** Clean scientific blue-teal-amber ramp for 2D contours & 3D surfaces */
function sciSurfaceRamp(tRaw: number, mono = false): string {
  const t = Math.max(0, Math.min(1, tRaw));
  if (mono) {
    const v = Math.round(238 - t * 198);
    return `rgb(${v},${v},${v})`;
  }
  const stops: [number, number, number][] = [
    [23, 63, 128],
    [29, 124, 173],
    [42, 168, 142],
    [164, 206, 94],
    [245, 184, 46],
    [217, 79, 34],
  ];
  const s = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(s));
  const f = s - i;
  const r = Math.round(stops[i][0] + f * (stops[i + 1][0] - stops[i][0]));
  const g = Math.round(stops[i][1] + f * (stops[i + 1][1] - stops[i][1]));
  const b = Math.round(stops[i][2] + f * (stops[i + 1][2] - stops[i][2]));
  return `rgb(${r},${g},${b})`;
}

function emptySvg(
  W: number,
  H: number,
  title: string,
  message: string,
  font: string,
  svgRef?: React.Ref<SVGSVGElement>
) {
  return (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
      <rect width={W} height={H} fill="#FFFFFF" />
      <text x={32} y={38} fontSize={14} fontWeight={600} fill="#0F172A">{title}</text>
      <rect x={32} y={62} width={W - 64} height={H - 96} rx={4} fill="#F8FAFC" stroke="#CBD5E1" strokeDasharray="4 4" />
      <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={12} fill="#64748B">{message}</text>
    </svg>
  );
}

function safeBounds(rawMin: number, rawMax: number, ticks: number[], padFrac = 0.05): [number, number] {
  const span = rawMax - rawMin || Math.abs(rawMin) * 0.2 || 1;
  const lo = Math.min(rawMin - span * padFrac, ticks[0] ?? rawMin);
  const hi = Math.max(rawMax + span * padFrac, ticks[ticks.length - 1] ?? rawMax);
  return hi > lo ? [lo, hi] : [lo - 1, hi + 1];
}

function resolveFit(
  table: DataTableAsset | undefined,
  rows: DatasetRow[],
  params: Record<string, unknown>,
  precomputed?: DoeModelFit | null
): {
  fit: DoeModelFit | null;
  factorCols: string[];
  responseCol: string;
  order: DoeModelOrder;
  xIdx: number;
  yIdx: number;
  zIdx: number;
  coded: boolean;
  heldActual: Record<string, number>;
} {
  const auto = table ? autoDetectFactorsAndResponses(table) : { factorCols: [], responseCols: [], catCols: [] };
  const factorCols =
    Array.isArray(params.factorCols) && params.factorCols.length > 0
      ? (params.factorCols as string[])
      : auto.factorCols;
  const responseCol =
    typeof params.responseCol === 'string' && params.responseCol
      ? params.responseCol
      : auto.responseCols[0] ?? '';
  const order = (typeof params.order === 'string' ? params.order : 'quadratic') as DoeModelOrder;
  const runOrderCol = typeof params.runOrderCol === 'string' && params.runOrderCol ? params.runOrderCol : auto.runOrderCol;
  const coded = Boolean(params.coded);

  const fit =
    precomputed ??
    (factorCols.length >= 1 && responseCol
      ? fitDoeModel(rows, factorCols, responseCol, order, 0.05, runOrderCol) ??
        fitDoeModel(rows, factorCols, responseCol, 'linear', 0.05, runOrderCol)
      : null);

  const fNames = fit ? fit.factors.map((f) => f.name) : factorCols;
  const xFactor = typeof params.xFactor === 'string' ? params.xFactor : fNames[0];
  const yFactor = typeof params.yFactor === 'string' ? params.yFactor : fNames[1] ?? fNames[0];
  const zFactor = typeof params.zFactor === 'string' ? params.zFactor : fNames[2] ?? fNames[0];

  const xIdx = Math.max(0, fNames.indexOf(xFactor));
  let yIdx = Math.max(0, fNames.indexOf(yFactor));
  if (yIdx === xIdx && fNames.length > 1) yIdx = (xIdx + 1) % fNames.length;
  let zIdx = Math.max(0, fNames.indexOf(zFactor));
  if ((zIdx === xIdx || zIdx === yIdx) && fNames.length > 2) {
    zIdx = fNames.findIndex((_, i) => i !== xIdx && i !== yIdx);
  }
  const heldActual =
    params.heldActual && typeof params.heldActual === 'object'
      ? (params.heldActual as Record<string, number>)
      : {};

  return { fit, factorCols: fNames, responseCol, order, xIdx, yIdx, zIdx, coded, heldActual };
}

/** Build marching-squares contour line segments for a 2D scalar grid Z[ny][nx] */
function marchingSquares(
  Z: number[][],
  level: number,
  x0: number,
  y0: number,
  pw: number,
  ph: number
): { x1: number; y1: number; x2: number; y2: number }[] {
  const ny = Z.length - 1;
  const nx = (Z[0]?.length ?? 1) - 1;
  const segs: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const interp = (a: number, b: number) => {
    const d = b - a;
    return Math.abs(d) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, (level - a) / d));
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const v00 = Z[j][i];
      const v10 = Z[j][i + 1];
      const v11 = Z[j + 1][i + 1];
      const v01 = Z[j + 1][i];
      const pts: [number, number][] = [];
      if ((v00 < level) !== (v10 < level)) pts.push([i + interp(v00, v10), j]);
      if ((v10 < level) !== (v11 < level)) pts.push([i + 1, j + interp(v10, v11)]);
      if ((v01 < level) !== (v11 < level)) pts.push([i + interp(v01, v11), j + 1]);
      if ((v00 < level) !== (v01 < level)) pts.push([i, j + interp(v00, v01)]);
      if (pts.length >= 2) {
        const toX = (gx: number) => x0 + (gx / nx) * pw;
        const toY = (gy: number) => y0 + ph - (gy / ny) * ph;
        segs.push({ x1: toX(pts[0][0]), y1: toY(pts[0][1]), x2: toX(pts[1][0]), y2: toY(pts[1][1]) });
      }
    }
  }
  return segs;
}

export const DoeChartSvg: React.FC<DoeChartSvgProps> = ({
  renderer,
  table,
  rows,
  params,
  style,
  precomputedFit,
  svgRef,
}) => {
  const W = style.width || 900;
  const H = style.height || 460;
  const font = fontStackFor(style.font);
  const monoFont = fontStackFor('mono');
  const pal = PALETTES[style.palette]?.colors ?? PALETTES.okabe_ito.colors;
  const axisStroke = JOURNAL_PRESETS[style.preset]?.axisStroke ?? '#1E293B';
  const fs = style.fontSize || 11;
  const isMono = style.palette === 'mono';

  const headerBlock = (title: string, subtitle?: string) => (
    <g>
      <text x={32} y={29} fontSize={fs + 3} fontWeight={600} fill="#0F172A">
        {title.slice(0, 92)}
      </text>
      {subtitle && (
        <text x={32} y={45} fontSize={fs - 1.5} fill="#64748B">
          {subtitle.slice(0, 128)}
        </text>
      )}
    </g>
  );

  // =========================================================================
  // ANALYTICAL CHEMISTRY: Enhanced Calibration Suite (OLS / WLS / Poly + %Bias)
  // =========================================================================
  if (renderer === 'chem_calibration_suite') {
    const xCol = String(params.xCol ?? table?.profiles.find((p) => p.kind === 'continuous')?.name ?? '');
    const yCol = String(
      params.yCol ?? table?.profiles.filter((p) => p.kind === 'continuous')[1]?.name ?? ''
    );
    const weightMode = (params.weightMode as CalibrationWeightMode) || 'none';
    const matrixCol = typeof params.matrixCol === 'string' ? params.matrixCol : '';
    const showPoly = Boolean(params.showPoly);
    const xs: number[] = [];
    const ys: number[] = [];
    const mys: number[] = [];
    for (const r of rows) {
      const xv = r[xCol];
      const yv = r[yCol];
      if (typeof xv === 'number' && typeof yv === 'number' && Number.isFinite(xv) && Number.isFinite(yv)) {
        xs.push(xv);
        ys.push(yv);
        if (matrixCol && typeof r[matrixCol] === 'number') mys.push(r[matrixCol] as number);
      }
    }
    const cal = fitCalibrationSuite(xs, ys, weightMode, {
      matrixYs: mys.length === xs.length && mys.length >= 3 ? mys : undefined,
    });
    if (!cal) {
      return emptySvg(W, H, style.title || 'Calibration Suite', 'Need ≥ 3 paired numeric concentration and signal observations.', font, svgRef);
    }

    const padL = 74;
    const padR = 34;
    const topY = 64;
    const mainH = Math.round((H - 128) * 0.68);
    const gapH = 22;
    const resY = topY + mainH + gapH;
    const resH = H - resY - 48;
    const pw = W - padL - padR;

    const xTicks = niceTicks(Math.min(0, cal.xMin), cal.xMax, 6);
    const [xLo, xHi] = safeBounds(Math.min(0, cal.xMin), cal.xMax, xTicks, 0.04);
    const allY = [...ys, ...(mys.length === xs.length ? mys : [])];
    const yTicks = niceTicks(Math.min(0, ...allY), Math.max(...allY), 5);
    const [yLo, yHi] = safeBounds(Math.min(0, ...allY), Math.max(...allY), yTicks, 0.06);
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo)) * pw;
    const sy = (v: number) => topY + mainH - ((v - yLo) / (yHi - yLo)) * mainH;

    const maxBias = Math.max(18, ...cal.points.map((p) => Math.abs(p.pctBias) * 1.15));
    const syB = (b: number) => resY + resH / 2 - (b / maxBias) * (resH / 2 - 4);

    // Polynomial curve path
    let polyPath = '';
    if (showPoly && cal.polyCoeffs) {
      const [c0, c1, c2] = cal.polyCoeffs;
      const pts: string[] = [];
      for (let i = 0; i <= 40; i++) {
        const xv = cal.xMin + (i / 40) * (cal.xMax - cal.xMin);
        pts.push(`${i === 0 ? 'M' : 'L'}${sx(xv).toFixed(1)},${sy(c0 + c1 * xv + c2 * xv * xv).toFixed(1)}`);
      }
      polyPath = pts.join(' ');
    }

    const wLabel =
      weightMode === 'none' ? 'OLS (unweighted)' : weightMode === 'inv_x' ? 'WLS (1/x)' : weightMode === 'inv_x2' ? 'WLS (1/x²)' : 'WLS (1/y²)';

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `Analytical Calibration Curve: ${yCol} vs ${xCol}`,
          style.subtitle || `${wLabel} · n = ${cal.n} · Mandel linearity p = ${cal.mandelP !== null ? formatP(cal.mandelP) : '—'}`
        )}
        {/* Main plot box */}
        <rect x={padL} y={topY} width={pw} height={mainH} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {style.showGrid &&
          yTicks.map((t) => (
            <line key={`yg${t}`} x1={padL} x2={padL + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" strokeWidth={0.7} />
          ))}
        {style.showGrid &&
          xTicks.map((t) => (
            <line key={`xg${t}`} x1={sx(t)} x2={sx(t)} y1={topY} y2={topY + mainH} stroke="#E2E8F0" strokeWidth={0.7} />
          ))}
        {yTicks.map((t) => (
          <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>
            {formatTick(t)}
          </text>
        ))}
        {/* Linear regression line */}
        <line
          x1={sx(cal.xMin)}
          y1={sy(cal.intercept + cal.slope * cal.xMin)}
          x2={sx(cal.xMax)}
          y2={sy(cal.intercept + cal.slope * cal.xMax)}
          stroke={pal[0]}
          strokeWidth={2}
        />
        {polyPath && <path d={polyPath} fill="none" stroke={pal[2]} strokeWidth={1.8} strokeDasharray="5 3" />}
        {/* Matrix series if provided */}
        {mys.length === xs.length && cal.matrixSlope !== null && (
          <g>
            {xs.map((xv, i) => (
              <rect key={`m${i}`} x={sx(xv) - 3.2} y={sy(mys[i]) - 3.2} width={6.4} height={6.4} fill={pal[1]} opacity={0.85} />
            ))}
          </g>
        )}
        {/* Observed calibration points */}
        {cal.points.map((pt, i) => (
          <circle
            key={`p${i}`}
            cx={sx(pt.x)}
            cy={sy(pt.y)}
            r={4.2}
            fill={pt.within15Pct ? pal[0] : '#DC2626'}
            stroke="#FFFFFF"
            strokeWidth={1}
          />
        ))}
        {/* Equation & LOD/LOQ callout box */}
        {style.showAnnotations && (
          <g transform={`translate(${padL + 14}, ${topY + 12})`}>
            <rect width={275} height={cal.matrixEffectPct !== null ? 72 : 58} rx={3} fill="#F8FAFC" stroke="#CBD5E1" opacity={0.96} />
            <text x={10} y={17} fontSize={fs - 1.6} fontWeight={600} fill="#0F172A" fontFamily={monoFont}>
              y = {cal.slope.toFixed(4)}x {cal.intercept >= 0 ? '+' : '−'} {Math.abs(cal.intercept).toFixed(3)}
            </text>
            <text x={10} y={32} fontSize={fs - 2.2} fill="#334155" fontFamily={monoFont}>
              R² = {cal.r2.toFixed(5)} · s(y/x) = {cal.syx.toFixed(3)}
            </text>
            <text x={10} y={46} fontSize={fs - 2.2} fill="#334155" fontFamily={monoFont}>
              ICH LOD = {cal.lodLoq.ichResidual.lod.toFixed(3)} · LOQ = {cal.lodLoq.ichResidual.loq.toFixed(3)}
            </text>
            {cal.matrixEffectPct !== null && (
              <text x={10} y={60} fontSize={fs - 2.2} fill={pal[1]} fontFamily={monoFont}>
                Matrix Effect = {cal.matrixEffectPct >= 0 ? '+' : ''}{cal.matrixEffectPct.toFixed(2)}% (slope ratio)
              </text>
            )}
          </g>
        )}
        <text
          x={18}
          y={topY + mainH / 2}
          transform={`rotate(-90 18 ${topY + mainH / 2})`}
          textAnchor="middle"
          fontSize={fs - 0.8}
          fontWeight={600}
          fill="#0F172A"
        >
          {style.yLabel || yCol}
        </text>

        {/* Bottom subplot: % Back-calculated concentration bias */}
        <rect x={padL} y={resY} width={pw} height={resH} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1} />
        <rect x={padL} y={syB(15)} width={pw} height={syB(-15) - syB(15)} fill="#ECFDF5" opacity={0.55} />
        <line x1={padL} x2={padL + pw} y1={syB(0)} y2={syB(0)} stroke="#475569" strokeWidth={0.9} />
        <line x1={padL} x2={padL + pw} y1={syB(15)} y2={syB(15)} stroke="#059669" strokeDasharray="3 3" strokeWidth={0.8} />
        <line x1={padL} x2={padL + pw} y1={syB(-15)} y2={syB(-15)} stroke="#059669" strokeDasharray="3 3" strokeWidth={0.8} />
        {[-15, 0, 15].map((b) => (
          <text key={`bt${b}`} x={padL - 8} y={syB(b) + 3} textAnchor="end" fontSize={fs - 2.6} fill="#475569" fontFamily={monoFont}>
            {b > 0 ? `+${b}%` : `${b}%`}
          </text>
        ))}
        {cal.points.map((pt, i) => (
          <g key={`rb${i}`}>
            <line x1={sx(pt.x)} x2={sx(pt.x)} y1={syB(0)} y2={syB(pt.pctBias)} stroke={pt.within15Pct ? pal[0] : '#DC2626'} strokeWidth={1.2} />
            <circle cx={sx(pt.x)} cy={syB(pt.pctBias)} r={3.2} fill={pt.within15Pct ? pal[0] : '#DC2626'} />
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={`xt${t}`} x={sx(t)} y={resY + resH + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>
            {formatTick(t)}
          </text>
        ))}
        <text x={padL + pw / 2} y={H - 10} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {style.xLabel || xCol}
        </text>
        <text
          x={18}
          y={resY + resH / 2}
          transform={`rotate(-90 18 ${resY + resH / 2})`}
          textAnchor="middle"
          fontSize={fs - 2.2}
          fill="#475569"
        >
          % Bias
        </text>
      </svg>
    );
  }

  // =========================================================================
  // ANALYTICAL CHEMISTRY: PLS1 VIP Scores & LOO-CV Parity Dual Plot
  // =========================================================================
  if (renderer === 'chem_pls_vip') {
    const auto = table ? autoDetectFactorsAndResponses(table) : { factorCols: [], responseCols: [] };
    const xCols = Array.isArray(params.xCols) && params.xCols.length >= 2 ? (params.xCols as string[]) : auto.factorCols;
    const yCol = typeof params.yCol === 'string' && params.yCol ? params.yCol : auto.responseCols[0] ?? '';
    const nComp = typeof params.nComponents === 'number' ? params.nComponents : 2;
    const pls = fitPls1(rows, xCols, yCol, nComp);
    if (!pls) {
      return emptySvg(W, H, style.title || 'PLS1 Regression', 'Need ≥ 2 numeric predictors, 1 response, and ≥ 5 complete rows for PLS1.', font, svgRef);
    }

    const p1L = 138;
    const p1W = Math.round(W * 0.48) - p1L - 12;
    const p2L = Math.round(W * 0.54) + 32;
    const p2W = W - p2L - 30;
    const topY = 68;
    const ph = H - topY - 54;

    const maxVip = Math.max(1.4, ...pls.vipScores.map((v) => v.vip * 1.15));
    const barH = Math.min(28, Math.max(12, ph / Math.max(1, pls.vipScores.length) - 8));

    const allV = [...pls.actual, ...pls.cvPredicted, ...pls.fitted];
    const ticks = niceTicks(Math.min(...allV), Math.max(...allV), 5);
    const [lo, hi] = safeBounds(Math.min(...allV), Math.max(...allV), ticks, 0.06);
    const s2x = (v: number) => p2L + ((v - lo) / (hi - lo)) * p2W;
    const s2y = (v: number) => topY + ph - ((v - lo) / (hi - lo)) * ph;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `PLS1 Regression (${pls.nComponents} LVs) → ${yCol}`,
          `R²X = ${pls.r2X.toFixed(3)} · R²Y = ${pls.r2Y.toFixed(3)} · Q²(LOO) = ${pls.q2Loo.toFixed(3)} · RMSECV = ${pls.rmsecv.toFixed(3)} · n = ${pls.n}`
        )}
        {/* Panel A: VIP Scores */}
        <text x={p1L} y={topY - 8} fontSize={fs - 1} fontWeight={600} fill="#0F172A">A. Variable Importance (VIP)</text>
        <rect x={p1L} y={topY} width={p1W} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1} />
        <line
          x1={p1L + (1 / maxVip) * p1W}
          x2={p1L + (1 / maxVip) * p1W}
          y1={topY}
          y2={topY + ph}
          stroke="#DC2626"
          strokeDasharray="4 3"
          strokeWidth={1.1}
        />
        <text x={p1L + (1 / maxVip) * p1W + 3} y={topY + 12} fontSize={fs - 2.6} fill="#DC2626" fontFamily={monoFont}>
          VIP = 1.0
        </text>
        {pls.vipScores.map((it, i) => {
          const step = ph / pls.vipScores.length;
          const cy = topY + (i + 0.5) * step;
          const bw = (it.vip / maxVip) * p1W;
          return (
            <g key={it.col}>
              <rect x={p1L} y={cy - barH / 2} width={bw} height={barH} fill={it.vip >= 1 ? pal[0] : '#94A3B8'} />
              <text x={p1L - 8} y={cy + 3.5} textAnchor="end" fontSize={fs - 2} fill="#1E293B">
                {it.col.slice(0, 18)}
              </text>
              <text x={p1L + bw + 4} y={cy + 3.5} fontSize={fs - 2.4} fill="#334155" fontFamily={monoFont}>
                {it.vip.toFixed(2)} ({it.betaStd >= 0 ? '+' : '−'})
              </text>
            </g>
          );
        })}
        <text x={p1L + p1W / 2} y={H - 14} textAnchor="middle" fontSize={fs - 1} fontWeight={600} fill="#0F172A">
          VIP Score
        </text>

        {/* Panel B: Measured vs LOO-CV Predicted */}
        <text x={p2L} y={topY - 8} fontSize={fs - 1} fontWeight={600} fill="#0F172A">B. Measured vs LOO-CV Predicted</text>
        <rect x={p2L} y={topY} width={p2W} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1} />
        <line x1={s2x(lo)} y1={s2y(lo)} x2={s2x(hi)} y2={s2y(hi)} stroke="#64748B" strokeDasharray="4 3" strokeWidth={1.1} />
        {ticks.map((t) => (
          <g key={`pt${t}`}>
            <text x={p2L - 7} y={s2y(t) + 3.5} textAnchor="end" fontSize={fs - 2.2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
            <text x={s2x(t)} y={topY + ph + 15} textAnchor="middle" fontSize={fs - 2.2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
          </g>
        ))}
        {pls.actual.map((av, i) => (
          <g key={`pv${i}`}>
            <circle cx={s2x(av)} cy={s2y(pls.fitted[i])} r={3.2} fill={pal[0]} opacity={0.45} />
            <circle cx={s2x(av)} cy={s2y(pls.cvPredicted[i])} r={4.2} fill={pal[1]} stroke="#FFFFFF" strokeWidth={0.9} />
          </g>
        ))}
        <text x={p2L + p2W / 2} y={H - 14} textAnchor="middle" fontSize={fs - 1} fontWeight={600} fill="#0F172A">
          Actual {yCol}
        </text>
        <text x={p2L + 10} y={topY + 16} fontSize={fs - 2.4} fill={pal[1]} fontFamily={monoFont}>
          ● LOO-CV (Q² = {pls.q2Loo.toFixed(3)})
        </text>
        <text x={p2L + 10} y={topY + 29} fontSize={fs - 2.4} fill={pal[0]} fontFamily={monoFont}>
          ● Calibration (R²Y = {pls.r2Y.toFixed(3)})
        </text>
      </svg>
    );
  }

  // =========================================================================
  // EME: Multi-Analyte / Membrane Formulation Grouped Comparison
  // =========================================================================
  if (renderer === 'eme_multi_analyte') {
    const groupCol = String(params.groupCol ?? '');
    const respCols = Array.isArray(params.responseCols) ? (params.responseCols as string[]) : [];
    const groups = Array.from(
      new Set(rows.map((r) => String(r[groupCol] ?? '')).filter((s) => s !== ''))
    );
    if (groups.length === 0 || respCols.length === 0) {
      return emptySvg(W, H, style.title || 'Multi-Analyte Comparison', 'Select a membrane/group column and ≥ 1 numeric response.', font, svgRef);
    }

    const stats = groups.map((g) => {
      const sub = rows.filter((r) => String(r[groupCol] ?? '') === g);
      return {
        group: g,
        n: sub.length,
        series: respCols.map((rc) => {
          const vals = sub.map((r) => r[rc]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
          const m = vals.length > 0 ? mean(vals) : 0;
          const s = vals.length > 1 ? sd(vals) : 0;
          const err = style.errorBarMode === 'sem' && vals.length > 0 ? s / Math.sqrt(vals.length) : style.errorBarMode === 'ci95' && vals.length > 1 ? (1.96 * s) / Math.sqrt(vals.length) : s;
          return { col: rc, mean: m, err, n: vals.length };
        }),
      };
    });

    const maxVal = Math.max(
      1,
      ...stats.flatMap((g) => g.series.map((s) => s.mean + s.err))
    );
    const padL = 68;
    const padR = 28;
    const topY = 78;
    const botY = H - 56;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const yTicks = niceTicks(0, maxVal * 1.08, 5);
    const [yLo, yHi] = safeBounds(0, maxVal * 1.08, yTicks, 0.02);
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    const grpW = pw / groups.length;
    const innerW = grpW * 0.74;
    const barW = innerW / respCols.length;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `Multi-Response / Analyte Comparison by ${groupCol}`,
          style.subtitle || `Mean ± ${style.errorBarMode.toUpperCase()} across ${groups.length} formulations (${rows.length} runs)`
        )}
        {/* Legend */}
        <g transform={`translate(${padL}, 56)`}>
          {respCols.map((rc, i) => (
            <g key={rc} transform={`translate(${i * Math.min(185, pw / respCols.length)}, 0)`}>
              <rect width={11} height={11} fill={pal[i % pal.length]} rx={1.5} />
              <text x={15} y={9.5} fontSize={fs - 2} fill="#1E293B">{rc.slice(0, 22)}</text>
            </g>
          ))}
        </g>
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {style.showGrid && yTicks.map((t) => (
          <line key={`g${t}`} x1={padL} x2={padL + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" strokeWidth={0.7} />
        ))}
        {yTicks.map((t) => (
          <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        {stats.map((gs, gi) => {
          const gx = padL + gi * grpW + (grpW - innerW) / 2;
          return (
            <g key={gs.group}>
              {gs.series.map((sr, si) => {
                const bx = gx + si * barW + 1.5;
                const bw = Math.max(4, barW - 3);
                const top = sy(sr.mean);
                const base = sy(0);
                return (
                  <g key={sr.col}>
                    <rect x={bx} y={Math.min(top, base)} width={bw} height={Math.abs(base - top)} fill={pal[si % pal.length]} opacity={0.9} />
                    {sr.err > 0 && (
                      <g stroke="#0F172A" strokeWidth={1.1}>
                        <line x1={bx + bw / 2} x2={bx + bw / 2} y1={sy(sr.mean - sr.err)} y2={sy(sr.mean + sr.err)} />
                        <line x1={bx + bw / 2 - 3.5} x2={bx + bw / 2 + 3.5} y1={sy(sr.mean + sr.err)} y2={sy(sr.mean + sr.err)} />
                        <line x1={bx + bw / 2 - 3.5} x2={bx + bw / 2 + 3.5} y1={sy(sr.mean - sr.err)} y2={sy(sr.mean - sr.err)} />
                      </g>
                    )}
                    {style.showAnnotations && bw >= 20 && (
                      <text x={bx + bw / 2} y={sy(sr.mean + sr.err) - 4} textAnchor="middle" fontSize={fs - 3} fill="#334155" fontFamily={monoFont}>
                        {sr.mean.toFixed(1)}
                      </text>
                    )}
                  </g>
                );
              })}
              <text x={padL + (gi + 0.5) * grpW} y={botY + 16} textAnchor="middle" fontSize={fs - 1.5} fontWeight={500} fill="#0F172A">
                {gs.group.slice(0, 18)}
              </text>
              <text x={padL + (gi + 0.5) * grpW} y={botY + 29} textAnchor="middle" fontSize={fs - 2.6} fill="#64748B" fontFamily={monoFont}>
                n = {gs.n}
              </text>
            </g>
          );
        })}
        <text x={padL + pw / 2} y={H - 8} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {style.xLabel || groupCol}
        </text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {style.yLabel || 'Measured Response'}
        </text>
      </svg>
    );
  }

  // =========================================================================
  // DOE / RSM MODEL-BASED CHARTS
  // =========================================================================
  const { fit, xIdx, yIdx, zIdx, coded, heldActual } = resolveFit(table, rows, params, precomputedFit);
  if (!fit) {
    return emptySvg(
      W,
      H,
      style.title || 'DOE / RSM Visualisation',
      'Insufficient complete numeric rows or factors to fit a DOE polynomial model. Ensure responses contain measured numbers (not blanks).',
      font,
      svgRef
    );
  }

  const fX = fit.factors[xIdx] ?? fit.factors[0];
  const fY = fit.factors[yIdx] ?? fit.factors[Math.min(1, fit.factors.length - 1)];
  const baseActual = fit.factors.map((f) =>
    heldActual[f.name] !== undefined && Number.isFinite(heldActual[f.name]) ? heldActual[f.name] : f.center
  );
  const heldLabel = fit.factors
    .filter((_, i) => i !== xIdx && i !== yIdx)
    .map((f, _, __) => {
      const idx = fit.factors.indexOf(f);
      const val = baseActual[idx];
      const cv = (val - f.center) / f.halfRange;
      return coded ? `${f.symbol}=${cv.toFixed(2)}` : `${f.name}=${formatTick(val)}`;
    })
    .join(', ');

  // -------------------------------------------------------------------------
  // 1. 3D RESPONSE SURFACE PLOT (Interactive Azimuth/Elevation Painter's SVG)
  // -------------------------------------------------------------------------
  if (renderer === 'doe_rsm_3d') {
    if (fit.factors.length < 2) {
      return emptySvg(W, H, style.title || '3D Response Surface', '3D surface requires at least 2 numeric factors.', font, svgRef);
    }
    const azDeg = typeof params.azimuth === 'number' ? params.azimuth : 38;
    const elDeg = typeof params.elevation === 'number' ? params.elevation : 27;
    const az = (azDeg * Math.PI) / 180;
    const el = (elDeg * Math.PI) / 180;
    const N = 22;

    const Z: number[][] = [];
    let zMin = Infinity;
    let zMax = -Infinity;
    let opt = { u: 0, v: 0, z: -Infinity, xa: fX.center, ya: fY.center };
    for (let j = 0; j <= N; j++) {
      const rowZ: number[] = [];
      const vn = (j / N) * 2 - 1; // [-1, 1]
      const ya = fY.center + vn * fY.halfRange;
      for (let i = 0; i <= N; i++) {
        const un = (i / N) * 2 - 1;
        const xa = fX.center + un * fX.halfRange;
        const pt = [...baseActual];
        pt[xIdx] = xa;
        pt[yIdx] = ya;
        const zv = fit.predictActual(pt);
        rowZ.push(zv);
        if (zv < zMin) zMin = zv;
        if (zv > zMax) zMax = zv;
        if (zv > opt.z) opt = { u: un, v: vn, z: zv, xa, ya };
      }
      Z.push(rowZ);
    }
    // Include observed points in Z range so drop-stems fit cleanly
    const obsZ = fit.diagnostics.map((d) => d.actual);
    zMin = Math.min(zMin, ...obsZ);
    zMax = Math.max(zMax, ...obsZ);
    const zSpan = zMax - zMin || 1;
    const zPad = zSpan * 0.06;
    zMin -= zPad;
    zMax += zPad;

    const cx = W * 0.44;
    const cy = H * 0.57;
    const scale = Math.min(W, H) * 0.30;

    // 3D orthographic/weak-perspective projection: (x, y, z) in [-1, 1]
    const project = (x: number, y: number, z: number) => {
      const xr = x * Math.cos(az) - y * Math.sin(az);
      const yr = x * Math.sin(az) + y * Math.cos(az);
      const yp = yr * Math.sin(el) - z * Math.cos(el);
      const depth = yr * Math.cos(el) + z * Math.sin(el);
      const persp = 1 / (1 + depth * 0.14);
      return {
        sx: cx + xr * scale * 1.15 * persp,
        sy: cy + yp * scale * 1.05 * persp,
        depth,
      };
    };

    const normZ = (zv: number) => ((zv - zMin) / (zMax - zMin || 1)) * 1.45 - 0.72;

    interface Quad {
      pts: string;
      depth: number;
      fill: string;
      stroke: string;
    }
    const floorQuads: Quad[] = [];
    const surfQuads: Quad[] = [];
    const floorZ = -0.82;

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const u0 = (i / N) * 2 - 1;
        const u1 = ((i + 1) / N) * 2 - 1;
        const v0 = (j / N) * 2 - 1;
        const v1 = ((j + 1) / N) * 2 - 1;
        const z00 = Z[j][i];
        const z10 = Z[j][i + 1];
        const z11 = Z[j + 1][i + 1];
        const z01 = Z[j + 1][i];
        const zAvg = 0.25 * (z00 + z10 + z11 + z01);
        const tCol = (zAvg - zMin) / (zMax - zMin || 1);

        // Floor shadow contour projection
        const f0 = project(u0, v0, floorZ);
        const f1 = project(u1, v0, floorZ);
        const f2 = project(u1, v1, floorZ);
        const f3 = project(u0, v1, floorZ);
        floorQuads.push({
          pts: `${f0.sx.toFixed(1)},${f0.sy.toFixed(1)} ${f1.sx.toFixed(1)},${f1.sy.toFixed(1)} ${f2.sx.toFixed(1)},${f2.sy.toFixed(1)} ${f3.sx.toFixed(1)},${f3.sy.toFixed(1)}`,
          depth: 0.25 * (f0.depth + f1.depth + f2.depth + f3.depth),
          fill: sciSurfaceRamp(tCol, isMono),
          stroke: 'none',
        });

        // 3D surface quad
        const p0 = project(u0, v0, normZ(z00));
        const p1 = project(u1, v0, normZ(z10));
        const p2 = project(u1, v1, normZ(z11));
        const p3 = project(u0, v1, normZ(z01));
        surfQuads.push({
          pts: `${p0.sx.toFixed(1)},${p0.sy.toFixed(1)} ${p1.sx.toFixed(1)},${p1.sy.toFixed(1)} ${p2.sx.toFixed(1)},${p2.sy.toFixed(1)} ${p3.sx.toFixed(1)},${p3.sy.toFixed(1)}`,
          depth: 0.25 * (p0.depth + p1.depth + p2.depth + p3.depth),
          fill: sciSurfaceRamp(tCol, isMono),
          stroke: 'rgba(15,23,42,0.20)',
        });
      }
    }
    // Painter's sort back-to-front (higher depth is farther from viewer)
    surfQuads.sort((a, b) => b.depth - a.depth);

    // Axis box corners
    const c_m1m1 = project(-1, -1, floorZ);
    const c_p1m1 = project(1, -1, floorZ);
    const c_p1p1 = project(1, 1, floorZ);
    const c_m1p1 = project(-1, 1, floorZ);
    const zAxisTop = project(-1, 1, 0.78);
    const zTicks = niceTicks(zMin, zMax, 5);
    const optP = project(opt.u, opt.v, normZ(opt.z));

    const cbX = W - 86;
    const cbY = 84;
    const cbH = H - 154;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `3D Response Surface: ${fit.responseCol} = f(${fX.name}, ${fY.name})`,
          `${coded ? 'Coded units [−1, +1]' : 'Actual factor units'} · ${fit.order.toUpperCase()} model (R²=${fit.r2.toFixed(3)}, Adj R²=${fit.adjR2.toFixed(3)})${heldLabel ? ` · Held: ${heldLabel}` : ''}`
        )}

        {/* Base contour floor (subtle opacity) */}
        <g opacity={0.28}>
          {floorQuads.map((q, i) => (
            <polygon key={`fq${i}`} points={q.pts} fill={q.fill} />
          ))}
        </g>

        {/* Bounding box wireframe edges */}
        <g stroke="#94A3B8" strokeWidth={0.9} fill="none">
          <polygon points={`${c_m1m1.sx},${c_m1m1.sy} ${c_p1m1.sx},${c_p1m1.sy} ${c_p1p1.sx},${c_p1p1.sy} ${c_m1p1.sx},${c_m1p1.sy}`} />
          <line x1={c_m1p1.sx} y1={c_m1p1.sy} x2={zAxisTop.sx} y2={zAxisTop.sy} stroke="#334155" strokeWidth={1.1} />
        </g>

        {/* Z-axis ticks */}
        {zTicks.map((zt) => {
          const pz = project(-1, 1, normZ(zt));
          return (
            <g key={`zt${zt}`}>
              <line x1={pz.sx - 5} y1={pz.sy} x2={pz.sx} y2={pz.sy} stroke="#334155" strokeWidth={0.9} />
              <text x={pz.sx - 8} y={pz.sy + 3} textAnchor="end" fontSize={fs - 2.4} fill="#475569" fontFamily={monoFont}>
                {formatTick(zt)}
              </text>
            </g>
          );
        })}
        <text x={zAxisTop.sx - 6} y={zAxisTop.sy - 10} textAnchor="middle" fontSize={fs - 1.4} fontWeight={600} fill="#0F172A">
          {fit.responseCol.slice(0, 28)}
        </text>

        {/* 3D Shaded Surface Mesh */}
        <g>
          {surfQuads.map((q, i) => (
            <polygon key={`sq${i}`} points={q.pts} fill={q.fill} stroke={q.stroke} strokeWidth={0.45} />
          ))}
        </g>

        {/* Observed data points with residual drop stems */}
        {style.showPoints &&
          fit.diagnostics.map((d, i) => {
            const ux = Math.max(-1, Math.min(1, d.codedX[xIdx]));
            const vy = Math.max(-1, Math.min(1, d.codedX[yIdx]));
            const pObs = project(ux, vy, normZ(d.actual));
            const pFit = project(ux, vy, normZ(d.predicted));
            const above = d.actual >= d.predicted;
            return (
              <g key={`dp${i}`}>
                <line x1={pFit.sx} y1={pFit.sy} x2={pObs.sx} y2={pObs.sy} stroke="#0F172A" strokeWidth={0.8} opacity={0.6} />
                <circle cx={pObs.sx} cy={pObs.sy} r={3.4} fill={above ? '#DC2626' : '#FFFFFF'} stroke="#0F172A" strokeWidth={1.1} />
              </g>
            );
          })}

        {/* Predicted maximum pin */}
        {style.showAnnotations && (() => {
          const peakTxt = `Peak ${opt.z.toFixed(1)} (${coded ? opt.u.toFixed(2) : formatTick(opt.xa)}, ${coded ? opt.v.toFixed(2) : formatTick(opt.ya)})`;
          const boxW = Math.max(96, peakTxt.length * 5.6 + 10);
          return (
            <g>
              <line x1={optP.sx} y1={optP.sy} x2={optP.sx + 10} y2={optP.sy - 18} stroke="#0F172A" strokeWidth={1.1} />
              <circle cx={optP.sx} cy={optP.sy} r={5.5} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.8} />
              <circle cx={optP.sx} cy={optP.sy} r={2.2} fill="#0F172A" />
              <rect x={optP.sx + 10} y={optP.sy - 30} width={boxW} height={16} rx={2.5} fill="#FFFFFF" fillOpacity={0.94} stroke="#CBD5E1" strokeWidth={0.8} />
              <text x={optP.sx + 15} y={optP.sy - 19} fontSize={fs - 2.2} fontWeight={600} fill="#0F172A" fontFamily={monoFont}>
                {peakTxt}
              </text>
            </g>
          );
        })()}

        {/* X & Y floor axis labels & endpoint ticks */}
        {[-1, 0, 1].map((cv) => {
          const px = project(cv, -1, floorZ);
          const py = project(1, cv, floorZ);
          const xLbl = coded ? String(cv) : formatTick(fX.center + cv * fX.halfRange);
          const yLbl = coded ? String(cv) : formatTick(fY.center + cv * fY.halfRange);
          return (
            <g key={`ax${cv}`}>
              <text x={px.sx} y={px.sy + 14} textAnchor="middle" fontSize={fs - 2.4} fill="#334155" fontFamily={monoFont}>{xLbl}</text>
              <text x={py.sx + 10} y={py.sy + 8} textAnchor="start" fontSize={fs - 2.4} fill="#334155" fontFamily={monoFont}>{yLbl}</text>
            </g>
          );
        })}
        {(() => {
          const xm = project(0, -1, floorZ);
          const ym = project(1, 0, floorZ);
          return (
            <>
              <text x={xm.sx} y={xm.sy + 30} textAnchor="middle" fontSize={fs - 1.1} fontWeight={600} fill="#0F172A">
                {coded ? `${fX.symbol} (coded)` : `${fX.name}${fX.unit ? ` (${fX.unit})` : ''}`}
              </text>
              <text x={ym.sx + 26} y={ym.sy + 24} textAnchor="start" fontSize={fs - 1.1} fontWeight={600} fill="#0F172A">
                {coded ? `${fY.symbol} (coded)` : `${fY.name}${fY.unit ? ` (${fY.unit})` : ''}`}
              </text>
            </>
          );
        })()}

        {/* Colourbar */}
        <text x={cbX + 18} y={cbY - 8} textAnchor="end" fontSize={fs - 2.6} fontWeight={600} fill="#0F172A">
          {fit.responseCol.length > 18 ? `${fit.responseCol.slice(0, 17)}…` : fit.responseCol}
        </text>
        {Array.from({ length: 28 }, (_, i) => {
          const frac = i / 27;
          const bh = cbH / 28 + 0.6;
          return (
            <rect
              key={`cb${i}`}
              x={cbX}
              y={cbY + cbH - (i + 1) * (cbH / 28)}
              width={18}
              height={bh}
              fill={sciSurfaceRamp(frac, isMono)}
            />
          );
        })}
        <rect x={cbX} y={cbY} width={18} height={cbH} fill="none" stroke="#475569" strokeWidth={0.8} />
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
          <text key={`cbt${frac}`} x={cbX + 23} y={cbY + cbH * (1 - frac) + 3} fontSize={fs - 2.6} fill="#475569" fontFamily={monoFont}>
            {(zMin + frac * (zMax - zMin)).toFixed(1)}
          </text>
        ))}

        {/* Footer note */}
        <text x={32} y={H - 10} fontSize={fs - 2.5} fill="#64748B" fontFamily={monoFont}>
          View: az={azDeg}°, el={elDeg}° · ● Red = above surface, ○ White = below surface · Predicted surface (requires confirmation)
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 2. 2D CONTOUR PLOT WITH MARCHING-SQUARES ISO-LINES
  // -------------------------------------------------------------------------
  if (renderer === 'doe_contour_2d') {
    if (fit.factors.length < 2) {
      return emptySvg(W, H, style.title || '2D Contour Plot', 'Requires at least 2 numeric factors.', font, svgRef);
    }
    const padL = 74;
    const padR = 112;
    const topY = 64;
    const botY = H - 56;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const N = 32;

    const Z: number[][] = [];
    let zMin = Infinity;
    let zMax = -Infinity;
    let opt = { xa: fX.center, ya: fY.center, u: 0, v: 0, z: -Infinity };
    for (let j = 0; j <= N; j++) {
      const r: number[] = [];
      const v = (j / N) * 2 - 1;
      const ya = fY.center + v * fY.halfRange;
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * 2 - 1;
        const xa = fX.center + u * fX.halfRange;
        const pt = [...baseActual];
        pt[xIdx] = xa;
        pt[yIdx] = ya;
        const zv = fit.predictActual(pt);
        r.push(zv);
        if (zv < zMin) zMin = zv;
        if (zv > zMax) zMax = zv;
        if (zv > opt.z) opt = { xa, ya, u, v, z: zv };
      }
      Z.push(r);
    }
    const levels = niceTicks(zMin, zMax, 7);
    const cellW = pw / N;
    const cellH = ph / N;
    const xTicks = coded ? [-1, -0.5, 0, 0.5, 1] : niceTicks(fX.min, fX.max, 5);
    const yTicks = coded ? [-1, -0.5, 0, 0.5, 1] : niceTicks(fY.min, fY.max, 5);
    const sx = (val: number) =>
      coded ? padL + ((val + 1) / 2) * pw : padL + ((val - fX.min) / (fX.max - fX.min || 1)) * pw;
    const sy = (val: number) =>
      coded ? topY + ph - ((val + 1) / 2) * ph : topY + ph - ((val - fY.min) / (fY.max - fY.min || 1)) * ph;

    const cbX = padL + pw + 24;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `2D Contour Plot: ${fit.responseCol} (${fX.name} × ${fY.name})`,
          `${coded ? 'Coded factors [−1, +1]' : 'Actual factor units'} · ${fit.order.toUpperCase()} · R²=${fit.r2.toFixed(4)} · Pred R²=${Number.isFinite(fit.predR2) ? fit.predR2.toFixed(4) : '—'}${heldLabel ? ` · Held: ${heldLabel}` : ''}`
        )}
        {/* Filled surface cells */}
        {Array.from({ length: N }, (_, j) =>
          Array.from({ length: N }, (_, i) => {
            const avg = 0.25 * (Z[j][i] + Z[j][i + 1] + Z[j + 1][i] + Z[j + 1][i + 1]);
            const t = (avg - zMin) / (zMax - zMin || 1);
            return (
              <rect
                key={`c${j}_${i}`}
                x={padL + i * cellW}
                y={topY + ph - (j + 1) * cellH}
                width={cellW + 0.6}
                height={cellH + 0.6}
                fill={sciSurfaceRamp(t, isMono)}
              />
            );
          })
        )}
        {/* Iso-response contour lines */}
        {levels.map((lv) => {
          const segs = marchingSquares(Z, lv, padL, topY, pw, ph);
          const mid = segs[Math.floor(segs.length / 2)];
          return (
            <g key={`iso${lv}`}>
              {segs.map((sg, k) => (
                <line key={k} x1={sg.x1} y1={sg.y1} x2={sg.x2} y2={sg.y2} stroke="rgba(15,23,42,0.55)" strokeWidth={0.9} />
              ))}
              {mid && (
                <g>
                  <rect x={(mid.x1 + mid.x2) / 2 - 15} y={(mid.y1 + mid.y2) / 2 - 6.5} width={30} height={13} rx={2} fill="rgba(255,255,255,0.86)" />
                  <text x={(mid.x1 + mid.x2) / 2} y={(mid.y1 + mid.y2) / 2 + 3} textAnchor="middle" fontSize={8.5} fontWeight={600} fill="#0F172A" fontFamily={monoFont}>
                    {formatTick(lv)}
                  </text>
                </g>
              )}
            </g>
          );
        })}
        <rect x={padL} y={topY} width={pw} height={ph} fill="none" stroke={axisStroke} strokeWidth={1.2} />
        {/* Actual design points */}
        {style.showPoints &&
          fit.diagnostics.map((d, i) => {
            const px = sx(coded ? d.codedX[xIdx] : d.actualX[xIdx]);
            const py = sy(coded ? d.codedX[yIdx] : d.actualX[yIdx]);
            return (
              <circle
                key={`pt${i}`}
                cx={px}
                cy={py}
                r={d.pointType === 'centre' ? 4.4 : 3.6}
                fill={d.pointType === 'centre' ? '#FFFFFF' : '#0F172A'}
                stroke={d.pointType === 'centre' ? '#0F172A' : '#FFFFFF'}
                strokeWidth={1.3}
              />
            );
          })}
        {/* Optimum marker */}
        {style.showAnnotations && (
          <g>
            <circle cx={sx(coded ? opt.u : opt.xa)} cy={sy(coded ? opt.v : opt.ya)} r={6.5} fill="#FFFFFF" stroke="#0F172A" strokeWidth={1.8} />
            <circle cx={sx(coded ? opt.u : opt.xa)} cy={sy(coded ? opt.v : opt.ya)} r={2.5} fill="#DC2626" />
            <rect
              x={Math.min(padL + pw - 148, Math.max(padL + 6, sx(coded ? opt.u : opt.xa) + 8))}
              y={Math.max(topY + 6, sy(coded ? opt.v : opt.ya) - 20)}
              width={142}
              height={17}
              rx={2}
              fill="rgba(255,255,255,0.92)"
              stroke="#334155"
              strokeWidth={0.6}
            />
            <text
              x={Math.min(padL + pw - 144, Math.max(padL + 10, sx(coded ? opt.u : opt.xa) + 12))}
              y={Math.max(topY + 18, sy(coded ? opt.v : opt.ya) - 8.5)}
              fontSize={8.5}
              fontWeight={600}
              fill="#0F172A"
              fontFamily={monoFont}
            >
              Max {opt.z.toFixed(1)} ({coded ? opt.u.toFixed(2) : formatTick(opt.xa)}, {coded ? opt.v.toFixed(2) : formatTick(opt.ya)})
            </text>
          </g>
        )}
        {/* Ticks & Axis Labels */}
        {xTicks.map((t) => (
          <text key={`xt${t}`} x={sx(t)} y={botY + 16} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>
            {formatTick(t)}
          </text>
        ))}
        {yTicks.map((t) => (
          <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>
            {formatTick(t)}
          </text>
        ))}
        <text x={padL + pw / 2} y={H - 18} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {style.xLabel || (coded ? `${fX.symbol} (coded)` : `${fX.name}${fX.unit ? ` (${fX.unit})` : ''}`)}
        </text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {style.yLabel || (coded ? `${fY.symbol} (coded)` : `${fY.name}${fY.unit ? ` (${fY.unit})` : ''}`)}
        </text>
        {/* Colourbar */}
        <text x={cbX} y={topY - 6} fontSize={fs - 2.6} fontWeight={600} fill="#0F172A">
          {fit.responseCol.slice(0, 12)}
        </text>
        {Array.from({ length: 28 }, (_, i) => (
          <rect
            key={`cb${i}`}
            x={cbX}
            y={topY + ph - (i + 1) * (ph / 28)}
            width={16}
            height={ph / 28 + 0.6}
            fill={sciSurfaceRamp(i / 27, isMono)}
          />
        ))}
        <rect x={cbX} y={topY} width={16} height={ph} fill="none" stroke="#475569" strokeWidth={0.8} />
        {[0, 0.25, 0.5, 0.75, 1].map((fr) => (
          <text key={`cl${fr}`} x={cbX + 21} y={topY + ph * (1 - fr) + 3} fontSize={fs - 2.6} fill="#475569" fontFamily={monoFont}>
            {(zMin + fr * (zMax - zMin)).toFixed(1)}
          </text>
        ))}
        <text x={padL} y={H - 4} fontSize={fs - 2.8} fill="#64748B" fontFamily={monoFont}>
          Equation (coded): {fit.codedEquation.slice(0, 96)}
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 3. MULTI-RESPONSE OVERLAY CONTOUR & DERRINGER–SUICH DESIRABILITY SURFACE
  // -------------------------------------------------------------------------
  if (renderer === 'doe_overlay_contour' || renderer === 'doe_desirability') {
    if (fit.factors.length < 2) {
      return emptySvg(W, H, style.title || 'Multi-Response Optimisation', 'Requires at least 2 numeric factors.', font, svgRef);
    }
    const respList =
      Array.isArray(params.responseCols) && params.responseCols.length >= 1
        ? (params.responseCols as string[])
        : [fit.responseCol];
    const customGoals = Array.isArray(params.goals) ? (params.goals as DesirabilityGoal[]) : null;
    const fNames = fit.factors.map((f) => f.name);
    const fitsMap = respList
      .map((rc) =>
        rc === fit.responseCol
          ? fit
          : fitDoeModel(rows, fNames, rc, fit.order, 0.05) ?? fitDoeModel(rows, fNames, rc, 'linear', 0.05)
      )
      .filter((m): m is DoeModelFit => Boolean(m));

    const goals: DesirabilityGoal[] = fitsMap.map((m) => {
      const found = customGoals?.find((g) => g.responseCol === m.responseCol);
      if (found) return found;
      const ys = m.diagnostics.map((d) => d.actual);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      const isMin = /rsd|cv|current|roughness|wear|lod|loq|loss|error|time/i.test(m.responseCol);
      return {
        responseCol: m.responseCol,
        goal: isMin ? 'minimize' : 'maximize',
        lower: lo,
        upper: hi,
        weightLow: 1,
        weightHigh: 1,
        importance: 3,
      };
    });

    const padL = 74;
    const padR = 112;
    const topY = 66;
    const botY = H - 56;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const N = 34;
    const cellW = pw / N;
    const cellH = ph / N;
    const isOverlay = renderer === 'doe_overlay_contour';

    const gridVal: number[][] = [];
    let best = { u: 0, v: 0, xa: fX.center, ya: fY.center, D: -1 };
    let feasibleCount = 0;

    for (let j = 0; j <= N; j++) {
      const r: number[] = [];
      const v = (j / N) * 2 - 1;
      const ya = fY.center + v * fY.halfRange;
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * 2 - 1;
        const xa = fX.center + u * fX.halfRange;
        const pt = [...baseActual];
        pt[xIdx] = xa;
        pt[yIdx] = ya;
        const ds = fitsMap.map((m, idx) => individualDesirability(m.predictActual(pt), goals[idx]));
        const D = compositeDesirabilityScore(ds, goals.map((g) => g.importance));
        const ok = fitsMap.every((m, idx) => {
          const yp = m.predictActual(pt);
          const g = goals[idx];
          if (g.goal === 'maximize') return yp >= g.lower + 0.6 * (g.upper - g.lower);
          if (g.goal === 'minimize') return yp <= g.lower + 0.4 * (g.upper - g.lower);
          return yp >= g.lower && yp <= g.upper;
        });
        if (ok) feasibleCount++;
        r.push(isOverlay ? (ok ? 1 : 0) : D);
        if (D > best.D) best = { u, v, xa, ya, D };
      }
      gridVal.push(r);
    }

    const xTicks = coded ? [-1, -0.5, 0, 0.5, 1] : niceTicks(fX.min, fX.max, 5);
    const yTicks = coded ? [-1, -0.5, 0, 0.5, 1] : niceTicks(fY.min, fY.max, 5);
    const sx = (val: number) =>
      coded ? padL + ((val + 1) / 2) * pw : padL + ((val - fX.min) / (fX.max - fX.min || 1)) * pw;
    const sy = (val: number) =>
      coded ? topY + ph - ((val + 1) / 2) * ph : topY + ph - ((val - fY.min) / (fY.max - fY.min || 1)) * ph;
    const cbX = padL + pw + 24;
    const feasPct = ((feasibleCount / ((N + 1) * (N + 1))) * 100).toFixed(1);

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || (isOverlay ? `Overlay Sweet-Spot Contour (${fX.name} × ${fY.name})` : `Composite Desirability Surface D (${fX.name} × ${fY.name})`),
          isOverlay
            ? `Feasible operating region: ${feasPct}% of slice · Responses: ${fitsMap.map((m) => m.responseCol).join(', ')}`
            : `Derringer–Suich D = (∏ dᵢ^rᵢ)^(1/Σrᵢ) · Best D = ${best.D.toFixed(3)} at (${formatTick(best.xa)}, ${formatTick(best.ya)}) [PREDICTED]`
        )}
        {Array.from({ length: N }, (_, j) =>
          Array.from({ length: N }, (_, i) => {
            const val = 0.25 * (gridVal[j][i] + gridVal[j][i + 1] + gridVal[j + 1][i] + gridVal[j + 1][i + 1]);
            const fill = isOverlay
              ? val >= 0.5
                ? '#FEF08A'
                : '#E2E8F0'
              : viridisRamp(val);
            return (
              <rect
                key={`dc${j}_${i}`}
                x={padL + i * cellW}
                y={topY + ph - (j + 1) * cellH}
                width={cellW + 0.6}
                height={cellH + 0.6}
                fill={fill}
              />
            );
          })
        )}
        {!isOverlay &&
          [0.2, 0.4, 0.6, 0.8].map((lv) =>
            marchingSquares(gridVal, lv, padL, topY, pw, ph).map((sg, k) => (
              <line key={`dl${lv}_${k}`} x1={sg.x1} y1={sg.y1} x2={sg.x2} y2={sg.y2} stroke="rgba(255,255,255,0.6)" strokeWidth={0.85} />
            ))
          )}
        {isOverlay &&
          fitsMap.map((m, mi) => {
            const g = goals[mi];
            const thresh =
              g.goal === 'maximize' ? g.lower + 0.6 * (g.upper - g.lower)
              : g.goal === 'minimize' ? g.lower + 0.4 * (g.upper - g.lower)
              : 0.5 * (g.lower + g.upper);
            const Zsub: number[][] = Array.from({ length: N + 1 }, (_, j) =>
              Array.from({ length: N + 1 }, (_, i) => {
                const pt = [...baseActual];
                pt[xIdx] = fX.center + ((i / N) * 2 - 1) * fX.halfRange;
                pt[yIdx] = fY.center + ((j / N) * 2 - 1) * fY.halfRange;
                return m.predictActual(pt);
              })
            );
            return marchingSquares(Zsub, thresh, padL, topY, pw, ph).map((sg, k) => (
              <line key={`ov${mi}_${k}`} x1={sg.x1} y1={sg.y1} x2={sg.x2} y2={sg.y2} stroke={pal[mi % pal.length]} strokeWidth={2} />
            ));
          })}
        <rect x={padL} y={topY} width={pw} height={ph} fill="none" stroke={axisStroke} strokeWidth={1.2} />
        <circle cx={sx(coded ? best.u : best.xa)} cy={sy(coded ? best.v : best.ya)} r={6.5} fill="#FFFFFF" stroke="#0F172A" strokeWidth={2} />
        <circle cx={sx(coded ? best.u : best.xa)} cy={sy(coded ? best.v : best.ya)} r={2.6} fill="#DC2626" />
        {xTicks.map((t) => (
          <text key={`xt${t}`} x={sx(t)} y={botY + 16} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        {yTicks.map((t) => (
          <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        <text x={padL + pw / 2} y={H - 16} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {coded ? `${fX.symbol} (coded)` : fX.name}
        </text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {coded ? `${fY.symbol} (coded)` : fY.name}
        </text>
        {isOverlay ? (
          <g transform={`translate(${cbX - 6}, ${topY + 6})`}>
            <rect width={12} height={12} fill="#FEF08A" stroke="#CA8A04" />
            <text x={17} y={10} fontSize={fs - 2.6} fill="#0F172A">Sweet spot</text>
            <rect y={20} width={12} height={12} fill="#E2E8F0" stroke="#94A3B8" />
            <text x={17} y={30} fontSize={fs - 2.6} fill="#475569">Outside</text>
            {fitsMap.map((m, mi) => (
              <g key={m.responseCol} transform={`translate(0, ${48 + mi * 18})`}>
                <line x1={0} x2={12} y1={6} y2={6} stroke={pal[mi % pal.length]} strokeWidth={2.5} />
                <text x={16} y={9.5} fontSize={fs - 3} fill="#1E293B">{m.responseCol.slice(0, 12)}</text>
              </g>
            ))}
          </g>
        ) : (
          <g>
            <text x={cbX} y={topY - 6} fontSize={fs - 2.4} fontWeight={600} fill="#0F172A">D (0–1)</text>
            {Array.from({ length: 24 }, (_, i) => (
              <rect key={`dcb${i}`} x={cbX} y={topY + ph - (i + 1) * (ph / 24)} width={16} height={ph / 24 + 0.6} fill={viridisRamp(i / 23)} />
            ))}
            <rect x={cbX} y={topY} width={16} height={ph} fill="none" stroke="#475569" strokeWidth={0.8} />
            {[0, 0.25, 0.5, 0.75, 1].map((fr) => (
              <text key={`dlb${fr}`} x={cbX + 21} y={topY + ph * (1 - fr) + 3} fontSize={fs - 2.6} fill="#475569" fontFamily={monoFont}>{fr.toFixed(2)}</text>
            ))}
          </g>
        )}
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 4. MAIN EFFECTS PLOT (Multi-Panel Marginal Level Means ± SD)
  // -------------------------------------------------------------------------
  if (renderer === 'doe_main_effects') {
    const k = Math.min(fit.factors.length, 6);
    const padL = 68;
    const padR = 26;
    const topY = 66;
    const botY = H - 56;
    const ph = botY - topY;
    const gap = 16;
    const panelW = (W - padL - padR - gap * (k - 1)) / k;

    const panels = fit.factors.slice(0, k).map((f, j) => {
      const grouped = new Map<number, number[]>();
      fit.diagnostics.forEach((d) => {
        const key = Number(d.actualX[j].toFixed(4));
        const arr = grouped.get(key) ?? [];
        arr.push(d.actual);
        grouped.set(key, arr);
      });
      const pts = Array.from(grouped.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([lvl, vals]) => ({
          lvl,
          mean: mean(vals),
          sd: vals.length > 1 ? sd(vals) : 0,
          n: vals.length,
        }));
      return { factor: f, pts };
    });

    const allLo = Math.min(...panels.flatMap((p) => p.pts.map((pt) => pt.mean - pt.sd)));
    const allHi = Math.max(...panels.flatMap((p) => p.pts.map((pt) => pt.mean + pt.sd)));
    const yTicks = niceTicks(allLo, allHi, 5);
    const [yLo, yHi] = safeBounds(allLo, allHi, yTicks, 0.08);
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `Main Effects Plot — ${fit.responseCol}`,
          `Factor-level observed means ± SD · Dashed horizontal line = grand mean (${fit.grandMean.toFixed(2)})`
        )}
        {yTicks.map((t) => (
          <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        {panels.map((pn, pi) => {
          const x0 = padL + pi * (panelW + gap);
          const lvls = pn.pts;
          const sx = (idx: number) =>
            lvls.length === 1 ? x0 + panelW / 2 : x0 + 18 + (idx / (lvls.length - 1)) * (panelW - 36);
          const linePath = lvls.map((pt, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${sy(pt.mean).toFixed(1)}`).join(' ');
          return (
            <g key={pn.factor.name}>
              <rect x={x0} y={topY} width={panelW} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1} />
              <line x1={x0} x2={x0 + panelW} y1={sy(fit.grandMean)} y2={sy(fit.grandMean)} stroke="#94A3B8" strokeDasharray="4 3" strokeWidth={0.9} />
              <path d={linePath} fill="none" stroke={pal[pi % pal.length]} strokeWidth={2.2} />
              {lvls.map((pt, i) => (
                <g key={pt.lvl}>
                  {pt.sd > 0 && (
                    <line x1={sx(i)} x2={sx(i)} y1={sy(pt.mean - pt.sd)} y2={sy(pt.mean + pt.sd)} stroke={pal[pi % pal.length]} strokeWidth={1.1} opacity={0.7} />
                  )}
                  <circle cx={sx(i)} cy={sy(pt.mean)} r={4.2} fill={pal[pi % pal.length]} stroke="#FFFFFF" strokeWidth={1} />
                  {(lvls.length <= 5 || i === 0 || i === lvls.length - 1 || i === Math.floor(lvls.length / 2)) && (
                    <text x={sx(i)} y={botY + 15} textAnchor="middle" fontSize={fs - 2.6} fill="#475569" fontFamily={monoFont}>
                      {formatTick(pt.lvl)}
                    </text>
                  )}
                </g>
              ))}
              <text x={x0 + panelW / 2} y={topY - 7} textAnchor="middle" fontSize={fs - 1.6} fontWeight={600} fill="#0F172A">
                {pn.factor.symbol}: {pn.factor.name.slice(0, 16)}
              </text>
            </g>
          );
        })}
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {style.yLabel || fit.responseCol}
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 5. TWO-FACTOR INTERACTION PLOT
  // -------------------------------------------------------------------------
  if (renderer === 'doe_interaction') {
    if (fit.factors.length < 2) {
      return emptySvg(W, H, style.title || 'Interaction Plot', 'Requires at least 2 numeric factors.', font, svgRef);
    }
    const padL = 74;
    const padR = 148;
    const topY = 66;
    const botY = H - 54;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const bLevels = [-1, 0, 1];
    const xGrid = Array.from({ length: 25 }, (_, i) => -1 + (i / 24) * 2);

    const curves = bLevels.map((bv) => {
      const ya = fY.center + bv * fY.halfRange;
      const pts = xGrid.map((uv) => {
        const pt = [...baseActual];
        pt[xIdx] = fX.center + uv * fX.halfRange;
        pt[yIdx] = ya;
        return { u: uv, xa: pt[xIdx], y: fit.predictActual(pt) };
      });
      return { bv, ya, pts };
    });

    const allY = curves.flatMap((c) => c.pts.map((p) => p.y));
    const yTicks = niceTicks(Math.min(...allY), Math.max(...allY), 5);
    const [yLo, yHi] = safeBounds(Math.min(...allY), Math.max(...allY), yTicks, 0.1);
    const xTicks = coded ? [-1, -0.5, 0, 0.5, 1] : niceTicks(fX.min, fX.max, 5);
    const sx = (val: number) =>
      coded ? padL + ((val + 1) / 2) * pw : padL + ((val - fX.min) / (fX.max - fX.min || 1)) * pw;
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    const interCoeff = fit.coefficients.find(
      (c) =>
        c.kind === 'interaction' &&
        (c.shortLabel === `${fX.symbol}${fY.symbol}` || c.shortLabel === `${fY.symbol}${fX.symbol}`)
    );

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `Interaction Plot: ${fX.name} × ${fY.name} → ${fit.responseCol}`,
          interCoeff
            ? `Interaction ${interCoeff.shortLabel}: β = ${interCoeff.codedBeta.toFixed(3)}, t = ${interCoeff.tValue.toFixed(2)}, p = ${formatP(interCoeff.pValue)} (${interCoeff.significant ? 'Significant' : 'Not significant'})`
            : `Model predicted profiles (${fit.order.toUpperCase()}) · Non-parallel curves indicate interaction`
        )}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {style.showGrid && yTicks.map((t) => (
          <line key={`g${t}`} x1={padL} x2={padL + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" strokeWidth={0.7} />
        ))}
        {curves.map((cv, ci) => {
          const d = cv.pts
            .map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(coded ? p.u : p.xa).toFixed(1)},${sy(p.y).toFixed(1)}`)
            .join(' ');
          return (
            <g key={cv.bv}>
              <path d={d} fill="none" stroke={pal[ci % pal.length]} strokeWidth={2.4} strokeDasharray={ci === 1 ? '5 3' : undefined} />
              {[0, 12, 24].map((idx) => (
                <circle key={idx} cx={sx(coded ? cv.pts[idx].u : cv.pts[idx].xa)} cy={sy(cv.pts[idx].y)} r={3.8} fill={pal[ci % pal.length]} stroke="#FFFFFF" strokeWidth={0.9} />
              ))}
            </g>
          );
        })}
        {xTicks.map((t) => (
          <text key={`xt${t}`} x={sx(t)} y={botY + 16} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        {yTicks.map((t) => (
          <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        <text x={padL + pw / 2} y={H - 14} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {coded ? `${fX.symbol} (coded)` : fX.name}
        </text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          Predicted {fit.responseCol}
        </text>
        {/* Legend */}
        <g transform={`translate(${padL + pw + 16}, ${topY + 14})`}>
          <text x={0} y={0} fontSize={fs - 2} fontWeight={600} fill="#0F172A">{fY.name.slice(0, 18)}</text>
          {curves.map((cv, ci) => (
            <g key={cv.bv} transform={`translate(0, ${18 + ci * 22})`}>
              <line x1={0} x2={22} y1={0} y2={0} stroke={pal[ci % pal.length]} strokeWidth={2.5} strokeDasharray={ci === 1 ? '4 2' : undefined} />
              <text x={28} y={3.5} fontSize={fs - 2.2} fill="#334155" fontFamily={monoFont}>
                {coded ? `${cv.bv > 0 ? '+1' : cv.bv}` : `${formatTick(cv.ya)} (${cv.bv === -1 ? 'Low' : cv.bv === 0 ? 'Mid' : 'High'})`}
              </text>
            </g>
          ))}
        </g>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 6. PARETO CHART OF STANDARDISED EFFECTS (|t|)
  // -------------------------------------------------------------------------
  if (renderer === 'doe_pareto') {
    const terms = [...fit.coefficients.slice(1)].sort((a, b) => Math.abs(b.tValue) - Math.abs(a.tValue));
    const padL = 160;
    const padR = 68;
    const topY = 66;
    const botY = H - 52;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const maxT = Math.max(fit.bonferroniT * 1.12, fit.tCrit * 1.3, ...terms.map((t) => Math.abs(t.tValue) * 1.12));
    const sx = (v: number) => padL + (v / (maxT || 1)) * pw;
    const rowStep = ph / Math.max(1, terms.length);
    const barH = Math.min(26, Math.max(10, rowStep * 0.68));
    const xTicks = niceTicks(0, maxT, 5);

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `Pareto Chart of Standardised Effects — ${fit.responseCol}`,
          `t-value threshold (α=${fit.alpha}, df=${fit.dfResidual}) = ${fit.tCrit.toFixed(2)} · Bonferroni limit = ${fit.bonferroniT.toFixed(2)} · Orange = positive, Blue = negative`
        )}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {style.showGrid && xTicks.map((t) => (
          <line key={`g${t}`} x1={sx(t)} x2={sx(t)} y1={topY} y2={botY} stroke="#E2E8F0" strokeWidth={0.7} />
        ))}
        {/* Critical lines */}
        <line x1={sx(fit.tCrit)} x2={sx(fit.tCrit)} y1={topY} y2={botY} stroke="#1D4ED8" strokeDasharray="4 3" strokeWidth={1.4} />
        <text x={sx(fit.tCrit)} y={topY - 5} textAnchor="middle" fontSize={fs - 2.6} fill="#1D4ED8" fontFamily={monoFont}>
          t-crit ({fit.tCrit.toFixed(2)})
        </text>
        {fit.bonferroniT <= maxT && (
          <>
            <line x1={sx(fit.bonferroniT)} x2={sx(fit.bonferroniT)} y1={topY} y2={botY} stroke="#DC2626" strokeDasharray="2 2" strokeWidth={1.3} />
            <text x={sx(fit.bonferroniT)} y={topY + 11} textAnchor="middle" fontSize={fs - 2.8} fill="#DC2626" fontFamily={monoFont}>
              Bonf ({fit.bonferroniT.toFixed(2)})
            </text>
          </>
        )}
        {terms.map((tm, i) => {
          const cy = topY + (i + 0.5) * rowStep;
          const av = Math.abs(tm.tValue);
          const bw = Math.max(1, sx(av) - padL);
          const color = tm.significant ? (tm.codedBeta >= 0 ? '#D97706' : '#0284C7') : '#94A3B8';
          return (
            <g key={tm.shortLabel}>
              <rect x={padL} y={cy - barH / 2} width={bw} height={barH} fill={color} opacity={tm.significant ? 0.92 : 0.65} />
              <text x={padL - 8} y={cy + 3.5} textAnchor="end" fontSize={fs - 2.1} fontWeight={tm.significant ? 600 : 400} fill="#0F172A">
                {tm.shortLabel}: {tm.term.replace(/^[^:]+:\s*/, '').slice(0, 18)}
              </text>
              <text x={padL + bw + 5} y={cy + 3.2} fontSize={fs - 2.6} fill={tm.significant ? '#0F172A' : '#64748B'} fontFamily={monoFont}>
                {av.toFixed(2)}{tm.significant ? '*' : ''}
              </text>
            </g>
          );
        })}
        {xTicks.map((t) => (
          <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>
        ))}
        <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          Standardised Effect |t-statistic|
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 7. NORMAL & HALF-NORMAL PROBABILITY PLOTS OF EFFECTS
  // -------------------------------------------------------------------------
  if (renderer === 'doe_normal_effects' || renderer === 'doe_half_normal') {
    const isHalf = renderer === 'doe_half_normal';
    const pts = computeEffectsProbCoords(fit);
    const padL = 72;
    const padR = 36;
    const topY = 64;
    const botY = H - 54;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const xs = pts.map((p) => (isHalf ? p.absEffect : p.effect));
    const ys = pts.map((p) => (isHalf ? p.halfNormalZ : p.normalZ));
    const xTicks = niceTicks(isHalf ? 0 : Math.min(...xs), Math.max(...xs), 5);
    const [xLo, xHi] = safeBounds(isHalf ? 0 : Math.min(...xs), Math.max(...xs), xTicks, 0.12);
    const yTicks = niceTicks(isHalf ? 0 : Math.min(...ys), Math.max(...ys), 5);
    const [yLo, yHi] = safeBounds(isHalf ? 0 : Math.min(...ys), Math.max(...ys), yTicks, 0.12);
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo)) * pw;
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `${isHalf ? 'Half-Normal' : 'Normal'} Probability Plot of Effects — ${fit.responseCol}`,
          fit.lenthMe !== null
            ? `Lenth PSE = ${fit.lenthPse?.toFixed(3)} · ME (α=0.05) = ${fit.lenthMe.toFixed(3)} · SME = ${fit.lenthSme?.toFixed(3)}`
            : 'Inactive effects fall along a straight line; active effects depart sharply'
        )}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {isHalf && fit.lenthMe !== null && fit.lenthMe <= xHi && (
          <line x1={sx(fit.lenthMe)} x2={sx(fit.lenthMe)} y1={topY} y2={botY} stroke="#DC2626" strokeDasharray="4 3" strokeWidth={1.1} />
        )}
        {!isHalf && <line x1={sx(0)} x2={sx(0)} y1={topY} y2={botY} stroke="#CBD5E1" strokeDasharray="3 3" />}
        {pts.map((p) => {
          const xv = isHalf ? p.absEffect : p.effect;
          const yv = isHalf ? p.halfNormalZ : p.normalZ;
          return (
            <g key={p.shortLabel}>
              <circle cx={sx(xv)} cy={sy(yv)} r={p.significant ? 5 : 3.8} fill={p.significant ? '#DC2626' : pal[0]} stroke="#FFFFFF" strokeWidth={1} />
              <text x={sx(xv) + 7} y={sy(yv) + 3} fontSize={fs - 2.3} fontWeight={p.significant ? 600 : 400} fill={p.significant ? '#991B1B' : '#475569'} fontFamily={monoFont}>
                {p.shortLabel}
              </text>
            </g>
          );
        })}
        {xTicks.map((t) => <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        {yTicks.map((t) => <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {isHalf ? '|Standardised Effect|' : 'Standardised Effect (2β)'}
        </text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {isHalf ? 'Half-Normal Quantile' : 'Normal Quantile (Z)'}
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 8. FACTOR % CONTRIBUTION PLOT
  // -------------------------------------------------------------------------
  if (renderer === 'doe_contribution') {
    const items = fit.anova
      .filter((r) => r.kind === 'term' || r.kind === 'lof' || r.kind === 'pure_error' || (r.kind === 'residual' && fit.dfPureError === 0))
      .map((r) => ({ label: r.shortLabel, pct: r.pctContribution ?? 0, sig: r.significant === 'significant', kind: r.kind }))
      .sort((a, b) => b.pct - a.pct);
    const padL = 128;
    const padR = 64;
    const topY = 64;
    const botY = H - 52;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const maxP = Math.max(10, ...items.map((it) => it.pct * 1.12));
    const step = ph / Math.max(1, items.length);
    const bh = Math.min(26, Math.max(10, step * 0.68));
    const sx = (v: number) => padL + (v / maxP) * pw;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(style.title || `ANOVA % Contribution — ${fit.responseCol}`, 'Share of total sum of squares (Type-III partial terms + error)')}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {items.map((it, i) => {
          const cy = topY + (i + 0.5) * step;
          const col = it.kind === 'term' ? (it.sig ? pal[0] : '#94A3B8') : '#F59E0B';
          return (
            <g key={`${it.label}_${i}`}>
              <rect x={padL} y={cy - bh / 2} width={Math.max(1, sx(it.pct) - padL)} height={bh} fill={col} />
              <text x={padL - 8} y={cy + 3.5} textAnchor="end" fontSize={fs - 2} fill="#0F172A">{it.label}</text>
              <text x={sx(it.pct) + 5} y={cy + 3.5} fontSize={fs - 2.4} fill="#334155" fontFamily={monoFont}>{it.pct.toFixed(2)}%</text>
            </g>
          );
        })}
        <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          Percentage of Cor Total SS (%)
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 9. REGRESSION COEFFICIENTS PLOT (Coded β ± 95% CI)
  // -------------------------------------------------------------------------
  if (renderer === 'doe_coefficients') {
    const coeffs = fit.coefficients.slice(1);
    const padL = 148;
    const padR = 54;
    const topY = 64;
    const botY = H - 52;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const loRaw = Math.min(0, ...coeffs.map((c) => c.ciLow));
    const hiRaw = Math.max(0, ...coeffs.map((c) => c.ciHigh));
    const xTicks = niceTicks(loRaw, hiRaw, 6);
    const [xLo, xHi] = safeBounds(loRaw, hiRaw, xTicks, 0.08);
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo)) * pw;
    const step = ph / Math.max(1, coeffs.length);

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(style.title || `Coded Regression Coefficients (± 95% CI) — ${fit.responseCol}`, 'Intervals excluding dashed zero line are statistically significant at α = 0.05')}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        <line x1={sx(0)} x2={sx(0)} y1={topY} y2={botY} stroke="#475569" strokeDasharray="4 3" strokeWidth={1.1} />
        {coeffs.map((c, i) => {
          const cy = topY + (i + 0.5) * step;
          const col = c.significant ? pal[0] : '#64748B';
          return (
            <g key={c.shortLabel}>
              <line x1={sx(c.ciLow)} x2={sx(c.ciHigh)} y1={cy} y2={cy} stroke={col} strokeWidth={2} />
              <line x1={sx(c.ciLow)} x2={sx(c.ciLow)} y1={cy - 4} y2={cy + 4} stroke={col} strokeWidth={1.5} />
              <line x1={sx(c.ciHigh)} x2={sx(c.ciHigh)} y1={cy - 4} y2={cy + 4} stroke={col} strokeWidth={1.5} />
              <rect x={sx(c.codedBeta) - 4} y={cy - 4} width={8} height={8} fill={c.significant ? (c.codedBeta >= 0 ? '#D97706' : '#0284C7') : '#94A3B8'} />
              <text x={padL - 8} y={cy + 3.5} textAnchor="end" fontSize={fs - 2.1} fontWeight={c.significant ? 600 : 400} fill="#0F172A">
                {c.shortLabel} ({c.codedBeta.toFixed(2)})
              </text>
            </g>
          );
        })}
        {xTicks.map((t) => <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          Coded Coefficient β ± 95% CI
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 10. PERTURBATION PLOT (Design-Expert Style)
  // -------------------------------------------------------------------------
  if (renderer === 'doe_perturbation') {
    const padL = 74;
    const padR = 165;
    const topY = 64;
    const botY = H - 54;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const xs = Array.from({ length: 33 }, (_, i) => -1 + (i / 32) * 2);
    const curves = fit.factors.map((f, j) => ({
      factor: f,
      pts: xs.map((u) => {
        const pt = [...baseActual];
        pt[j] = f.center + u * f.halfRange;
        return { u, y: fit.predictActual(pt) };
      }),
    }));
    const allY = curves.flatMap((c) => c.pts.map((p) => p.y));
    const yTicks = niceTicks(Math.min(...allY), Math.max(...allY), 5);
    const [yLo, yHi] = safeBounds(Math.min(...allY), Math.max(...allY), yTicks, 0.08);
    const sx = (u: number) => padL + ((u + 1) / 2) * pw;
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(style.title || `Perturbation Plot — ${fit.responseCol}`, 'Deviation from reference midpoint (coded 0.0) sweeping one factor at a time')}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        <line x1={sx(0)} x2={sx(0)} y1={topY} y2={botY} stroke="#94A3B8" strokeDasharray="4 3" />
        {style.showGrid && yTicks.map((t) => <line key={`g${t}`} x1={padL} x2={padL + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" strokeWidth={0.7} />)}
        {curves.map((c, ci) => {
          const d = c.pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.u).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ');
          const end = c.pts[c.pts.length - 1];
          return (
            <g key={c.factor.symbol}>
              <path d={d} fill="none" stroke={pal[ci % pal.length]} strokeWidth={2.3} />
              <text x={sx(end.u) - 8} y={sy(end.y) - 5} fontSize={fs - 2.3} fontWeight={700} fill={pal[ci % pal.length]} fontFamily={monoFont}>
                {c.factor.symbol}
              </text>
            </g>
          );
        })}
        {[-1, -0.5, 0, 0.5, 1].map((t) => (
          <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{t.toFixed(1)}</text>
        ))}
        {yTicks.map((t) => <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        <text x={padL + pw / 2} y={H - 14} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          Deviation from Reference Point (Coded Units)
        </text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {fit.responseCol}
        </text>
        <g transform={`translate(${padL + pw + 16}, ${topY + 12})`}>
          <text x={0} y={0} fontSize={fs - 2} fontWeight={600} fill="#0F172A">Factors</text>
          {curves.map((c, ci) => (
            <g key={c.factor.symbol} transform={`translate(0, ${18 + ci * 20})`}>
              <line x1={0} x2={16} y1={0} y2={0} stroke={pal[ci % pal.length]} strokeWidth={2.5} />
              <text x={21} y={3.5} fontSize={fs - 2.3} fill="#1E293B">{c.factor.symbol}: {c.factor.name.slice(0, 16)}</text>
            </g>
          ))}
        </g>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 11. 3D CUBE PLOT (8 Corners + Centre Predicted Values)
  // -------------------------------------------------------------------------
  if (renderer === 'doe_cube') {
    if (fit.factors.length < 3) {
      return emptySvg(W, H, style.title || 'Cube Plot', 'Cube plot requires at least 3 numeric factors.', font, svgRef);
    }
    const fZ = fit.factors[zIdx];
    const proj = (a: number, b: number, c: number) => ({
      x: W * 0.48 + a * 125 + b * 66,
      y: H * 0.56 - c * 105 - b * 46,
    });
    const corners: { a: number; b: number; c: number; val: number }[] = [];
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) {
        for (const c of [-1, 1]) {
          const pt = [...baseActual];
          pt[xIdx] = fX.center + a * fX.halfRange;
          pt[yIdx] = fY.center + b * fY.halfRange;
          pt[zIdx] = fZ.center + c * fZ.halfRange;
          corners.push({ a, b, c, val: fit.predictActual(pt) });
        }
      }
    }
    const centreVal = fit.predictActual(baseActual);
    const edges: [[number, number, number], [number, number, number]][] = [
      [[-1, -1, -1], [1, -1, -1]], [[-1, 1, -1], [1, 1, -1]], [[-1, -1, 1], [1, -1, 1]], [[-1, 1, 1], [1, 1, 1]],
      [[-1, -1, -1], [-1, 1, -1]], [[1, -1, -1], [1, 1, -1]], [[-1, -1, 1], [-1, 1, 1]], [[1, -1, 1], [1, 1, 1]],
      [[-1, -1, -1], [-1, -1, 1]], [[1, -1, -1], [1, -1, 1]], [[-1, 1, -1], [-1, 1, 1]], [[1, 1, -1], [1, 1, 1]],
    ];
    const vals = [...corners.map((c) => c.val), centreVal];
    const vmin = Math.min(...vals);
    const vmax = Math.max(...vals);
    const cp = proj(0, 0, 0);

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(style.title || `Cube Plot of Predicted ${fit.responseCol}`, `Factors: ${fX.symbol}=${fX.name}, ${fY.symbol}=${fY.name}, ${fZ.symbol}=${fZ.name} (fitted ${fit.order.toUpperCase()})`)}
        {edges.map(([p1, p2], i) => {
          const a = proj(p1[0], p1[1], p1[2]);
          const b = proj(p2[0], p2[1], p2[2]);
          const isBack = (p1[1] === 1 && p2[1] === 1 && (p1[2] === -1 || p2[2] === -1)) || (p1[0] === -1 && p2[0] === -1 && p1[1] === 1);
          return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={isBack ? '#94A3B8' : '#1E293B'} strokeWidth={isBack ? 1 : 1.7} strokeDasharray={isBack ? '4 3' : undefined} />;
        })}
        {corners.map((cn, i) => {
          const p = proj(cn.a, cn.b, cn.c);
          const col = sciSurfaceRamp((cn.val - vmin) / (vmax - vmin || 1), isMono);
          return (
            <g key={i}>
              <circle cx={p.x} cy={p.y} r={8} fill={col} stroke="#0F172A" strokeWidth={1.3} />
              <rect x={p.x + (cn.a > 0 ? 11 : -62)} y={p.y - 10} width={52} height={19} rx={2} fill="#FFFFFF" stroke="#CBD5E1" />
              <text x={p.x + (cn.a > 0 ? 37 : -36)} y={p.y + 3} textAnchor="middle" fontSize={fs - 1.8} fontWeight={600} fill="#0F172A" fontFamily={monoFont}>
                {cn.val.toFixed(1)}
              </text>
            </g>
          );
        })}
        {/* Centre point */}
        <circle cx={cp.x} cy={cp.y} r={7} fill="#FFFFFF" stroke="#1D4ED8" strokeWidth={2} />
        <text x={cp.x} y={cp.y + 20} textAnchor="middle" fontSize={fs - 2} fontWeight={600} fill="#1D4ED8" fontFamily={monoFont}>
          Centre: {centreVal.toFixed(1)}
        </text>
        {/* Axis names */}
        <text x={proj(0, -1, -1).x} y={proj(0, -1, -1).y + 28} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {fX.symbol}: {fX.name} [{formatTick(fX.min)} → {formatTick(fX.max)}]
        </text>
        <text x={proj(-1, -1, 0).x - 76} y={proj(-1, -1, 0).y} textAnchor="end" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {fZ.symbol}: {fZ.name}
        </text>
        <text x={proj(1, 0, -1).x + 68} y={proj(1, 0, -1).y + 18} textAnchor="start" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
          {fY.symbol}: {fY.name}
        </text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 12. DIAGNOSTIC PLOTS (Predicted vs Actual, Residuals, Q-Q, Histogram,
  //     Studentised, Cook's D, Leverage, DFFITS)
  // -------------------------------------------------------------------------
  if (
    renderer === 'doe_pred_vs_actual' ||
    renderer === 'doe_diag_res_pred' ||
    renderer === 'doe_diag_res_run' ||
    renderer === 'doe_diag_normal_res' ||
    renderer === 'doe_diag_res_hist' ||
    renderer === 'doe_diag_studentised' ||
    renderer === 'doe_diag_cooks' ||
    renderer === 'doe_diag_leverage' ||
    renderer === 'doe_diag_dffits'
  ) {
    const padL = 74;
    const padR = 36;
    const topY = 64;
    const botY = H - 54;
    const pw = W - padL - padR;
    const ph = botY - topY;

    if (renderer === 'doe_diag_res_hist') {
      const res = fit.diagnostics.map((d) => d.residual);
      const rMin = Math.min(...res);
      const rMax = Math.max(...res);
      const nBins = Math.max(5, Math.min(12, Math.ceil(Math.sqrt(res.length) + 1)));
      const span = rMax - rMin || 1;
      const bw = span / nBins;
      const counts = new Array<number>(nBins).fill(0);
      res.forEach((v) => {
        const idx = Math.min(nBins - 1, Math.max(0, Math.floor((v - rMin) / bw)));
        counts[idx]++;
      });
      const maxC = Math.max(1, ...counts);
      const yTicks = niceTicks(0, maxC, 5);
      const xTicks = niceTicks(rMin, rMax, 5);
      const sx = (v: number) => padL + ((v - rMin) / span) * pw;
      const sy = (c: number) => topY + ph - (c / (maxC * 1.12)) * ph;

      return (
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
          <rect width={W} height={H} fill="#FFFFFF" />
          {headerBlock(style.title || `Residual Histogram — ${fit.responseCol}`, `RMSE = ${fit.rmse.toFixed(4)} · Shapiro–Wilk W = ${fit.residualShapiroW?.toFixed(3) ?? '—'} (p = ${fit.residualShapiroP !== null ? formatP(fit.residualShapiroP) : '—'})`)}
          <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
          {counts.map((c, i) => {
            const x1 = padL + (i / nBins) * pw;
            const wBar = pw / nBins - 1.5;
            return <rect key={i} x={x1 + 0.75} y={sy(c)} width={Math.max(2, wBar)} height={botY - sy(c)} fill={pal[0]} opacity={0.82} />;
          })}
          {xTicks.map((t) => <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
          {yTicks.map((t) => <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
          <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">Residual (Actual − Predicted)</text>
          <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">Frequency</text>
        </svg>
      );
    }

    let xVals: number[] = [];
    let yVals: number[] = [];
    let xTitle = '';
    let yTitle = '';
    let sub = '';
    let refLinesY: { y: number; label: string; color: string }[] = [];
    let showParity = false;
    let stemMode = false;
    let labels = fit.diagnostics.map((d) => `R${d.runOrder}`);

    if (renderer === 'doe_pred_vs_actual') {
      xVals = fit.diagnostics.map((d) => d.actual);
      yVals = fit.diagnostics.map((d) => d.predicted);
      xTitle = `Actual ${fit.responseCol}`;
      yTitle = `Predicted ${fit.responseCol}`;
      sub = `R² = ${fit.r2.toFixed(4)} · Adj R² = ${fit.adjR2.toFixed(4)} · Pred R² = ${Number.isFinite(fit.predR2) ? fit.predR2.toFixed(4) : '—'} · RMSE = ${fit.rmse.toFixed(3)}`;
      showParity = true;
    } else if (renderer === 'doe_diag_res_pred') {
      xVals = fit.diagnostics.map((d) => d.predicted);
      yVals = fit.diagnostics.map((d) => d.residual);
      xTitle = `Predicted ${fit.responseCol}`;
      yTitle = 'Residual';
      sub = `Checks constant variance (homoscedasticity) · RMSE (σ) = ${fit.rmse.toFixed(4)}`;
      refLinesY = [
        { y: 0, label: '0', color: '#475569' },
        { y: 2 * fit.rmse, label: '+2σ', color: '#D97706' },
        { y: -2 * fit.rmse, label: '−2σ', color: '#D97706' },
      ];
    } else if (renderer === 'doe_diag_res_run') {
      const sorted = [...fit.diagnostics].sort((a, b) => a.runOrder - b.runOrder);
      xVals = sorted.map((d) => d.runOrder);
      yVals = sorted.map((d) => d.residual);
      labels = sorted.map((d) => `R${d.runOrder}`);
      xTitle = 'Run Order';
      yTitle = 'Residual';
      sub = 'Checks time drift, instrument fouling, or block trends across experimental sequence';
      refLinesY = [
        { y: 0, label: '0', color: '#475569' },
        { y: 2 * fit.rmse, label: '+2σ', color: '#D97706' },
        { y: -2 * fit.rmse, label: '−2σ', color: '#D97706' },
      ];
    } else if (renderer === 'doe_diag_normal_res') {
      const sorted = [...fit.diagnostics].sort((a, b) => a.residual - b.residual);
      const n = sorted.length;
      xVals = sorted.map((d) => d.residual);
      yVals = sorted.map((_, i) => normInv(Math.max(1e-4, Math.min(1 - 1e-4, (i + 1 - 0.375) / (n + 0.25)))));
      labels = sorted.map((d) => `R${d.runOrder}`);
      xTitle = 'Ordered Residual';
      yTitle = 'Theoretical Normal Quantile (Z)';
      sub = `Shapiro–Wilk W = ${fit.residualShapiroW?.toFixed(4) ?? '—'} · p = ${fit.residualShapiroP !== null ? formatP(fit.residualShapiroP) : '—'}`;
    } else if (renderer === 'doe_diag_studentised') {
      xVals = fit.diagnostics.map((d) => d.runOrder);
      yVals = fit.diagnostics.map((d) => d.externalStudent);
      xTitle = 'Run Order';
      yTitle = 'Externally Studentised Residual (R-Stud)';
      sub = `Outlier screening: |t_i| > ${fit.tCrit.toFixed(2)} (α=0.05) or > ${fit.bonferroniT.toFixed(2)} (Bonferroni)`;
      refLinesY = [
        { y: 0, label: '0', color: '#475569' },
        { y: fit.tCrit, label: '+t', color: '#D97706' },
        { y: -fit.tCrit, label: '−t', color: '#D97706' },
        { y: 3, label: '+3', color: '#DC2626' },
        { y: -3, label: '−3', color: '#DC2626' },
      ];
      stemMode = true;
    } else if (renderer === 'doe_diag_cooks') {
      xVals = fit.diagnostics.map((d) => d.runOrder);
      yVals = fit.diagnostics.map((d) => d.cooksD);
      xTitle = 'Run Order';
      yTitle = "Cook's Distance (Dᵢ)";
      const thr = 4 / fit.n;
      sub = `Screening threshold 4/n = ${thr.toFixed(3)} · High influence > 1.0`;
      refLinesY = [
        { y: thr, label: `4/n=${thr.toFixed(2)}`, color: '#D97706' },
        ...(Math.max(...yVals) > 0.7 ? [{ y: 1, label: '1.0', color: '#DC2626' }] : []),
      ];
      stemMode = true;
    } else if (renderer === 'doe_diag_leverage') {
      xVals = fit.diagnostics.map((d) => d.runOrder);
      yVals = fit.diagnostics.map((d) => d.leverage);
      xTitle = 'Run Order';
      yTitle = 'Leverage (hᵢᵢ)';
      const avg = fit.p / fit.n;
      const thr = Math.min(1, 2 * avg);
      sub = `Average h = p/n = ${avg.toFixed(3)} · High-leverage threshold 2p/n = ${thr.toFixed(3)}`;
      refLinesY = [
        { y: avg, label: `p/n`, color: '#64748B' },
        { y: thr, label: `2p/n`, color: '#DC2626' },
      ];
      stemMode = true;
    } else {
      // DFFITS
      xVals = fit.diagnostics.map((d) => d.runOrder);
      yVals = fit.diagnostics.map((d) => d.dffits);
      xTitle = 'Run Order';
      yTitle = 'DFFITSᵢ';
      const thr = 2 * Math.sqrt(fit.p / fit.n);
      sub = `Influence threshold ±2√(p/n) = ±${thr.toFixed(3)}`;
      refLinesY = [
        { y: 0, label: '0', color: '#475569' },
        { y: thr, label: `+${thr.toFixed(2)}`, color: '#DC2626' },
        { y: -thr, label: `−${thr.toFixed(2)}`, color: '#DC2626' },
      ];
      stemMode = true;
    }

    const allX = showParity ? [...xVals, ...yVals] : xVals;
    const allY = showParity
      ? [...xVals, ...yVals]
      : [...yVals, ...refLinesY.map((r) => r.y), ...(renderer === 'doe_diag_cooks' || renderer === 'doe_diag_leverage' ? [0] : [])];
    const xTicks = niceTicks(Math.min(...allX), Math.max(...allX), 6);
    const yTicks = niceTicks(Math.min(...allY), Math.max(...allY), 5);
    const [xLo, xHi] = safeBounds(Math.min(...allX), Math.max(...allX), xTicks, 0.06);
    const [yLo, yHi] = safeBounds(Math.min(...allY), Math.max(...allY), yTicks, 0.09);
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo)) * pw;
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    // Normal Q-Q reference line through Q1/Q3
    let qqLine: { x1: number; y1: number; x2: number; y2: number } | null = null;
    if (renderer === 'doe_diag_normal_res' && xVals.length >= 4) {
      const m = mean(xVals);
      const s = sd(xVals) || 1;
      qqLine = { x1: sx(m + yLo * s), y1: sy(yLo), x2: sx(m + yHi * s), y2: sy(yHi) };
    }

    const runLinePath =
      renderer === 'doe_diag_res_run'
        ? xVals.map((xv, i) => `${i === 0 ? 'M' : 'L'}${sx(xv).toFixed(1)},${sy(yVals[i]).toFixed(1)}`).join(' ')
        : '';

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(style.title || `${yTitle} — ${fit.responseCol}`, sub)}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        {style.showGrid && yTicks.map((t) => <line key={`g${t}`} x1={padL} x2={padL + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" strokeWidth={0.7} />)}
        {showParity && <line x1={sx(xLo)} y1={sy(xLo)} x2={sx(xHi)} y2={sy(xHi)} stroke="#64748B" strokeDasharray="5 3" strokeWidth={1.2} />}
        {qqLine && (
          <line
            x1={Math.max(padL, Math.min(padL + pw, qqLine.x1))}
            y1={Math.max(topY, Math.min(botY, qqLine.y1))}
            x2={Math.max(padL, Math.min(padL + pw, qqLine.x2))}
            y2={Math.max(topY, Math.min(botY, qqLine.y2))}
            stroke="#DC2626"
            strokeDasharray="4 3"
            strokeWidth={1.2}
          />
        )}
        {refLinesY.map((rl, i) => (
          <g key={i}>
            <line x1={padL} x2={padL + pw} y1={sy(rl.y)} y2={sy(rl.y)} stroke={rl.color} strokeDasharray={rl.y === 0 ? undefined : '4 3'} strokeWidth={rl.y === 0 ? 1 : 1.1} />
            <text x={padL + pw - 4} y={sy(rl.y) - 3} textAnchor="end" fontSize={fs - 2.8} fill={rl.color} fontFamily={monoFont}>{rl.label}</text>
          </g>
        ))}
        {runLinePath && <path d={runLinePath} fill="none" stroke={pal[0]} strokeWidth={1.3} opacity={0.7} />}
        {xVals.map((xv, i) => {
          const yv = yVals[i];
          const flagged =
            (renderer === 'doe_diag_cooks' && yv > 4 / fit.n) ||
            (renderer === 'doe_diag_studentised' && Math.abs(yv) > fit.tCrit) ||
            (renderer === 'doe_diag_leverage' && yv > (2 * fit.p) / fit.n) ||
            (renderer === 'doe_diag_dffits' && Math.abs(yv) > 2 * Math.sqrt(fit.p / fit.n));
          return (
            <g key={i}>
              {stemMode && (
                <line x1={sx(xv)} x2={sx(xv)} y1={sy(0)} y2={sy(yv)} stroke={flagged ? '#DC2626' : pal[0]} strokeWidth={1.8} />
              )}
              <circle cx={sx(xv)} cy={sy(yv)} r={flagged ? 4.6 : 3.8} fill={flagged ? '#DC2626' : pal[0]} stroke="#FFFFFF" strokeWidth={0.9} />
              {flagged && (
                <text x={sx(xv)} y={sy(yv) - 6} textAnchor="middle" fontSize={fs - 2.8} fontWeight={600} fill="#991B1B" fontFamily={monoFont}>
                  {labels[i]}
                </text>
              )}
            </g>
          );
        })}
        {xTicks.map((t) => <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        {yTicks.map((t) => <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">{xTitle}</text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">{yTitle}</text>
      </svg>
    );
  }

  // -------------------------------------------------------------------------
  // 13. DOE DESIGN VISUALISATIONS: Design Space & Run-Order Randomisation
  // -------------------------------------------------------------------------
  if (renderer === 'doe_design_space') {
    if (fit.factors.length < 2) {
      return emptySvg(W, H, style.title || 'Design Space', 'Requires at least 2 numeric factors.', font, svgRef);
    }
    const padL = 74;
    const padR = 148;
    const topY = 64;
    const botY = H - 54;
    const pw = W - padL - padR;
    const ph = botY - topY;
    const xTicks = niceTicks(fX.min, fX.max, 5);
    const yTicks = niceTicks(fY.min, fY.max, 5);
    const [xLo, xHi] = safeBounds(fX.min, fX.max, xTicks, 0.14);
    const [yLo, yHi] = safeBounds(fY.min, fY.max, yTicks, 0.14);
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo)) * pw;
    const sy = (v: number) => topY + ph - ((v - yLo) / (yHi - yLo)) * ph;

    // Count exact projection overlaps (replicates / centre points)
    const buckets = new Map<string, { x: number; y: number; type: string; count: number }>();
    fit.diagnostics.forEach((d) => {
      const k = `${d.actualX[xIdx].toFixed(3)}|${d.actualX[yIdx].toFixed(3)}`;
      const cur = buckets.get(k);
      if (cur) cur.count++;
      else buckets.set(k, { x: d.actualX[xIdx], y: d.actualX[yIdx], type: d.pointType, count: 1 });
    });

    const typeColor: Record<string, string> = {
      factorial: pal[0],
      axial: '#D97706',
      centre: '#059669',
      custom: '#64748B',
    };

    return (
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
        <rect width={W} height={H} fill="#FFFFFF" />
        {headerBlock(
          style.title || `Experimental Design Space: ${fX.name} × ${fY.name}`,
          `n = ${fit.n} runs · ${buckets.size} unique 2D projections · Pure-error df = ${fit.dfPureError}`
        )}
        <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
        <rect
          x={sx(fX.min)}
          y={sy(fY.max)}
          width={sx(fX.max) - sx(fX.min)}
          height={sy(fY.min) - sy(fY.max)}
          fill="#F8FAFC"
          stroke="#CBD5E1"
          strokeDasharray="4 3"
        />
        {Array.from(buckets.values()).map((b, i) => (
          <g key={i}>
            <circle cx={sx(b.x)} cy={sy(b.y)} r={Math.min(13, 5 + b.count * 1.4)} fill={typeColor[b.type] ?? pal[0]} opacity={0.85} stroke="#FFFFFF" strokeWidth={1.3} />
            {b.count > 1 && (
              <text x={sx(b.x)} y={sy(b.y) + 3.2} textAnchor="middle" fontSize={9} fontWeight={700} fill="#FFFFFF" fontFamily={monoFont}>
                {b.count}
              </text>
            )}
          </g>
        ))}
        {xTicks.map((t) => <text key={`xt${t}`} x={sx(t)} y={botY + 15} textAnchor="middle" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        {yTicks.map((t) => <text key={`yt${t}`} x={padL - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{formatTick(t)}</text>)}
        <text x={padL + pw / 2} y={H - 14} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">{fX.name}</text>
        <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">{fY.name}</text>
        <g transform={`translate(${padL + pw + 18}, ${topY + 14})`}>
          <text x={0} y={0} fontSize={fs - 2} fontWeight={600} fill="#0F172A">Point Types</text>
          {[
            { k: 'factorial', lbl: 'Factorial' },
            { k: 'axial', lbl: 'Axial / Star' },
            { k: 'centre', lbl: 'Centre Point' },
            { k: 'custom', lbl: 'Other / Custom' },
          ].map((it, i) => (
            <g key={it.k} transform={`translate(0, ${20 + i * 20})`}>
              <circle cx={6} cy={0} r={5} fill={typeColor[it.k]} />
              <text x={16} y={3.5} fontSize={fs - 2.2} fill="#334155">{it.lbl}</text>
            </g>
          ))}
          <text x={0} y={114} fontSize={fs - 2.7} fill="#64748B">Numbers inside</text>
          <text x={0} y={126} fontSize={fs - 2.7} fill="#64748B">circles = replicates</text>
        </g>
      </svg>
    );
  }

  // Run-order randomisation & coded factor level sequence plot
  const sorted = [...fit.diagnostics].sort((a, b) => a.runOrder - b.runOrder);
  const padL = 68;
  const padR = 135;
  const topY = 64;
  const botY = H - 52;
  const pw = W - padL - padR;
  const ph = botY - topY;
  const xMin = sorted[0]?.runOrder ?? 1;
  const xMax = sorted[sorted.length - 1]?.runOrder ?? sorted.length;
  const sx = (v: number) => padL + ((v - xMin) / Math.max(1, xMax - xMin)) * pw;
  const sy = (c: number) => topY + ph - ((c + 1.2) / 2.4) * ph;

  return (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block bg-white" style={{ fontFamily: font }}>
      <rect width={W} height={H} fill="#FFFFFF" />
      {headerBlock(style.title || 'Run-Order & Factor Randomisation Sequence', 'Coded factor settings [−1, +1] plotted across experimental run order')}
      <rect x={padL} y={topY} width={pw} height={ph} fill="#FFFFFF" stroke={axisStroke} strokeWidth={1.1} />
      {[-1, 0, 1].map((c) => (
        <g key={c}>
          <line x1={padL} x2={padL + pw} y1={sy(c)} y2={sy(c)} stroke="#E2E8F0" strokeDasharray={c === 0 ? '4 3' : undefined} />
          <text x={padL - 8} y={sy(c) + 3.5} textAnchor="end" fontSize={fs - 2} fill="#475569" fontFamily={monoFont}>{c > 0 ? '+1' : c}</text>
        </g>
      ))}
      {fit.factors.slice(0, 4).map((f, j) => {
        const d = sorted.map((s, i) => `${i === 0 ? 'M' : 'L'}${sx(s.runOrder).toFixed(1)},${sy(s.codedX[j]).toFixed(1)}`).join(' ');
        return (
          <g key={f.symbol}>
            <path d={d} fill="none" stroke={pal[j % pal.length]} strokeWidth={1.8} opacity={0.88} />
            {sorted.map((s, i) => (
              <circle key={i} cx={sx(s.runOrder)} cy={sy(s.codedX[j])} r={3} fill={pal[j % pal.length]} />
            ))}
          </g>
        );
      })}
      <text x={padL + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">Run Order</text>
      <text x={18} y={topY + ph / 2} transform={`rotate(-90 18 ${topY + ph / 2})`} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">Coded Level</text>
      <g transform={`translate(${padL + pw + 16}, ${topY + 14})`}>
        {fit.factors.slice(0, 4).map((f, j) => (
          <g key={f.symbol} transform={`translate(0, ${j * 20})`}>
            <line x1={0} x2={16} y1={0} y2={0} stroke={pal[j % pal.length]} strokeWidth={2.2} />
            <text x={20} y={3.5} fontSize={fs - 2.3} fill="#1E293B">{f.symbol}: {f.name.slice(0, 14)}</text>
          </g>
        ))}
      </g>
    </svg>
  );
};
