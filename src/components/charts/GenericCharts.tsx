import React from 'react';
import type { ChartRendererKind, ChartStyleConfig, DataTableAsset, DatasetRow } from '../../core/types';
import {
  JOURNAL_PRESETS,
  PALETTES,
  deterministicJitter,
  divergingCorrColor,
  fontStackFor,
  formatP,
  formatTick,
  niceTicks,
} from '../../core/viz/palettes';
import {
  chi2RxC,
  compareTwoGroups,
  describe,
  kruskalWallis,
  oneWayAnovaFromSummary,
  oneWayAnovaRaw,
  pearsonCorr,
  spearmanCorr,
} from '../../core/stats/tests';
import {
  computePca,
  fitCalibrationCurve,
  fitPseudoFirstOrder,
  gaussianKde,
  loessSmooth,
} from '../../core/stats/regression';
import { normInv } from '../../core/stats/distributions';
import type { GroupIdentityConfig } from '../../core/mapping/types';
import { getColumnDisplayLabel } from '../../core/mapping/dataMappingEngine';

interface GenericChartProps {
  renderer: ChartRendererKind;
  table: DataTableAsset;
  rows: DatasetRow[];
  params: Record<string, string | string[] | number | boolean | undefined>;
  style: ChartStyleConfig;
  groupIdentityMap?: Record<string, GroupIdentityConfig>;
  svgRef?: React.Ref<SVGSVGElement>;
}

function getNums(rows: DatasetRow[], col: string): { v: number; rowIndex: number }[] {
  const out: { v: number; rowIndex: number }[] = [];
  for (const r of rows) {
    const val = r[col];
    if (typeof val === 'number' && Number.isFinite(val)) out.push({ v: val, rowIndex: r.__rowIndex });
  }
  return out;
}

export const GenericChartSvg: React.FC<GenericChartProps> = ({
  renderer,
  table,
  rows,
  params,
  style,
  groupIdentityMap,
  svgRef,
}) => {
  const pal = PALETTES[style.palette].colors;
  const colColor = (rawKey: string, fallbackIdx: number) =>
    groupIdentityMap?.[rawKey]?.color || pal[fallbackIdx % pal.length];
  const groupLabel = (rawKey: string) =>
    groupIdentityMap?.[rawKey]?.displayLabel || rawKey;
  const varLabel = (col: string) => (col ? getColumnDisplayLabel(table, col) : '');
  const preset = JOURNAL_PRESETS[style.preset];
  const font = fontStackFor(style.font);
  const fs = style.fontSize;
  const W = style.width;
  const H = style.height;
  const axisCol = preset.axisStroke;
  const headerH = style.subtitle ? 56 : 38;

  const wrap = (body: React.ReactNode) => (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block bg-white select-none"
      style={{ fontFamily: font }}
      role="img"
      aria-label={style.title}
    >
      <rect x={0} y={0} width={W} height={H} fill="#FFFFFF" />
      <text x={24} y={24} fontSize={fs + 3} fontWeight={700} fill="#0F172A">{style.title}</text>
      {style.subtitle && <text x={24} y={42} fontSize={fs - 0.5} fill="#475569">{style.subtitle}</text>}
      {body}
    </svg>
  );

  const empty = (msg: string) =>
    wrap(
      <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={fs + 1} fill="#64748B">
        {msg}
      </text>
    );

  const contCols = table.profiles.filter((p) => p.kind === 'continuous').map((p) => p.name);
  const catCols = table.profiles
    .filter((p) => (p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal') && p.uniqueCount >= 2 && p.uniqueCount <= 10)
    .map((p) => p.name);

  const xCol = String(params.xCol || contCols[0] || table.columns[0] || '');
  const yCol = String(params.yCol || contCols[1] || contCols[0] || '');
  const groupCol = String(params.groupCol ?? catCols[0] ?? '');

  // 1. BOXPLOT / VIOLIN / BAR+ERROR
  if (renderer === 'generic_boxplot' || renderer === 'generic_violin' || renderer === 'generic_bar_error') {
    const gc = groupCol && table.columns.includes(groupCol) ? groupCol : '';
    const gKeys = gc
      ? Array.from(new Set(rows.map((r) => r[gc]).filter((v) => v !== null && v !== ''))).map(String).sort().slice(0, 10)
      : ['All'];
    const groups = gKeys.map((gk) => {
      const sub = gc ? rows.filter((r) => String(r[gc]) === gk) : rows;
      return { label: gk, pts: getNums(sub, yCol) };
    }).filter((g) => g.pts.length > 0);

    if (groups.length === 0) return empty(`No numeric observations available for "${yCol}".`);

    const allV = groups.flatMap((g) => g.pts.map((p) => p.v));
    const loRaw = renderer === 'generic_bar_error' ? Math.min(0, Math.min(...allV)) : Math.min(...allV);
    const hiRaw = Math.max(...allV);
    const pad = (hiRaw - loRaw) * 0.12 || 1;
    const ticks = niceTicks(loRaw === 0 ? 0 : loRaw - pad * 0.5, hiRaw + pad * 0.8, 5);
    const dLo = ticks[0];
    const dHi = ticks[ticks.length - 1];
    const px = 76;
    const py = headerH + 26;
    const pw = W - px - 36;
    const ph = H - py - 58;
    const sy = (v: number) => py + ph - ((v - dLo) / Math.max(1e-9, dHi - dLo)) * ph;
    const slot = pw / groups.length;
    const bw = Math.min(72, slot * 0.48);

    let statNote = '';
    if (groups.length === 2 && groups[0].pts.length >= 2 && groups[1].pts.length >= 2) {
      const cmp = compareTwoGroups(groups[0].pts.map((p) => p.v), groups[1].pts.map((p) => p.v));
      statNote = `Welch p=${formatP(cmp.welchP)} · MWU p=${formatP(cmp.mannWhitneyP)} · Hedges' g=${cmp.hedgesG.toFixed(2)}`;
    } else if (groups.length >= 3) {
      const kw = kruskalWallis(groups.map((g) => g.pts.map((p) => p.v)));
      const anValid = groups.filter((g) => g.pts.length >= 2);
      const an = anValid.length >= 2 ? oneWayAnovaRaw(anValid.map((g) => ({ label: g.label, values: g.pts.map((p) => p.v) }))) : null;
      statNote = `${an ? `ANOVA F=${an.F.toFixed(2)} (p=${formatP(an.p)}, η²=${an.eta2.toFixed(2)}) · ` : ''}KW p=${formatP(kw.p)}`;
    }

    return wrap(
      <g>
        {style.showGrid && ticks.map((t) => <line key={t} x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />)}
        <line x1={px} x2={px} y1={py} y2={py + ph} stroke={axisCol} strokeWidth={1.2} />
        <line x1={px} x2={px + pw} y1={py + ph} y2={py + ph} stroke={axisCol} strokeWidth={1.2} />
        {ticks.map((t) => <text key={t} x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.2} fill="#334155">{formatTick(t)}</text>)}
        {style.showAnnotations && statNote && (
          <text x={px + pw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.4} fill="#0F172A">{statNote}</text>
        )}
        {groups.map((g, gi) => {
          const vals = g.pts.map((p) => p.v);
          const sorted = [...vals].sort((a, b) => a - b);
          const d = describe(sorted);
          const cx = px + slot * (gi + 0.5);
          const col = colColor(g.label, gi);
          const dispLabel = groupLabel(g.label);
          const wLo = sorted.find((v) => v >= d.q1 - 1.5 * d.iqr) ?? sorted[0];
          const wHi = [...sorted].reverse().find((v) => v <= d.q3 + 1.5 * d.iqr) ?? sorted[sorted.length - 1];
          const eh = style.errorBarMode === 'sem' ? d.sem : style.errorBarMode === 'ci95' ? d.ci95High - d.mean : d.sd;

          return (
            <g key={g.label}>
              {renderer === 'generic_boxplot' && (
                <>
                  <line x1={cx} x2={cx} y1={sy(wLo)} y2={sy(wHi)} stroke={axisCol} strokeWidth={1.2} />
                  <line x1={cx - bw * 0.28} x2={cx + bw * 0.28} y1={sy(wLo)} y2={sy(wLo)} stroke={axisCol} />
                  <line x1={cx - bw * 0.28} x2={cx + bw * 0.28} y1={sy(wHi)} y2={sy(wHi)} stroke={axisCol} />
                  <rect x={cx - bw / 2} y={sy(d.q3)} width={bw} height={Math.max(2, sy(d.q1) - sy(d.q3))} fill={col} fillOpacity={0.22} stroke={col} strokeWidth={1.7} />
                  <line x1={cx - bw / 2} x2={cx + bw / 2} y1={sy(d.median)} y2={sy(d.median)} stroke="#0F172A" strokeWidth={2.2} />
                </>
              )}
              {renderer === 'generic_violin' && (() => {
                const kde = gaussianKde(vals, 40);
                const maxD = Math.max(...kde.map((k) => k.y), 1e-6);
                const hw = Math.min(54, slot * 0.36);
                const left = kde.map((k) => `${(cx - (k.y / maxD) * hw).toFixed(1)},${sy(Math.max(dLo, Math.min(dHi, k.x))).toFixed(1)}`);
                const right = [...kde].reverse().map((k) => `${(cx + (k.y / maxD) * hw).toFixed(1)},${sy(Math.max(dLo, Math.min(dHi, k.x))).toFixed(1)}`);
                return (
                  <>
                    {kde.length > 1 && <polygon points={[...left, ...right].join(' ')} fill={col} fillOpacity={0.26} stroke={col} strokeWidth={1.3} />}
                    <line x1={cx} x2={cx} y1={sy(wLo)} y2={sy(wHi)} stroke="#0F172A" strokeWidth={1.2} />
                    <rect x={cx - 6} y={sy(d.q3)} width={12} height={Math.max(2, sy(d.q1) - sy(d.q3))} fill={col} />
                    <circle cx={cx} cy={sy(d.median)} r={3} fill="#FFFFFF" />
                  </>
                );
              })()}
              {renderer === 'generic_bar_error' && (
                <>
                  <rect x={cx - bw / 2} y={sy(d.mean)} width={bw} height={Math.max(1, sy(Math.max(dLo, 0)) - sy(d.mean))} fill={col} fillOpacity={0.72} stroke="#0F172A" strokeWidth={1} />
                  <line x1={cx} x2={cx} y1={sy(Math.min(dHi, d.mean + eh))} y2={sy(Math.max(dLo, d.mean - eh))} stroke="#0F172A" strokeWidth={1.5} />
                  <line x1={cx - 8} x2={cx + 8} y1={sy(Math.min(dHi, d.mean + eh))} y2={sy(Math.min(dHi, d.mean + eh))} stroke="#0F172A" strokeWidth={1.5} />
                  <line x1={cx - 8} x2={cx + 8} y1={sy(Math.max(dLo, d.mean - eh))} y2={sy(Math.max(dLo, d.mean - eh))} stroke="#0F172A" strokeWidth={1.5} />
                </>
              )}
              {style.showPoints &&
                g.pts.map((pt) => (
                  <circle key={pt.rowIndex} cx={cx + deterministicJitter(pt.rowIndex) * bw * 0.65} cy={sy(pt.v)} r={2.5} fill={col} fillOpacity={0.68}>
                    <title>{`${dispLabel} Row ${pt.rowIndex}: ${pt.v}`}</title>
                  </circle>
                ))}
              <text x={cx} y={py + ph + 17} textAnchor="middle" fontSize={fs - 1} fontWeight={500} fill="#0F172A">{dispLabel.slice(0, 16)}</text>
              <text x={cx} y={py + ph + 29} textAnchor="middle" fontSize={fs - 2.4} fill="#64748B">{`(n=${vals.length})`}</text>
            </g>
          );
        })}
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{style.xLabel || varLabel(gc) || 'Group'}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{style.yLabel || varLabel(yCol)}</text>
      </g>
    );
  }

  // 2. HISTOGRAM + KDE
  if (renderer === 'generic_histogram') {
    const vals = getNums(rows, xCol).map((p) => p.v);
    if (vals.length < 3) return empty(`Need ≥3 numeric values in "${xCol}" for histogram.`);
    const d = describe(vals);
    const binCount = Math.max(6, Math.min(24, Math.ceil(Math.log2(vals.length) + 1) + 2));
    const span = d.max - d.min || 1;
    const step = span / binCount;
    const counts = new Array<number>(binCount).fill(0);
    for (const v of vals) {
      const idx = Math.min(binCount - 1, Math.floor((v - d.min) / step));
      counts[idx]++;
    }
    const maxC = Math.max(...counts, 1);
    const kde = gaussianKde(vals, 56);
    const kdeScale = vals.length * step;
    const yMax = Math.max(maxC, ...kde.map((k) => k.y * kdeScale)) * 1.15;
    const px = 70;
    const py = headerH + 26;
    const pw = W - px - 32;
    const ph = H - py - 56;
    const sx = (v: number) => px + ((v - d.min) / span) * pw;
    const sy = (c: number) => py + ph - (c / yMax) * ph;
    const yTicks = niceTicks(0, yMax, 5);
    const xTicks = niceTicks(d.min, d.max, 6);

    return wrap(
      <g>
        {style.showGrid && yTicks.map((t) => <line key={t} x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />)}
        {counts.map((c, i) => (
          <rect
            key={i}
            x={sx(d.min + i * step) + 1}
            y={sy(c)}
            width={Math.max(1, pw / binCount - 2)}
            height={py + ph - sy(c)}
            fill={pal[0]}
            fillOpacity={0.35}
            stroke={pal[0]}
          />
        ))}
        <path
          d={kde
            .filter((k) => k.x >= d.min && k.x <= d.max)
            .map((k, i) => `${i === 0 ? 'M' : 'L'}${sx(k.x).toFixed(1)},${sy(k.y * kdeScale).toFixed(1)}`)
            .join(' ')}
          fill="none"
          stroke={pal[1] ?? '#D55E00'}
          strokeWidth={2.2}
        />
        <line x1={sx(d.mean)} x2={sx(d.mean)} y1={py} y2={py + ph} stroke="#0F172A" strokeDasharray="4 3" strokeWidth={1.3} />
        <line x1={sx(d.median)} x2={sx(d.median)} y1={py} y2={py + ph} stroke="#047857" strokeWidth={1.3} />
        <line x1={px} x2={px} y1={py} y2={py + ph} stroke={axisCol} />
        <line x1={px} x2={px + pw} y1={py + ph} y2={py + ph} stroke={axisCol} />
        {yTicks.map((t) => <text key={t} x={px - 7} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.4} fill="#334155">{formatTick(t)}</text>)}
        {xTicks.map((t) => <text key={t} x={sx(t)} y={py + ph + 16} textAnchor="middle" fontSize={fs - 1.4} fill="#334155">{formatTick(t)}</text>)}
        <text x={px + pw - 6} y={py - 7} textAnchor="end" fontSize={fs - 1.7} fill="#334155">
          {`n=${d.n} · mean=${d.mean.toFixed(2)} (dashed) · med=${d.median.toFixed(2)} (green) · skew=${d.skewness.toFixed(2)} · SW p=${formatP(d.shapiroP)}`}
        </text>
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{style.xLabel || varLabel(xCol)}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>Count</text>
      </g>
    );
  }

  // 3. NORMAL Q-Q
  if (renderer === 'generic_qq') {
    const vals = getNums(rows, xCol).map((p) => p.v).sort((a, b) => a - b);
    if (vals.length < 4) return empty(`Need ≥4 numeric values in "${xCol}" for Q–Q plot.`);
    const d = describe(vals);
    const zs = vals.map((_, i) => normInv((i + 0.5) / vals.length));
    const px = 76;
    const py = headerH + 26;
    const pw = W - px - 36;
    const ph = H - py - 56;
    const sx = (z: number) => px + ((z + 3) / 6) * pw;
    const sy = (v: number) => py + ph - ((v - d.min) / Math.max(1e-9, d.max - d.min)) * ph;
    const yTicks = niceTicks(d.min, d.max, 5);
    return wrap(
      <g>
        {style.showGrid && yTicks.map((t) => <line key={t} x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />)}
        <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
        <line x1={sx(-2.6)} y1={sy(d.mean - 2.6 * d.sd)} x2={sx(2.6)} y2={sy(d.mean + 2.6 * d.sd)} stroke="#DC2626" strokeDasharray="5 3" strokeWidth={1.6} />
        {vals.map((v, i) => <circle key={i} cx={sx(zs[i])} cy={sy(v)} r={3} fill={pal[0]} fillOpacity={0.75} />)}
        {yTicks.map((t) => <text key={t} x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.3} fill="#334155">{formatTick(t)}</text>)}
        {[-3, -2, -1, 0, 1, 2, 3].map((z) => <text key={z} x={sx(z)} y={py + ph + 16} textAnchor="middle" fontSize={fs - 1.3} fill="#334155">{z}</text>)}
        <text x={px + pw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.3} fill="#0F172A">
          {`Shapiro–Wilk W = ${d.shapiroW.toFixed(4)}, p = ${formatP(d.shapiroP)} · skewness = ${d.skewness.toFixed(2)}`}
        </text>
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">Theoretical Normal Quantiles (Z)</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{`Observed ${varLabel(xCol)}`}</text>
      </g>
    );
  }

  // 4. SCATTER + OLS + LOESS
  if (renderer === 'generic_scatter') {
    const gc = groupCol && table.columns.includes(groupCol) ? groupCol : '';
    const pairs = rows
      .filter((r) => typeof r[xCol] === 'number' && typeof r[yCol] === 'number')
      .map((r) => ({ x: Number(r[xCol]), y: Number(r[yCol]), g: gc ? String(r[gc] ?? 'Other') : 'All', rowIndex: r.__rowIndex }));
    if (pairs.length < 3) return empty(`Need ≥3 complete (${xCol}, ${yCol}) pairs.`);
    const xs = pairs.map((p) => p.x);
    const ys = pairs.map((p) => p.y);
    const cal = fitCalibrationCurve(xs, ys, 'ols');
    const pc = pearsonCorr(xs, ys);
    const sc = spearmanCorr(xs, ys);
    const lo = loessSmooth(xs, ys, 0.72);
    const xt = niceTicks(Math.min(...xs), Math.max(...xs), 6);
    const yt = niceTicks(Math.min(...ys), Math.max(...ys), 5);
    const px = 76;
    const py = headerH + 26;
    const pw = W - px - 36;
    const ph = H - py - 56;
    const sx = (v: number) => px + ((v - xt[0]) / Math.max(1e-9, xt[xt.length - 1] - xt[0])) * pw;
    const sy = (v: number) => py + ph - ((v - yt[0]) / Math.max(1e-9, yt[yt.length - 1] - yt[0])) * ph;
    const gKeys = Array.from(new Set(pairs.map((p) => p.g))).sort();

    return wrap(
      <g>
        {style.showGrid && yt.map((t) => <line key={t} x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />)}
        {style.showGrid && xt.map((t) => <line key={t} x1={sx(t)} x2={sx(t)} y1={py} y2={py + ph} stroke="#E2E8F0" />)}
        <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
        <line x1={sx(xt[0])} y1={sy(cal.intercept + cal.slope * xt[0])} x2={sx(xt[xt.length - 1])} y2={sy(cal.intercept + cal.slope * xt[xt.length - 1])} stroke="#0F172A" strokeWidth={1.6} strokeDasharray="5 3" />
        {lo.length > 1 && (
          <path d={lo.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')} fill="none" stroke={pal[2] ?? '#009E73'} strokeWidth={2} />
        )}
        {pairs.map((p) => (
          <circle key={p.rowIndex} cx={sx(p.x)} cy={sy(p.y)} r={3.5} fill={colColor(p.g, gKeys.indexOf(p.g))} fillOpacity={0.72}>
            <title>{`Row ${p.rowIndex} (${groupLabel(p.g)}): (${p.x}, ${p.y})`}</title>
          </circle>
        ))}
        {xt.map((t) => <text key={t} x={sx(t)} y={py + ph + 16} textAnchor="middle" fontSize={fs - 1.3} fill="#334155">{formatTick(t)}</text>)}
        {yt.map((t) => <text key={t} x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.3} fill="#334155">{formatTick(t)}</text>)}
        <text x={px + pw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.4} fill="#0F172A">
          {`y = ${cal.slope.toFixed(3)}x + ${cal.intercept.toFixed(2)} · R²=${cal.r2.toFixed(3)} · r=${pc.r.toFixed(2)} (p=${formatP(pc.p)}) · ρ=${sc.rho.toFixed(2)}`}
        </text>
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{style.xLabel || varLabel(xCol)}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{style.yLabel || varLabel(yCol)}</text>
      </g>
    );
  }

  // 5. CALIBRATION CURVE (OLS / WLS + Residual Subplot)
  if (renderer === 'generic_calibration') {
    const pairs = rows
      .filter((r) => typeof r[xCol] === 'number' && typeof r[yCol] === 'number')
      .map((r) => ({ x: Number(r[xCol]), y: Number(r[yCol]) }))
      .sort((a, b) => a.x - b.x);
    if (pairs.length < 3) return empty(`Need ≥3 (${xCol}, ${yCol}) calibration points.`);
    const weighting = (params.weighting as 'ols' | 'wls_1x' | 'wls_1x2') || 'ols';
    const cal = fitCalibrationCurve(pairs.map((p) => p.x), pairs.map((p) => p.y), weighting);
    const xt = niceTicks(Math.min(0, pairs[0].x), pairs[pairs.length - 1].x * 1.05, 6);
    const yt = niceTicks(Math.min(0, ...pairs.map((p) => p.y)), Math.max(...pairs.map((p) => p.y)) * 1.08, 5);
    const px = 76;
    const py = headerH + 20;
    const pw = W - px - 36;
    const phTop = (H - py - 68) * 0.7;
    const pyBot = py + phTop + 26;
    const phBot = (H - py - 68) * 0.3;
    const sx = (v: number) => px + ((v - xt[0]) / Math.max(1e-9, xt[xt.length - 1] - xt[0])) * pw;
    const sy = (v: number) => py + phTop - ((v - yt[0]) / Math.max(1e-9, yt[yt.length - 1] - yt[0])) * phTop;
    const maxR = Math.max(1e-6, ...cal.points.map((p) => Math.abs(p.resid))) * 1.25;
    const syR = (r: number) => pyBot + phBot / 2 - (r / maxR) * (phBot / 2);

    return wrap(
      <g>
        {style.showGrid && yt.map((t) => <line key={t} x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />)}
        <rect x={px} y={py} width={pw} height={phTop} fill="none" stroke={axisCol} />
        <line x1={sx(pairs[0].x)} y1={sy(cal.intercept + cal.slope * pairs[0].x)} x2={sx(pairs[pairs.length - 1].x)} y2={sy(cal.intercept + cal.slope * pairs[pairs.length - 1].x)} stroke={pal[0]} strokeWidth={2.2} />
        {cal.points.map((p, i) => (
          <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={4.2} fill={pal[1] ?? '#D55E00'} stroke="#0F172A">
            <title>{`x=${p.x}, y=${p.y}, pred=${p.pred.toFixed(2)}, resid=${p.resid.toFixed(2)} (${p.relErrorPct.toFixed(1)}%)`}</title>
          </circle>
        ))}
        {yt.map((t) => <text key={t} x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">{formatTick(t)}</text>)}
        <g transform={`translate(${px + 14}, ${py + 12})`}>
          <rect x={0} y={0} width={250} height={60} fill="#F8FAFC" stroke="#CBD5E1" />
          <text x={8} y={16} fontSize={fs - 1.6} fontWeight={600} fill="#0F172A">{`y = ${cal.slope.toFixed(4)}x + ${cal.intercept.toFixed(3)}`}</text>
          <text x={8} y={32} fontSize={fs - 2} fill="#334155">{`R² = ${cal.r2.toFixed(5)} · RMSE (σ) = ${cal.rmse.toFixed(3)}`}</text>
          <text x={8} y={48} fontSize={fs - 2} fill="#334155">{`ICH LOD = ${cal.lod33.toFixed(3)} · LOQ = ${cal.loq10.toFixed(3)}`}</text>
        </g>
        <rect x={px} y={pyBot} width={pw} height={phBot} fill="none" stroke={axisCol} />
        <line x1={px} x2={px + pw} y1={syR(0)} y2={syR(0)} stroke="#64748B" strokeDasharray="3 3" />
        {cal.points.map((p, i) => (
          <g key={i}>
            <line x1={sx(p.x)} x2={sx(p.x)} y1={syR(0)} y2={syR(p.resid)} stroke={pal[0]} strokeWidth={1.6} />
            <circle cx={sx(p.x)} cy={syR(p.resid)} r={3.2} fill={pal[0]} />
          </g>
        ))}
        {xt.map((t) => <text key={t} x={sx(t)} y={pyBot + phBot + 15} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">{formatTick(t)}</text>)}
        <text x={24} y={py + phTop / 2} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + phTop / 2})`}>{style.yLabel || yCol}</text>
        <text x={24} y={pyBot + phBot / 2} textAnchor="middle" fontSize={fs - 2} fill="#334155" transform={`rotate(-90 24 ${pyBot + phBot / 2})`}>Resid</text>
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{style.xLabel || xCol}</text>
      </g>
    );
  }

  // 6. BLAND-ALTMAN
  if (renderer === 'generic_bland_altman') {
    const pairs = rows
      .filter((r) => typeof r[xCol] === 'number' && typeof r[yCol] === 'number')
      .map((r) => ({ m: (Number(r[xCol]) + Number(r[yCol])) / 2, d: Number(r[xCol]) - Number(r[yCol]), rowIndex: r.__rowIndex }));
    if (pairs.length < 3) return empty(`Need ≥3 paired observations (${xCol}, ${yCol}).`);
    const ds = describe(pairs.map((p) => p.d));
    const loaHi = ds.mean + 1.96 * ds.sd;
    const loaLo = ds.mean - 1.96 * ds.sd;
    const xt = niceTicks(Math.min(...pairs.map((p) => p.m)), Math.max(...pairs.map((p) => p.m)), 6);
    const yt = niceTicks(Math.min(loaLo, ds.min) * 1.1, Math.max(loaHi, ds.max) * 1.1, 5);
    const px = 76;
    const py = headerH + 26;
    const pw = W - px - 42;
    const ph = H - py - 56;
    const sx = (v: number) => px + ((v - xt[0]) / Math.max(1e-9, xt[xt.length - 1] - xt[0])) * pw;
    const sy = (v: number) => py + ph - ((v - yt[0]) / Math.max(1e-9, yt[yt.length - 1] - yt[0])) * ph;
    return wrap(
      <g>
        <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
        <line x1={px} x2={px + pw} y1={sy(ds.mean)} y2={sy(ds.mean)} stroke={pal[0]} strokeWidth={1.6} />
        <line x1={px} x2={px + pw} y1={sy(loaHi)} y2={sy(loaHi)} stroke="#DC2626" strokeDasharray="4 3" />
        <line x1={px} x2={px + pw} y1={sy(loaLo)} y2={sy(loaLo)} stroke="#DC2626" strokeDasharray="4 3" />
        {pairs.map((p) => <circle key={p.rowIndex} cx={sx(p.m)} cy={sy(p.d)} r={3.2} fill={pal[0]} fillOpacity={0.68} />)}
        {xt.map((t) => <text key={t} x={sx(t)} y={py + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">{formatTick(t)}</text>)}
        {yt.map((t) => <text key={t} x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">{formatTick(t)}</text>)}
        <text x={px + pw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.5} fill="#0F172A">
          {`Bias = ${ds.mean.toFixed(2)} · 95% LoA = [${loaLo.toFixed(2)}, ${loaHi.toFixed(2)}]`}
        </text>
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{`Mean of (${xCol}, ${yCol})`}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{`${xCol} − ${yCol}`}</text>
      </g>
    );
  }

  // 7. CORRELATION HEATMAP
  if (renderer === 'generic_corr_heatmap') {
    const vars = (Array.isArray(params.cols) ? params.cols : contCols).slice(0, 10);
    if (vars.length < 2) return empty('Need ≥2 continuous columns for correlation heatmap.');
    const m = vars.length;
    const size = Math.min(W - 180, H - headerH - 80);
    const px = (W - size) / 2 - 12;
    const py = headerH + 40;
    const cs = size / m;
    return wrap(
      <g>
        {vars.map((v, i) => (
          <g key={v}>
            <text x={px + i * cs + cs / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.6} fontWeight={600} fill="#0F172A">{v.slice(0, 10)}</text>
            <text x={px - 8} y={py + i * cs + cs / 2 + 3.5} textAnchor="end" fontSize={fs - 1.6} fontWeight={600} fill="#0F172A">{v.slice(0, 12)}</text>
          </g>
        ))}
        {vars.map((va, i) =>
          vars.map((vb, j) => {
            if (i === j) {
              return <rect key={`${va}_${vb}`} x={px + j * cs} y={py + i * cs} width={cs - 1} height={cs - 1} fill="#E2E8F0" />;
            }
            const sub = rows.filter((r) => typeof r[va] === 'number' && typeof r[vb] === 'number');
            const res = spearmanCorr(sub.map((r) => Number(r[va])), sub.map((r) => Number(r[vb])));
            const dark = Math.abs(res.rho) > 0.55;
            return (
              <g key={`${va}_${vb}`}>
                <rect x={px + j * cs} y={py + i * cs} width={cs - 1} height={cs - 1} fill={divergingCorrColor(res.rho)}>
                  <title>{`${va} vs ${vb}: ρ=${res.rho.toFixed(3)}, p=${formatP(res.p)}`}</title>
                </rect>
                <text x={px + j * cs + cs / 2} y={py + i * cs + cs / 2 + 3.5} textAnchor="middle" fontSize={fs - 2.4} fill={dark ? '#FFFFFF' : '#0F172A'}>
                  {Number.isFinite(res.rho) ? res.rho.toFixed(2) : '—'}
                </text>
              </g>
            );
          })
        )}
      </g>
    );
  }

  // 8. STACKED BAR (Cross-tab)
  if (renderer === 'generic_stacked_bar') {
    const fc = String(params.fillCol || catCols[1] || catCols[0] || '');
    const xc = String(params.xCol || catCols[0] || '');
    const xKeys = Array.from(new Set(rows.map((r) => r[xc]).filter((v) => v !== null && v !== ''))).map(String).sort().slice(0, 8);
    const fKeys = Array.from(new Set(rows.map((r) => r[fc]).filter((v) => v !== null && v !== ''))).map(String).sort().slice(0, 8);
    if (xKeys.length < 2 || fKeys.length < 2) return empty('Select two categorical columns with ≥2 levels.');
    const mat = fKeys.map((fk) => xKeys.map((xk) => rows.filter((r) => String(r[xc]) === xk && String(r[fc]) === fk).length));
    const chi = chi2RxC(mat);
    const px = 72;
    const py = headerH + 30;
    const pw = W - px - 36;
    const ph = H - py - 68;
    const sy = (p: number) => py + ph - (p / 100) * ph;
    const slot = pw / xKeys.length;
    const bw = Math.min(82, slot * 0.55);
    return wrap(
      <g>
        {[0, 25, 50, 75, 100].map((t) => (
          <g key={t}>
            {style.showGrid && <line x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />}
            <text x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.3} fill="#334155">{`${t}%`}</text>
          </g>
        ))}
        <line x1={px} x2={px} y1={py} y2={py + ph} stroke={axisCol} />
        <line x1={px} x2={px + pw} y1={py + ph} y2={py + ph} stroke={axisCol} />
        <text x={px + pw / 2} y={py - 10} textAnchor="middle" fontSize={fs - 1.4} fill="#0F172A">
          {`Pearson χ²(${chi.df}) = ${chi.chi2.toFixed(2)}, p = ${formatP(chi.p)}`}
        </text>
        {xKeys.map((xk, xi) => {
          const total = fKeys.reduce((a, _, fi) => a + mat[fi][xi], 0) || 1;
          let cum = 0;
          const cx = px + slot * (xi + 0.5);
          return (
            <g key={xk}>
              {fKeys.map((fk, fi) => {
                const pct = (mat[fi][xi] / total) * 100;
                const yt = sy(cum + pct);
                const h = sy(cum) - yt;
                cum += pct;
                return (
                  <g key={fk}>
                    <rect x={cx - bw / 2} y={yt} width={bw} height={h} fill={pal[fi % pal.length]} stroke="#FFFFFF" />
                    {h > 15 && <text x={cx} y={yt + h / 2 + 4} textAnchor="middle" fontSize={fs - 2} fill="#FFFFFF" fontWeight={600}>{`${pct.toFixed(0)}%`}</text>}
                  </g>
                );
              })}
              <text x={cx} y={py + ph + 17} textAnchor="middle" fontSize={fs - 1.2} fill="#0F172A">{`${xk} (n=${total})`}</text>
            </g>
          );
        })}
        <g transform={`translate(${px}, ${H - 18})`}>
          {fKeys.map((fk, fi) => (
            <g key={fk} transform={`translate(${fi * 100}, 0)`}>
              <rect x={0} y={-9} width={10} height={10} fill={pal[fi % pal.length]} />
              <text x={14} y={0} fontSize={fs - 2} fill="#334155">{`${fc}=${fk}`}</text>
            </g>
          ))}
        </g>
      </g>
    );
  }

  // 9. PCA BIPLOT
  if (renderer === 'generic_pca') {
    const vars = (Array.isArray(params.cols) ? params.cols : contCols).slice(0, 8);
    const sub = rows.filter((r) => vars.every((v) => typeof r[v] === 'number'));
    if (vars.length < 3 || sub.length < 5) return empty('Need ≥3 numeric columns and ≥5 complete rows for PCA.');
    const pca = computePca(sub.map((r) => vars.map((v) => Number(r[v]))), vars);
    const gc = groupCol && table.columns.includes(groupCol) ? groupCol : '';
    const gKeys = gc ? Array.from(new Set(sub.map((r) => String(r[gc] ?? 'Other')))).sort() : ['All'];
    const px = 72;
    const py = headerH + 22;
    const pw = W - px - 36;
    const ph = H - py - 56;
    const mX = Math.max(2, ...pca.scores.map((s) => Math.abs(s[0]))) * 1.15;
    const mY = Math.max(2, ...pca.scores.map((s) => Math.abs(s[1]))) * 1.15;
    const sx = (v: number) => px + ((v + mX) / (2 * mX)) * pw;
    const sy = (v: number) => py + ph - ((v + mY) / (2 * mY)) * ph;
    const ls = Math.min(mX, mY) * 0.8;
    return wrap(
      <g>
        <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
        <line x1={sx(0)} x2={sx(0)} y1={py} y2={py + ph} stroke="#CBD5E1" strokeDasharray="3 3" />
        <line x1={px} x2={px + pw} y1={sy(0)} y2={sy(0)} stroke="#CBD5E1" strokeDasharray="3 3" />
        {pca.scores.map((sc, i) => (
          <circle key={i} cx={sx(sc[0])} cy={sy(sc[1])} r={3.5} fill={pal[gKeys.indexOf(gc ? String(sub[i][gc] ?? 'Other') : 'All') % pal.length]} fillOpacity={0.68} />
        ))}
        {pca.loadings.map((ld) => (
          <g key={ld.variable}>
            <line x1={sx(0)} y1={sy(0)} x2={sx(ld.pc1 * ls)} y2={sy(ld.pc2 * ls)} stroke="#0F172A" strokeWidth={1.5} />
            <text x={sx(ld.pc1 * ls) + (ld.pc1 >= 0 ? 5 : -5)} y={sy(ld.pc2 * ls)} textAnchor={ld.pc1 >= 0 ? 'start' : 'end'} fontSize={fs - 1.5} fontWeight={600} fill="#0F172A">
              {ld.variable}
            </text>
          </g>
        ))}
        <text x={px + pw / 2} y={H - 14} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{`PC1 (${pca.explainedVarPct[0].toFixed(1)}%)`}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{`PC2 (${pca.explainedVarPct[1].toFixed(1)}%)`}</text>
      </g>
    );
  }

  // 10. SUMMARY ANOVA & KINETIC FIT (for any uploaded mean±SD table!)
  if (renderer === 'generic_anova_tukey' && table.summarySpec) {
    const s = table.summarySpec;
    const valid = rows
      .map((r) => {
        const meanVal = typeof r[s.meanCol] === 'number' ? (r[s.meanCol] as number) : Number(r[s.meanCol]);
        const rawSd = r[s.sdCol];
        const sdNum = rawSd === null || rawSd === undefined || rawSd === '' ? 0 : Number(rawSd);
        return {
          label: String(r[s.xCol] ?? '').trim(),
          mean: meanVal,
          sd: Number.isFinite(sdNum) && sdNum >= 0 ? sdNum : 0,
        };
      })
      .filter((d) => d.label.length > 0 && Number.isFinite(d.mean));
    if (valid.length < 2) return empty('Need ≥2 factor levels with valid numeric means.');
    const labels = valid.map((d) => d.label);
    const means = valid.map((d) => d.mean);
    const sds = valid.map((d) => d.sd);
    const hasSd = sds.some((v) => v > 0);
    const an = oneWayAnovaFromSummary(labels, means, sds, labels.map(() => s.n));
    const maxVal = Math.max(...an.groups.map((g) => g.mean + g.sd));
    const yHi = Math.max(1e-6, (Number.isFinite(maxVal) && maxVal > 0 ? maxVal : 1) * 1.22);
    const ticks = niceTicks(0, yHi, 5);
    const yTop = ticks[ticks.length - 1] > 0 ? ticks[ticks.length - 1] : yHi;
    const rotateLabels = an.groups.length > 6 || labels.some((l) => l.length > 9);
    const px = 76;
    const py = headerH + 26;
    const pw = W - px - 36;
    const bottomPad = rotateLabels ? 86 : 56;
    const ph = Math.max(120, H - py - bottomPad);
    const sy = (v: number) => py + ph - (v / yTop) * ph;
    const slot = pw / an.groups.length;
    const bw = Math.min(68, Math.max(14, slot * 0.54));
    const subtitleStat =
      hasSd && Number.isFinite(an.F) && Number.isFinite(an.p)
        ? `Summary ANOVA F(${an.dfBetween},${an.dfWithin})=${an.F.toFixed(2)}, p=${formatP(an.p, 4)}, η²=${an.eta2.toFixed(2)} (n=${s.n}/level)`
        : `Summary means across ${an.groups.length} levels (SD unavailable or zero)`;
    return wrap(
      <g>
        {ticks.map((t) => (
          <g key={t}>
            {style.showGrid && <line x1={px} x2={px + pw} y1={sy(t)} y2={sy(t)} stroke="#E2E8F0" />}
            <text x={px - 8} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.3} fill="#334155">{formatTick(t)}</text>
          </g>
        ))}
        <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
        <text x={px + pw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.4} fill="#0F172A">
          {subtitleStat}
        </text>
        {an.groups.map((g, i) => {
          const cx = px + slot * (i + 0.5);
          const eh = style.errorBarMode === 'sem' ? g.sem : style.errorBarMode === 'ci95' ? g.ci95High - g.mean : g.sd;
          const barTop = sy(Math.max(0, Math.min(yTop, g.mean)));
          const errTop = sy(Math.min(yTop, g.mean + (Number.isFinite(eh) ? eh : 0)));
          const errBot = sy(Math.max(0, g.mean - (Number.isFinite(eh) ? eh : 0)));
          const lblText = g.label.length > 22 ? `${g.label.slice(0, 20)}…` : g.label;
          return (
            <g key={`${g.label}_${i}`}>
              <rect x={cx - bw / 2} y={barTop} width={bw} height={Math.max(0, py + ph - barTop)} fill={pal[0]} fillOpacity={0.78} stroke="#0F172A" />
              {hasSd && eh > 0 && (
                <>
                  <line x1={cx} x2={cx} y1={errTop} y2={errBot} stroke="#0F172A" strokeWidth={1.5} />
                  <line x1={cx - Math.min(6, bw * 0.25)} x2={cx + Math.min(6, bw * 0.25)} y1={errTop} y2={errTop} stroke="#0F172A" strokeWidth={1.5} />
                  <line x1={cx - Math.min(6, bw * 0.25)} x2={cx + Math.min(6, bw * 0.25)} y1={errBot} y2={errBot} stroke="#0F172A" strokeWidth={1.5} />
                </>
              )}
              {hasSd && (
                <text x={cx} y={errTop - 6} textAnchor="middle" fontSize={fs} fontWeight={700} fill="#0F172A">{g.cld}</text>
              )}
              {rotateLabels ? (
                <text
                  x={cx}
                  y={py + ph + 12}
                  textAnchor="end"
                  fontSize={fs - 1.8}
                  fill="#0F172A"
                  transform={`rotate(-35 ${cx} ${py + ph + 12})`}
                >
                  {lblText}
                </text>
              ) : (
                <text x={cx} y={py + ph + 17} textAnchor="middle" fontSize={fs - 1.2} fill="#0F172A">{lblText}</text>
              )}
            </g>
          );
        })}
        <text x={px + pw / 2} y={H - 10} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{style.xLabel || s.xLabel}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{style.yLabel || s.yLabel}</text>
      </g>
    );
  }

  if (renderer === 'generic_line_kinetic' && table.summarySpec) {
    const s = table.summarySpec;
    const pts = rows
      .map((r) => {
        const t = Number(r[s.xCol]);
        const y = Number(r[s.meanCol]);
        const rawSd = r[s.sdCol];
        const sdNum = rawSd === null || rawSd === undefined || rawSd === '' ? 0 : Number(rawSd);
        return { t, y, sd: Number.isFinite(sdNum) && sdNum >= 0 ? sdNum : 0 };
      })
      .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.y))
      .sort((a, b) => a.t - b.t);
    if (pts.length < 3) return empty('Need ≥3 valid time–response observations for kinetic fitting.');
    const ts = pts.map((p) => p.t);
    const ys = pts.map((p) => p.y);
    const sds = pts.map((p) => p.sd);
    const kin = fitPseudoFirstOrder(ts, ys);
    const maxT = Math.max(1e-6, ...ts) * 1.08;
    const maxY = Math.max(1e-6, ...ys.map((y, i) => y + sds[i]), Number.isFinite(kin.erMax) ? kin.erMax : 0) * 1.12;
    const px = 76;
    const py = headerH + 24;
    const pw = W - px - 36;
    const ph = H - py - 56;
    const sx = (t: number) => px + (t / maxT) * pw;
    const sy = (v: number) => py + ph - (v / maxY) * ph;
    const curve = Array.from({ length: 64 }, (_, i) => {
      const t = (i / 63) * maxT;
      return `${i === 0 ? 'M' : 'L'}${sx(t).toFixed(1)},${sy(kin.predict(t)).toFixed(1)}`;
    }).join(' ');
    return wrap(
      <g>
        <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
        <path d={curve} fill="none" stroke={pal[0]} strokeWidth={2.2} strokeDasharray="6 3" />
        {ts.map((t, i) => (
          <g key={`${t}_${i}`}>
            {sds[i] > 0 && (
              <line x1={sx(t)} x2={sx(t)} y1={sy(ys[i] + sds[i])} y2={sy(Math.max(0, ys[i] - sds[i]))} stroke="#0F172A" />
            )}
            <circle cx={sx(t)} cy={sy(ys[i])} r={4.5} fill={pal[1] ?? '#D55E00'} stroke="#0F172A" />
          </g>
        ))}
        <text x={px + pw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 1.4} fill="#0F172A">
          {`y(t) = ${kin.erMax.toFixed(2)}·(1 − e^(−${kin.k.toFixed(4)}t)) · t₁/₂ = ${kin.tHalf.toFixed(2)} · R² = ${kin.r2.toFixed(4)}`}
        </text>
        <text x={px + pw / 2} y={H - 12} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B">{s.xLabel}</text>
        <text x={24} y={py + ph / 2} textAnchor="middle" fontSize={fs} fontWeight={600} fill="#1E293B" transform={`rotate(-90 24 ${py + ph / 2})`}>{s.yLabel}</text>
      </g>
    );
  }

  // 11. GENERIC MISSINGNESS MATRIX
  const missCols = table.columns.slice(0, 14);
  const px = 62;
  const py = headerH + 34;
  const pw = W - px - 28;
  const ph = H - py - 38;
  const cw = pw / Math.max(1, missCols.length);
  const rh = ph / Math.max(1, rows.length);
  return wrap(
    <g>
      {missCols.map((c, j) => (
        <text key={c} x={px + j * cw + cw / 2} y={py - 8} textAnchor="middle" fontSize={fs - 2.3} fontWeight={600} fill="#0F172A">{c.slice(0, 9)}</text>
      ))}
      {rows.map((r, i) =>
        missCols.map((c, j) => (
          <rect
            key={`${r.__rowIndex}_${c}`}
            x={px + j * cw + 0.5}
            y={py + i * rh}
            width={Math.max(1, cw - 1)}
            height={Math.max(1, rh + 0.2)}
            fill={r[c] === null || r[c] === '' ? '#DC2626' : '#CBD5E1'}
          />
        ))
      )}
      <rect x={px} y={py} width={pw} height={ph} fill="none" stroke={axisCol} />
    </g>
  );
};
