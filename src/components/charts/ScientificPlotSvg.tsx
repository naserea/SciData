import React, { useId, useMemo } from 'react';
import {
  aggregateReplicates,
  cleanAxisBaseTitle,
  errorModeLabel,
  fitPolynomialOls,
  formatAxisWithUnit,
  getErrorBarValue,
  parseFiniteNumber,
  SCI_COLOR_SCHEMES,
  SCI_FONT_STACKS,
  tryParseXNumeric,
} from '../../core/plotting/parameterEngine';
import type {
  ReplicatePointSummary,
  SciAxisSettings,
  SciMarkerShape,
  SciPlotKind,
  SciPlotSettings,
} from '../../core/plotting/types';
import { mean, pearsonR, sd } from '../../core/stats/tests';
import { gaussianKde, matInverse, matMul, matTranspose, matVec } from '../../core/stats/regression';
import { quantileType7 } from '../../core/ingest/csvParser';
import type { DataTableAsset } from '../../core/types';

export interface ScientificPlotSvgProps {
  table: DataTableAsset;
  plotKind: SciPlotKind;
  xCol: string;
  yCol: string;
  zCol?: string;
  groupCol?: string;
  errorCol?: string;
  settings: SciPlotSettings;
  svgRef?: React.Ref<SVGSVGElement>;
  /** When provided, renders as a positioned nested <svg> for MultiPanelComposerSvg */
  embedded?: { x: number; y: number; width: number; height: number };
  className?: string;
}

// ---------------------------------------------------------------------------
// Axis & Tick Computation Helpers
// ---------------------------------------------------------------------------

function niceNum(range: number, round: boolean): number {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const exp = Math.floor(Math.log10(range));
  const f = range / Math.pow(10, exp);
  let nf: number;
  if (round) {
    if (f < 1.5) nf = 1;
    else if (f < 3) nf = 2;
    else if (f < 7) nf = 5;
    else nf = 10;
  } else {
    if (f <= 1) nf = 1;
    else if (f <= 2) nf = 2;
    else if (f <= 5) nf = 5;
    else nf = 10;
  }
  return nf * Math.pow(10, exp);
}

interface ComputedScale {
  min: number;
  max: number;
  ticks: number[];
  isLog: boolean;
  logWarning?: string;
}

function computeLinearOrLogScale(
  rawMin: number,
  rawMax: number,
  axis: SciAxisSettings,
  options?: { anchorZero?: boolean; isRecovery?: boolean }
): ComputedScale {
  const isLog = axis.scale === 'log10';
  if (isLog) {
    const posMin = rawMin > 0 ? rawMin : 0.1;
    const posMax = rawMax > posMin ? rawMax : posMin * 10;
    const loExp = axis.min !== null && axis.min > 0 ? Math.floor(Math.log10(axis.min)) : Math.floor(Math.log10(posMin));
    const hiExp = axis.max !== null && axis.max > 0 ? Math.ceil(Math.log10(axis.max)) : Math.ceil(Math.log10(posMax));
    const min = Math.pow(10, loExp);
    const max = Math.pow(10, Math.max(loExp + 1, hiExp));
    const ticks: number[] = [];
    for (let e = loExp; e <= Math.max(loExp + 1, hiExp); e++) {
      ticks.push(Math.pow(10, e));
    }
    return {
      min,
      max,
      ticks,
      isLog: true,
      logWarning: rawMin <= 0 ? 'Non-positive values (≤0) omitted from log10 scale.' : undefined,
    };
  }

  let lo = rawMin;
  let hi = rawMax;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    lo = 0;
    hi = 100;
  }
  if (options?.anchorZero && lo >= 0) lo = 0;
  if (options?.isRecovery && axis.useRecoveryDefaultRange) {
    if (lo >= 0) lo = 0;
    if (hi <= 100) hi = 100;
    else {
      // Never clip > 100% recovery observations!
      hi = Math.ceil(hi / 10) * 10;
    }
  }
  if (lo === hi) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.2;
    lo = options?.anchorZero && lo >= 0 ? 0 : lo - pad;
    hi += pad;
  } else if (!(options?.isRecovery && axis.useRecoveryDefaultRange && hi === 100)) {
    const span = hi - lo;
    hi += span * 0.08;
    if (!(options?.anchorZero && lo === 0)) lo -= span * 0.05;
  }

  if (axis.min !== null && Number.isFinite(axis.min)) lo = axis.min;
  if (axis.max !== null && Number.isFinite(axis.max)) hi = axis.max;
  if (hi <= lo) hi = lo + 1;

  const targetCount = Math.max(2, Math.min(15, axis.tickCount || 6));
  let step: number;
  if (axis.tickInterval !== null && Number.isFinite(axis.tickInterval) && axis.tickInterval > 0) {
    step = axis.tickInterval;
  } else {
    const niceRange = niceNum(hi - lo, false);
    step = niceNum(niceRange / Math.max(1, targetCount - 1), true);
  }

  const start = axis.min !== null ? lo : Math.ceil((lo - 1e-9 * step) / step) * step;
  const ticks: number[] = [];
  for (let v = start, guard = 0; v <= hi + 1e-9 * step && guard < 30; v += step, guard++) {
    const clean = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12));
    if (clean >= lo - 1e-9 * step && clean <= hi + 1e-9 * step) ticks.push(clean);
  }
  if (ticks.length < 2) {
    ticks.length = 0;
    ticks.push(lo, hi);
  }
  return { min: lo, max: hi, ticks, isLog: false };
}

function formatTickValue(v: number, axis: SciAxisSettings, sciGlobal: boolean): string {
  if (!Number.isFinite(v)) return '';
  if (axis.format === 'scientific' || (sciGlobal && Math.abs(v) > 0 && (Math.abs(v) >= 1e4 || Math.abs(v) < 1e-2))) {
    return v.toExponential(Math.max(0, Math.min(4, axis.precision)));
  }
  if (axis.format === 'percent') {
    return `${v.toFixed(Math.max(0, Math.min(3, axis.precision)))}%`;
  }
  if (axis.format === 'fixed') {
    return v.toFixed(Math.max(0, Math.min(5, axis.precision)));
  }
  if (Math.abs(v) === 0) return '0';
  if (Math.abs(v) >= 1000 && Number.isInteger(Math.round(v * 1e6) / 1e6)) return String(Math.round(v));
  const rounded = Number(v.toFixed(Math.max(0, Math.min(4, axis.precision))));
  return String(rounded);
}

function splitMultilineLabel(label: string, allowMultiline: boolean): string[] {
  const s = label.trim();
  if (!allowMultiline) return [s];
  if (s.includes('\n')) return s.split('\n').map((p) => p.trim()).filter(Boolean);
  if (s.includes(' / ')) return s.split(' / ').map((p) => p.trim()).filter(Boolean);
  if (s.length > 14 && s.includes(' ')) {
    const words = s.split(/\s+/);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= 14) cur += ' ' + w;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines.slice(0, 3);
  }
  return [s];
}

function renderMarker(
  shape: SciMarkerShape,
  cx: number,
  cy: number,
  size: number,
  fill: string,
  stroke: string,
  strokeWidth = 1,
  key?: string
) {
  const r = size / 2;
  switch (shape) {
    case 'square':
      return <rect key={key} x={cx - r} y={cy - r} width={size} height={size} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
    case 'circle':
      return <circle key={key} cx={cx} cy={cy} r={r} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />;
    case 'triangle':
      return (
        <polygon
          key={key}
          points={`${cx},${cy - r * 1.15} ${cx - r * 1.1},${cy + r * 0.95} ${cx + r * 1.1},${cy + r * 0.95}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
    case 'diamond':
      return (
        <polygon
          key={key}
          points={`${cx},${cy - r * 1.2} ${cx + r * 1.2},${cy} ${cx},${cy + r * 1.2} ${cx - r * 1.2},${cy}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      );
    case 'cross':
      return (
        <g key={key} stroke={stroke} strokeWidth={Math.max(1.3, strokeWidth)}>
          <line x1={cx - r} y1={cy - r} x2={cx + r} y2={cy + r} />
          <line x1={cx - r} y1={cy + r} x2={cx + r} y2={cy - r} />
        </g>
      );
  }
}

// Quadratic 2D response surface fit: z = b0 + b1*x + b2*y + b3*x^2 + b4*y^2 + b5*x*y
interface Quad2DFit {
  coeffs: number[];
  predict: (x: number, y: number) => number;
  r2: number;
}

function fitQuadratic2D(pts: { x: number; y: number; z: number }[]): Quad2DFit | null {
  if (pts.length < 6) return null;
  const xVals = pts.map((p) => p.x);
  const yVals = pts.map((p) => p.y);
  const mx = mean(xVals);
  const my = mean(yVals);
  const sx = Math.max(1e-9, sd(xVals) || 1);
  const sy = Math.max(1e-9, sd(yVals) || 1);

  const design = (x: number, y: number) => {
    const nx = (x - mx) / sx;
    const ny = (y - my) / sy;
    return [1, nx, ny, nx * nx, ny * ny, nx * ny];
  };
  const X = pts.map((p) => design(p.x, p.y));
  const Z = pts.map((p) => p.z);
  const XT = matTranspose(X);
  const XTX = matMul(XT, X);
  // Small ridge guard only when nearly singular so we never crash
  for (let i = 0; i < XTX.length; i++) XTX[i][i] += 1e-8;
  let inv: number[][];
  try {
    inv = matInverse(XTX);
  } catch {
    return null;
  }
  const coeffs = matVec(inv, matVec(XT, Z));
  if (coeffs.some((c) => !Number.isFinite(c))) return null;

  const predict = (x: number, y: number) => {
    const d = design(x, y);
    let sum = 0;
    for (let i = 0; i < d.length; i++) sum += d[i] * coeffs[i];
    return sum;
  };
  const mz = mean(Z);
  let sse = 0;
  let sst = 0;
  for (const p of pts) {
    const e = p.z - predict(p.x, p.y);
    sse += e * e;
    const d = p.z - mz;
    sst += d * d;
  }
  const r2 = sst > 1e-12 ? Math.max(0, 1 - sse / sst) : 1;
  return { coeffs, predict, r2 };
}

function interpolateHexColor(tRaw: number, palette: 'blue' | 'diverging'): string {
  const t = Math.max(0, Math.min(1, tRaw));
  if (palette === 'diverging') {
    // Blue (#2B4C73) -> White (#FFFFFF) -> Muted Red (#B85249)
    if (t < 0.5) {
      const k = t * 2;
      const r = Math.round(43 + (255 - 43) * k);
      const g = Math.round(76 + (255 - 76) * k);
      const b = Math.round(115 + (255 - 115) * k);
      return `rgb(${r},${g},${b})`;
    }
    const k = (t - 0.5) * 2;
    const r = Math.round(255 + (184 - 255) * k);
    const g = Math.round(255 + (82 - 255) * k);
    const b = Math.round(255 + (73 - 255) * k);
    return `rgb(${r},${g},${b})`;
  }
  // White/Ice -> Steel Blue -> Deep Navy
  const r = Math.round(238 + (33 - 238) * t);
  const g = Math.round(244 + (72 - 244) * t);
  const b = Math.round(249 + (120 - 249) * t);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export const ScientificPlotSvg: React.FC<ScientificPlotSvgProps> = ({
  table,
  plotKind,
  xCol,
  yCol,
  zCol,
  groupCol,
  errorCol,
  settings,
  svgRef,
  embedded,
  className,
}) => {
  const uid = useId().replace(/:/g, '');
  const corrGradId = `sci-corr-grad-${uid}`;
  const hmGradId = `sci-hm-grad-${uid}`;
  const W = embedded ? embedded.width : settings.width;
  const H = embedded ? embedded.height : settings.height;
  const fontStack = SCI_FONT_STACKS[settings.fontFamily] ?? SCI_FONT_STACKS.times_new_roman;
  const scheme = SCI_COLOR_SCHEMES[settings.colorScheme] ?? SCI_COLOR_SCHEMES.grayscale;
  const seriesColors = settings.seriesColors?.length ? settings.seriesColors : scheme.series;

  const isRecoveryY = /recov|er\b|%/i.test(yCol + ' ' + settings.yAxis.unit);
  const xTitleText = formatAxisWithUnit(settings.xAxis.title || cleanAxisBaseTitle(xCol), settings.xAxis.unit);
  const yTitleText = formatAxisWithUnit(settings.yAxis.title || cleanAxisBaseTitle(yCol), settings.yAxis.unit);

  const groupedData = useMemo(() => {
    const groups = new Map<string, typeof table.rows>();
    if (groupCol && table.columns.includes(groupCol)) {
      for (const r of table.rows) {
        const g = String(r[groupCol] ?? '').trim() || '(Unassigned)';
        const arr = groups.get(g) ?? [];
        arr.push(r);
        groups.set(g, arr);
      }
    } else {
      groups.set('', table.rows);
    }
    return Array.from(groups.entries()).map(([name, rows]) => ({
      name,
      rows,
      points: aggregateReplicates({
        rows,
        xCol,
        yCol,
        errorCol,
        sortNumericX: settings.sortNumericX,
      }),
    }));
  }, [table, xCol, yCol, groupCol, errorCol, settings.sortNumericX]);

  const ungroupedPoints: ReplicatePointSummary[] = useMemo(
    () =>
      aggregateReplicates({
        rows: table.rows,
        xCol,
        yCol,
        errorCol,
        sortNumericX: settings.sortNumericX,
      }),
    [table.rows, xCol, yCol, errorCol, settings.sortNumericX]
  );

  // Estimate extra bottom margin for rotated or multiline X labels
  const xLabelsSample = useMemo(() => {
    if (plotKind === 'grouped_bar' || plotKind === 'stacked_bar' || plotKind === 'interaction') {
      return Array.from(new Set(groupedData.flatMap((g) => g.points.map((p) => p.xLabel))));
    }
    return ungroupedPoints.map((p) => p.xLabel);
  }, [plotKind, groupedData, ungroupedPoints]);

  const maxLabelLines = settings.multilineCategoryLabels
    ? Math.max(1, ...xLabelsSample.map((l) => splitMultilineLabel(l, true).length))
    : 1;
  const maxLabelLen = Math.max(1, ...xLabelsSample.map((l) => l.length));
  const rotDeg = settings.xAxis.rotationDeg || (plotKind === 'bar' && maxLabelLen > 9 && xLabelsSample.length >= 6 && maxLabelLines === 1 ? -40 : 0);

  const hasTitle = Boolean(settings.title && settings.title.trim());
  const legendNeeded =
    settings.legendPosition !== 'none' &&
    ((groupCol && groupedData.length > 1) || plotKind === 'grouped_bar' || plotKind === 'stacked_bar' || plotKind === 'interaction');

  const padTop = (hasTitle ? settings.titleFontSize + 24 : settings.panelLabel ? Math.max(28, (settings.panelLabelFontSize || 18) + 12) : 18) + (settings.showDataLabels ? 10 : 0);
  const padRight =
    plotKind === 'heatmap_2d' || plotKind === 'contour_2d' || plotKind === 'corr_heatmap' || plotKind === 'surface_3d'
      ? 86
      : legendNeeded && (settings.legendPosition === 'outside_right' || (plotKind === 'bar' && settings.legendPosition === 'top_right'))
      ? 116
      : 22;
  const extraRotBottom =
    rotDeg !== 0
      ? Math.min(82, Math.abs(Math.sin((rotDeg * Math.PI) / 180)) * maxLabelLen * settings.tickFontSize * 0.58 + 10)
      : (maxLabelLines - 1) * (settings.tickFontSize + 2);
  const padBottom =
    (legendNeeded && settings.legendPosition === 'bottom' ? 68 : 48) +
    extraRotBottom +
    (settings.axisTitleFontSize > 13 ? 6 : 0);
  const padLeft =
    plotKind === 'horizontal_bar'
      ? Math.min(165, Math.max(78, maxLabelLen * settings.tickFontSize * 0.56 + 18))
      : 64 + (settings.axisTitleFontSize > 13 ? 6 : 0);

  const plotW = Math.max(100, W - padLeft - padRight);
  const plotH = Math.max(80, H - padTop - padBottom);
  const x0 = padLeft;
  const y0 = padTop;

  const axisColor = '#000000';
  const gridColor = '#E2E8F0';
  const bg = settings.backgroundColor || '#FFFFFF';

  const mapY = (v: number, scale: ComputedScale) => {
    if (scale.isLog) {
      const lv = Math.log10(Math.max(scale.min, v));
      const lmin = Math.log10(scale.min);
      const lmax = Math.log10(scale.max);
      return y0 + plotH - ((lv - lmin) / Math.max(1e-9, lmax - lmin)) * plotH;
    }
    return y0 + plotH - ((v - scale.min) / Math.max(1e-9, scale.max - scale.min)) * plotH;
  };

  const mapX = (v: number, scale: ComputedScale) => {
    if (scale.isLog) {
      const lv = Math.log10(Math.max(scale.min, v));
      const lmin = Math.log10(scale.min);
      const lmax = Math.log10(scale.max);
      return x0 + ((lv - lmin) / Math.max(1e-9, lmax - lmin)) * plotW;
    }
    return x0 + ((v - scale.min) / Math.max(1e-9, scale.max - scale.min)) * plotW;
  };

  const renderFrameAndTitles = (opts?: {
    yScale?: ComputedScale;
    xScale?: ComputedScale;
    xCats?: string[];
    customXTitle?: string;
    customYTitle?: string;
    horizontal?: boolean;
    warning?: string;
  }) => {
    const yScale = opts?.yScale;
    const xScale = opts?.xScale;
    const xCats = opts?.xCats;
    const tLen = settings.tickLength || 5;
    const xt = opts?.customXTitle ?? xTitleText;
    const yt = opts?.customYTitle ?? yTitleText;

    return (
      <g>
        {/* Plot Area Background */}
        <rect x={x0} y={y0} width={plotW} height={plotH} fill={bg} stroke="none" />

        {/* Subtle optional gridlines (disabled by default in OriginPro preset) */}
        {settings.showGrid && yScale && !opts?.horizontal && yScale.ticks.map((tk, i) => (
          <line key={`gy-${i}`} x1={x0} x2={x0 + plotW} y1={mapY(tk, yScale)} y2={mapY(tk, yScale)} stroke={gridColor} strokeWidth={0.75} />
        ))}
        {settings.showGrid && xScale && !opts?.horizontal && xScale.ticks.map((tk, i) => (
          <line key={`gx-${i}`} y1={y0} y2={y0 + plotH} x1={mapX(tk, xScale)} x2={mapX(tk, xScale)} stroke={gridColor} strokeWidth={0.75} />
        ))}

        {/* Axes & OriginPro 4-sided Black Frame */}
        {settings.fullBoxFrame ? (
          <rect
            x={x0}
            y={y0}
            width={plotW}
            height={plotH}
            fill="none"
            stroke={axisColor}
            strokeWidth={settings.axisLineWidth}
          />
        ) : (
          <g stroke={axisColor} strokeWidth={settings.axisLineWidth}>
            <line x1={x0} y1={y0} x2={x0} y2={y0 + plotH} />
            <line x1={x0} y1={y0 + plotH} x2={x0 + plotW} y2={y0 + plotH} />
          </g>
        )}

        {/* Y Ticks (Standard Vertical Charts) */}
        {yScale && !opts?.horizontal && yScale.ticks.map((tk, i) => {
          const py = mapY(tk, yScale);
          if (py < y0 - 1 || py > y0 + plotH + 1) return null;
          const tkW = settings.tickLineWidth || settings.axisLineWidth || 1.5;
          const tkWeight = settings.boldTickLabels !== false ? 'bold' : 'normal';
          return (
            <g key={`yt-${i}`}>
              <line x1={x0 - tLen} x2={x0} y1={py} y2={py} stroke={axisColor} strokeWidth={tkW} />
              {settings.fullBoxFrame && (
                <line x1={x0 + plotW - tLen * 0.7} x2={x0 + plotW} y1={py} y2={py} stroke={axisColor} strokeWidth={tkW * 0.85} />
              )}
              <text
                x={x0 - tLen - 5}
                y={py + settings.tickFontSize * 0.34}
                textAnchor="end"
                fontFamily={fontStack}
                fontSize={settings.tickFontSize}
                fontWeight={tkWeight}
                fill="#000000"
              >
                {formatTickValue(tk, settings.yAxis, settings.showScientificNotation)}
              </text>
            </g>
          );
        })}

        {/* Numeric X Ticks */}
        {xScale && xScale.ticks.map((tk, i) => {
          const px = mapX(tk, xScale);
          if (px < x0 - 1 || px > x0 + plotW + 1) return null;
          const lbl = formatTickValue(tk, settings.xAxis, settings.showScientificNotation);
          const tkW = settings.tickLineWidth || settings.axisLineWidth || 1.5;
          const tkWeight = settings.boldTickLabels !== false ? 'bold' : 'normal';
          return (
            <g key={`xt-${i}`}>
              <line x1={px} x2={px} y1={y0 + plotH} y2={y0 + plotH + tLen} stroke={axisColor} strokeWidth={tkW} />
              {settings.fullBoxFrame && (
                <line x1={px} x2={px} y1={y0} y2={y0 + tLen * 0.7} stroke={axisColor} strokeWidth={tkW * 0.85} />
              )}
              <text
                x={px}
                y={y0 + plotH + tLen + settings.tickFontSize + 2}
                textAnchor={rotDeg !== 0 ? (rotDeg < 0 ? 'end' : 'start') : 'middle'}
                transform={rotDeg !== 0 ? `rotate(${rotDeg}, ${px}, ${y0 + plotH + tLen + settings.tickFontSize})` : undefined}
                fontFamily={fontStack}
                fontSize={settings.tickFontSize}
                fontWeight={tkWeight}
                fill="#000000"
              >
                {lbl}
              </text>
            </g>
          );
        })}

        {/* Categorical X Ticks */}
        {xCats && xCats.map((cat, i) => {
          const stepW = plotW / Math.max(1, xCats.length);
          const px = x0 + stepW * i + stepW / 2;
          const lines = rotDeg !== 0 ? [cat] : splitMultilineLabel(cat, settings.multilineCategoryLabels);
          const tkW = settings.tickLineWidth || settings.axisLineWidth || 1.5;
          const tkWeight = settings.boldTickLabels !== false ? 'bold' : 'normal';
          return (
            <g key={`xc-${i}`}>
              <line x1={px} x2={px} y1={y0 + plotH} y2={y0 + plotH + tLen} stroke={axisColor} strokeWidth={tkW} />
              {rotDeg !== 0 ? (
                <text
                  x={px}
                  y={y0 + plotH + tLen + settings.tickFontSize * 0.85}
                  textAnchor={rotDeg < 0 ? 'end' : 'start'}
                  transform={`rotate(${rotDeg}, ${px}, ${y0 + plotH + tLen + settings.tickFontSize * 0.6})`}
                  fontFamily={fontStack}
                  fontSize={settings.tickFontSize}
                  fontWeight={tkWeight}
                  fill="#000000"
                >
                  {cat}
                </text>
              ) : (
                <text
                  x={px}
                  y={y0 + plotH + tLen + settings.tickFontSize + 2}
                  textAnchor="middle"
                  fontFamily={fontStack}
                  fontSize={settings.tickFontSize}
                  fontWeight={tkWeight}
                  fill="#000000"
                >
                  {lines.map((ln, li) => (
                    <tspan key={li} x={px} dy={li === 0 ? 0 : settings.tickFontSize + 1.5}>
                      {ln}
                    </tspan>
                  ))}
                </text>
              )}
            </g>
          );
        })}

        {/* Axis Titles (Bold OriginPro Times New Roman) */}
        {xt && (
          <text
            x={x0 + plotW / 2}
            y={H - (legendNeeded && settings.legendPosition === 'bottom' ? 28 : 10)}
            textAnchor="middle"
            fontFamily={fontStack}
            fontSize={settings.axisTitleFontSize}
            fontWeight="bold"
            fill="#000000"
          >
            {xt}
          </text>
        )}
        {yt && (
          <text
            x={16}
            y={y0 + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90, 16, ${y0 + plotH / 2})`}
            fontFamily={fontStack}
            fontSize={settings.axisTitleFontSize}
            fontWeight="bold"
            fill="#000000"
          >
            {yt}
          </text>
        )}

        {/* Title & Panel Label (A, B, C, D — 18 pt Bold Times New Roman) */}
        {settings.panelLabel && (
          <text
            x={10}
            y={Math.max(19, settings.panelLabelFontSize || 18)}
            textAnchor="start"
            fontFamily={fontStack}
            fontSize={settings.panelLabelFontSize || 18}
            fontWeight="bold"
            fill="#000000"
          >
            {settings.panelLabel}
          </text>
        )}
        {hasTitle && (
          <text
            x={x0 + plotW / 2}
            y={22}
            textAnchor="middle"
            fontFamily={fontStack}
            fontSize={settings.titleFontSize}
            fontWeight="bold"
            fill="#000000"
          >
            {settings.title}
          </text>
        )}

        {/* Inline scientific warning note / annotation */}
        {opts?.warning && (
          <text
            x={x0 + 6}
            y={y0 + 14}
            fontFamily={fontStack}
            fontSize={settings.annotationFontSize || 11}
            fontStyle="italic"
            fill="#92400E"
          >
            Note: {opts.warning}
          </text>
        )}
      </g>
    );
  };

  const renderLegend = (items: { label: string; color: string; shape?: 'rect' | 'line_marker' }[]) => {
    if (settings.legendPosition === 'none' || items.length === 0) return null;
    const fs = settings.legendFontSize;
    if (settings.legendPosition === 'bottom') {
      const totalW = items.reduce((acc, it) => acc + it.label.length * fs * 0.58 + 30, 0);
      let cx = Math.max(x0, x0 + (plotW - totalW) / 2);
      const ly = H - 12;
      return (
        <g fontFamily={fontStack} fontSize={fs} fill="#000000">
          {items.map((it, i) => {
            const tx = cx;
            cx += it.label.length * fs * 0.58 + 30;
            return (
              <g key={i}>
                {it.shape === 'line_marker' ? (
                  <g>
                    <line x1={tx} x2={tx + 16} y1={ly - 4} y2={ly - 4} stroke={it.color} strokeWidth={1.6} />
                    {renderMarker(settings.markerShape, tx + 8, ly - 4, 5, it.color, '#000000', 0.8)}
                  </g>
                ) : (
                  <rect x={tx} y={ly - 9} width={11} height={9} fill={it.color} stroke="#000000" strokeWidth={0.8} />
                )}
                <text x={tx + 16} y={ly - 1}>{it.label}</text>
              </g>
            );
          })}
        </g>
      );
    }

    const rowH = fs + 5;
    const boxW = Math.min(180, Math.max(76, ...items.map((it) => it.label.length * fs * 0.56 + 30)));
    const boxH = items.length * rowH + 10;
    let lx = x0 + plotW - boxW - 8;
    let ly = y0 + 8;
    if (settings.legendPosition === 'top_left') {
      lx = x0 + 8;
      ly = y0 + 8;
    } else if (settings.legendPosition === 'bottom_right') {
      lx = x0 + plotW - boxW - 8;
      ly = y0 + plotH - boxH - 8;
    } else if (settings.legendPosition === 'bottom_left') {
      lx = x0 + 8;
      ly = y0 + plotH - boxH - 8;
    } else if (settings.legendPosition === 'outside_right' || (plotKind === 'bar' && settings.legendPosition === 'top_right')) {
      lx = x0 + plotW + 10;
      ly = y0 + 10;
    }
    return (
      <g>
        <rect x={lx} y={ly} width={boxW} height={boxH} fill="#FFFFFF" fillOpacity={0.94} stroke="#000000" strokeWidth={0.75} />
        {items.map((it, i) => {
          const ry = ly + 10 + i * rowH;
          return (
            <g key={i}>
              {it.shape === 'line_marker' ? (
                <g>
                  <line x1={lx + 6} x2={lx + 20} y1={ry + 1} y2={ry + 1} stroke={it.color} strokeWidth={1.6} />
                  {renderMarker(settings.markerShape, lx + 13, ry + 1, 5, it.color, '#000000', 0.8)}
                </g>
              ) : (
                <rect x={lx + 7} y={ry - 4} width={10} height={9} fill={it.color} stroke="#000000" strokeWidth={0.8} />
              )}
              <text x={lx + 24} y={ry + 4} fontFamily={fontStack} fontSize={fs} fill="#000000">
                {it.label.length > 20 ? it.label.slice(0, 19) + '…' : it.label}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  const renderErrorBar = (cx: number, meanVal: number, errVal: number | null, yScale: ComputedScale, color = '#000000', key?: string) => {
    if (!settings.showErrorBars || settings.errorBarMode === 'none' || errVal === null || !Number.isFinite(errVal) || errVal <= 0) return null;
    const yHi = mapY(meanVal + errVal, yScale);
    const yLo = mapY(Math.max(yScale.isLog ? yScale.min : -Infinity, meanVal - errVal), yScale);
    const cap = settings.errorBarCapSize || 5;
    const sw = settings.errorBarWidth || 1.2;
    return (
      <g key={key} stroke={color} strokeWidth={sw}>
        <line x1={cx} x2={cx} y1={yHi} y2={yLo} />
        <line x1={cx - cap} x2={cx + cap} y1={yHi} y2={yHi} />
        <line x1={cx - cap} x2={cx + cap} y1={yLo} y2={yLo} />
      </g>
    );
  };

  const renderEmptyNotice = (msg: string) => (
    <g>
      {renderFrameAndTitles({})}
      <text x={x0 + plotW / 2} y={y0 + plotH / 2} textAnchor="middle" fontFamily={fontStack} fontSize={12} fill="#475569">
        {msg}
      </text>
    </g>
  );

  // -------------------------------------------------------------------------
  // Plot-Specific Vector Bodies
  // -------------------------------------------------------------------------

  const renderPlotBody = (): React.ReactNode => {
    // 1. BAR CHART (Single-series categorical or numeric levels, optional group colouring)
    if (plotKind === 'bar') {
      if (ungroupedPoints.length === 0) return renderEmptyNotice('No valid observations for selected X and Y columns.');
      // Build color map per group when groupCol is set and maps 1:1 to X categories
      const catGroupMap = new Map<string, string>();
      const groupOrder: string[] = [];
      if (groupCol && table.columns.includes(groupCol)) {
        for (const r of table.rows) {
          const xk = String(r[xCol] ?? '').trim();
          const gk = String(r[groupCol] ?? '').trim();
          if (xk && gk && !catGroupMap.has(xk)) {
            catGroupMap.set(xk, gk);
            if (!groupOrder.includes(gk)) groupOrder.push(gk);
          }
        }
      }

      const rawVals: number[] = [];
      for (const p of ungroupedPoints) {
        const err = settings.showErrorBars ? getErrorBarValue(p, settings.errorBarMode) ?? 0 : 0;
        rawVals.push(p.mean, p.mean + err, p.mean - err);
        if (settings.showIndividualPoints) rawVals.push(...p.values);
      }
      const yScale = computeLinearOrLogScale(Math.min(...rawVals), Math.max(...rawVals), settings.yAxis, {
        anchorZero: true,
        isRecovery: isRecoveryY,
      });

      const stepW = plotW / Math.max(1, ungroupedPoints.length);
      const barW = Math.min(80, stepW * (settings.barWidthRatio || 0.62));
      const baseZeroY = mapY(Math.max(yScale.min, 0), yScale);

      return (
        <g>
          {renderFrameAndTitles({ yScale, xCats: ungroupedPoints.map((p) => p.xLabel), warning: yScale.logWarning })}
          {ungroupedPoints.map((pt, i) => {
            const cx = x0 + stepW * i + stepW / 2;
            const py = mapY(pt.mean, yScale);
            const h = Math.max(0, Math.abs(baseZeroY - py));
            const topY = Math.min(baseZeroY, py);
            const gk = catGroupMap.get(pt.xLabel);
            const fill = gk ? seriesColors[groupOrder.indexOf(gk) % seriesColors.length] : settings.barFillColor;
            const err = getErrorBarValue(pt, settings.errorBarMode);

            return (
              <g key={pt.xKey}>
                <rect
                  x={cx - barW / 2}
                  y={topY}
                  width={barW}
                  height={h}
                  fill={fill}
                  stroke={settings.barBorderColor}
                  strokeWidth={settings.barBorderWidth || 1.8}
                />
                {renderErrorBar(cx, pt.mean, err, yScale, '#000000', `eb-${i}`)}
                {settings.showIndividualPoints && pt.values.map((v, vi) => {
                  const jx = pt.values.length > 1 ? ((vi / (pt.values.length - 1)) - 0.5) * barW * 0.45 : 0;
                  return renderMarker('circle', cx + jx, mapY(v, yScale), 4.5, '#FFFFFF', '#000000', 0.9, `pt-${i}-${vi}`);
                })}
                {settings.showDataLabels && (
                  <text
                    x={cx}
                    y={Math.max(y0 + 10, mapY(pt.mean + (settings.showErrorBars && err ? err : 0), yScale) - 6)}
                    textAnchor="middle"
                    fontFamily={fontStack}
                    fontSize={settings.dataLabelFontSize || 11}
                    fontWeight="normal"
                    fill="#000000"
                  >
                    {pt.mean.toFixed(1)}
                  </text>
                )}
              </g>
            );
          })}
          {groupOrder.length > 1 && renderLegend(groupOrder.map((g, i) => ({ label: g, color: seriesColors[i % seriesColors.length] })))}
        </g>
      );
    }

    // 2. HORIZONTAL BAR CHART
    if (plotKind === 'horizontal_bar') {
      if (ungroupedPoints.length === 0) return renderEmptyNotice('No valid observations.');
      const rawVals = ungroupedPoints.flatMap((p) => {
        const err = settings.showErrorBars ? getErrorBarValue(p, settings.errorBarMode) ?? 0 : 0;
        return [p.mean, p.mean + err];
      });
      const xScale = computeLinearOrLogScale(Math.min(...rawVals), Math.max(...rawVals), settings.yAxis, {
        anchorZero: true,
        isRecovery: isRecoveryY,
      });
      const stepH = plotH / Math.max(1, ungroupedPoints.length);
      const barH = Math.min(40, stepH * (settings.barWidthRatio || 0.65));
      const baseZeroX = mapX(Math.max(xScale.min, 0), xScale);

      return (
        <g>
          {renderFrameAndTitles({ xScale, customXTitle: yTitleText, customYTitle: xTitleText, horizontal: true })}
          {ungroupedPoints.map((pt, i) => {
            const cy = y0 + stepH * i + stepH / 2;
            const px = mapX(pt.mean, xScale);
            const w = Math.max(0, px - baseZeroX);
            const err = getErrorBarValue(pt, settings.errorBarMode);
            return (
              <g key={pt.xKey}>
                <text x={x0 - 8} y={cy + settings.tickFontSize * 0.34} textAnchor="end" fontFamily={fontStack} fontSize={settings.tickFontSize} fontWeight={settings.boldTickLabels ? 'bold' : 'normal'} fill="#000000">
                  {pt.xLabel}
                </text>
                <rect x={baseZeroX} y={cy - barH / 2} width={w} height={barH} fill={settings.barFillColor} stroke={settings.barBorderColor} strokeWidth={settings.barBorderWidth || 1.8} />
                {settings.showErrorBars && err !== null && err > 0 && (
                  <g stroke="#000000" strokeWidth={settings.errorBarWidth}>
                    <line x1={mapX(Math.max(0, pt.mean - err), xScale)} x2={mapX(pt.mean + err, xScale)} y1={cy} y2={cy} />
                    <line x1={mapX(pt.mean + err, xScale)} x2={mapX(pt.mean + err, xScale)} y1={cy - 4} y2={cy + 4} />
                    <line x1={mapX(Math.max(0, pt.mean - err), xScale)} x2={mapX(Math.max(0, pt.mean - err), xScale)} y1={cy - 4} y2={cy + 4} />
                  </g>
                )}
              </g>
            );
          })}
        </g>
      );
    }

    // 3. GROUPED BAR & STACKED BAR
    if (plotKind === 'grouped_bar' || plotKind === 'stacked_bar') {
      const cats = Array.from(new Set(groupedData.flatMap((g) => g.points.map((p) => p.xLabel))));
      if (cats.length === 0 || groupedData.length === 0) return renderEmptyNotice('Assign X and Group columns for grouped/stacked bars.');
      const isStacked = plotKind === 'stacked_bar';
      const allVals: number[] = [];
      if (isStacked) {
        for (const c of cats) {
          let sum = 0;
          for (const g of groupedData) {
            const pt = g.points.find((p) => p.xLabel === c);
            if (pt) sum += Math.max(0, pt.mean);
          }
          allVals.push(sum);
        }
      } else {
        for (const g of groupedData) {
          for (const p of g.points) {
            const err = settings.showErrorBars ? getErrorBarValue(p, settings.errorBarMode) ?? 0 : 0;
            allVals.push(p.mean, p.mean + err);
          }
        }
      }
      const yScale = computeLinearOrLogScale(Math.min(0, ...allVals), Math.max(...allVals), settings.yAxis, {
        anchorZero: true,
        isRecovery: isRecoveryY && !isStacked,
      });
      const stepW = plotW / Math.max(1, cats.length);
      const groupSlotW = stepW * 0.78;
      const subBarW = isStacked ? Math.min(68, stepW * settings.barWidthRatio) : Math.max(6, groupSlotW / Math.max(1, groupedData.length));
      const baseZeroY = mapY(Math.max(yScale.min, 0), yScale);

      return (
        <g>
          {renderFrameAndTitles({ yScale, xCats: cats })}
          {cats.map((cat, ci) => {
            const centerX = x0 + stepW * ci + stepW / 2;
            let accY = 0;
            return (
              <g key={cat}>
                {groupedData.map((grp, gi) => {
                  const pt = grp.points.find((p) => p.xLabel === cat);
                  if (!pt) return null;
                  const fill = seriesColors[gi % seriesColors.length];
                  if (isStacked) {
                    const yTop = mapY(accY + Math.max(0, pt.mean), yScale);
                    const yBot = mapY(accY, yScale);
                    accY += Math.max(0, pt.mean);
                    return (
                      <rect
                        key={gi}
                        x={centerX - subBarW / 2}
                        y={yTop}
                        width={subBarW}
                        height={Math.max(0, yBot - yTop)}
                        fill={fill}
                        stroke={settings.barBorderColor}
                        strokeWidth={settings.barBorderWidth || 1.8}
                      />
                    );
                  }
                  const bx = centerX - groupSlotW / 2 + gi * subBarW;
                  const py = mapY(pt.mean, yScale);
                  const err = getErrorBarValue(pt, settings.errorBarMode);
                  return (
                    <g key={gi}>
                      <rect
                        x={bx}
                        y={Math.min(py, baseZeroY)}
                        width={Math.max(4, subBarW - 1.5)}
                        height={Math.max(0, Math.abs(baseZeroY - py))}
                        fill={fill}
                        stroke={settings.barBorderColor}
                        strokeWidth={settings.barBorderWidth || 1.8}
                      />
                      {renderErrorBar(bx + (subBarW - 1.5) / 2, pt.mean, err, yScale, '#000000')}
                    </g>
                  );
                })}
              </g>
            );
          })}
          {renderLegend(groupedData.map((g, i) => ({ label: g.name || yCol, color: seriesColors[i % seriesColors.length] })))}
        </g>
      );
    }

    // 4. LINE + SQUARE MARKERS & INTERACTION PLOT
    if (plotKind === 'line_markers' || plotKind === 'interaction') {
      const series = plotKind === 'interaction' ? groupedData : groupedData.length > 0 ? groupedData : [{ name: yCol, rows: table.rows, points: ungroupedPoints }];
      const allPts = series.flatMap((s) => s.points);
      if (allPts.length === 0) return renderEmptyNotice('No valid observations for line plot.');
      const isNumX = settings.xAxis.mode !== 'categorical' && allPts.every((p) => p.xNumeric !== null);
      const cats = Array.from(new Set(allPts.map((p) => p.xLabel)));

      const allY = allPts.flatMap((p) => {
        const err = settings.showErrorBars ? getErrorBarValue(p, settings.errorBarMode) ?? 0 : 0;
        return [p.mean, p.mean + err, p.mean - err];
      });
      const yScale = computeLinearOrLogScale(Math.min(...allY), Math.max(...allY), settings.yAxis, {
        anchorZero: isRecoveryY,
        isRecovery: isRecoveryY,
      });
      const xScale = isNumX
        ? computeLinearOrLogScale(Math.min(...allPts.map((p) => p.xNumeric!)), Math.max(...allPts.map((p) => p.xNumeric!)), settings.xAxis)
        : undefined;
      const stepW = plotW / Math.max(1, cats.length);

      const getX = (p: ReplicatePointSummary) =>
        isNumX && xScale ? mapX(p.xNumeric!, xScale) : x0 + cats.indexOf(p.xLabel) * stepW + stepW / 2;

      return (
        <g>
          {renderFrameAndTitles({ yScale, xScale, xCats: isNumX ? undefined : cats, warning: yScale.logWarning || xScale?.logWarning })}
          {series.map((s, si) => {
            const pts = [...s.points];
            if (isNumX) pts.sort((a, b) => (a.xNumeric ?? 0) - (b.xNumeric ?? 0));
            const lineCol = series.length === 1 ? '#000000' : seriesColors[si % seriesColors.length];
            const mkFill = series.length === 1 ? (settings.markerFillColor || '#E87575') : seriesColors[si % seriesColors.length];
            const mkBorder = settings.markerBorderColor || '#000000';
            const mkBorderW = settings.markerBorderWidth || 1.2;
            const dash = settings.lineStyle === 'dashed' ? '7,4' : settings.lineStyle === 'dotted' ? '2,3' : undefined;
            const pathD = pts.map((p, pi) => `${pi === 0 ? 'M' : 'L'} ${getX(p).toFixed(2)} ${mapY(p.mean, yScale).toFixed(2)}`).join(' ');
            const shapes: SciMarkerShape[] = [settings.markerShape, 'circle', 'triangle', 'diamond', 'cross'];
            const mkShape = si === 0 ? settings.markerShape : shapes[si % shapes.length];
            return (
              <g key={si}>
                <path d={pathD} fill="none" stroke={lineCol} strokeWidth={settings.lineWidth} strokeDasharray={dash} />
                {pts.map((pt, pi) => {
                  const cx = getX(pt);
                  const cy = mapY(pt.mean, yScale);
                  const err = getErrorBarValue(pt, settings.errorBarMode);
                  return (
                    <g key={pi}>
                      {renderErrorBar(cx, pt.mean, err, yScale, '#000000')}
                      {renderMarker(mkShape, cx, cy, settings.markerSize, mkFill, mkBorder, mkBorderW)}
                      {settings.showDataLabels && (
                        <text x={cx} y={cy - settings.markerSize - 4} textAnchor="middle" fontFamily={fontStack} fontSize={settings.dataLabelFontSize || 11} fontWeight="normal" fill="#000000">
                          {pt.mean.toFixed(1)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}
          {series.length > 1 && renderLegend(series.map((s, i) => ({ label: s.name || `Series ${i + 1}`, color: seriesColors[i % seriesColors.length], shape: 'line_marker' })))}
        </g>
      );
    }

    // 5. ERROR BAR / DOT PLOT
    if (plotKind === 'error_bar' || plotKind === 'dot') {
      if (ungroupedPoints.length === 0) return renderEmptyNotice('No valid observations.');
      const allY = ungroupedPoints.flatMap((p) => {
        const err = settings.showErrorBars ? getErrorBarValue(p, settings.errorBarMode) ?? 0 : 0;
        return [...p.values, p.mean + err, p.mean - err];
      });
      const yScale = computeLinearOrLogScale(Math.min(...allY), Math.max(...allY), settings.yAxis, { isRecovery: isRecoveryY });
      const stepW = plotW / Math.max(1, ungroupedPoints.length);
      return (
        <g>
          {renderFrameAndTitles({ yScale, xCats: ungroupedPoints.map((p) => p.xLabel) })}
          {ungroupedPoints.map((pt, i) => {
            const cx = x0 + stepW * i + stepW / 2;
            const err = getErrorBarValue(pt, settings.errorBarMode);
            return (
              <g key={pt.xKey}>
                {plotKind === 'dot' && pt.values.map((v, vi) => {
                  const off = pt.values.length > 1 ? ((vi / (pt.values.length - 1)) - 0.5) * Math.min(28, stepW * 0.45) : 0;
                  return renderMarker('circle', cx + off, mapY(v, yScale), 5.5, settings.barFillColor, '#000000', 0.9, `d-${i}-${vi}`);
                })}
                {plotKind === 'error_bar' && (
                  <>
                    {renderErrorBar(cx, pt.mean, err, yScale, '#000000')}
                    {renderMarker(settings.markerShape, cx, mapY(pt.mean, yScale), settings.markerSize + 1, settings.barFillColor, '#000000', 1)}
                  </>
                )}
                {plotKind === 'dot' && (
                  <line x1={cx - 12} x2={cx + 12} y1={mapY(pt.mean, yScale)} y2={mapY(pt.mean, yScale)} stroke="#000000" strokeWidth={2} />
                )}
              </g>
            );
          })}
        </g>
      );
    }

    // 6. BOX PLOT & VIOLIN PLOT
    if (plotKind === 'box' || plotKind === 'violin') {
      if (ungroupedPoints.length === 0) return renderEmptyNotice('No valid observations.');
      const allY = ungroupedPoints.flatMap((p) => p.values);
      const yScale = computeLinearOrLogScale(Math.min(...allY), Math.max(...allY), settings.yAxis, { isRecovery: isRecoveryY });
      const stepW = plotW / Math.max(1, ungroupedPoints.length);
      const bw = Math.min(54, stepW * 0.52);

      return (
        <g>
          {renderFrameAndTitles({ yScale, xCats: ungroupedPoints.map((p) => p.xLabel) })}
          {ungroupedPoints.map((pt, i) => {
            const cx = x0 + stepW * i + stepW / 2;
            const yQ1 = mapY(pt.q1, yScale);
            const yQ3 = mapY(pt.q3, yScale);
            const yMed = mapY(pt.median, yScale);
            const yMin = mapY(pt.min, yScale);
            const yMax = mapY(pt.max, yScale);
            return (
              <g key={pt.xKey}>
                {plotKind === 'violin' && pt.values.length >= 3 && (() => {
                  const kde = gaussianKde(pt.values, 36);
                  const maxD = Math.max(1e-9, ...kde.map((k) => k.y));
                  const halfW = bw * 0.52;
                  const right = kde.map((k) => `${(cx + (k.y / maxD) * halfW).toFixed(1)},${mapY(k.x, yScale).toFixed(1)}`);
                  const left = [...kde].reverse().map((k) => `${(cx - (k.y / maxD) * halfW).toFixed(1)},${mapY(k.x, yScale).toFixed(1)}`);
                  return (
                    <polygon
                      points={[...right, ...left].join(' ')}
                      fill={settings.barFillColor}
                      fillOpacity={0.7}
                      stroke="#000000"
                      strokeWidth={1.1}
                    />
                  );
                })()}
                <line x1={cx} x2={cx} y1={yMin} y2={yMax} stroke="#000000" strokeWidth={1.1} />
                <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={yMin} y2={yMin} stroke="#000000" strokeWidth={1.1} />
                <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={yMax} y2={yMax} stroke="#000000" strokeWidth={1.1} />
                <rect
                  x={cx - (plotKind === 'violin' ? 6 : bw / 2)}
                  y={Math.min(yQ1, yQ3)}
                  width={plotKind === 'violin' ? 12 : bw}
                  height={Math.max(2, Math.abs(yQ1 - yQ3))}
                  fill={plotKind === 'violin' ? '#FFFFFF' : settings.barFillColor}
                  stroke="#000000"
                  strokeWidth={1.2}
                />
                <line
                  x1={cx - (plotKind === 'violin' ? 6 : bw / 2)}
                  x2={cx + (plotKind === 'violin' ? 6 : bw / 2)}
                  y1={yMed}
                  y2={yMed}
                  stroke="#000000"
                  strokeWidth={2}
                />
                {(settings.showIndividualPoints || pt.outliers.length > 0) &&
                  (settings.showIndividualPoints ? pt.values : pt.outliers).map((v, vi) =>
                    renderMarker('circle', cx + (vi % 2 === 0 ? -2 : 2), mapY(v, yScale), 4.5, '#FFFFFF', '#000000', 1, `bo-${i}-${vi}`)
                  )}
              </g>
            );
          })}
        </g>
      );
    }

    // 7. SCATTER, CALIBRATION CURVE, RESIDUALS
    if (plotKind === 'scatter' || plotKind === 'calibration' || plotKind === 'residuals') {
      const rawPairs: { x: number; y: number; g: string }[] = [];
      for (const r of table.rows) {
        const xv = parseFiniteNumber(r[xCol]);
        const yv = parseFiniteNumber(r[yCol]);
        if (xv !== null && yv !== null) {
          rawPairs.push({ x: xv, y: yv, g: groupCol ? String(r[groupCol] ?? '').trim() : '' });
        }
      }
      if (rawPairs.length < 2) return renderEmptyNotice('Need at least 2 numeric (X, Y) pairs.');
      const xs = rawPairs.map((p) => p.x);
      const ys = rawPairs.map((p) => p.y);
      const fit = fitPolynomialOls(xs, ys, plotKind === 'calibration' || plotKind === 'residuals' ? 1 : settings.trendOrder);

      if (plotKind === 'residuals') {
        if (!fit) return renderEmptyNotice('Insufficient points to compute linear calibration residuals.');
        const resPts = rawPairs.map((p) => ({ x: p.x, y: p.y - fit.predict(p.x) }));
        const maxAbs = Math.max(1e-6, ...resPts.map((p) => Math.abs(p.y)));
        const yScale = computeLinearOrLogScale(-maxAbs * 1.25, maxAbs * 1.25, { ...settings.yAxis, useRecoveryDefaultRange: false });
        const xScale = computeLinearOrLogScale(Math.min(...xs), Math.max(...xs), settings.xAxis);
        return (
          <g>
            {renderFrameAndTitles({ yScale, xScale, customYTitle: settings.yAxis.title || 'Residual' })}
            <line x1={x0} x2={x0 + plotW} y1={mapY(0, yScale)} y2={mapY(0, yScale)} stroke="#000000" strokeDasharray="4,3" strokeWidth={1.1} />
            {resPts.map((p, i) => (
              <g key={i}>
                <line x1={mapX(p.x, xScale)} x2={mapX(p.x, xScale)} y1={mapY(0, yScale)} y2={mapY(p.y, yScale)} stroke="#94A3B8" strokeWidth={0.9} />
                {renderMarker(settings.markerShape, mapX(p.x, xScale), mapY(p.y, yScale), settings.markerSize, settings.barFillColor, '#000000', 0.9)}
              </g>
            ))}
          </g>
        );
      }

      const xScale = computeLinearOrLogScale(Math.min(...xs), Math.max(...xs), settings.xAxis);
      const yScale = computeLinearOrLogScale(Math.min(...ys), Math.max(...ys), settings.yAxis, { isRecovery: isRecoveryY && plotKind !== 'calibration' });
      const groups = Array.from(new Set(rawPairs.map((p) => p.g)));

      return (
        <g>
          {renderFrameAndTitles({ yScale, xScale, warning: yScale.logWarning || xScale.logWarning })}
          {rawPairs.map((p, i) => {
            const gi = Math.max(0, groups.indexOf(p.g));
            const col = groups.length > 1 ? seriesColors[gi % seriesColors.length] : settings.barFillColor;
            return renderMarker(settings.markerShape, mapX(p.x, xScale), mapY(p.y, yScale), settings.markerSize, col, '#000000', 0.9, `sc-${i}`);
          })}
          {(settings.showTrendLine || plotKind === 'calibration') && fit && (() => {
            const steps = 60;
            const d = Array.from({ length: steps + 1 }, (_, i) => {
              const xv = xScale.min + ((xScale.max - xScale.min) * i) / steps;
              const yv = fit.predict(xv);
              return `${i === 0 ? 'M' : 'L'} ${mapX(xv, xScale).toFixed(2)} ${mapY(yv, yScale).toFixed(2)}`;
            }).join(' ');
            return (
              <g>
                <path d={d} fill="none" stroke="#000000" strokeWidth={settings.lineWidth} strokeDasharray={plotKind === 'calibration' ? undefined : '5,3'} />
                {settings.showTrendEquation && (
                  <g>
                    <rect x={x0 + 10} y={y0 + 10} width={Math.min(plotW - 20, 235)} height={36} fill="#FFFFFF" fillOpacity={0.92} stroke="#000000" strokeWidth={0.7} />
                    <text x={x0 + 16} y={y0 + 25} fontFamily={fontStack} fontSize={10.5} fill="#000000">{fit.equation}</text>
                    <text x={x0 + 16} y={y0 + 39} fontFamily={fontStack} fontSize={10.5} fill="#000000">
                      R² = {fit.r2.toFixed(4)} | RMSE = {fit.rmse.toFixed(3)}
                    </text>
                  </g>
                )}
              </g>
            );
          })()}
          {groups.length > 1 && renderLegend(groups.map((g, i) => ({ label: g || 'All', color: seriesColors[i % seriesColors.length], shape: 'line_marker' })))}
        </g>
      );
    }

    // 8. BLAND–ALTMAN METHOD COMPARISON
    if (plotKind === 'bland_altman') {
      const pairs: { m: number; d: number }[] = [];
      for (const r of table.rows) {
        const a = parseFiniteNumber(r[xCol]);
        const b = parseFiniteNumber(r[yCol]);
        if (a !== null && b !== null) pairs.push({ m: (a + b) / 2, d: a - b });
      }
      if (pairs.length < 3) return renderEmptyNotice('Need ≥ 3 paired observations for Bland–Altman.');
      const bias = mean(pairs.map((p) => p.d));
      const sDiff = sd(pairs.map((p) => p.d));
      const loaHi = bias + 1.96 * sDiff;
      const loaLo = bias - 1.96 * sDiff;
      const xScale = computeLinearOrLogScale(Math.min(...pairs.map((p) => p.m)), Math.max(...pairs.map((p) => p.m)), settings.xAxis);
      const yMin = Math.min(loaLo, ...pairs.map((p) => p.d));
      const yMax = Math.max(loaHi, ...pairs.map((p) => p.d));
      const yScale = computeLinearOrLogScale(yMin, yMax, { ...settings.yAxis, useRecoveryDefaultRange: false });
      return (
        <g>
          {renderFrameAndTitles({ yScale, xScale, customXTitle: `Mean of ${cleanAxisBaseTitle(xCol)} & ${cleanAxisBaseTitle(yCol)}`, customYTitle: `Difference (${cleanAxisBaseTitle(xCol)} − ${cleanAxisBaseTitle(yCol)})` })}
          <line x1={x0} x2={x0 + plotW} y1={mapY(bias, yScale)} y2={mapY(bias, yScale)} stroke="#000000" strokeWidth={1.3} />
          <line x1={x0} x2={x0 + plotW} y1={mapY(loaHi, yScale)} y2={mapY(loaHi, yScale)} stroke="#B85249" strokeDasharray="5,3" strokeWidth={1.2} />
          <line x1={x0} x2={x0 + plotW} y1={mapY(loaLo, yScale)} y2={mapY(loaLo, yScale)} stroke="#B85249" strokeDasharray="5,3" strokeWidth={1.2} />
          <text x={x0 + plotW - 4} y={mapY(bias, yScale) - 4} textAnchor="end" fontFamily={fontStack} fontSize={9.5} fill="#000000">Bias: {bias.toFixed(2)}</text>
          <text x={x0 + plotW - 4} y={mapY(loaHi, yScale) - 4} textAnchor="end" fontFamily={fontStack} fontSize={9.5} fill="#B85249">+1.96 SD: {loaHi.toFixed(2)}</text>
          <text x={x0 + plotW - 4} y={mapY(loaLo, yScale) + 11} textAnchor="end" fontFamily={fontStack} fontSize={9.5} fill="#B85249">−1.96 SD: {loaLo.toFixed(2)}</text>
          {pairs.map((p, i) => renderMarker(settings.markerShape, mapX(p.m, xScale), mapY(p.d, yScale), settings.markerSize, settings.barFillColor, '#000000', 0.9, `ba-${i}`))}
        </g>
      );
    }

    // 9. HISTOGRAM (+ KDE overlay)
    if (plotKind === 'histogram') {
      const vals = table.rows.map((r) => parseFiniteNumber(r[yCol])).filter((v): v is number => v !== null);
      if (vals.length < 3) return renderEmptyNotice('Need ≥ 3 numeric observations for histogram.');
      const mn = Math.min(...vals);
      const mx = Math.max(...vals);
      const bins = Math.max(4, Math.min(16, Math.round(Math.sqrt(vals.length) * 1.4)));
      const bw = Math.max(1e-6, (mx - mn) / bins);
      const counts = new Array<number>(bins).fill(0);
      for (const v of vals) {
        const bi = Math.min(bins - 1, Math.floor((v - mn) / bw));
        counts[bi]++;
      }
      const xScale = computeLinearOrLogScale(mn, mx, settings.xAxis);
      const yScale = computeLinearOrLogScale(0, Math.max(...counts) * 1.12, { ...settings.yAxis, useRecoveryDefaultRange: false }, { anchorZero: true });
      const barPx = plotW / bins;
      return (
        <g>
          {renderFrameAndTitles({ yScale, xScale, customXTitle: yTitleText, customYTitle: 'Frequency (Count)' })}
          {counts.map((c, i) => {
            const topY = mapY(c, yScale);
            const h = Math.max(0, y0 + plotH - topY);
            return <rect key={i} x={x0 + i * barPx} y={topY} width={barPx} height={h} fill={settings.barFillColor} stroke="#000000" strokeWidth={1} />;
          })}
        </g>
      );
    }

    // 10. CORRELATION MATRIX HEATMAP
    if (plotKind === 'corr_heatmap') {
      const numCols = table.columns.filter((c) => {
        const prof = table.profiles.find((p) => p.name === c);
        return prof && (prof.kind === 'continuous' || prof.kind === 'ordinal');
      }).slice(0, 10);
      if (numCols.length < 2) return renderEmptyNotice('Need ≥ 2 numeric columns for correlation matrix.');
      const k = numCols.length;
      const cw = plotW / k;
      const ch = plotH / k;
      return (
        <g>
          {renderFrameAndTitles({ customXTitle: '', customYTitle: '' })}
          {numCols.map((c1, i) =>
            numCols.map((c2, j) => {
              const xs: number[] = [];
              const ys: number[] = [];
              for (const r of table.rows) {
                const a = parseFiniteNumber(r[c1]);
                const b = parseFiniteNumber(r[c2]);
                if (a !== null && b !== null) { xs.push(a); ys.push(b); }
              }
              const rVal = i === j ? 1 : xs.length >= 3 ? pearsonR(xs, ys) : NaN;
              const fill = Number.isFinite(rVal) ? interpolateHexColor((rVal + 1) / 2, 'diverging') : '#F1F5F9';
              return (
                <g key={`${i}-${j}`}>
                  <rect x={x0 + j * cw} y={y0 + i * ch} width={cw} height={ch} fill={fill} stroke="#FFFFFF" strokeWidth={1} />
                  <text
                    x={x0 + j * cw + cw / 2}
                    y={y0 + i * ch + ch / 2 + 4}
                    textAnchor="middle"
                    fontFamily={fontStack}
                    fontSize={Math.max(8, Math.min(11, cw * 0.24))}
                    fill={Math.abs(rVal) > 0.65 ? '#FFFFFF' : '#000000'}
                  >
                    {Number.isFinite(rVal) ? rVal.toFixed(2) : '—'}
                  </text>
                </g>
              );
            })
          )}
          {numCols.map((c, i) => (
            <g key={`lbl-${i}`} fontFamily={fontStack} fontSize={9.5} fill="#000000">
              <text x={x0 - 5} y={y0 + i * ch + ch / 2 + 3} textAnchor="end">{cleanAxisBaseTitle(c).slice(0, 12)}</text>
              <text x={x0 + i * cw + cw / 2} y={y0 + plotH + 14} textAnchor="end" transform={`rotate(-35, ${x0 + i * cw + cw / 2}, ${y0 + plotH + 14})`}>{cleanAxisBaseTitle(c).slice(0, 12)}</text>
            </g>
          ))}
          {/* Diverging colour bar */}
          <defs>
            <linearGradient id={corrGradId} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#2B4C73" />
              <stop offset="50%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#B85249" />
            </linearGradient>
          </defs>
          <rect x={x0 + plotW + 14} y={y0} width={14} height={plotH} fill={`url(#${corrGradId})`} stroke="#000000" strokeWidth={0.8} />
          <text x={x0 + plotW + 33} y={y0 + 8} fontFamily={fontStack} fontSize={9.5}>+1.0</text>
          <text x={x0 + plotW + 33} y={y0 + plotH / 2 + 3} fontFamily={fontStack} fontSize={9.5}>0.0</text>
          <text x={x0 + plotW + 33} y={y0 + plotH} fontFamily={fontStack} fontSize={9.5}>−1.0</text>
        </g>
      );
    }

    // 11. TWO-FACTOR HEATMAP, 2D CONTOUR & 3D SURFACE
    if (plotKind === 'heatmap_2d' || plotKind === 'contour_2d' || plotKind === 'surface_3d') {
      const f2Col = zCol || groupCol;
      if (!f2Col || !table.columns.includes(f2Col)) return renderEmptyNotice('Select a second factor (Z column) for two-factor plots.');
      const pts: { x: number; y: number; z: number; xLbl: string; yLbl: string }[] = [];
      for (const r of table.rows) {
        const xv = parseFiniteNumber(r[xCol]);
        const yv = parseFiniteNumber(r[f2Col]);
        const zv = parseFiniteNumber(r[yCol]);
        if (zv !== null && r[xCol] !== null && r[f2Col] !== null) {
          pts.push({
            x: xv ?? 0,
            y: yv ?? 0,
            z: zv,
            xLbl: String(r[xCol]).trim(),
            yLbl: String(r[f2Col]).trim(),
          });
        }
      }
      if (pts.length === 0) return renderEmptyNotice('No valid (X, Z, Response) measurements.');
      const zMin = Math.min(...pts.map((p) => p.z));
      const zMax = Math.max(...pts.map((p) => p.z));
      const zSpan = Math.max(1e-9, zMax - zMin);

      if (plotKind === 'heatmap_2d') {
        const xCats = Array.from(new Set(pts.map((p) => p.xLbl))).sort((a, b) => {
          const na = tryParseXNumeric(a);
          const nb = tryParseXNumeric(b);
          return na !== null && nb !== null ? na - nb : a.localeCompare(b);
        });
        const yCats = Array.from(new Set(pts.map((p) => p.yLbl))).sort((a, b) => {
          const na = tryParseXNumeric(a);
          const nb = tryParseXNumeric(b);
          return na !== null && nb !== null ? na - nb : a.localeCompare(b);
        });
        const cw = plotW / Math.max(1, xCats.length);
        const ch = plotH / Math.max(1, yCats.length);
        return (
          <g>
            {renderFrameAndTitles({ xCats, customYTitle: cleanAxisBaseTitle(f2Col) })}
            {yCats.map((yc, yi) => (
              <text key={`ycat-${yi}`} x={x0 - 6} y={y0 + (yCats.length - 1 - yi) * ch + ch / 2 + 4} textAnchor="end" fontFamily={fontStack} fontSize={settings.tickFontSize} fill="#000000">
                {yc}
              </text>
            ))}
            {yCats.map((yc, yi) =>
              xCats.map((xc, xi) => {
                const matched = pts.filter((p) => p.xLbl === xc && p.yLbl === yc).map((p) => p.z);
                const py = y0 + (yCats.length - 1 - yi) * ch;
                if (matched.length === 0) {
                  // Clearly distinguish unmeasured empty cells!
                  return (
                    <g key={`${xi}-${yi}`}>
                      <rect x={x0 + xi * cw} y={py} width={cw} height={ch} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={0.8} strokeDasharray="3,2" />
                      <text x={x0 + xi * cw + cw / 2} y={py + ch / 2 + 3} textAnchor="middle" fontFamily={fontStack} fontSize={9} fill="#94A3B8">n/a</text>
                    </g>
                  );
                }
                const m = mean(matched);
                const t = (m - zMin) / zSpan;
                return (
                  <g key={`${xi}-${yi}`}>
                    <rect x={x0 + xi * cw} y={py} width={cw} height={ch} fill={interpolateHexColor(t, 'blue')} stroke="#000000" strokeWidth={0.8} />
                    <text x={x0 + xi * cw + cw / 2} y={py + ch / 2 + 4} textAnchor="middle" fontFamily={fontStack} fontSize={Math.max(9, Math.min(12, cw * 0.22))} fill={t > 0.62 ? '#FFFFFF' : '#000000'}>
                      {m.toFixed(1)}
                    </text>
                  </g>
                );
              })
            )}
            <defs>
              <linearGradient id={hmGradId} x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor="rgb(238,244,249)" />
                <stop offset="100%" stopColor="rgb(33,72,120)" />
              </linearGradient>
            </defs>
            <rect x={x0 + plotW + 14} y={y0} width={14} height={plotH} fill={`url(#${hmGradId})`} stroke="#000000" strokeWidth={0.8} />
            <text x={x0 + plotW + 33} y={y0 + 8} fontFamily={fontStack} fontSize={9.5}>{zMax.toFixed(1)}</text>
            <text x={x0 + plotW + 33} y={y0 + plotH} fontFamily={fontStack} fontSize={9.5}>{zMin.toFixed(1)}</text>
          </g>
        );
      }

      // 2D Contour or 3D Surface — require numeric X & Z and >= 6 observations
      const numPts = pts.filter((p) => Number.isFinite(parseFiniteNumber(p.xLbl)) && Number.isFinite(parseFiniteNumber(p.yLbl)));
      const fit = fitQuadratic2D(numPts);
      if (!fit) {
        return renderEmptyNotice('Need ≥ 6 numeric two-factor observations for quadratic contour/3D surface.');
      }

      const xMin = Math.min(...numPts.map((p) => p.x));
      const xMax = Math.max(...numPts.map((p) => p.x));
      const f2Min = Math.min(...numPts.map((p) => p.y));
      const f2Max = Math.max(...numPts.map((p) => p.y));

      if (plotKind === 'contour_2d') {
        const res = 22;
        const xScale = computeLinearOrLogScale(xMin, xMax, settings.xAxis);
        const yScale = computeLinearOrLogScale(f2Min, f2Max, { ...settings.yAxis, useRecoveryDefaultRange: false });
        const cw = plotW / res;
        const ch = plotH / res;
        const predVals: number[] = [];
        const grid: number[][] = [];
        for (let j = 0; j < res; j++) {
          const row: number[] = [];
          const yv = yScale.min + ((yScale.max - yScale.min) * (j + 0.5)) / res;
          for (let i = 0; i < res; i++) {
            const xv = xScale.min + ((xScale.max - xScale.min) * (i + 0.5)) / res;
            const pv = fit.predict(xv, yv);
            row.push(pv);
            predVals.push(pv);
          }
          grid.push(row);
        }
        const pMin = Math.min(...predVals, zMin);
        const pMax = Math.max(...predVals, zMax);
        const pSpan = Math.max(1e-9, pMax - pMin);

        return (
          <g>
            {renderFrameAndTitles({ yScale, xScale, customYTitle: cleanAxisBaseTitle(f2Col), warning: `Interpolated surface (R²=${fit.r2.toFixed(2)}) — unconfirmed model prediction.` })}
            {grid.map((row, j) =>
              row.map((val, i) => (
                <rect
                  key={`${i}-${j}`}
                  x={x0 + i * cw}
                  y={y0 + (res - 1 - j) * ch}
                  width={cw + 0.5}
                  height={ch + 0.5}
                  fill={interpolateHexColor((val - pMin) / pSpan, 'blue')}
                />
              ))
            )}
            {/* Measured experimental points overlaid */}
            {numPts.map((p, i) => renderMarker('circle', mapX(p.x, xScale), mapY(p.y, yScale), 6, '#FFFFFF', '#000000', 1.2, `cp-${i}`))}
            <defs>
              <linearGradient id={hmGradId} x1="0" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor="rgb(238,244,249)" />
                <stop offset="100%" stopColor="rgb(33,72,120)" />
              </linearGradient>
            </defs>
            <rect x={x0 + plotW + 14} y={y0} width={14} height={plotH} fill={`url(#${hmGradId})`} stroke="#000000" strokeWidth={0.8} />
            <text x={x0 + plotW + 33} y={y0 + 8} fontFamily={fontStack} fontSize={9.5}>{pMax.toFixed(1)}</text>
            <text x={x0 + plotW + 33} y={y0 + plotH} fontFamily={fontStack} fontSize={9.5}>{pMin.toFixed(1)}</text>
          </g>
        );
      }

      // Isometric 3D Surface Plot
      const res = 12;
      const proj = (nx: number, ny: number, nz: number) => {
        // nx, ny in [-1, 1], nz in [0, 1]
        const cx = x0 + plotW * 0.5;
        const cy = y0 + plotH * 0.72;
        const sx = plotW * 0.34;
        const sy = plotH * 0.19;
        const sz = plotH * 0.46;
        return {
          px: cx + (nx - ny) * sx,
          py: cy + (nx + ny) * sy - nz * sz,
        };
      };
      const quads: { pts: string; fill: string; depth: number }[] = [];
      for (let j = 0; j < res; j++) {
        for (let i = 0; i < res; i++) {
          const x1 = -1 + (2 * i) / res;
          const x2 = -1 + (2 * (i + 1)) / res;
          const y1 = -1 + (2 * j) / res;
          const y2 = -1 + (2 * (j + 1)) / res;
          const rx = (n: number) => xMin + ((n + 1) / 2) * (xMax - xMin);
          const ry = (n: number) => f2Min + ((n + 1) / 2) * (f2Max - f2Min);
          const z11 = (fit.predict(rx(x1), ry(y1)) - zMin) / zSpan;
          const z21 = (fit.predict(rx(x2), ry(y1)) - zMin) / zSpan;
          const z22 = (fit.predict(rx(x2), ry(y2)) - zMin) / zSpan;
          const z12 = (fit.predict(rx(x1), ry(y2)) - zMin) / zSpan;
          const c = (v: number) => Math.max(-0.1, Math.min(1.15, v));
          const p1 = proj(x1, y1, c(z11));
          const p2 = proj(x2, y1, c(z21));
          const p3 = proj(x2, y2, c(z22));
          const p4 = proj(x1, y2, c(z12));
          const zAvg = (z11 + z21 + z22 + z12) / 4;
          quads.push({
            pts: `${p1.px.toFixed(1)},${p1.py.toFixed(1)} ${p2.px.toFixed(1)},${p2.py.toFixed(1)} ${p3.px.toFixed(1)},${p3.py.toFixed(1)} ${p4.px.toFixed(1)},${p4.py.toFixed(1)}`,
            fill: interpolateHexColor(zAvg, 'blue'),
            depth: i + j,
          });
        }
      }
      quads.sort((a, b) => a.depth - b.depth);
      const axO = proj(-1, -1, 0);
      const axX = proj(1.08, -1, 0);
      const axY = proj(-1, 1.08, 0);
      const axZ = proj(-1, -1, 1.08);
      return (
        <g>
          {settings.showBorder && <rect x={x0} y={y0} width={plotW} height={plotH} fill={bg} stroke="#000000" strokeWidth={settings.axisLineWidth} />}
          {quads.map((q, idx) => (
            <polygon key={idx} points={q.pts} fill={q.fill} stroke="#1E293B" strokeWidth={0.45} />
          ))}
          <g stroke="#000000" strokeWidth={1.1}>
            <line x1={axO.px} y1={axO.py} x2={axX.px} y2={axX.py} />
            <line x1={axO.px} y1={axO.py} x2={axY.px} y2={axY.py} />
            <line x1={axO.px} y1={axO.py} x2={axZ.px} y2={axZ.py} />
          </g>
          <text x={axX.px + 4} y={axX.py + 8} fontFamily={fontStack} fontSize={10.5} fontWeight="bold">{cleanAxisBaseTitle(xCol)}</text>
          <text x={axY.px - 4} y={axY.py + 12} textAnchor="end" fontFamily={fontStack} fontSize={10.5} fontWeight="bold">{cleanAxisBaseTitle(f2Col)}</text>
          <text x={axZ.px} y={axZ.py - 6} textAnchor="middle" fontFamily={fontStack} fontSize={10.5} fontWeight="bold">{cleanAxisBaseTitle(yCol)}</text>
          <text x={x0 + 8} y={y0 + 14} fontFamily={fontStack} fontSize={9.5} fontStyle="italic" fill="#92400E">
            Model surface (R²={fit.r2.toFixed(2)}) — unmeasured corners are unconfirmed predictions.
          </text>
          {settings.panelLabel && (
            <text x={12} y={Math.max(19, settings.panelLabelFontSize || 18)} fontFamily={fontStack} fontSize={settings.panelLabelFontSize || 18} fontWeight="bold" fill="#000000">
              {settings.panelLabel}
            </text>
          )}
          {hasTitle && (
            <text x={x0 + plotW / 2} y={20} textAnchor="middle" fontFamily={fontStack} fontSize={settings.titleFontSize} fontWeight="bold" fill="#000000">
              {settings.title}
            </text>
          )}
        </g>
      );
    }

    return renderEmptyNotice('Unsupported plot type.');
  };

  const errBadgeText =
    settings.showErrorBars && settings.errorBarMode !== 'none'
      ? ungroupedPoints.some((p) => p.n >= 2 || (settings.errorBarMode === 'column' && p.userError !== null))
        ? `Error bars: ${errorModeLabel(settings.errorBarMode)}`
        : 'n=1 (no error bars computed)'
      : '';

  if (embedded) {
    return (
      <svg
        x={embedded.x}
        y={embedded.y}
        width={embedded.width}
        height={embedded.height}
        viewBox={`0 0 ${W} ${H}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <rect x={0} y={0} width={W} height={H} fill={bg} />
        {renderPlotBody()}
      </svg>
    );
  }

  return (
    <svg
      ref={svgRef}
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      data-plot-kind={plotKind}
      data-err-mode={settings.errorBarMode}
      style={{ backgroundColor: bg, maxWidth: '100%', height: 'auto', display: 'block' }}
    >
      <rect x={0} y={0} width={W} height={H} fill={bg} />
      {renderPlotBody()}
      {errBadgeText && plotKind !== 'heatmap_2d' && plotKind !== 'corr_heatmap' && plotKind !== 'contour_2d' && plotKind !== 'surface_3d' && plotKind !== 'histogram' && plotKind !== 'bland_altman' && (
        <text
          x={W - 10}
          y={H - 5}
          textAnchor="end"
          fontFamily={fontStack}
          fontSize={8.5}
          fill="#64748B"
        >
          {errBadgeText}
        </text>
      )}
    </svg>
  );
};
