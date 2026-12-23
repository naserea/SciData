import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { ALL_PAPER_SECTIONS, ALLOWED_AI_RENDERERS } from './src/core/ai/constants.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT =
  process.env.PORT !== undefined && process.env.PORT.trim() !== ''
    ? Number(process.env.PORT)
    : 3000;
const HOST = process.env.HOST || (IS_PROD ? '0.0.0.0' : '127.0.0.1');

// Shared Gemini client factory (server-side only; never exposes GEMINI_API_KEY)
function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const VALID_SECTIONS_SET = new Set<string>(ALL_PAPER_SECTIONS);

const AI_ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    detectedDiscipline: { type: Type.STRING },
    subDiscipline: { type: Type.STRING },
    disciplineConfidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
    disciplineRationale: { type: Type.STRING },
    detectedDataStructures: {
      type: Type.ARRAY,
      items: {
        type: Type.STRING,
        enum: [
          'laboratory_experimental',
          'clinical_patient',
          'engineering_performance',
          'time_series',
          'survey_questionnaire',
          'simulation_computational',
          'multi_group_experimental',
          'longitudinal_repeated',
          'multivariable',
          'spectral_chromatographic',
          'survival_time_to_event',
          'summary_preaggregated',
        ],
      },
    },
    observationIndependence: {
      type: Type.STRING,
      enum: ['independent', 'repeated_longitudinal', 'mixed', 'summary_only', 'unknown'],
    },
    privacyNotice: { type: Type.STRING },
    researchObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
    experimentalMethodology: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        designType: { type: Type.STRING },
        apparatusOrSoftware: { type: Type.ARRAY, items: { type: Type.STRING } },
        workflowSteps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              stage: { type: Type.STRING },
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
              inputs: { type: Type.STRING },
              outputs: { type: Type.STRING },
            },
            required: ['id', 'stage', 'title', 'detail'],
          },
        },
        experimentalDesignGroups: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              role: { type: Type.STRING },
              nOrCondition: { type: Type.STRING },
              factorLevels: { type: Type.STRING },
            },
            required: ['name', 'role', 'nOrCondition', 'factorLevels'],
          },
        },
      },
      required: ['summary', 'designType', 'apparatusOrSoftware', 'workflowSteps', 'experimentalDesignGroups'],
    },
    identifiedVariables: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          role: {
            type: Type.STRING,
            enum: ['independent', 'dependent', 'controlled', 'covariate', 'time', 'event', 'id_or_block'],
          },
          dataType: {
            type: Type.STRING,
            enum: ['continuous', 'categorical', 'ordinal', 'binary', 'time_series', 'text'],
          },
          unit: { type: Type.STRING },
          matchedColumn: { type: Type.STRING },
          datasetName: { type: Type.STRING },
        },
        required: ['name', 'role', 'dataType', 'unit', 'matchedColumn', 'datasetName'],
      },
    },
    statisticalMethodsIdentified: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          method: { type: Type.STRING },
          section: { type: Type.STRING },
          purpose: { type: Type.STRING },
          appropriatenessNote: { type: Type.STRING },
          recommendedAlternative: { type: Type.STRING },
        },
        required: ['method', 'section', 'purpose', 'appropriatenessNote'],
      },
    },
    sectionAnalyses: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          section: { type: Type.STRING, enum: ALL_PAPER_SECTIONS },
          hasQuantitativeContent: { type: Type.BOOLEAN },
          summary: { type: Type.STRING },
          keyQuantitativeClaims: { type: Type.ARRAY, items: { type: Type.STRING } },
          mathematicalRelationships: { type: Type.ARRAY, items: { type: Type.STRING } },
          suggestedVisualFocus: { type: Type.STRING },
        },
        required: [
          'section',
          'hasQuantitativeContent',
          'summary',
          'keyQuantitativeClaims',
          'mathematicalRelationships',
          'suggestedVisualFocus',
        ],
      },
    },
    originalFiguresToReproduce: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          refLabel: { type: Type.STRING },
          title: { type: Type.STRING },
          section: { type: Type.STRING, enum: ALL_PAPER_SECTIONS },
          status: {
            type: Type.STRING,
            enum: ['reproducible_raw', 'reproducible_summary', 'digitised_estimate', 'awaiting_data', 'conceptual_schematic'],
          },
          renderer: { type: Type.STRING, enum: ALLOWED_AI_RENDERERS },
          graphTypeLabel: { type: Type.STRING },
          tableId: { type: Type.STRING },
          xCol: { type: Type.STRING },
          yCol: { type: Type.STRING },
          zCol: { type: Type.STRING },
          groupCol: { type: Type.STRING },
          fillCol: { type: Type.STRING },
          timeCol: { type: Type.STRING },
          eventCol: { type: Type.STRING },
          cols: { type: Type.ARRAY, items: { type: Type.STRING } },
          statisticalMethod: { type: Type.STRING },
          whyUseful: { type: Type.STRING },
          expectedInterpretation: { type: Type.STRING },
          missingVariables: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'id', 'refLabel', 'title', 'section', 'status', 'renderer', 'graphTypeLabel',
          'tableId', 'xCol', 'yCol', 'zCol', 'groupCol', 'fillCol', 'timeCol', 'eventCol',
          'cols', 'statisticalMethod', 'whyUseful', 'expectedInterpretation', 'missingVariables',
        ],
      },
    },
    additionalRecommendedFigures: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          refLabel: { type: Type.STRING },
          title: { type: Type.STRING },
          section: { type: Type.STRING, enum: ALL_PAPER_SECTIONS },
          status: {
            type: Type.STRING,
            enum: ['reproducible_raw', 'reproducible_summary', 'digitised_estimate', 'awaiting_data', 'conceptual_schematic'],
          },
          renderer: { type: Type.STRING, enum: ALLOWED_AI_RENDERERS },
          graphTypeLabel: { type: Type.STRING },
          tableId: { type: Type.STRING },
          xCol: { type: Type.STRING },
          yCol: { type: Type.STRING },
          zCol: { type: Type.STRING },
          groupCol: { type: Type.STRING },
          fillCol: { type: Type.STRING },
          timeCol: { type: Type.STRING },
          eventCol: { type: Type.STRING },
          cols: { type: Type.ARRAY, items: { type: Type.STRING } },
          statisticalMethod: { type: Type.STRING },
          whyUseful: { type: Type.STRING },
          expectedInterpretation: { type: Type.STRING },
          missingVariables: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'id', 'refLabel', 'title', 'section', 'status', 'renderer', 'graphTypeLabel',
          'tableId', 'xCol', 'yCol', 'zCol', 'groupCol', 'fillCol', 'timeCol', 'eventCol',
          'cols', 'statisticalMethod', 'whyUseful', 'expectedInterpretation', 'missingVariables',
        ],
      },
    },
    reconstructableTables: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          refLabel: { type: Type.STRING },
          title: { type: Type.STRING },
          section: { type: Type.STRING, enum: ALL_PAPER_SECTIONS },
          tableType: { type: Type.STRING },
          columnsUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
          status: { type: Type.STRING, enum: ['reproducible', 'partial', 'awaiting_data'] },
          description: { type: Type.STRING },
          missingVariables: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['id', 'refLabel', 'title', 'section', 'tableType', 'columnsUsed', 'status', 'description', 'missingVariables'],
      },
    },
    missingDataAndLimitations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          section: { type: Type.STRING },
          affectedOutputs: { type: Type.STRING },
          missingVariables: { type: Type.ARRAY, items: { type: Type.STRING } },
          impact: { type: Type.STRING },
          severity: { type: Type.STRING, enum: ['critical', 'major', 'minor'] },
        },
        required: ['title', 'section', 'affectedOutputs', 'missingVariables', 'impact', 'severity'],
      },
    },
    literatureComparisons: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          metric: { type: Type.STRING },
          currentValue: { type: Type.NUMBER },
          comparatorValue: { type: Type.NUMBER },
          unit: { type: Type.STRING },
          sourceNote: { type: Type.STRING },
        },
        required: ['label', 'metric', 'currentValue', 'comparatorValue', 'unit', 'sourceNote'],
      },
    },
    executiveQuantitativeSummary: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
          detail: { type: Type.STRING },
          direction: { type: Type.STRING, enum: ['increase', 'decrease', 'neutral', 'optimal'] },
        },
        required: ['label', 'value', 'detail', 'direction'],
      },
    },
  },
  required: [
    'detectedDiscipline',
    'subDiscipline',
    'disciplineConfidence',
    'disciplineRationale',
    'detectedDataStructures',
    'observationIndependence',
    'privacyNotice',
    'researchObjectives',
    'experimentalMethodology',
    'identifiedVariables',
    'statisticalMethodsIdentified',
    'sectionAnalyses',
    'originalFiguresToReproduce',
    'additionalRecommendedFigures',
    'reconstructableTables',
    'missingDataAndLimitations',
    'literatureComparisons',
    'executiveQuantitativeSummary',
  ],
};

const SYSTEM_INSTRUCTION = `You are a rigorous, interdisciplinary senior research scientist and biostatistician powering VeriStat Lab.
Your job is to inspect ANY scientific research paper (chemistry, chemical/mechanical/electrical/biomedical engineering, materials science, physics, medicine, dermatology, pharmacology, biology, environmental science, agriculture, food science, or quantitative survey studies) together with its privacy-safe aggregate dataset column schemas, and return a strictly grounded JSON plan.

ABSOLUTE SCIENTIFIC INTEGRITY RULES:
1. NEVER fabricate experimental measurements, p-values, sample sizes, or literature comparator numbers.
2. Only include items in "literatureComparisons" if BOTH numeric values appear verbatim in the provided paper text or dataset summary. Otherwise return an empty array.
3. For every figure in "originalFiguresToReproduce" and "additionalRecommendedFigures":
   - Use ONLY exact "tableId" and exact column names from the provided dataset schemas (empty string "" when not applicable).
   - If the required raw columns are NOT present in the uploaded datasets, set status to "awaiting_data", renderer to "awaiting_placeholder", and list exact "missingVariables".
   - Strictly separate Category A ("originalFiguresToReproduce" = published figures from the paper) from Category B ("additionalRecommendedFigures" = NEW analytical visualisations NOT published in the original paper).
4. Tailor visualisations across ALL requested paper sections:
   - "Materials and Methods" / "Experimental Design": recommend "diagram_workflow" (provide 4–7 concrete workflowSteps) and "diagram_exp_design" (provide experimentalDesignGroups).
   - "Results": recommend comparative plots, response curves, "adv_kaplan_meier" (timeCol + eventCol + groupCol), "adv_contour_rsm" (xCol + yCol + zCol for engineering/chemistry optimisation), "adv_spectrum" (xCol + yCol for spectroscopy/chromatography), "adv_time_series", "adv_grouped_bar", "generic_calibration", "generic_scatter", "generic_anova_tukey", "generic_line_kinetic".
   - "Statistical Analysis": recommend "generic_boxplot", "generic_violin", "generic_qq", "generic_corr_heatmap", "generic_missingness", "generic_bland_altman", "adv_roc_pr" (yCol=continuous score, groupCol=binary 0/1 label), "generic_pca", "adv_kmeans_cluster", "adv_forest_generic".
   - "Discussion" & "Conclusion": recommend "adv_graphical_summary" (populate 3–6 grounded executiveQuantitativeSummary metrics from the paper/schema) and cross-variable comparative charts.
5. Keep strings crisp, scientific, concise, and publication-grade. Aim for up to 8 original figures and 6–10 diverse, high-value additional figures covering distinct sections (avoid redundant bar charts).`;

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      if (status && status >= 400 && status < 500 && status !== 429) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr;
}

export async function startServer(options: { port?: number; host?: string; distDir?: string } = {}) {
  const port = options.port ?? PORT;
  const host = options.host ?? HOST;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY');
    res.json({ ok: true, aiConfigured: hasKey, model: 'gemini-4-hydrogen' });
  });

  app.post('/api/analyze-paper', async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'AI paper analysis requires a configured GEMINI_API_KEY on the server. Please check Settings > Secrets.',
      });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 500) : 'Untitled Research Paper';
    const abstract = typeof body.abstract === 'string' ? body.abstract.trim().slice(0, 6000) : '';
    const paperText = typeof body.paperText === 'string' ? body.paperText.slice(0, 75000) : '';
    const tableCaptions: string[] = Array.isArray(body.tableCaptions)
      ? body.tableCaptions.filter((x: unknown): x is string => typeof x === 'string').slice(0, 30)
      : [];
    const figureCaptions: string[] = Array.isArray(body.figureCaptions)
      ? body.figureCaptions.filter((x: unknown): x is string => typeof x === 'string').slice(0, 30)
      : [];
    const requestedSections = Array.isArray(body.selectedSections)
      ? body.selectedSections.filter((s: unknown): s is string => typeof s === 'string' && VALID_SECTIONS_SET.has(s))
      : [];
    const selectedSections = requestedSections.length > 0 ? requestedSections : [...ALL_PAPER_SECTIONS];
    const tableSchemas = Array.isArray(body.tableSchemas) ? body.tableSchemas.slice(0, 12) : [];
    const language = body.language === 'fa' ? 'fa' : 'en';

    if (!paperText.trim() && !abstract.trim() && tableSchemas.length === 0) {
      res.status(400).json({
        error: 'Provide extracted PDF paper text, an abstract, or at least one dataset schema to analyse.',
      });
      return;
    }

    const prompt = [
      `STUDY TITLE: ${title}`,
      `REQUESTED SECTIONS TO ANALYSE: ${selectedSections.join(', ')}`,
      language === 'fa'
        ? 'OUTPUT LANGUAGE: Write all human-readable narrative text fields (summaries, objectives, methodology descriptions, statistical rationale, figure/table titles, captions, interpretations, and missing-data notes) in natural, accurate scientific Persian (فارسی علمی). Keep ALL JSON property keys, enum values (such as section names, renderer IDs, chart categories, severity/provenance flags), exact dataset tableId and column names, chemical/mathematical formulas, and reported numerical values strictly in their original exact ASCII/English form.'
        : '',
      '',
      'PRIVACY-SAFE AGGREGATE DATASET SCHEMAS (raw participant rows intentionally omitted):',
      JSON.stringify(tableSchemas, null, 2).slice(0, 22000),
      '',
      tableCaptions.length > 0 ? `DETECTED TABLE CAPTIONS:\n${tableCaptions.map((c) => `- ${c.slice(0, 260)}`).join('\n')}` : '',
      figureCaptions.length > 0 ? `DETECTED FIGURE CAPTIONS:\n${figureCaptions.map((c) => `- ${c.slice(0, 260)}`).join('\n')}` : '',
      '',
      abstract ? `ABSTRACT:\n${abstract}` : '',
      '',
      paperText ? `PAPER TEXT (sectioned / extracted via pdfjs-dist):\n${paperText}` : '(No full PDF text uploaded — base analysis strictly on the abstract and dataset schemas; clearly note PDF text is missing.)',
      '',
      'Return the complete structured JSON analysis adhering strictly to the schema and all scientific integrity rules.',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const model = 'gemini-4-hydrogen';
      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: AI_ANALYSIS_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        res.status(502).json({ error: 'Gemini response could not be parsed as valid JSON.' });
        return;
      }

      res.json({
        analysis: {
          ...parsed,
          analyzedAt: new Date().toISOString(),
          model,
          analyzedSections: selectedSections,
          validationNotes: [],
        },
      });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : 'Upstream Gemini API error.';
      if (status === 400 || status === 403) {
        res.status(status).json({
          error: `Gemini API key or permission error (${status}). Please verify GEMINI_API_KEY in Settings > Secrets. Detail: ${msg}`,
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Gemini API rate limit or quota reached (429). Please retry shortly or check quota in Settings > Secrets.',
        });
        return;
      }
      res.status(status && status >= 400 && status < 600 ? status : 502).json({
        error: `AI analysis failed: ${msg}`,
      });
    }
  });

  // Server-side Gemini endpoint: Reconstruct Tables & Figures from Published Results
  const RECONSTRUCT_SCHEMA = {
    type: Type.OBJECT,
    properties: {
      detectedFactors: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            unit: { type: Type.STRING },
            levelsOrRange: { type: Type.STRING },
            role: { type: Type.STRING },
          },
          required: ['name', 'unit', 'levelsOrRange', 'role'],
        },
      },
      detectedResponses: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            unit: { type: Type.STRING },
            reportedOptimum: { type: Type.STRING },
          },
          required: ['name', 'unit', 'reportedOptimum'],
        },
      },
      reportedEquations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            label: { type: Type.STRING },
            equation: { type: Type.STRING },
            r2: { type: Type.STRING },
            basis: { type: Type.STRING, enum: ['coded', 'actual', 'unspecified'] },
          },
          required: ['label', 'equation', 'r2', 'basis'],
        },
      },
      statisticalClaims: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            section: { type: Type.STRING },
            statement: { type: Type.STRING },
            metric: { type: Type.STRING },
            valueText: { type: Type.STRING },
            sampleSize: { type: Type.STRING },
            pValue: { type: Type.STRING },
            unit: { type: Type.STRING },
            provenance: {
              type: Type.STRING,
              enum: ['extracted', 'recalculated', 'digitised', 'estimated', 'missing'],
            },
          },
          required: ['section', 'statement', 'metric', 'valueText', 'sampleSize', 'pValue', 'unit', 'provenance'],
        },
      },
      tables: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            refLabel: { type: Type.STRING },
            title: { type: Type.STRING },
            tableKind: {
              type: Type.STRING,
              enum: [
                'anova',
                'design_matrix',
                'factor_effects',
                'regression_coefficients',
                'analytical_validation',
                'recovery_precision',
                'calibration',
                'descriptive_stats',
                'optimisation',
                'general',
              ],
            },
            section: { type: Type.STRING },
            unitsNote: { type: Type.STRING },
            sampleSizeNote: { type: Type.STRING },
            equationNote: { type: Type.STRING },
            provenance: {
              type: Type.STRING,
              enum: ['extracted', 'recalculated', 'digitised', 'estimated', 'missing'],
            },
            headers: { type: Type.ARRAY, items: { type: Type.STRING } },
            rows: {
              type: Type.ARRAY,
              items: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            footnote: { type: Type.STRING },
            missingInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
            sufficientForChart: { type: Type.BOOLEAN },
          },
          required: [
            'id',
            'refLabel',
            'title',
            'tableKind',
            'section',
            'unitsNote',
            'sampleSizeNote',
            'equationNote',
            'provenance',
            'headers',
            'rows',
            'footnote',
            'missingInformation',
            'sufficientForChart',
          ],
        },
      },
      missingInformation: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            item: { type: Type.STRING },
            affectedTarget: { type: Type.STRING },
            reason: { type: Type.STRING },
            severity: { type: Type.STRING, enum: ['critical', 'major', 'minor'] },
          },
          required: ['item', 'affectedTarget', 'reason', 'severity'],
        },
      },
      suggestedFigureSequence: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            order: { type: Type.INTEGER },
            title: { type: Type.STRING },
            sourceTableRef: { type: Type.STRING },
            chartType: { type: Type.STRING },
            renderer: { type: Type.STRING },
            sufficientData: { type: Type.BOOLEAN },
            interpretation: { type: Type.STRING },
            missingNote: { type: Type.STRING },
          },
          required: [
            'order',
            'title',
            'sourceTableRef',
            'chartType',
            'renderer',
            'sufficientData',
            'interpretation',
            'missingNote',
          ],
        },
      },
    },
    required: [
      'detectedFactors',
      'detectedResponses',
      'reportedEquations',
      'statisticalClaims',
      'tables',
      'missingInformation',
      'suggestedFigureSequence',
    ],
  };

  app.post('/api/reconstruct-paper', async (req, res) => {
    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets (or paste tables directly using the local Table Parser below).',
      });
      return;
    }

    const body = req.body as {
      title?: unknown;
      sourceLabel?: unknown;
      paperText?: unknown;
      language?: unknown;
    };

    const rawPaperText = typeof body?.paperText === 'string' ? body.paperText.trim() : '';
    if (rawPaperText.length < 40) {
      res.status(400).json({
        error: 'Provide at least 40 characters of extracted PDF text, Results prose, or table content to reconstruct.',
      });
      return;
    }

    const clippedText = rawPaperText.slice(0, 68000);
    const title = typeof body?.title === 'string' ? body.title.slice(0, 240) : 'Untitled Manuscript';
    const sourceLabel = typeof body?.sourceLabel === 'string' ? body.sourceLabel.slice(0, 160) : 'Uploaded Article';
    const language = body?.language === 'fa' ? 'fa' : 'en';
    const model = 'gemini-4-hydrogen';

    const languageRule =
      language === 'fa'
        ? '\n7. OUTPUT LANGUAGE: Write descriptive notes, missingInformation explanations, claim summaries, figure rationales/captions, and table titles/footnotes in natural scientific Persian (فارسی علمی), while keeping JSON keys, provenance/renderer enum values, original numerical values/units, equations, and column identifiers verbatim and exact.'
        : '';

    const reconstructPrompt = `Extract all published numerical tables, ANOVA tables, experimental design matrices, regression equations, calibration/validation parameters, recovery/precision results, and quantitative claims from the scientific paper excerpt below.

STRICT SCIENTIFIC INTEGRITY RULES:
1. Extract ONLY values explicitly present in the paper text. NEVER fabricate, interpolate, or invent missing measurements.
2. NEVER infer replicate-level measurements, standard deviations, or p-values from means alone. If only means are reported, put "—" in missing cells, list the exact gap in "missingInformation", and note it clearly.
3. Preserve original numerical precision and units exactly as printed (e.g., "94.2 ± 2.4", "p = 0.0031", "R² = 0.9942").
4. Label provenance strictly: "extracted" (verbatim from text/table), "recalculated" (only simple exact arithmetic from verbatim values), "estimated" (if paper itself states approximate/visual reading), "missing" (not reported).
5. Ensure every row in a table has the exact same length as its "headers" array (pad missing cells with "—").
6. For "suggestedFigureSequence", use only renderers from: generic_bar_error, generic_scatter, generic_line_kinetic, generic_calibration, adv_grouped_bar, adv_time_series, adv_contour_rsm, adv_spectrum, doe_rsm_3d, doe_contour_2d, doe_pareto, awaiting_placeholder.${languageRule}

Article Title: ${title}
Source: ${sourceLabel}

--- ARTICLE TEXT START ---
${clippedText}
--- ARTICLE TEXT END ---`;

    try {
      const response = await callGeminiWithRetry(() =>
        ai.models.generateContent({
          model,
          contents: reconstructPrompt,
          config: {
            systemInstruction:
              'You are a meticulous analytical chemist and scientific data curator reconstructing editable tables and numerical results strictly verbatim from published papers. Zero fabrication.',
            responseMimeType: 'application/json',
            responseSchema: RECONSTRUCT_SCHEMA,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          },
        })
      );

      const outText = (response.text ?? '').trim();
      if (!outText) {
        res.status(502).json({ error: 'Gemini returned an empty reconstruction response.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(outText);
      } catch {
        res.status(502).json({ error: 'Gemini reconstruction response was not valid JSON.' });
        return;
      }

      const allowedRenderers = new Set([
        'generic_bar_error',
        'generic_scatter',
        'generic_line_kinetic',
        'generic_calibration',
        'adv_grouped_bar',
        'adv_time_series',
        'adv_contour_rsm',
        'adv_spectrum',
        'doe_rsm_3d',
        'doe_contour_2d',
        'doe_pareto',
        'awaiting_placeholder',
      ]);

      const rawTables = Array.isArray(parsed.tables) ? parsed.tables : [];
      const normTables = rawTables.map((t: Record<string, unknown>, idx: number) => {
        const headers = Array.isArray(t.headers) ? t.headers.map((h) => String(h ?? '')) : ['Item', 'Value'];
        const rowsIn = Array.isArray(t.rows) ? t.rows : [];
        const rows = rowsIn.map((r) => {
          const arr = Array.isArray(r) ? r.map((c) => String(c ?? '—')) : [String(r ?? '—')];
          return headers.map((_, ci) => arr[ci] ?? '—');
        });
        const prov = String(t.provenance || 'extracted');
        return {
          ...t,
          id: `rec_ai_${Date.now()}_${idx + 1}`,
          headers,
          rows,
          rowProvenance: rows.map(() => prov),
        };
      });

      const rawSeq = Array.isArray(parsed.suggestedFigureSequence) ? parsed.suggestedFigureSequence : [];
      const normSeq = rawSeq.map((f: Record<string, unknown>, idx: number) => ({
        ...f,
        order: typeof f.order === 'number' ? f.order : idx + 1,
        renderer: allowedRenderers.has(String(f.renderer)) ? String(f.renderer) : 'generic_bar_error',
      }));

      res.json({
        reconstruction: {
          ...parsed,
          tables: normTables,
          suggestedFigureSequence: normSeq,
          reconstructedAt: new Date().toISOString(),
          sourceLabel,
          model,
        },
      });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : 'Upstream Gemini API error.';
      if (status === 400 || status === 403) {
        res.status(status).json({
          error: `Gemini API key or permission error (${status}). Verify GEMINI_API_KEY in Settings > Secrets. Detail: ${msg}`,
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Gemini API rate limit or quota reached (429). Please retry shortly.',
        });
        return;
      }
      res.status(status && status >= 400 && status < 600 ? status : 502).json({
        error: `Paper reconstruction failed: ${msg}`,
      });
    }
  });

  // Mount Vite middleware in development or serve built dist/ in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const baseDir = process.env.APP_ROOT || __dirname;
    const distDir = options.distDir ?? path.resolve(baseDir, 'dist');
    app.use(express.static(distDir));
    app.use((req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(405).json({ error: 'Method not allowed.' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml, (err) => {
          if (!err || res.headersSent) return;
          try {
            const html = fs.readFileSync(indexHtml, 'utf-8');
            res.type('html').send(html);
          } catch {
            res.status(500).send('Unable to load application.');
          }
        });
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const listener = app.listen(port, host, () => {
    const address = listener.address();
    console.log(`VeriStat Lab server running on http://${host}:${typeof address === 'object' && address ? address.port : port} (${IS_PROD ? 'production' : 'development'})`);
  });
  return listener;
}

function isMainEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const entryUrl = pathToFileURL(path.resolve(entry)).href;
  return process.platform === 'win32'
    ? entryUrl.toLowerCase() === import.meta.url.toLowerCase()
    : entryUrl === import.meta.url;
}

if (isMainEntrypoint()) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
