import type {
  AiFigureRecommendation,
  AiPaperAnalysisResult,
  ChartCategory,
  ChartRendererKind,
  DataTableAsset,
  PaperSectionName,
  RecommendedChartSpec,
} from '../types';
import { detectDatasetSignals } from '../stats/advanced';
import { ALL_PAPER_SECTIONS, ALLOWED_AI_RENDERERS } from './constants';

export { ALL_PAPER_SECTIONS, ALLOWED_AI_RENDERERS };

const RENDERER_SET = new Set<string>(ALLOWED_AI_RENDERERS);

export interface PrivacySafeColumnSchema {
  name: string;
  kind: string;
  nonMissing: number;
  missing: number;
  missingPct: number;
  uniqueCount: number;
  min?: number;
  max?: number;
  mean?: number;
  sd?: number;
  median?: number;
  skewness?: number;
  /** Strictly aggregate non-PII category labels (only when categorical/binary & not a direct identifier) */
  categories?: string[];
}

export interface PrivacySafeTableSchema {
  id: string;
  name: string;
  fileName: string;
  provenance: string;
  rowCount: number;
  colCount: number;
  detectedStructures: string[];
  hasPotentialPii: boolean;
  summarySpec?: {
    xCol: string;
    meanCol: string;
    sdCol: string;
    n: number;
    isTimeSeries?: boolean;
  };
  columns: PrivacySafeColumnSchema[];
}

/**
 * Serialises uploaded datasets into strictly aggregate, privacy-safe schemas
 * so raw individual patient/participant records are NEVER transmitted to external AI APIs.
 */
export function buildPrivacySafeTableSchemas(tables: DataTableAsset[]): PrivacySafeTableSchema[] {
  return tables.map((tbl) => {
    const signals = detectDatasetSignals(tbl);
    const piiSet = new Set(signals.potentialPiiColumns);
    return {
      id: tbl.id,
      name: tbl.name,
      fileName: tbl.fileName,
      provenance: tbl.provenance,
      rowCount: tbl.rows.length,
      colCount: tbl.columns.length,
      detectedStructures: signals.structures,
      hasPotentialPii: piiSet.size > 0,
      summarySpec: tbl.summarySpec
        ? {
            xCol: tbl.summarySpec.xCol,
            meanCol: tbl.summarySpec.meanCol,
            sdCol: tbl.summarySpec.sdCol,
            n: tbl.summarySpec.n,
            isTimeSeries: tbl.summarySpec.isTimeSeries,
          }
        : undefined,
      columns: tbl.profiles.slice(0, 60).map((p) => {
        const isPii = piiSet.has(p.name);
        const includeCats =
          !isPii && (p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal') && p.uniqueCount <= 8;
        return {
          name: p.name,
          kind: isPii ? 'redacted_identifier' : p.kind,
          nonMissing: p.nonMissing,
          missing: p.missing,
          missingPct: Number(p.missingPct.toFixed(1)),
          uniqueCount: p.uniqueCount,
          min: p.min !== undefined ? Number(p.min.toPrecision(5)) : undefined,
          max: p.max !== undefined ? Number(p.max.toPrecision(5)) : undefined,
          mean: p.mean !== undefined ? Number(p.mean.toPrecision(5)) : undefined,
          sd: p.sd !== undefined ? Number(p.sd.toPrecision(4)) : undefined,
          median: p.median !== undefined ? Number(p.median.toPrecision(5)) : undefined,
          skewness: p.skewness !== undefined ? Number(p.skewness.toFixed(2)) : undefined,
          categories: includeCats ? p.sampleValues.slice(0, 6) : undefined,
        };
      }),
    };
  });
}

function matchColumnCaseInsensitive(col: string, tableCols: string[]): string {
  if (!col) return '';
  const t = col.trim();
  if (tableCols.includes(t)) return t;
  const lower = t.toLowerCase();
  const found = tableCols.find((c) => c.toLowerCase() === lower);
  return found ?? '';
}

function categoryForRenderer(r: ChartRendererKind, isOriginal: boolean, isAwaiting: boolean): ChartCategory {
  if (isAwaiting || r === 'awaiting_placeholder') return 'awaiting';
  if (isOriginal) return 'original';
  if (r === 'diagram_workflow' || r === 'diagram_exp_design') return 'methodology';
  if (r === 'adv_graphical_summary') return 'summary';
  if (r === 'adv_kaplan_meier' || r === 'adv_roc_pr') return 'survival_roc';
  if (r === 'adv_spectrum' || r === 'adv_time_series' || r === 'generic_line_kinetic') return 'spectral_time';
  if (r === 'adv_contour_rsm' || r === 'generic_anova_tukey' || r === 'generic_calibration') return 'optimisation';
  if (r === 'generic_corr_heatmap' || r === 'generic_scatter') return 'correlation';
  if (r === 'generic_pca' || r === 'adv_kmeans_cluster' || r === 'adv_forest_generic') return 'multivariable';
  if (r === 'generic_qq' || r === 'generic_bland_altman' || r === 'generic_missingness') return 'diagnostic';
  return 'distribution';
}

/**
 * Grounding & scientific integrity gate:
 * Every AI-recommended figure referencing a dataset column is verified against real uploaded columns.
 * Unmatched columns are NEVER fabricated — the recommendation is cleanly marked `awaiting_data`
 * with explicit `missingVariables` so users know what to upload next.
 */
export function validateAiAnalysisAgainstTables(
  raw: AiPaperAnalysisResult,
  tables: DataTableAsset[]
): AiPaperAnalysisResult {
  const notes: string[] = [...(raw.validationNotes ?? [])];
  const tableMap = new Map(tables.map((t) => [t.id, t]));
  const defaultTable = tables[0];

  const sanitizeRec = (rec: AiFigureRecommendation, isOriginal: boolean, idx: number): AiFigureRecommendation => {
    const renderer: ChartRendererKind = RENDERER_SET.has(rec.renderer)
      ? rec.renderer
      : 'awaiting_placeholder';

    const isConceptual =
      renderer === 'diagram_workflow' ||
      renderer === 'diagram_exp_design' ||
      renderer === 'adv_graphical_summary';

    if (isConceptual) {
      return {
        ...rec,
        id: rec.id || `ai_${isOriginal ? 'orig' : 'add'}_${idx + 1}`,
        isOriginal,
        renderer,
        status: 'conceptual_schematic',
        tableId: '',
        cols: [],
        missingVariables: [],
      };
    }

    const targetTable =
      tableMap.get(rec.tableId) ??
      tables.find((t) => t.name.toLowerCase() === String(rec.tableId ?? '').toLowerCase()) ??
      defaultTable;

    if (!targetTable || rec.status === 'awaiting_data' || renderer === 'awaiting_placeholder') {
      return {
        ...rec,
        id: rec.id || `ai_${isOriginal ? 'orig' : 'add'}_${idx + 1}`,
        isOriginal,
        renderer: 'awaiting_placeholder',
        status: 'awaiting_data',
        tableId: targetTable?.id ?? '',
        missingVariables:
          rec.missingVariables?.length > 0
            ? rec.missingVariables
            : ['Matching experimental dataset column(s)'],
      };
    }

    const tc = targetTable.columns;
    const xCol = matchColumnCaseInsensitive(rec.xCol, tc);
    const yCol = matchColumnCaseInsensitive(rec.yCol, tc);
    const zCol = matchColumnCaseInsensitive(rec.zCol, tc);
    const groupCol = matchColumnCaseInsensitive(rec.groupCol, tc);
    const fillCol = matchColumnCaseInsensitive(rec.fillCol, tc);
    const timeCol = matchColumnCaseInsensitive(rec.timeCol, tc);
    const eventCol = matchColumnCaseInsensitive(rec.eventCol, tc);
    const cols = (rec.cols ?? []).map((c) => matchColumnCaseInsensitive(c, tc)).filter(Boolean);

    const missing: string[] = [...(rec.missingVariables ?? [])];
    const checkRequired = (requested: string, matched: string, label: string) => {
      if (requested && !matched) missing.push(`${label}: "${requested}"`);
    };
    checkRequired(rec.xCol, xCol, 'X');
    checkRequired(rec.yCol, yCol, 'Y');
    checkRequired(rec.zCol, zCol, 'Z');
    checkRequired(rec.timeCol, timeCol, 'Time');
    checkRequired(rec.eventCol, eventCol, 'Event');

    // Verify minimum required columns per renderer
    let canRender = true;
    if (renderer === 'adv_kaplan_meier' && (!timeCol || !eventCol)) canRender = false;
    else if (renderer === 'adv_contour_rsm' && (!xCol || !yCol || !zCol)) canRender = false;
    else if (renderer === 'adv_roc_pr' && (!yCol || !groupCol)) canRender = false;
    else if ((renderer === 'generic_scatter' || renderer === 'generic_calibration' || renderer === 'generic_bland_altman' || renderer === 'adv_spectrum' || renderer === 'adv_time_series') && (!xCol || !yCol)) canRender = false;
    else if ((renderer === 'generic_boxplot' || renderer === 'generic_violin' || renderer === 'generic_bar_error' || renderer === 'generic_histogram' || renderer === 'generic_qq') && !yCol) canRender = false;
    else if (renderer === 'adv_grouped_bar' && (!yCol || !groupCol || !fillCol)) canRender = false;
    else if (renderer === 'generic_stacked_bar' && (!groupCol || !fillCol)) canRender = false;
    else if ((renderer === 'generic_anova_tukey' || renderer === 'generic_line_kinetic') && !targetTable.summarySpec) canRender = false;
    else if ((renderer === 'generic_corr_heatmap' || renderer === 'generic_pca' || renderer === 'adv_kmeans_cluster') && cols.length < 2 && targetTable.profiles.filter((p) => p.kind === 'continuous').length < 2) {
      canRender = false;
    }

    if (!canRender) {
      if (missing.length === 0) missing.push(`Required columns for ${renderer}`);
      notes.push(`Downgraded "${rec.title}" to awaiting_data (missing: ${missing.join(', ')}).`);
      return {
        ...rec,
        id: rec.id || `ai_${isOriginal ? 'orig' : 'add'}_${idx + 1}`,
        isOriginal,
        renderer: 'awaiting_placeholder',
        status: 'awaiting_data',
        tableId: targetTable.id,
        xCol,
        yCol,
        zCol,
        groupCol,
        fillCol,
        timeCol,
        eventCol,
        cols,
        missingVariables: Array.from(new Set(missing)),
      };
    }

    const groundedStatus =
      targetTable.provenance === 'digitised'
        ? 'digitised_estimate'
        : targetTable.provenance === 'summary'
        ? 'reproducible_summary'
        : 'reproducible_raw';

    return {
      ...rec,
      id: rec.id || `ai_${isOriginal ? 'orig' : 'add'}_${idx + 1}`,
      isOriginal,
      renderer,
      status: groundedStatus,
      tableId: targetTable.id,
      xCol,
      yCol,
      zCol,
      groupCol,
      fillCol,
      timeCol,
      eventCol,
      cols,
      missingVariables: [],
    };
  };

  return {
    ...raw,
    originalFiguresToReproduce: (raw.originalFiguresToReproduce ?? []).map((r, i) => sanitizeRec(r, true, i)),
    additionalRecommendedFigures: (raw.additionalRecommendedFigures ?? []).map((r, i) => sanitizeRec(r, false, i)),
    validationNotes: Array.from(new Set(notes)),
  };
}

/** Convert validated AI figure recommendations into live RecommendedChartSpec objects for FiguresView */
export function aiRecommendationsToChartSpecs(
  analysis: AiPaperAnalysisResult,
  tables: DataTableAsset[]
): RecommendedChartSpec[] {
  const tableMap = new Map(tables.map((t) => [t.id, t]));
  const combined = [
    ...analysis.originalFiguresToReproduce.map((r) => ({ rec: r, isOrig: true })),
    ...analysis.additionalRecommendedFigures.map((r) => ({ rec: r, isOrig: false })),
  ];

  return combined.map(({ rec, isOrig }) => {
    const isAwaiting = rec.status === 'awaiting_data' || rec.renderer === 'awaiting_placeholder';
    const isConceptual = rec.status === 'conceptual_schematic';
    const tbl = tableMap.get(rec.tableId);
    const provenance: RecommendedChartSpec['provenance'] = isAwaiting
      ? 'missing'
      : isConceptual
      ? 'summary'
      : rec.status === 'digitised_estimate'
      ? 'digitised'
      : tbl?.provenance ?? 'calculated';

    const varBits = [rec.xCol, rec.yCol, rec.zCol, rec.timeCol, rec.eventCol, rec.groupCol, rec.fillCol]
      .filter(Boolean)
      .concat(rec.cols.length > 0 ? [`[${rec.cols.slice(0, 6).join(', ')}]`] : []);

    return {
      id: `ai_spec_${rec.id}`,
      renderer: rec.renderer,
      category: categoryForRenderer(rec.renderer, isOrig, isAwaiting),
      paperSection: rec.section,
      originSource: 'ai_gemini',
      title: rec.title,
      graphTypeLabel: rec.graphTypeLabel || rec.renderer.replace(/^(generic_|adv_|diagram_)/, ''),
      variablesText: isConceptual
        ? `Extracted from paper ${rec.section} section`
        : varBits.length > 0
        ? varBits.join(' · ')
        : 'Requires additional columns',
      calculationsText: rec.statisticalMethod || 'Independent local statistical engine recalculation',
      scientificPurpose: rec.whyUseful,
      expectedInterpretation: rec.expectedInterpretation || 'Inspect computed statistics and distribution shape.',
      availability: isAwaiting
        ? 'awaiting_data'
        : rec.status === 'digitised_estimate'
        ? 'partial_digitised'
        : 'available',
      provenance,
      isOriginalReproduction: isOrig,
      originalRef: rec.refLabel || rec.section,
      missingVariables: rec.missingVariables,
      tableId: rec.tableId || undefined,
      defaultParams: {
        xCol: rec.xCol,
        yCol: rec.yCol,
        zCol: rec.zCol,
        groupCol: rec.groupCol,
        fillCol: rec.fillCol,
        timeCol: rec.timeCol,
        eventCol: rec.eventCol,
        cols: rec.cols,
      },
      defaultStyle: {
        title: rec.title,
        subtitle: isConceptual
          ? `AI-structured schematic · ${rec.section} · derived from paper methodology`
          : `${isOrig ? 'Original figure reproduction' : 'Additional AI-recommended visualisation'} · ${rec.section}`,
        xLabel: rec.xCol || rec.timeCol || '',
        yLabel: rec.yCol || '',
        width: rec.renderer === 'diagram_workflow' || rec.renderer === 'adv_roc_pr' ? 960 : 880,
        height: rec.renderer === 'adv_kaplan_meier' ? 500 : 460,
      },
    };
  });
}
