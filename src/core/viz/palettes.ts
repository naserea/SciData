import type { ChartFont, ChartStyleConfig, JournalPreset, PaletteName } from '../types';

export const PALETTES: Record<PaletteName, { label: string; colors: string[]; accent: string; neutral: string }> = {
  sci_grayscale: {
    label: 'Scientific Grayscale (OriginPro)',
    colors: ['#A6A6A6', '#737373', '#D9D9D9', '#4D4D4D', '#BFBFBF', '#8C8C8C', '#262626'],
    accent: '#8C8C8C',
    neutral: '#595959',
  },
  sci_muted_red: {
    label: 'Muted Red / Salmon (Publication)',
    colors: ['#E07A70', '#C45B52', '#EAA69F', '#9E3D35', '#D68981', '#B3665E', '#7A2A24'],
    accent: '#D96B61',
    neutral: '#737373',
  },
  sci_mono: {
    label: 'Monochrome (Black / White / Grey)',
    colors: ['#000000', '#FFFFFF', '#A6A6A6', '#595959', '#D9D9D9', '#262626', '#808080'],
    accent: '#000000',
    neutral: '#595959',
  },
  sci_blue: {
    label: 'Scientific Blue (Analytical)',
    colors: ['#4C78A8', '#2E557D', '#89AED0', '#1B3654', '#6A93BC', '#3D6793', '#B0CBE3'],
    accent: '#4C78A8',
    neutral: '#5B6B7C',
  },
  sci_custom: {
    label: 'Custom User Colours',
    colors: ['#8C8C8C', '#E07A70', '#4C78A8', '#6B9080', '#B08968', '#7B6D8D', '#2F3E46'],
    accent: '#4C78A8',
    neutral: '#595959',
  },
  okabe_ito: {
    label: 'Okabe–Ito (Colourblind-safe)',
    colors: ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#000000'],
    accent: '#0072B2',
    neutral: '#64748B',
  },
  npg: {
    label: 'Nature / NPG',
    colors: ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2'],
    accent: '#3C5488',
    neutral: '#6B7280',
  },
  acs: {
    label: 'ACS Analytical',
    colors: ['#1D4ED8', '#DC2626', '#047857', '#7C3AED', '#B45309', '#0891B2', '#334155'],
    accent: '#1D4ED8',
    neutral: '#64748B',
  },
  lancet: {
    label: 'Lancet / BMJ',
    colors: ['#00468B', '#ED0000', '#42B540', '#0099B4', '#925E9F', '#FDAF91', '#AD002A'],
    accent: '#00468B',
    neutral: '#52525B',
  },
  mono: {
    label: 'Monochrome Print',
    colors: ['#111827', '#6B7280', '#374151', '#9CA3AF', '#1F2937', '#D1D5DB', '#4B5563'],
    accent: '#111827',
    neutral: '#6B7280',
  },
};

export const JOURNAL_PRESETS: Record<
  JournalPreset,
  { label: string; palette: PaletteName; font: ChartFont; showGrid: boolean; fontSize: number; axisStroke: string; bg: string }
> = {
  origin_pro: {
    label: 'OriginPro (Analytical Serif)',
    palette: 'sci_grayscale',
    font: 'serif',
    showGrid: false,
    fontSize: 12,
    axisStroke: '#000000',
    bg: '#FFFFFF',
  },
  nature: {
    label: 'Nature (Clean Sans)',
    palette: 'okabe_ito',
    font: 'sans',
    showGrid: true,
    fontSize: 11,
    axisStroke: '#1E293B',
    bg: '#FFFFFF',
  },
  acs: {
    label: 'ACS (Boxed Analytical)',
    palette: 'acs',
    font: 'sans',
    showGrid: false,
    fontSize: 11,
    axisStroke: '#0F172A',
    bg: '#FFFFFF',
  },
  lancet: {
    label: 'Lancet (Editorial Serif)',
    palette: 'lancet',
    font: 'serif',
    showGrid: true,
    fontSize: 11.5,
    axisStroke: '#18181B',
    bg: '#FFFFFF',
  },
  elsevier: {
    label: 'Elsevier (Compact)',
    palette: 'npg',
    font: 'sans',
    showGrid: true,
    fontSize: 10.5,
    axisStroke: '#0F172A',
    bg: '#FFFFFF',
  },
  minimal: {
    label: 'Print Monochrome',
    palette: 'mono',
    font: 'mono',
    showGrid: false,
    fontSize: 10.5,
    axisStroke: '#000000',
    bg: '#FFFFFF',
  },
};

export function fontStackFor(font: ChartFont): string {
  if (font === 'serif') return '"Times New Roman", Times, Georgia, "Source Serif 4", serif';
  if (font === 'mono') return '"IBM Plex Mono", ui-monospace, monospace';
  return '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
}

export function defaultChartStyle(overrides?: Partial<ChartStyleConfig>): ChartStyleConfig {
  return {
    title: 'Scientific Figure',
    subtitle: '',
    xLabel: '',
    yLabel: '',
    caption: '',
    preset: 'nature',
    palette: 'okabe_ito',
    font: 'sans',
    fontSize: 11,
    width: 860,
    height: 460,
    showGrid: true,
    showPoints: true,
    showAnnotations: true,
    showRefLine: true,
    errorBarMode: 'sd',
    yLogScale: false,
    showLegend: true,
    ...overrides,
  };
}

/** Generate clean "nice" axis tick values */
export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const range = max - min;
  const rawStep = range / Math.max(1, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceMult = norm <= 1.2 ? 1 : norm <= 2.5 ? 2 : norm <= 5.5 ? 5 : 10;
  const step = niceMult * mag;
  const start = Math.ceil(min / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    const clean = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    ticks.push(clean);
    if (ticks.length > 20) break;
  }
  return ticks.length >= 2 ? ticks : [min, max];
}

export function formatTick(v: number): string {
  if (!Number.isFinite(v)) return '';
  if (Math.abs(v) >= 1000 || (Math.abs(v) > 0 && Math.abs(v) < 0.001)) return v.toExponential(1);
  if (Number.isInteger(v)) return String(v);
  if (Math.abs(v) >= 10) return v.toFixed(1).replace(/\.0$/, '');
  return v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function formatP(p: number, digits = 3): string {
  if (!Number.isFinite(p)) return '—';
  if (p < 0.001) return '<0.001';
  return p.toFixed(digits);
}

/** Diverging blue-white-red color for correlation r in [-1, 1] */
export function divergingCorrColor(r: number): string {
  const c = Math.max(-1, Math.min(1, r));
  if (c >= 0) {
    // white -> warm crimson/vermilion (#B91C1C)
    const rr = Math.round(255 - c * (255 - 194));
    const gg = Math.round(255 - c * (255 - 65));
    const bb = Math.round(255 - c * (255 - 12));
    return `rgb(${rr},${gg},${bb})`;
  }
  const t = -c;
  // white -> cobalt (#0072B2)
  const rr = Math.round(255 - t * (255 - 0));
  const gg = Math.round(255 - t * (255 - 114));
  const bb = Math.round(255 - t * (255 - 178));
  return `rgb(${rr},${gg},${bb})`;
}

/** Deterministic jitter offset in [-0.5, 0.5] seeded by rowIndex */
export function deterministicJitter(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}
