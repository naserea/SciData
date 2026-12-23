/**
 * Extensible EME & Analytical Chemistry Parameter Recognition,
 * Replicate & Error-Bar Aggregation, Intelligent Chart Recommendation,
 * and Optimisation Summary / Trend Interpretation Engine.
 *
 * Scientific integrity rules:
 * - Never invents error bars when n < 2 and no user error column is given.
 * - Never calculates SD from group means alone.
 * - Preserves raw replicate observations, genuine zero values, and values > 100%.
 * - Clearly separates observed max, statistically estimated band, model-predicted
 *   optimum, and experimentally validated optimum.
 */

import { tCriticalTwoSided } from '../stats/distributions';
import { mean, sd } from '../stats/tests';
import { quantileType7 } from '../ingest/csvParser';
import { matInverse, matMul, matTranspose, matVec } from '../stats/regression';
import type { DataTableAsset, DatasetRow } from '../types';
import type {
  DetectedColumnParameter,
  OptimisationParameterSummary,
  OptimisationSummaryRow,
  ParameterCategory,
  ParameterDefinition,
  ReplicatePointSummary,
  SciChartRecommendation,
  SciColorScheme,
  SciErrorMode,
  SciPlotKind,
  SciPlotSettings,
} from './types';
import { REF_PUBLICATION_PRESET_ID, REFERENCE_PUBLICATION_STYLE_SETTINGS } from './stylePresets';

// ---------------------------------------------------------------------------
// 1. Scientific Colour Schemes & Default OriginPro Settings
// ---------------------------------------------------------------------------

export const SCI_COLOR_SCHEMES: Record<SciColorScheme, { label: string; fill: string; border: string; series: string[] }> = {
  grayscale: {
    label: 'Grayscale',
    fill: '#A6A6A6',
    border: '#000000',
    series: ['#A6A6A6', '#595959', '#D9D9D9', '#262626', '#8C8C8C', '#BFBFBF', '#404040'],
  },
  muted_red: {
    label: 'Muted Red / Salmon',
    fill: '#E07A70',
    border: '#000000',
    series: ['#E07A70', '#B85249', '#ECA7A0', '#8C332B', '#D46E64', '#C98A84', '#6E221B'],
  },
  monochrome: {
    label: 'Monochrome (B/W/Grey)',
    fill: '#000000',
    border: '#000000',
    series: ['#000000', '#8C8C8C', '#FFFFFF', '#4D4D4D', '#BFBFBF', '#262626', '#737373'],
  },
  scientific_blue: {
    label: 'Scientific Blue',
    fill: '#4C78A8',
    border: '#000000',
    series: ['#4C78A8', '#2B4C73', '#89AED0', '#1A304A', '#6A93BC', '#B0CBE3', '#3D6793'],
  },
  custom: {
    label: 'Custom Colours',
    fill: '#81BCCE',
    border: '#000000',
    series: ['#81BCCE', '#A8C2AD', '#E36F6B', '#A6A6A6', '#4C78A8', '#B08968', '#7B6D8D'],
  },
};

export const SCI_FONT_STACKS = {
  times_new_roman: '"Times New Roman", Times, Georgia, serif',
  georgia: 'Georgia, "Times New Roman", serif',
  arial: 'Arial, Helvetica, sans-serif',
  ibm_plex_sans: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  ibm_plex_mono: '"IBM Plex Mono", ui-monospace, monospace',
} as const;

export function createDefaultSciPlotSettings(overrides?: Partial<SciPlotSettings>): SciPlotSettings {
  const ref = REFERENCE_PUBLICATION_STYLE_SETTINGS;
  const schemeKey = overrides?.colorScheme ?? ref.colorScheme ?? 'grayscale';
  const scheme = SCI_COLOR_SCHEMES[schemeKey] ?? SCI_COLOR_SCHEMES.grayscale;
  return {
    width: 680,
    height: 440,
    fontFamily: ref.fontFamily ?? 'times_new_roman',
    titleFontSize: ref.titleFontSize ?? 16,
    axisTitleFontSize: ref.axisTitleFontSize ?? 16,
    tickFontSize: ref.tickFontSize ?? 12,
    legendFontSize: ref.legendFontSize ?? 12,
    panelLabelFontSize: ref.panelLabelFontSize ?? 18,
    dataLabelFontSize: ref.dataLabelFontSize ?? 11,
    annotationFontSize: ref.annotationFontSize ?? 11,
    boldTickLabels: ref.boldTickLabels ?? true,
    lineWidth: ref.lineWidth ?? 2.0,
    lineStyle: ref.lineStyle ?? 'solid',
    axisLineWidth: ref.axisLineWidth ?? 1.5,
    tickLineWidth: ref.tickLineWidth ?? 1.5,
    tickLength: ref.tickLength ?? 5,
    markerSize: ref.markerSize ?? 8,
    markerShape: ref.markerShape ?? 'square',
    markerFillColor: ref.markerFillColor ?? '#E87575',
    markerBorderColor: ref.markerBorderColor ?? '#000000',
    markerBorderWidth: ref.markerBorderWidth ?? 1.2,
    barWidthRatio: ref.barWidthRatio ?? 0.55,
    barBorderWidth: ref.barBorderWidth ?? 1.8,
    colorScheme: schemeKey,
    barFillColor: overrides?.colorScheme ? scheme.fill : (ref.barFillColor ?? '#A6A6A6'),
    categoricalBarFillColor: ref.categoricalBarFillColor ?? '#E87575',
    barBorderColor: overrides?.colorScheme ? scheme.border : (ref.barBorderColor ?? '#000000'),
    seriesColors: overrides?.colorScheme ? [...scheme.series] : [...(ref.seriesColors ?? scheme.series)],
    errorBarMode: ref.errorBarMode ?? 'sd',
    errorBarWidth: ref.errorBarWidth ?? 1.8,
    errorBarCapSize: ref.errorBarCapSize ?? 6,
    showErrorBars: ref.showErrorBars ?? true,
    showGrid: ref.showGrid ?? false,
    showBorder: ref.showBorder ?? true,
    fullBoxFrame: ref.fullBoxFrame ?? true,
    backgroundColor: ref.backgroundColor ?? '#FFFFFF',
    legendPosition: ref.legendPosition ?? 'top_right',
    panelLabel: '',
    showDataLabels: ref.showDataLabels ?? false,
    showIndividualPoints: ref.showIndividualPoints ?? false,
    showTrendLine: false,
    trendOrder: 2,
    showTrendEquation: true,
    showScientificNotation: ref.showScientificNotation ?? false,
    sortNumericX: true,
    multilineCategoryLabels: ref.multilineCategoryLabels ?? true,
    title: '',
    stylePresetId: REF_PUBLICATION_PRESET_ID,
    ...overrides,
    xAxis: {
      title: '',
      unit: '',
      min: null,
      max: null,
      tickInterval: null,
      tickCount: 6,
      precision: 2,
      format: 'auto',
      rotationDeg: 0,
      scale: 'linear',
      mode: 'auto',
      useRecoveryDefaultRange: false,
      ...(overrides?.xAxis ?? {}),
    },
    yAxis: {
      title: '',
      unit: '',
      min: null,
      max: null,
      tickInterval: null,
      tickCount: 6,
      precision: 1,
      format: 'auto',
      rotationDeg: 0,
      scale: 'linear',
      mode: 'auto',
      // Part 15.1.F: Never impose an automatic 0–100% Y-axis limit on Recovery data
      useRecoveryDefaultRange: false,
      ...(overrides?.yAxis ?? {}),
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Extensible Built-in Parameter Taxonomy (+ Custom User Parameters)
// ---------------------------------------------------------------------------

export const BUILTIN_PARAMETERS: ParameterDefinition[] = [
  // pH parameters
  { id: 'donor_ph', label: 'Donor Phase pH', category: 'ph', defaultUnit: '', patterns: ['donor.*ph', 'ph.*donor', 'sample.*ph', 'feed.*ph', 'aqueous.*ph'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'acceptor_ph', label: 'Acceptor Phase pH', category: 'ph', defaultUnit: '', patterns: ['accept\\w*.*ph', 'ph.*accept\\w*', 'receiv\\w*.*ph', 'strip\\w*.*ph'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'membrane_ph', label: 'Membrane Phase pH', category: 'ph', defaultUnit: '', patterns: ['mem\\w*.*ph', 'ph.*mem\\w*', 'gel.*ph'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'generic_ph', label: 'pH', category: 'ph', defaultUnit: '', patterns: ['(^|[\\s_-])ph($|[\\s_(-])'], isResponse: false, preferredPlot: 'line_markers' },

  // Electrical
  { id: 'voltage', label: 'Extraction Voltage', category: 'electrical', defaultUnit: 'V', patterns: ['volt\\w*', 'applied.*potential', 'potential', 'applied.*v\\b', '\\bkv\\b'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'current', label: 'Electrical Current', category: 'electrical', defaultUnit: 'mA', patterns: ['current', 'milliamp', 'microamp', '\\bma\\b', '\\bua\\b', 'µa'], isResponse: true, preferredPlot: 'line_markers' },

  // Time
  { id: 'extraction_time', label: 'Extraction Time', category: 'time', defaultUnit: 'min', patterns: ['ext\\w*.*time', '\\btime\\b', 'duration', 'minutes', '\\bmin\\b'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'equil_time', label: 'Equilibration Time', category: 'time', defaultUnit: 'min', patterns: ['equil\\w*.*time', 'equil\\w*'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'incub_time', label: 'Incubation Time', category: 'time', defaultUnit: 'min', patterns: ['incub\\w*.*time', 'incub\\w*'], isResponse: false, preferredPlot: 'line_markers' },

  // Membrane parameters
  { id: 'ag_pa_ratio', label: 'Membrane Composition (AG/PA)', category: 'membrane', defaultUnit: '', patterns: ['ag\\s*/\\s*pa', 'pa\\s*/\\s*ag', 'polymer\\s*ratio', 'ag.*pa.*ratio', 'composition\\s*ratio'], isResponse: false, isCategoricalPreferred: true, preferredPlot: 'bar' },
  { id: 'total_polymer', label: 'Total Polymer Concentration', category: 'membrane', defaultUnit: '% w/v', patterns: ['total\\s*(polymer|mem\\w*|gel)', 'ag\\s*\\+\\s*pa', 'pa\\s*\\+\\s*ag', 'total\\s*conc', 'total\\s*pct', 'total_membrane_pct'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'ag_conc', label: 'Amount of AG in Membrane', category: 'membrane', defaultUnit: '% w/v', patterns: ['\\bag\\b.*(conc|pct|%|amount|wt|w/v)', 'agarose', 'amount.*of.*ag', '^ag$', '^ag\\s*\\('], isResponse: false, preferredPlot: 'bar' },
  { id: 'pa_conc', label: 'Polyacrylamide Concentration', category: 'membrane', defaultUnit: '% w/v', patterns: ['\\bpa\\b.*(conc|pct|%|amount|wt|w/v)', 'polyacrylamide', 'amount.*of.*pa', '^pa$', '^pa\\s*\\('], isResponse: false, preferredPlot: 'bar' },
  { id: 'urea_conc', label: 'Urea Concentration', category: 'membrane', defaultUnit: '% w/v', patterns: ['urea'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'des_ratio', label: 'DES Molar Ratio', category: 'membrane', defaultUnit: '', patterns: ['des.*\\bratio\\b', 'molar.*\\bratio\\b', 'hba.*hbd'], isResponse: false, isCategoricalPreferred: true, preferredPlot: 'bar' },
  { id: 'des_conc', label: 'DES Concentration', category: 'membrane', defaultUnit: '% w/v', patterns: ['des.*(conc|pct|%|amount|wt|w/v)', 'des_conc', 'deep eutectic.*conc'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'des_system', label: 'DES Composition / System', category: 'membrane', defaultUnit: '', patterns: ['des.*(system|type|comp|name|form)', '^des$'], isResponse: false, isCategoricalPreferred: true, preferredPlot: 'bar' },
  { id: 'mem_thickness', label: 'Membrane Thickness', category: 'membrane', defaultUnit: 'mm', patterns: ['thick\\w*', 'film.*depth'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'plasticiser', label: 'Plasticiser Concentration', category: 'membrane', defaultUnit: '% w/v', patterns: ['plasticis\\w*', 'plasticiz\\w*', 'npoe', 'dehp', 'tehp'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'additive', label: 'Additive / Modifier Concentration', category: 'membrane', defaultUnit: '% w/v', patterns: ['additive', 'modif\\w*', 'ctab', 'surfactant', 'nanopart\\w*', 'cnt', 'mof', 'graphene'], isResponse: false, preferredPlot: 'bar' },
  { id: 'mem_comp', label: 'Membrane Formulation / Composition', category: 'membrane', defaultUnit: '', patterns: ['membrane', 'formul\\w*', 'gel.*type', 'composition', 'polymer.*comp'], isResponse: false, isCategoricalPreferred: true, preferredPlot: 'bar' },

  // Sample & acceptor
  { id: 'donor_vol', label: 'Donor Phase Volume', category: 'sample_acceptor', defaultUnit: 'mL', patterns: ['donor.*vol', 'v_donor', 'v0\\b'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'acceptor_vol', label: 'Acceptor Phase Volume', category: 'sample_acceptor', defaultUnit: 'µL', patterns: ['accept\\w*.*vol', 'v_acc\\w*', 'va\\b', 'final.*vol'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'sample_vol', label: 'Sample Volume', category: 'sample_acceptor', defaultUnit: 'mL', patterns: ['sample.*vol', 'feed.*vol'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'acceptor_comp', label: 'Acceptor Composition', category: 'sample_acceptor', defaultUnit: '', patterns: ['accept\\w*.*(comp|solv|type|buffer)'], isResponse: false, isCategoricalPreferred: true, preferredPlot: 'bar' },
  { id: 'ionic_strength', label: 'Ionic Strength / Salt', category: 'sample_acceptor', defaultUnit: 'mol/L', patterns: ['ionic.*strength', '\\bsalt\\b', 'nacl', 'kcl', 'buffer.*conc'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'sample_conc', label: 'Sample / Analyte Concentration', category: 'calibration', defaultUnit: 'mg/L', patterns: ['^conc\\w*', 'c_?initial', 'c_?std', 'nominal.*conc', 'spike', 'standard.*conc', 'sample.*conc', 'analyte.*conc', 'concentration'], isResponse: false, preferredPlot: 'calibration' },

  // Conditions
  { id: 'temperature', label: 'Temperature', category: 'conditions', defaultUnit: '°C', patterns: ['temp\\w*', 'celsius'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'stirring', label: 'Stirring / Agitation Speed', category: 'conditions', defaultUnit: 'rpm', patterns: ['stir\\w*', 'agitat\\w*', '\\brpm\\b', 'vortex'], isResponse: false, preferredPlot: 'line_markers' },
  { id: 'condition', label: 'Experimental Condition', category: 'conditions', defaultUnit: '', patterns: ['condition', 'matrix', 'batch', 'method', 'treatment', 'group', 'arm', 'analyte'], isResponse: false, isCategoricalPreferred: true, preferredPlot: 'bar' },

  // Responses
  { id: 'recovery', label: 'Extraction Recovery', category: 'response', defaultUnit: '%', patterns: ['recov\\w*', '\\ber\\s*\\(%\\)', '\\ber_?pct', '^er($|\\s|_)'], isResponse: true, preferredPlot: 'bar' },
  { id: 'efficiency', label: 'Extraction Efficiency', category: 'response', defaultUnit: '%', patterns: ['effic\\w*', '^ee($|\\s|_)'], isResponse: true, preferredPlot: 'bar' },
  { id: 'ef', label: 'Enrichment Factor', category: 'response', defaultUnit: 'fold', patterns: ['enrich\\w*', '\\bef\\b', 'preconc\\w*'], isResponse: true, preferredPlot: 'bar' },
  { id: 'yield', label: 'Extraction Yield', category: 'response', defaultUnit: '%', patterns: ['yield', 'flux'], isResponse: true, preferredPlot: 'bar' },
  { id: 'peak_area', label: 'Peak Area / Signal', category: 'response', defaultUnit: 'mAU·s', patterns: ['peak.*area', '\\barea\\b', 'auc', 'absorb\\w*', 'signal', 'response', 'intensity', 'height', 'counts'], isResponse: true, preferredPlot: 'scatter' },
  { id: 'rsd', label: 'Relative Standard Deviation (RSD)', category: 'response', defaultUnit: '%', patterns: ['\\brsd\\b', '\\bcv\\b.*%', 'precision'], isResponse: true, preferredPlot: 'bar' },
  { id: 'matrix_effect', label: 'Matrix Effect', category: 'response', defaultUnit: '%', patterns: ['matrix.*effect', '^me($|\\s|_)'], isResponse: true, preferredPlot: 'bar' },
  { id: 'selectivity', label: 'Selectivity / Resolution', category: 'response', defaultUnit: 'ratio', patterns: ['selectiv\\w*', 'resolution', 'interference'], isResponse: true, preferredPlot: 'bar' },
  { id: 'lod_loq', label: 'LOD / LOQ', category: 'response', defaultUnit: 'mg/L', patterns: ['\\blod\\b', '\\bloq\\b', 'detection.*limit', 'quantif\\w*.*limit'], isResponse: true, preferredPlot: 'bar' },
];

const CUSTOM_PARAMS_STORAGE_KEY = 'veristat_custom_parameters_v1';

export function loadCustomParameters(): ParameterDefinition[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CUSTOM_PARAMS_STORAGE_KEY) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomParameters(params: ParameterDefinition[]) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_PARAMS_STORAGE_KEY, JSON.stringify(params));
    }
  } catch {
    // ignore storage quota errors
  }
}

/** Extract explicit unit enclosed in parentheses or common suffix in a header name */
export function extractUnitFromHeader(colName: string, fallback = ''): string {
  const paren = colName.match(/\(([^)]{1,18})\)\s*$/);
  if (paren) {
    const candidate = paren[1].trim();
    if (/^(%|% ?w\/v|% ?w\/w|% ?v\/v|v|mv|kv|ma|µa|ua|min|s|h|hr|°c|c|k|ml|µl|ul|l|mg\/l|µg\/ml|ug\/ml|µg\/l|ng\/ml|g\/l|mmol\/l|µmol\/l|mol\/l|mm|µm|um|nm|cm-1|cm⁻¹|rpm|ppm|ppb|fold|au|a\.u\.|mau|mau·s|ratio|ph|wt%|vol%)$/i.test(candidate)) {
      return candidate;
    }
  }
  if (/pct|percent|%/i.test(colName)) return '%';
  if (/\bw\/v\b/i.test(colName)) return '% w/v';
  if (/\bw\/w\b/i.test(colName)) return '% w/w';
  if (/\bmau\b/i.test(colName)) return 'mAU';
  if (/\brpm\b/i.test(colName)) return 'rpm';
  if (/\bmin\b|minutes/i.test(colName)) return 'min';
  if (/\bmg[_\s/]l\b/i.test(colName)) return 'mg/L';
  if (/\b(ug|µg)[_\s/](ml|l)\b/i.test(colName)) return colName.match(/(ug|µg)[_\s/](ml|l)/i)![0].replace('_', '/').replace('ug', 'µg');
  if (/\bml\b/i.test(colName) && /vol/i.test(colName)) return 'mL';
  if (/\b(ul|µl)\b/i.test(colName) && /vol/i.test(colName)) return 'µL';
  if (/_v\b|\bvolt/i.test(colName)) return 'V';
  return fallback;
}

export function cleanAxisBaseTitle(colName: string): string {
  return colName
    .replace(/\s*\([^)]{1,18}\)\s*$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatAxisWithUnit(title: string, unit: string): string {
  const t = title.trim();
  const u = unit.trim();
  if (!u) return t;
  if (t.toLowerCase().includes(`(${u.toLowerCase()})`)) return t;
  return `${t} (${u})`;
}

export function detectColumnsParameters(
  table: DataTableAsset,
  customParams: ParameterDefinition[] = []
): DetectedColumnParameter[] {
  const allParams = [...customParams, ...BUILTIN_PARAMETERS];

  return table.columns.map((col) => {
    const clean = col.replace(/[_.-]+/g, ' ').trim();
    const prof = table.profiles.find((p) => p.name === col);
    const dataKind: DetectedColumnParameter['dataKind'] =
      prof && (prof.kind === 'continuous' || prof.kind === 'ordinal' || (prof.kind === 'binary' && prof.min !== undefined))
        ? 'numeric'
        : prof && (prof.kind === 'categorical' || prof.kind === 'binary')
        ? 'categorical'
        : 'text';

    // Replicate / ID / Run columns
    if (/^(rep|replicate|trial|run|run[ _]?order|std[ _]?order|sample[ _]?id|id|no\.?|index|block|sheet)$/i.test(clean)) {
      const isRep = /^(rep|replicate|trial)$/i.test(clean);
      return {
        column: col,
        parameterId: null,
        label: col,
        category: 'unknown',
        role: isRep ? 'replicate' : 'identifier',
        unit: '',
        dataKind,
        isCategoricalPreferred: true,
        confidence: 'high',
      };
    }

    // Error / SD / SEM column
    if (/(^|[\s_(])(sd|std\.?\s*dev|sem|se|error|err|ci95|uncertainty)([\s_)]|$)/i.test(col) && dataKind === 'numeric') {
      return {
        column: col,
        parameterId: null,
        label: col,
        category: 'unknown',
        role: 'error',
        unit: extractUnitFromHeader(col, ''),
        dataKind,
        isCategoricalPreferred: false,
        confidence: 'high',
      };
    }

    for (const def of allParams) {
      const hit = def.patterns.some((pat) => {
        try {
          return new RegExp(pat, 'i').test(clean) || new RegExp(pat, 'i').test(col);
        } catch {
          return false;
        }
      });
      if (hit) {
        const unit = extractUnitFromHeader(col, def.defaultUnit);
        // Check if values actually contain non-numeric composition labels like "PA 4 / AG 1"
        const looksCategorical = Boolean(def.isCategoricalPreferred) || dataKind !== 'numeric';
        const role: DetectedColumnParameter['role'] = def.isResponse
          ? 'dependent'
          : looksCategorical && /group|batch|matrix|condition|arm|method|system|formul|membrane|des_system|analyte/i.test(def.id + ' ' + clean)
          ? 'group'
          : 'independent';
        return {
          column: col,
          parameterId: def.id,
          label: def.label,
          category: def.category,
          role,
          unit,
          dataKind,
          isCategoricalPreferred: looksCategorical,
          confidence: def.isCustom ? 'high' : 'high',
        };
      }
    }

    return {
      column: col,
      parameterId: null,
      label: cleanAxisBaseTitle(col),
      category: 'unknown',
      role: dataKind === 'numeric' ? 'unknown' : 'group',
      unit: extractUnitFromHeader(col, ''),
      dataKind,
      isCategoricalPreferred: dataKind !== 'numeric',
      confidence: 'low',
    };
  });
}

// ---------------------------------------------------------------------------
// 3. Replicate Aggregation & Honest Error-Bar Engine
// ---------------------------------------------------------------------------

/** Compute numeric value strictly preserving genuine zero values (0 !== null) */
export function parseFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (trimmed === '' || trimmed === '—' || trimmed === '-' || /^n\/?a$/i.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Detect numeric ordering key for X labels (e.g. "2.5" -> 2.5, "10 V" -> 10, "PA 4 / AG 1" -> null) */
export function tryParseXNumeric(label: string): number | null {
  const s = label.trim();
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function aggregateReplicates(params: {
  rows: DatasetRow[];
  xCol: string;
  yCol: string;
  errorCol?: string;
  sortNumericX?: boolean;
  includeErrorKind?: SciErrorMode;
}): ReplicatePointSummary[] {
  const { rows, xCol, yCol, errorCol, sortNumericX = true } = params;
  const buckets = new Map<string, { label: string; xNum: number | null; vals: number[]; errs: number[]; missing: number }>();

  for (const r of rows) {
    const rawX = r[xCol];
    if (rawX === null || rawX === undefined || String(rawX).trim() === '') continue;
    const xLabel = String(rawX).trim();
    const xNum = typeof rawX === 'number' && Number.isFinite(rawX) ? rawX : tryParseXNumeric(xLabel);
    const key = xNum !== null ? `num:${xNum}` : `cat:${xLabel}`;

    const entry = buckets.get(key) ?? { label: xLabel, xNum, vals: [], errs: [], missing: 0 };
    const y = parseFiniteNumber(r[yCol]);
    if (y === null) {
      entry.missing++;
    } else {
      entry.vals.push(y);
    }
    if (errorCol) {
      const ev = parseFiniteNumber(r[errorCol]);
      if (ev !== null && ev >= 0) entry.errs.push(ev);
    }
    buckets.set(key, entry);
  }

  const summaries: ReplicatePointSummary[] = [];
  for (const [key, b] of buckets.entries()) {
    if (b.vals.length === 0) continue;
    const n = b.vals.length;
    const sorted = [...b.vals].sort((a, c) => a - c);
    const m = mean(b.vals);
    const med = quantileType7(sorted, 0.5);
    const q1 = quantileType7(sorted, 0.25);
    const q3 = quantileType7(sorted, 0.75);
    const iqr = q3 - q1;
    const outliers = n >= 4 ? b.vals.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr) : [];

    // Strict integrity: NEVER compute SD/SEM/CI95 from n < 2!
    const s = n >= 2 ? sd(b.vals) : null;
    const semVal = s !== null ? s / Math.sqrt(n) : null;
    const ci95Val = semVal !== null ? tCriticalTwoSided(0.05, n - 1) * semVal : null;
    const cv = s !== null && Math.abs(m) > 1e-12 ? (s / Math.abs(m)) * 100 : null;
    const userErr = b.errs.length > 0 ? mean(b.errs) : null;

    summaries.push({
      xKey: key,
      xLabel: b.label,
      xNumeric: b.xNum,
      n,
      values: b.vals,
      mean: m,
      median: med,
      sd: s,
      sem: semVal,
      ci95: ci95Val,
      userError: userErr,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      q1,
      q3,
      cvPct: cv,
      outliers,
      hasMissing: b.missing,
      hasGenuineZero: b.vals.some((v) => v === 0),
      exceeds100: b.vals.some((v) => v > 100),
    });
  }

  if (sortNumericX && summaries.every((s) => s.xNumeric !== null)) {
    summaries.sort((a, b) => (a.xNumeric ?? 0) - (b.xNumeric ?? 0));
  }
  return summaries;
}

export function getErrorBarValue(pt: ReplicatePointSummary, mode: SciErrorMode): number | null {
  if (mode === 'none') return null;
  if (mode === 'column') return pt.userError;
  if (pt.n < 2) return null; // Never fabricate error bars from a single measurement
  if (mode === 'sd') return pt.sd;
  if (mode === 'sem') return pt.sem;
  return pt.ci95;
}

export function errorModeLabel(mode: SciErrorMode): string {
  if (mode === 'sd') return 'SD';
  if (mode === 'sem') return 'SEM';
  if (mode === 'ci95') return '95% CI';
  if (mode === 'column') return 'User error';
  return 'None';
}

// ---------------------------------------------------------------------------
// 4. Polynomial OLS Trend Fitting (Linear & Quadratic)
// ---------------------------------------------------------------------------

export interface PolyFitResult {
  order: 1 | 2;
  coeffs: number[]; // [b0, b1] or [b0, b1, b2]
  r2: number;
  rmse: number;
  equation: string;
  predict: (x: number) => number;
  vertexX?: number;
  vertexY?: number;
}

export function fitPolynomialOls(xs: number[], ys: number[], order: 1 | 2): PolyFitResult | null {
  const n = xs.length;
  const p = order + 1;
  if (n < p + 1) return null;
  const uniqX = new Set(xs.map((x) => Number(x.toPrecision(10)))).size;
  if (uniqX < p) return null;

  const X = xs.map((x) => (order === 1 ? [1, x] : [1, x, x * x]));
  const XT = matTranspose(X);
  const XTX = matMul(XT, X);
  let inv: number[][];
  try {
    inv = matInverse(XTX);
  } catch {
    return null;
  }
  if (!inv) return null;
  const coeffs = matVec(inv, matVec(XT, ys));
  if (coeffs.some((c) => !Number.isFinite(c))) return null;

  const predict = (x: number) =>
    order === 1 ? coeffs[0] + coeffs[1] * x : coeffs[0] + coeffs[1] * x + coeffs[2] * x * x;

  const my = mean(ys);
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    const e = ys[i] - predict(xs[i]);
    sse += e * e;
    const d = ys[i] - my;
    sst += d * d;
  }
  const r2 = sst > 1e-12 ? Math.max(0, 1 - sse / sst) : 1;
  const rmse = Math.sqrt(sse / Math.max(1, n - p));

  const fmtC = (v: number) => (Math.abs(v) >= 1000 || (Math.abs(v) > 0 && Math.abs(v) < 0.01) ? v.toExponential(2) : v.toFixed(3));
  const equation =
    order === 1
      ? `y = ${fmtC(coeffs[1])}x ${coeffs[0] >= 0 ? '+' : '−'} ${fmtC(Math.abs(coeffs[0]))}`
      : `y = ${fmtC(coeffs[2])}x² ${coeffs[1] >= 0 ? '+' : '−'} ${fmtC(Math.abs(coeffs[1]))}x ${coeffs[0] >= 0 ? '+' : '−'} ${fmtC(Math.abs(coeffs[0]))}`;

  let vertexX: number | undefined;
  let vertexY: number | undefined;
  if (order === 2 && Math.abs(coeffs[2]) > 1e-12) {
    const vx = -coeffs[1] / (2 * coeffs[2]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    if (vx >= minX && vx <= maxX && coeffs[2] < 0) {
      vertexX = vx;
      vertexY = predict(vx);
    }
  }

  return { order, coeffs, r2, rmse, equation, predict, vertexX, vertexY };
}

// ---------------------------------------------------------------------------
// 5. Intelligent Scientific Chart Recommendation Engine
// ---------------------------------------------------------------------------

export function recommendScientificPlots(
  table: DataTableAsset,
  customParams: ParameterDefinition[] = []
): SciChartRecommendation[] {
  const detected = detectColumnsParameters(table, customParams);
  const recs: SciChartRecommendation[] = [];

  const depCols = detected.filter((d) => d.role === 'dependent' && d.dataKind === 'numeric');
  const recoveryCol = depCols.find((d) => d.parameterId === 'recovery') ?? depCols.find((d) => /recov|er\b/i.test(d.column));
  const fallbackNumY =
    recoveryCol ??
    depCols[0] ??
    detected.filter((d) => d.dataKind === 'numeric' && d.role !== 'replicate' && d.role !== 'identifier' && d.role !== 'error').slice(-1)[0];

  if (!fallbackNumY) return recs;

  const errorColDef = detected.find((d) => d.role === 'error');
  const repColDef = detected.find((d) => d.role === 'replicate');
  const groupCols = detected.filter((d) => d.role === 'group' && d.column !== fallbackNumY.column);
  const indepCols = detected.filter(
    (d) =>
      d.column !== fallbackNumY.column &&
      d.role !== 'replicate' &&
      d.role !== 'identifier' &&
      d.role !== 'error' &&
      (d.role === 'independent' || d.role === 'group' || (d.role === 'unknown' && d.dataKind === 'numeric'))
  );

  // Build optimisation parameter plots for every detected independent parameter
  for (const xDef of indepCols) {
    const agg = aggregateReplicates({
      rows: table.rows,
      xCol: xDef.column,
      yCol: fallbackNumY.column,
      errorCol: errorColDef?.column,
    });
    if (agg.length < 2) continue;

    const hasReplicates = agg.some((p) => p.n >= 2);
    const hasValuesAbove100 = agg.some((p) => p.exceeds100);
    const hasUserErr = Boolean(errorColDef && agg.some((p) => p.userError !== null));
    const errMode: SciErrorMode = hasUserErr ? 'column' : hasReplicates ? 'sd' : 'none';
    const isNumericX = agg.every((p) => p.xNumeric !== null) && !xDef.isCategoricalPreferred;
    const isRecoveryY = fallbackNumY.parameterId === 'recovery' || /recov/i.test(fallbackNumY.column);
    const baseStyle: Partial<SciPlotSettings> = {
      ...REFERENCE_PUBLICATION_STYLE_SETTINGS,
      seriesColors: [...(REFERENCE_PUBLICATION_STYLE_SETTINGS.seriesColors ?? [])],
      // Single-series continuous/concentration bars -> #A6A6A6 grey; categorical comparison bars -> #E87575 coral
      barFillColor: !isNumericX
        ? (REFERENCE_PUBLICATION_STYLE_SETTINGS.categoricalBarFillColor ?? '#E87575')
        : (REFERENCE_PUBLICATION_STYLE_SETTINGS.barFillColor ?? '#A6A6A6'),
      showErrorBars: errMode !== 'none',
      errorBarMode: errMode,
      xAxis: {
        ...createDefaultSciPlotSettings().xAxis,
        title: cleanAxisBaseTitle(xDef.column),
        unit: xDef.unit,
        mode: isNumericX ? 'numeric' : 'categorical',
      },
      yAxis: {
        ...createDefaultSciPlotSettings().yAxis,
        title: cleanAxisBaseTitle(fallbackNumY.column),
        unit: fallbackNumY.unit || (isRecoveryY ? '%' : ''),
        // Part 15.1.F: automatic data-driven limits; never force 0–100% cap on Recovery
        useRecoveryDefaultRange: false,
        max: null,
      },
    };

    const caveat = hasValuesAbove100
      ? 'Values exceed 100% — preserved verbatim and displayed with automatic axis limits.'
      : !hasReplicates && !hasUserErr
      ? 'Single measurement per condition (n = 1) — error bars are omitted (never fabricated).'
      : undefined;

    // 1. Calibration curve for concentration vs peak area/signal
    if (xDef.parameterId === 'sample_conc' && fallbackNumY.parameterId === 'peak_area') {
      recs.push({
        id: `rec_${table.id}_cal_${xDef.column}`,
        plotKind: 'calibration',
        priority: 'primary',
        title: `Calibration Curve: ${cleanAxisBaseTitle(fallbackNumY.column)} vs. ${cleanAxisBaseTitle(xDef.column)}`,
        xCol: xDef.column,
        yCol: fallbackNumY.column,
        errorCol: errorColDef?.column,
        rationale: 'Concentration–signal relationship detected; OLS calibration curve with R² and equation recommended.',
        caveat,
        xUnit: xDef.unit,
        yUnit: fallbackNumY.unit,
        parameterCategory: 'calibration',
        defaultSettings: { ...baseStyle, showTrendLine: true, trendOrder: 1, showTrendEquation: true },
      });
      recs.push({
        id: `rec_${table.id}_res_${xDef.column}`,
        plotKind: 'residuals',
        priority: 'secondary',
        title: `Calibration Residuals: ${cleanAxisBaseTitle(xDef.column)}`,
        xCol: xDef.column,
        yCol: fallbackNumY.column,
        rationale: 'Residual inspection verifies linearity, homoscedasticity, and absence of systematic bias.',
        xUnit: xDef.unit,
        yUnit: fallbackNumY.unit,
        parameterCategory: 'calibration',
        defaultSettings: { ...baseStyle, yAxis: { ...baseStyle.yAxis!, title: 'Residual', unit: fallbackNumY.unit, useRecoveryDefaultRange: false } },
      });
      continue;
    }

    // 2. Primary Bar Chart (for all membrane, categorical, and EME optimisation params)
    recs.push({
      id: `rec_${table.id}_bar_${xDef.column}`,
      plotKind: 'bar',
      priority: 'primary',
      title: `${cleanAxisBaseTitle(fallbackNumY.column)} vs. ${cleanAxisBaseTitle(xDef.column)} (Bar)`,
      xCol: xDef.column,
      yCol: fallbackNumY.column,
      replicateCol: repColDef?.column,
      errorCol: errorColDef?.column,
      rationale: !isNumericX
        ? 'Categorical experimental conditions detected — bar chart with black outlines compares formulations directly.'
        : 'Publication-style bar chart clearly compares tested optimisation levels and observed recovery.',
      caveat,
      xUnit: xDef.unit,
      yUnit: fallbackNumY.unit,
      parameterCategory: xDef.category,
      defaultSettings: baseStyle,
    });

    // 3. Line Chart with Square Experimental Markers (essential for continuous optimisation vars!)
    if (isNumericX && agg.length >= 3) {
      recs.push({
        id: `rec_${table.id}_line_${xDef.column}`,
        plotKind: 'line_markers',
        priority: 'primary',
        title: `${cleanAxisBaseTitle(fallbackNumY.column)} vs. ${cleanAxisBaseTitle(xDef.column)} (Line + Markers)`,
        xCol: xDef.column,
        yCol: fallbackNumY.column,
        replicateCol: repColDef?.column,
        errorCol: errorColDef?.column,
        rationale: 'Continuous optimisation factor detected — square markers connected in numeric X order highlight peak and decline.',
        caveat,
        xUnit: xDef.unit,
        yUnit: fallbackNumY.unit,
        parameterCategory: xDef.category,
        defaultSettings: baseStyle,
      });

      recs.push({
        id: `rec_${table.id}_scatter_${xDef.column}`,
        plotKind: 'scatter',
        priority: 'secondary',
        title: `Scatter Observations: ${cleanAxisBaseTitle(fallbackNumY.column)} vs. ${cleanAxisBaseTitle(xDef.column)}`,
        xCol: xDef.column,
        yCol: fallbackNumY.column,
        replicateCol: repColDef?.column,
        errorCol: errorColDef?.column,
        rationale: 'Displays raw individual measurements without aggregation alongside optional regression trendline.',
        caveat,
        xUnit: xDef.unit,
        yUnit: fallbackNumY.unit,
        parameterCategory: xDef.category,
        defaultSettings: { ...baseStyle, showIndividualPoints: true, showTrendLine: agg.length >= 4, trendOrder: 2 },
      });
    }

    // 4. Distribution plots only when real replicates exist!
    if (hasReplicates) {
      recs.push({
        id: `rec_${table.id}_box_${xDef.column}`,
        plotKind: 'box',
        priority: 'secondary',
        title: `Box Plot Distribution: ${cleanAxisBaseTitle(xDef.column)}`,
        xCol: xDef.column,
        yCol: fallbackNumY.column,
        rationale: 'Replicate observations available — box plot displays median, IQR, whiskers, and outlier flags.',
        xUnit: xDef.unit,
        yUnit: fallbackNumY.unit,
        parameterCategory: xDef.category,
        defaultSettings: baseStyle,
      });
    }

    // 5. Grouped Bar Chart when a grouping factor exists
    const altGroup = groupCols.find((g) => g.column !== xDef.column);
    if (altGroup) {
      recs.push({
        id: `rec_${table.id}_grp_${xDef.column}_${altGroup.column}`,
        plotKind: 'grouped_bar',
        priority: 'primary',
        title: `${cleanAxisBaseTitle(fallbackNumY.column)} by ${cleanAxisBaseTitle(xDef.column)} × ${cleanAxisBaseTitle(altGroup.column)}`,
        xCol: xDef.column,
        yCol: fallbackNumY.column,
        groupCol: altGroup.column,
        errorCol: errorColDef?.column,
        rationale: 'Grouping variable detected — grouped bar chart compares experimental conditions across series.',
        caveat,
        xUnit: xDef.unit,
        yUnit: fallbackNumY.unit,
        parameterCategory: xDef.category,
        defaultSettings: { ...baseStyle, colorScheme: 'grayscale' },
      });
    }
  }

  // Two-factor & Multi-factor recommendations
  const numericIndeps = indepCols.filter((d) => d.dataKind === 'numeric' && !d.isCategoricalPreferred);
  if (numericIndeps.length >= 2) {
    const f1 = numericIndeps[0];
    const f2 = numericIndeps[1];
    recs.push({
      id: `rec_${table.id}_hm2d_${f1.column}_${f2.column}`,
      plotKind: 'heatmap_2d',
      priority: 'primary',
      title: `Two-Factor Heatmap: ${cleanAxisBaseTitle(f1.column)} × ${cleanAxisBaseTitle(f2.column)}`,
      xCol: f1.column,
      yCol: fallbackNumY.column,
      zCol: f2.column,
      rationale: 'Two numeric factors detected — measured grid heatmap avoids inventing interpolated values in empty regions.',
      xUnit: f1.unit,
      yUnit: f2.unit,
      parameterCategory: f1.category,
      defaultSettings: {
        fontFamily: 'times_new_roman',
        fullBoxFrame: true,
        colorScheme: 'scientific_blue',
      },
    });
    recs.push({
      id: `rec_${table.id}_int_${f1.column}_${f2.column}`,
      plotKind: 'interaction',
      priority: 'secondary',
      title: `Interaction Plot: ${cleanAxisBaseTitle(f1.column)} × ${cleanAxisBaseTitle(f2.column)}`,
      xCol: f1.column,
      yCol: fallbackNumY.column,
      groupCol: f2.column,
      errorCol: errorColDef?.column,
      rationale: 'Assesses non-parallel factor interaction effects across measured factor combinations.',
      xUnit: f1.unit,
      yUnit: fallbackNumY.unit,
      parameterCategory: f1.category,
      defaultSettings: { fontFamily: 'times_new_roman', fullBoxFrame: true, colorScheme: 'grayscale' },
    });
    if (table.rows.length >= 6) {
      recs.push({
        id: `rec_${table.id}_contour_${f1.column}_${f2.column}`,
        plotKind: 'contour_2d',
        priority: 'secondary',
        title: `2D Contour Surface: ${cleanAxisBaseTitle(f1.column)} × ${cleanAxisBaseTitle(f2.column)}`,
        xCol: f1.column,
        yCol: fallbackNumY.column,
        zCol: f2.column,
        rationale: 'Sufficient experimental rows (≥6) for quadratic response surface contour with measured points overlaid.',
        caveat: 'Interpolated surface regions represent model predictions — NOT confirmed experimental measurements.',
        xUnit: f1.unit,
        yUnit: f2.unit,
        parameterCategory: f1.category,
        defaultSettings: { fontFamily: 'times_new_roman', fullBoxFrame: true, colorScheme: 'scientific_blue' },
      });
      recs.push({
        id: `rec_${table.id}_surf3d_${f1.column}_${f2.column}`,
        plotKind: 'surface_3d',
        priority: 'optional',
        title: `3D Response Surface: ${cleanAxisBaseTitle(f1.column)} × ${cleanAxisBaseTitle(f2.column)}`,
        xCol: f1.column,
        yCol: fallbackNumY.column,
        zCol: f2.column,
        rationale: 'Isometric 3D response surface visualising curvature across both factors with measured points marked.',
        caveat: 'Do not interpret unmeasured corners as experimentally verified optima.',
        xUnit: f1.unit,
        yUnit: f2.unit,
        parameterCategory: f1.category,
        defaultSettings: { fontFamily: 'times_new_roman', fullBoxFrame: true, colorScheme: 'scientific_blue' },
      });
    }
  }

  // Method comparison (Bland–Altman) if two numeric measurement columns resemble paired methods
  const measCols = detected.filter((d) => d.dataKind === 'numeric' && d.role !== 'replicate' && d.role !== 'identifier' && d.role !== 'error');
  if (measCols.length === 2 && /method|ref|hplc|lc|gc|assay|pred|actual|meas|std|obs|calc/i.test(measCols.map((m) => m.column).join(' '))) {
    recs.push({
      id: `rec_${table.id}_ba`,
      plotKind: 'bland_altman',
      priority: 'secondary',
      title: `Bland–Altman Agreement: ${cleanAxisBaseTitle(measCols[0].column)} vs. ${cleanAxisBaseTitle(measCols[1].column)}`,
      xCol: measCols[0].column,
      yCol: measCols[1].column,
      rationale: 'Paired method/measurement columns detected — evaluates systematic bias and ±1.96 SD limits of agreement.',
      xUnit: measCols[0].unit,
      yUnit: measCols[1].unit,
      parameterCategory: 'response',
      defaultSettings: { fontFamily: 'times_new_roman', fullBoxFrame: true, colorScheme: 'monochrome' },
    });
  }

  // Correlation Heatmap when >= 3 numeric non-ID columns exist
  if (measCols.length >= 3) {
    recs.push({
      id: `rec_${table.id}_corr`,
      plotKind: 'corr_heatmap',
      priority: 'optional',
      title: `Correlation Matrix Heatmap (${measCols.length} numeric variables)`,
      xCol: measCols[0].column,
      yCol: measCols[1].column,
      rationale: 'Visualises pairwise Pearson correlation structure across all numeric measurements.',
      xUnit: '',
      yUnit: '',
      parameterCategory: 'response',
      defaultSettings: { fontFamily: 'times_new_roman', fullBoxFrame: true },
    });
  }

  return recs;
}

// ---------------------------------------------------------------------------
// 6. Optimisation Summary Table & Data-Driven Trend Interpretation Engine
// ---------------------------------------------------------------------------

export function buildOptimisationSummary(params: {
  table: DataTableAsset;
  xCol: string;
  yCol: string;
  errorCol?: string;
  errorMode: SciErrorMode;
  xUnit?: string;
  yUnit?: string;
  confirmedOptimumText?: string | null;
}): OptimisationParameterSummary | null {
  const { table, xCol, yCol, errorCol, errorMode, confirmedOptimumText } = params;
  const xUnit = params.xUnit ?? extractUnitFromHeader(xCol, '');
  const yUnit = params.yUnit ?? extractUnitFromHeader(yCol, '');
  const agg = aggregateReplicates({ rows: table.rows, xCol, yCol, errorCol, sortNumericX: true });
  if (agg.length === 0) return null;

  const hasReplicates = agg.some((p) => p.n >= 2);
  const warnings: string[] = [];
  if (!hasReplicates && errorMode !== 'column') {
    warnings.push('Single measurement per condition (n = 1): error values are not computed or invented.');
  }
  if (agg.some((p) => p.hasMissing > 0)) {
    const totalMiss = agg.reduce((a, p) => a + p.hasMissing, 0);
    warnings.push(`${totalMiss} missing response observation(s) were preserved as blank and excluded from mean/error calculations.`);
  }
  if (agg.some((p) => p.hasGenuineZero)) {
    warnings.push('Genuine zero value(s) detected and preserved accurately in all calculations and plots.');
  }
  if (agg.some((p) => p.exceeds100) && /recov|%/i.test(yCol + ' ' + yUnit)) {
    warnings.push('One or more measurements exceed 100% — retained verbatim without truncation.');
  }

  let bestIdx = 0;
  for (let i = 1; i < agg.length; i++) {
    if (agg[i].mean > agg[bestIdx].mean) bestIdx = i;
  }
  const best = agg[bestIdx];
  const errLbl = errorModeLabel(errorMode);

  const rows: OptimisationSummaryRow[] = agg.map((pt, i) => ({
    conditionLabel: pt.xLabel,
    numericValue: pt.xNumeric,
    n: pt.n,
    singleOrRawValues: pt.values,
    meanResponse: pt.mean,
    errorValue: getErrorBarValue(pt, errorMode),
    errorLabel: errLbl,
    cvPct: pt.cvPct,
    isObservedMax: i === bestIdx,
    isAbove100: pt.exceeds100,
  }));

  // Statistically estimated band: conditions within 5% relative (or within best SD) of peak mean
  const tol = Math.max(Math.abs(best.mean) * 0.05, best.sd ?? 0);
  const nearPeak = agg.filter((p) => p.mean >= best.mean - tol);
  const statisticallyEstimatedBand =
    nearPeak.length >= 1
      ? {
          label: nearPeak.length === 1 ? nearPeak[0].xLabel : `${nearPeak[0].xLabel} – ${nearPeak[nearPeak.length - 1].xLabel}`,
          values: nearPeak.map((p) => p.xLabel),
          criterion: `Tested conditions within ±${tol.toFixed(2)} ${yUnit || 'units'} (max of 5% or peak SD) of observed peak`,
        }
      : null;

  // Model-predicted optimum (quadratic interpolation on numeric X only)
  const isNumericX = agg.every((p) => p.xNumeric !== null);
  let modelPredictedOptimum: OptimisationParameterSummary['modelPredictedOptimum'] = null;
  if (isNumericX && agg.length >= 4) {
    const rawXs: number[] = [];
    const rawYs: number[] = [];
    for (const r of table.rows) {
      const xv = parseFiniteNumber(r[xCol]);
      const yv = parseFiniteNumber(r[yCol]);
      if (xv !== null && yv !== null) {
        rawXs.push(xv);
        rawYs.push(yv);
      }
    }
    const qFit = fitPolynomialOls(rawXs, rawYs, 2);
    if (qFit && qFit.vertexX !== undefined && qFit.vertexY !== undefined && qFit.r2 >= 0.5) {
      modelPredictedOptimum = {
        x: qFit.vertexX,
        yPred: qFit.vertexY,
        r2: qFit.r2,
        equation: qFit.equation,
        confirmed: false,
      };
    }
  }

  // Trend interpretation strictly grounded in actual measurements
  let trendType: OptimisationParameterSummary['trendType'] = 'insufficient';
  let interpretation = '';
  const xFull = formatAxisWithUnit(cleanAxisBaseTitle(xCol), xUnit);
  const yFull = formatAxisWithUnit(cleanAxisBaseTitle(yCol), yUnit);

  if (agg.length < 2) {
    trendType = 'insufficient';
    interpretation = `Only ${agg.length} experimental condition available for ${xFull}; trend analysis requires at least 2 conditions.`;
  } else if (!isNumericX) {
    trendType = 'categorical_variation';
    const worst = agg.reduce((a, b) => (b.mean < a.mean ? b : a), agg[0]);
    const diff = best.mean - worst.mean;
    interpretation = `Across ${agg.length} categorical conditions of ${xFull}, observed mean ${yFull} ranged from ${worst.mean.toFixed(2)} (${worst.xLabel}) to ${best.mean.toFixed(2)} (${best.xLabel}), a span of ${diff.toFixed(2)} ${yUnit || 'units'}. The highest measured value does not automatically constitute a universally optimal condition without evaluating precision and confirmatory runs.`;
  } else {
    const first = agg[0];
    const last = agg[agg.length - 1];
    const span = Math.max(...agg.map((p) => p.mean)) - Math.min(...agg.map((p) => p.mean));
    const rise = best.mean - first.mean;
    const drop = best.mean - last.mean;

    if (span < Math.max(0.5, Math.abs(best.mean) * 0.02)) {
      trendType = 'flat';
      interpretation = `${yFull} remained nearly constant across ${first.xLabel}–${last.xLabel} ${xUnit} (total span ${span.toFixed(2)} ${yUnit || 'units'}).`;
    } else if (bestIdx > 0 && bestIdx < agg.length - 1 && rise > span * 0.12 && drop > span * 0.12) {
      trendType = 'peak_then_decline';
      interpretation = `Increasing ${xFull} improved ${yFull} from ${first.mean.toFixed(2)} at ${first.xLabel}${xUnit ? ' ' + xUnit : ''} to an observed maximum of ${best.mean.toFixed(2)} at ${best.xLabel}${xUnit ? ' ' + xUnit : ''} (+${rise.toFixed(2)}), after which response declined by ${drop.toFixed(2)} to ${last.mean.toFixed(2)} at ${last.xLabel}${xUnit ? ' ' + xUnit : ''}.`;
    } else if (bestIdx === agg.length - 1) {
      trendType = 'monotonic_increase';
      interpretation = `${yFull} increased across the tested range of ${xFull}, reaching its observed maximum of ${best.mean.toFixed(2)} at the highest tested level (${best.xLabel}${xUnit ? ' ' + xUnit : ''}). Additional experiments above ${best.xLabel} may be needed to establish a true peak.`;
    } else if (bestIdx === 0) {
      trendType = 'monotonic_decrease';
      interpretation = `${yFull} decreased from ${first.mean.toFixed(2)} at ${first.xLabel}${xUnit ? ' ' + xUnit : ''} down to ${last.mean.toFixed(2)} at ${last.xLabel}${xUnit ? ' ' + xUnit : ''}. Testing lower levels below ${first.xLabel} could clarify whether a higher optimum exists.`;
    } else {
      trendType = 'plateau';
      interpretation = `${yFull} rose to ${best.mean.toFixed(2)} at ${best.xLabel}${xUnit ? ' ' + xUnit : ''} and remained within ${drop.toFixed(2)} ${yUnit || 'units'} at the highest tested level (${last.xLabel}${xUnit ? ' ' + xUnit : ''}).`;
    }
  }

  return {
    parameterName: xCol,
    parameterUnit: xUnit,
    responseName: yCol,
    responseUnit: yUnit,
    rows,
    hasReplicates,
    observedMax: {
      label: best.xLabel,
      numericValue: best.xNumeric,
      value: best.mean,
      error: getErrorBarValue(best, errorMode),
      n: best.n,
    },
    statisticallyEstimatedBand,
    modelPredictedOptimum,
    experimentallyValidatedOptimum: confirmedOptimumText ?? null,
    trendType,
    interpretation,
    warnings,
  };
}
