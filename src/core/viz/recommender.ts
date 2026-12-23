import type { DataTableAsset, PaperSectionName, RecommendedChartSpec, StudyProject } from '../types';
import { detectDatasetSignals } from '../stats/advanced';
import { aiRecommendationsToChartSpecs } from '../ai/analysisSchema';
import { getColumnDisplayLabel } from '../mapping/dataMappingEngine';

function inferPaperSection(spec: RecommendedChartSpec): PaperSectionName {
  if (spec.paperSection) return spec.paperSection;
  if (spec.renderer === 'diagram_workflow') return 'Materials and Methods';
  if (spec.renderer === 'diagram_exp_design') return 'Experimental Design';
  if (spec.renderer === 'adv_graphical_summary') return 'Conclusion';
  if (spec.isOriginalReproduction) return 'Results';
  if (spec.category === 'diagnostic' || spec.category === 'multivariable' || spec.category === 'survival_roc') {
    return 'Statistical Analysis';
  }
  if (spec.id.includes('fig4diff') || spec.id.includes('sens') || spec.id.includes('bullet') || spec.id.includes('rangedot')) {
    return 'Discussion';
  }
  return 'Results';
}

function buildConceptualSectionSpecs(study: StudyProject): RecommendedChartSpec[] {
  const hasAiWorkflow = (study.aiAnalysis?.experimentalMethodology.workflowSteps.length ?? 0) >= 2;
  const hasAiDesign = (study.aiAnalysis?.experimentalMethodology.experimentalDesignGroups.length ?? 0) >= 1;
  const hasAiSummary = (study.aiAnalysis?.executiveQuantitativeSummary.length ?? 0) >= 1;
  const disc = study.aiAnalysis?.detectedDiscipline || study.metadata.discipline;

  return [
    {
      id: `sec_wf_${study.id}`,
      renderer: 'diagram_workflow',
      category: 'methodology',
      paperSection: 'Materials and Methods',
      originSource: hasAiWorkflow ? 'ai_gemini' : 'heuristic',
      title: 'Experimental Workflow & Process Flowchart',
      graphTypeLabel: 'Structured Process Diagram (SVG)',
      variablesText: 'Design → Arms / Factors → Instrumentation → Dataset Audit → Statistical Analysis',
      calculationsText: hasAiWorkflow
        ? 'Extracted from paper Materials & Methods via Gemini structured analysis'
        : 'Synthesised from structured study metadata (run AI Analysis for deeper step extraction)',
      scientificPurpose: 'Visualises the end-to-end experimental protocol and measurement pipeline for the Materials and Methods section.',
      expectedInterpretation: 'Read left-to-right across protocol stages to trace how raw inputs feed verified quantitative endpoints.',
      availability: 'available',
      provenance: 'summary',
      isOriginalReproduction: false,
      originalRef: 'Methods Schematic',
      defaultStyle: {
        title: `Experimental Workflow — ${study.shortTitle}`,
        subtitle: `Category B: Additional conceptual schematic · Materials & Methods · ${disc}`,
        width: 960,
        height: 410,
      },
    },
    {
      id: `sec_design_${study.id}`,
      renderer: 'diagram_exp_design',
      category: 'methodology',
      paperSection: 'Experimental Design',
      originSource: hasAiDesign ? 'ai_gemini' : 'heuristic',
      title: 'Experimental Design & Variable Hierarchy Schematic',
      graphTypeLabel: 'Study Arms → Endpoints Diagram (SVG)',
      variablesText: 'Study design, factor levels / cohorts, measured outcomes, and statistical tests',
      calculationsText: hasAiDesign
        ? 'Extracted from paper Experimental Design & Statistical Analysis sections'
        : 'Derived from study groups and active dataset schema',
      scientificPurpose: 'Clarifies group allocation, sample sizes, measured endpoints, and independence assumptions at a glance.',
      expectedInterpretation: 'Links each experimental arm or condition directly to its outcomes and statistical inference strategy.',
      availability: 'available',
      provenance: 'summary',
      isOriginalReproduction: false,
      originalRef: 'Design Schematic',
      defaultStyle: {
        title: `Experimental Design Schematic — ${study.shortTitle}`,
        subtitle: `Category B: Additional conceptual schematic · Experimental Design · ${disc}`,
        width: 940,
        height: 430,
      },
    },
    {
      id: `sec_summary_${study.id}`,
      renderer: 'adv_graphical_summary',
      category: 'summary',
      paperSection: 'Conclusion',
      originSource: hasAiSummary ? 'ai_gemini' : 'heuristic',
      title: 'Graphical Summary of Key Quantitative Findings',
      graphTypeLabel: 'Executive Finding Cards & Literature Comparators',
      variablesText: hasAiSummary
        ? 'Key verified metrics & verbatim literature comparators from Discussion / Conclusion'
        : 'Study discipline, dataset coverage, audit discrepancy count & open missing slots',
      calculationsText: 'Grounded strictly in paper text and verified dataset summaries (no fabricated comparators)',
      scientificPurpose: 'Provides a publication-ready visual overview suitable for the Discussion or Conclusion section.',
      expectedInterpretation: 'Summarises primary effect directions and compares verbatim published benchmarks where reported.',
      availability: 'available',
      provenance: 'summary',
      isOriginalReproduction: false,
      originalRef: 'Conclusion Summary',
      defaultStyle: {
        title: `Graphical Summary — ${study.shortTitle}`,
        subtitle: `Category B: Additional visual synthesis · Conclusion & Discussion · ${disc}`,
        width: 920,
        height: 420,
      },
    },
  ];
}

/**
 * Automatic Scientific Graph Recommender.
 * Inspects dataset schema, provenance, sample size, group structure, discipline, and optional
 * Gemini AI section analysis to recommend ranked original reproductions (Category A) and
 * justified additional scientific visualisations across every paper section (Category B).
 */
/**
 * Determines whether a parsed worksheet/block contains real plottable experimental data
 * (excluding tiny metadata, equation-box, or reported-parameter key/value note blocks).
 */
export function isPlottableTable(table: DataTableAsset): boolean {
  if (!table || table.rows.length < 2 || table.columns.length < 2) return false;
  if (table.summarySpec) {
    const validSummaryRows = table.rows.filter((r) => {
      const m = r[table.summarySpec!.meanCol];
      return typeof m === 'number' && Number.isFinite(m);
    });
    return validSummaryRows.length >= 2;
  }

  const numericProfiles = table.profiles.filter(
    (p) =>
      (p.kind === 'continuous' || p.kind === 'ordinal' || p.kind === 'binary') &&
      typeof p.min === 'number' &&
      Number.isFinite(p.min) &&
      p.nonMissing >= 2
  );
  if (numericProfiles.length === 0) return false;

  // Skip tiny 2-row key/value note/equation/regression-parameter summary blocks
  const isMetadataTitle =
    /\b(equation\s*box|regression\s*parameters?\s*reported|check\s*:|recomputed\s*from|reported\s*in\s*the\s*paper|notes?|metadata|legend)\b/i.test(
      table.name
    );
  if (table.rows.length <= 2 && table.columns.length <= 2 && isMetadataTitle) {
    return false;
  }
  if (table.rows.length <= 2 && numericProfiles.length === 1) {
    const textCol = table.profiles.find((p) => p.kind === 'text' || p.kind === 'categorical' || p.kind === 'binary');
    if (textCol && isMetadataTitle) return false;
  }

  return true;
}

export function recommendChartsForStudy(study: StudyProject): RecommendedChartSpec[] {
  const specs: RecommendedChartSpec[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (list: RecommendedChartSpec[]) => {
    for (const s of list) {
      if (seenIds.has(s.id)) continue;
      seenIds.add(s.id);
      specs.push(s);
    }
  };

  // Always run the general-purpose engine on the active table first, then cover all other plottable worksheets
  const activeTable = study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0];
  if (activeTable && (!study.isBenchmark || activeTable.id.startsWith('user_'))) {
    pushUnique(buildGenericRecommendations(study, activeTable.id));
  }
  if (study.tables.length > 1) {
    for (const tbl of study.tables) {
      if (tbl.id === activeTable?.id) continue;
      if (study.isBenchmark && !tbl.id.startsWith('user_')) continue;
      if (!isPlottableTable(tbl)) continue;
      const tblRecs = buildGenericRecommendations(study, tbl.id);
      // Put each additional worksheet's primary figure(s) first (calibration/ANOVA/bar/scatter)
      const prioritized = tbl.summarySpec
        ? tblRecs
        : [
            ...tblRecs.filter(
              (r) =>
                r.renderer === 'generic_calibration' ||
                r.renderer === 'adv_spectrum' ||
                r.renderer === 'adv_kaplan_meier' ||
                r.renderer === 'adv_contour_rsm' ||
                r.renderer === 'adv_time_series'
            ),
            ...tblRecs.filter(
              (r) =>
                r.renderer === 'generic_bar_error' ||
                r.renderer === 'generic_scatter' ||
                r.renderer === 'generic_boxplot'
            ),
            ...tblRecs,
          ];
      // Add up to 2 primary charts per additional worksheet so the Studio stays organised & complete
      pushUnique(prioritized.slice(0, tbl.summarySpec ? 2 : 2));
    }
  }

  // Merge validated AI-powered recommendations when the user has run Gemini Paper Analysis
  if (study.aiAnalysis) {
    const aiSpecs = aiRecommendationsToChartSpecs(study.aiAnalysis, study.tables);
    const seenKeys = new Set(specs.map((s) => `${s.renderer}|${s.title.toLowerCase().slice(0, 36)}`));
    for (const aSpec of aiSpecs) {
      // Avoid duplicating the three conceptual schematics we already keep synced with AI output
      if (
        aSpec.renderer === 'diagram_workflow' ||
        aSpec.renderer === 'diagram_exp_design' ||
        aSpec.renderer === 'adv_graphical_summary'
      ) {
        continue;
      }
      const key = `${aSpec.renderer}|${aSpec.title.toLowerCase().slice(0, 36)}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        specs.push(aSpec);
      }
    }
  }

  // Always offer Materials & Methods / Experimental Design / Conclusion schematics (Category B)
  specs.push(...buildConceptualSectionSpecs(study));

  return specs;
}

/** Fully general-purpose automatic graph recommender for ANY uploaded CSV / Excel dataset */
export function buildGenericRecommendations(study: StudyProject, tableId: string): RecommendedChartSpec[] {
  const table = study.tables.find((t) => t.id === tableId);
  if (!table || table.rows.length === 0) return [];
  const specs: RecommendedChartSpec[] = [];

  // Summary mean±SD table (e.g. analytical chemistry / OFAT / dose-response)
  if (table.summarySpec) {
    const s = table.summarySpec;
    specs.push({
      id: `gen_sum_bar_${table.id}`,
      renderer: 'generic_anova_tukey',
      category: 'optimisation',
      title: `${table.name}: Mean ± Error Bar with Summary ANOVA & CLD`,
      graphTypeLabel: 'Summary Bar / Error Plot + Tukey HSD CLD',
      variablesText: `${s.xLabel} vs ${s.yLabel} ± SD (n = ${s.n})`,
      calculationsText: 'One-way ANOVA from summary statistics, η², Tukey–Kramer HSD',
      scientificPurpose: 'Test whether factor levels differ significantly and group homogeneous optima.',
      expectedInterpretation: 'Levels sharing a compact letter do not differ significantly at α = 0.05.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultStyle: {
        title: `${table.name} — ANOVA & Tukey HSD`,
        xLabel: s.xLabel,
        yLabel: s.yLabel,
        width: 820,
        height: 420,
      },
    });
    if (s.isTimeSeries) {
      specs.push({
        id: `gen_sum_kin_${table.id}`,
        renderer: 'generic_line_kinetic',
        category: 'optimisation',
        title: `${table.name}: Exponential Saturation Kinetic Fit`,
        graphTypeLabel: 'Time-Course Curve + Nonlinear Fit + Residuals',
        variablesText: `${s.xLabel} vs ${s.yLabel}`,
        calculationsText: 'Pseudo-first-order y(t) = y_max(1 − e^(−kt)), t₁/₂, t₉₅, R², RMSE',
        scientificPurpose: 'Characterise rate constant and equilibrium time from time-dependent measurements.',
        expectedInterpretation: 'Residuals verify whether single-exponential kinetics fit without systematic bias.',
        availability: 'available',
        provenance: 'calculated',
        isOriginalReproduction: false,
        tableId: table.id,
        defaultStyle: {
          title: `${table.name} — Pseudo-First-Order Kinetics`,
          xLabel: s.xLabel,
          yLabel: s.yLabel,
          width: 860,
          height: 460,
        },
      });
    }
    return specs;
  }

  const signals = detectDatasetSignals(table);
  const isExcluded = (col: string) => table.mapping?.columns?.[col]?.role === 'excluded';
  const lbl = (col: string) => getColumnDisplayLabel(table, col);
  const rawContCols = table.profiles
    .filter((p) => p.kind === 'continuous' && !isExcluded(p.name))
    .map((p) => p.name);
  const depPriority = rawContCols.filter((c) => table.mapping?.columns?.[c]?.role === 'dependent');
  const contCols = [...depPriority, ...rawContCols.filter((c) => !depPriority.includes(c))];
  const binCols = table.profiles
    .filter((p) => p.kind === 'binary' && !isExcluded(p.name))
    .map((p) => p.name);
  const maxCatUnique = table.rows.length <= 30 ? 20 : 8;
  const catCols = table.profiles
    .filter(
      (p) =>
        !isExcluded(p.name) &&
        (p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal') &&
        p.uniqueCount >= 2 &&
        p.uniqueCount <= maxCatUnique
    )
    .map((p) => p.name);
  const mappedCols = table.mapping
    ? Object.values(table.mapping.columns).filter((c) => c.role !== 'excluded')
    : [];
  const mappedGroupRaw =
    mappedCols.find((c) => c.role === 'grouping' && c.roleSource === 'user_confirmed')?.columnKey ??
    mappedCols.find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey;
  const mappedGroup =
    mappedGroupRaw && table.columns.includes(mappedGroupRaw) ? mappedGroupRaw : undefined;
  const groupCol =
    mappedGroup ??
    (study.roleConfig.groupCol &&
    table.columns.includes(study.roleConfig.groupCol) &&
    !isExcluded(study.roleConfig.groupCol)
      ? study.roleConfig.groupCol
      : catCols[0]);

  // A. Survival / Time-to-Event (Kaplan–Meier + Log-Rank)
  if (signals.survivalCols) {
    const { timeCol, eventCol, groupCol: sGrp } = signals.survivalCols;
    specs.push({
      id: `gen_km_${table.id}`,
      renderer: 'adv_kaplan_meier',
      category: 'survival_roc',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: `Kaplan–Meier Survival Curve (${timeCol} by ${sGrp || 'Cohort'})`,
      graphTypeLabel: 'Kaplan–Meier Step Curve + Greenwood 95% CI + At-Risk Table',
      variablesText: `Time: ${timeCol} · Event: ${eventCol}${sGrp ? ` · Group: ${sGrp}` : ''}`,
      calculationsText: 'Product-limit estimator S(t), Greenwood 95% CI, median survival, Mantel–Cox log-rank test',
      scientificPurpose: 'Properly accounts for right-censored observations in clinical survival or engineering reliability studies.',
      expectedInterpretation: 'Non-overlapping curves with significant log-rank p indicate differing event-free survival across arms.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { timeCol, eventCol, groupCol: sGrp ?? '' },
      defaultStyle: {
        title: `Kaplan–Meier Survival Analysis: ${timeCol}`,
        subtitle: `Event indicator: ${eventCol}${sGrp ? ` · Stratified by ${sGrp}` : ''} · Shaded Greenwood 95% CI`,
        xLabel: timeCol,
        yLabel: 'Survival probability (%)',
        width: 900,
        height: 500,
      },
    });
  }

  // B. Spectral / Chromatographic Profile with Automatic Peak Detection
  if (signals.spectralCols) {
    const { xCol, yCol, reversedX } = signals.spectralCols;
    specs.push({
      id: `gen_spec_${table.id}`,
      renderer: 'adv_spectrum',
      category: 'spectral_time',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: `Spectral / Chromatographic Profile (${yCol} vs ${xCol})`,
      graphTypeLabel: 'Continuous Spectrum + Auto Peak Markers',
      variablesText: `${xCol} vs ${yCol}${reversedX ? ' (reversed axis)' : ''}`,
      calculationsText: 'Prominence-gated local maxima peak finder (≥ 9% vertical span)',
      scientificPurpose: 'Displays continuous instrumental traces (FTIR, Raman, XRD, UV-Vis, HPLC/GC) with reproducible peak annotations.',
      expectedInterpretation: 'Annotated x-positions mark characteristic absorption bands, diffraction angles, or retention times.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol, yCol, reversedX },
      defaultStyle: {
        title: `Spectral Profile: ${yCol} vs ${xCol}`,
        subtitle: `Automatic prominence-based peak detection · n = ${table.rows.length} points`,
        xLabel: xCol,
        yLabel: yCol,
        width: 920,
        height: 440,
      },
    });
  }

  // C. 2D Quadratic Response Surface / Contour Plot (Engineering, Chemistry, Process Optimisation)
  if (signals.rsmCols && !signals.spectralCols) {
    const { xCol, yCol, zCol } = signals.rsmCols;
    specs.push({
      id: `gen_rsm_${table.id}`,
      renderer: 'adv_contour_rsm',
      category: 'optimisation',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: `2D Response Surface Contour Plot (${zCol} vs ${xCol} × ${yCol})`,
      graphTypeLabel: 'Quadratic RSM Contour Surface + Optimum Marker',
      variablesText: `Factors: ${xCol}, ${yCol} → Response: ${zCol}`,
      calculationsText: 'Centred/scaled 2D quadratic OLS z = b₀ + b₁u + b₂v + b₃u² + b₄v² + b₅uv, R², adj R², RMSE',
      scientificPurpose: 'Captures nonlinear curvature and two-factor interactions missed by one-factor-at-a-time (OFAT) line plots.',
      expectedInterpretation: 'Closed concentric colour bands pinpoint a local optimum; tilted ellipses indicate X×Y interaction.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol, yCol, zCol },
      defaultStyle: {
        title: `2D RSM Contour: ${zCol} = f(${xCol}, ${yCol})`,
        subtitle: 'Fitted quadratic response surface with experimental points & predicted optimum',
        xLabel: xCol,
        yLabel: yCol,
        width: 880,
        height: 470,
      },
    });
  }

  // D. Time-Series / Longitudinal Trajectory
  if (signals.timeSeriesCols) {
    const { timeCol, yCol, groupCol: tsGrp } = signals.timeSeriesCols;
    specs.push({
      id: `gen_ts_${table.id}`,
      renderer: 'adv_time_series',
      category: 'spectral_time',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: `Time-Series Trajectory (${yCol} over ${timeCol})`,
      graphTypeLabel: 'Mean ± Error Ribbon Longitudinal Line Plot',
      variablesText: `${timeCol} vs ${yCol}${tsGrp ? ` · grouped by ${tsGrp}` : ''}`,
      calculationsText: 'Per-timepoint mean with switchable SD / SEM / 95% CI ribbon',
      scientificPurpose: 'Tracks temporal progression, drift, degradation, or repeated-measures response across time points.',
      expectedInterpretation: 'Separating ribbons indicate diverging temporal trajectories between experimental conditions.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol: timeCol, yCol, groupCol: tsGrp ?? '' },
      defaultStyle: {
        title: `Longitudinal Profile: ${yCol} vs ${timeCol}`,
        xLabel: timeCol,
        yLabel: yCol,
        width: 880,
        height: 440,
      },
    });
  }

  // E. Pre-aggregated Meta-Analysis OR Multivariable Regression Forest Plot
  if (signals.forestSummaryCols || (contCols.length >= 3 && table.rows.length >= 12 && !signals.spectralCols)) {
    const isSummaryForest = Boolean(signals.forestSummaryCols);
    specs.push({
      id: `gen_forest_${table.id}`,
      renderer: 'adv_forest_generic',
      category: 'multivariable',
      paperSection: 'Statistical Analysis',
      originSource: 'heuristic',
      title: isSummaryForest
        ? `Effect-Size Forest Plot (${signals.forestSummaryCols!.estCol}, 95% CI)`
        : `Multivariable Effect-Size Forest Plot (${table.name})`,
      graphTypeLabel: 'Forest Plot with 95% Confidence Intervals',
      variablesText: isSummaryForest
        ? `${signals.forestSummaryCols!.labelCol}: ${signals.forestSummaryCols!.estCol} [${signals.forestSummaryCols!.lowCol}, ${signals.forestSummaryCols!.highCol}]`
        : `Standardised predictors (1-SD) → ${binCols[0] || contCols[0]}`,
      calculationsText: isSummaryForest
        ? 'Direct plotting of reported estimates & 95% CIs against null reference'
        : 'Standardised multivariable logistic OR or OLS-HC3 β with 95% CIs',
      scientificPurpose: 'Compares magnitude, precision, and statistical significance of multiple predictors or studies side by side.',
      expectedInterpretation: 'Confidence intervals excluding the dashed null line (1 for OR/HR, 0 for β) are statistically significant.',
      availability: 'available',
      provenance: isSummaryForest ? table.provenance : 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { groupCol: binCols[0] ?? '', yCol: contCols[contCols.length - 1] ?? contCols[0] },
      defaultStyle: {
        title: isSummaryForest ? `Forest Plot — ${table.name}` : `Multivariable Effect Sizes — ${table.name}`,
        width: 900,
        height: 430,
      },
    });
  }

  // F. ROC + Precision–Recall Dual Curve (when binary outcome + continuous predictor exist)
  if (binCols.length >= 1 && contCols.length >= 1 && table.rows.length >= 12) {
    const scoreCol = contCols.find((c) => c !== signals.survivalCols?.timeCol) ?? contCols[0];
    specs.push({
      id: `gen_rocpr_${table.id}`,
      renderer: 'adv_roc_pr',
      category: 'survival_roc',
      paperSection: 'Statistical Analysis',
      originSource: 'heuristic',
      title: `ROC & Precision–Recall Curves (${scoreCol} → ${binCols[0]})`,
      graphTypeLabel: 'Dual ROC (AUC) + Precision–Recall (AP / F1)',
      variablesText: `Score: ${scoreCol} · Binary label: ${binCols[0]}`,
      calculationsText: 'Trapezoidal ROC AUC, Average Precision (AP), prevalence baseline, maximum F1',
      scientificPurpose: 'Evaluates diagnostic or classification performance under both balanced (ROC) and imbalanced (PR) class ratios.',
      expectedInterpretation: 'Curves further above the dashed chance line indicate stronger discriminative ability.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { yCol: scoreCol, groupCol: binCols[0] },
      defaultStyle: {
        title: `Classification Discrimination: ${scoreCol} → ${binCols[0]}`,
        subtitle: 'Dual ROC & Precision–Recall evaluation · automatically flips inverse biomarkers',
        width: 940,
        height: 430,
      },
    });
  }

  // G. Two-Factor Grouped Bar Chart (when ≥ 2 categorical factors + continuous outcome exist)
  if (catCols.length >= 2 && contCols.length >= 1 && !signals.spectralCols) {
    const f1 = catCols[0];
    const f2 = catCols[1];
    const yC = contCols[0];
    specs.push({
      id: `gen_gbar_${table.id}`,
      renderer: 'adv_grouped_bar',
      category: 'distribution',
      paperSection: 'Results',
      originSource: 'heuristic',
      title: `Two-Factor Grouped Bar Chart (${yC} by ${f1} × ${f2})`,
      graphTypeLabel: 'Grouped Mean ± Error Bar Chart',
      variablesText: `${yC} across ${f1} (x-axis) × ${f2} (series)`,
      calculationsText: 'Cell means with switchable SD / SEM / 95% CI error bars',
      scientificPurpose: 'Reveals subgroup contrasts and factorial interactions across two categorical experimental conditions.',
      expectedInterpretation: 'Non-parallel bar height patterns across x-categories suggest an interaction between the two factors.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { yCol: yC, groupCol: f1, fillCol: f2 },
      defaultStyle: {
        title: `${yC} by ${f1} and ${f2}`,
        xLabel: f1,
        yLabel: yC,
        width: 880,
        height: 440,
      },
    });
  }

  // Calibration curve auto-detection (2 continuous cols, <= 40 rows, conc/signal naming)
  if (contCols.length >= 2 && table.rows.length <= 40 && !signals.survivalCols && !signals.rsmCols) {
    const xCol = contCols.find((c) => /conc|dose|std|level|mg|ug|mol|x/i.test(c)) ?? contCols[0];
    const yCol = contCols.find((c) => c !== xCol && /abs|fluor|area|signal|intens|resp|peak|y/i.test(c)) ?? contCols[1];
    if (xCol && yCol) {
      specs.push({
        id: `gen_cal_${table.id}`,
        renderer: 'generic_calibration',
        category: 'optimisation',
        paperSection: 'Results',
        originSource: 'heuristic',
        title: `Calibration Curve & Residual Diagnostics (${yCol} vs ${xCol})`,
        graphTypeLabel: 'OLS/WLS Linear Calibration + Residual & % Error Subplots',
        variablesText: `${xCol} (independent) vs ${yCol} (response)`,
        calculationsText: 'Linear OLS/WLS, R², residual σ, ICH LOD (3.3σ/m) & LOQ (10σ/m)',
        scientificPurpose: 'Verify linearity, slope precision, low-end accuracy, and homoscedasticity.',
        expectedInterpretation: 'Random residuals around 0 validate OLS; fanning residuals indicate weighting is needed.',
        availability: 'available',
        provenance: table.provenance,
        isOriginalReproduction: false,
        tableId: table.id,
        defaultParams: { xCol, yCol },
        defaultStyle: {
          title: `Calibration Curve: ${yCol} vs ${xCol}`,
          xLabel: xCol,
          yLabel: yCol,
          width: 880,
          height: 470,
        },
      });
    }
  }

  // Group comparison boxplot + violin
  if (groupCol && contCols.length >= 1) {
    specs.push({
      id: `gen_box_${table.id}`,
      renderer: 'generic_boxplot',
      category: 'distribution',
      title: `Grouped Boxplot + Jitter (${contCols[0]} by ${groupCol})`,
      graphTypeLabel: 'Boxplot + Individual Points + Hypothesis Test',
      variablesText: `${contCols[0]} grouped by ${groupCol}`,
      calculationsText: 'Median, IQR, Welch t / Mann–Whitney U (2 groups) or ANOVA / Kruskal–Wallis (3+ groups)',
      scientificPurpose: 'Compare location, spread, overlap, and outliers transparently across experimental groups.',
      expectedInterpretation: 'Shows both summary quartiles and every individual observation without hiding sample size.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { yCol: contCols[0], groupCol },
      defaultStyle: { title: `${contCols[0]} by ${groupCol}`, xLabel: groupCol, yLabel: contCols[0] },
    });

    specs.push({
      id: `gen_violin_${table.id}`,
      renderer: 'generic_violin',
      category: 'distribution',
      title: `Violin / KDE Density Distribution (${contCols[0]} by ${groupCol})`,
      graphTypeLabel: 'Violin + IQR Box + Jitter Plot',
      variablesText: `${contCols[0]} grouped by ${groupCol}`,
      calculationsText: 'Gaussian KDE (Silverman bandwidth), quartiles, median',
      scientificPurpose: 'Expose skewness, multimodality, and tail weight hidden by simple bar charts.',
      expectedInterpretation: 'Asymmetric violins motivate non-parametric tests or log transformation.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { yCol: contCols[0], groupCol },
      defaultStyle: { title: `Density Distribution: ${contCols[0]} by ${groupCol}`, xLabel: groupCol, yLabel: contCols[0] },
    });

    specs.push({
      id: `gen_barerr_${table.id}`,
      renderer: 'generic_bar_error',
      category: 'distribution',
      title: `Mean ± Error Bar Plot (${contCols[0]} by ${groupCol})`,
      graphTypeLabel: 'Bar Chart with Switchable SD / SEM / 95% CI + Points',
      variablesText: `${contCols[0]} grouped by ${groupCol}`,
      calculationsText: 'Group mean, SD, SEM, 95% CI, ANOVA/t-test annotation',
      scientificPurpose: 'Conventional comparative summary upgraded with overlaid raw observations and toggleable error bars.',
      expectedInterpretation: 'Inspect SD (dispersion) vs 95% CI (mean precision) before claiming separation.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { yCol: contCols[0], groupCol },
      defaultStyle: { title: `Mean ${contCols[0]} by ${groupCol}`, xLabel: groupCol, yLabel: contCols[0] },
    });
  }

  // Distribution histogram & Q-Q
  if (contCols.length >= 1 && table.rows.length >= 8) {
    specs.push({
      id: `gen_hist_${table.id}`,
      renderer: 'generic_histogram',
      category: 'distribution',
      title: `Histogram + KDE Overlay (${contCols[0]})`,
      graphTypeLabel: 'Histogram with Kernel Density & Mean/Median Lines',
      variablesText: contCols[0],
      calculationsText: 'Sturges/Freedman–Diaconis bins, Gaussian KDE, skewness, Shapiro–Wilk',
      scientificPurpose: 'Inspect distributional shape, spread, and divergence between mean and median.',
      expectedInterpretation: 'Mean > median with positive skew indicates right-tailed distribution.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol: contCols[0] },
      defaultStyle: { title: `Distribution of ${contCols[0]}`, xLabel: contCols[0], yLabel: 'Count' },
    });

    specs.push({
      id: `gen_qq_${table.id}`,
      renderer: 'generic_qq',
      category: 'diagnostic',
      title: `Normal Q–Q Plot (${contCols[0]})`,
      graphTypeLabel: 'Quantile–Quantile Normality Check',
      variablesText: `${contCols[0]} vs theoretical N(0, 1) quantiles`,
      calculationsText: 'Order statistics, inverse normal quantiles, Shapiro–Wilk W & p',
      scientificPurpose: 'Verify normality assumption prior to parametric testing or linear regression.',
      expectedInterpretation: 'Systematic curvature from the 45° reference line indicates non-normality.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol: contCols[0] },
      defaultStyle: { title: `Normal Q–Q Plot: ${contCols[0]}`, xLabel: 'Theoretical quantiles (Z)', yLabel: `Observed ${contCols[0]}` },
    });
  }

  // Scatter + OLS/LOESS
  if (contCols.length >= 2) {
    specs.push({
      id: `gen_scat_${table.id}`,
      renderer: 'generic_scatter',
      category: 'correlation',
      title: `Scatter + Regression & LOESS (${contCols[1]} vs ${contCols[0]})`,
      graphTypeLabel: 'Scatter Plot with OLS Fit & Spearman ρ',
      variablesText: `${contCols[0]} vs ${contCols[1]}${groupCol ? ` coloured by ${groupCol}` : ''}`,
      calculationsText: 'OLS line, Pearson r, Spearman ρ (Bonett–Wright CI), R², LOESS curve',
      scientificPurpose: 'Assess bivariate linearity, monotonicity, subgroups, and leverage points.',
      expectedInterpretation: 'Compare OLS and LOESS to spot nonlinear trends or subgroup shifts.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol: contCols[0], yCol: contCols[1], groupCol: groupCol ?? '' },
      defaultStyle: { title: `${contCols[1]} vs ${contCols[0]}`, xLabel: contCols[0], yLabel: contCols[1] },
    });
  }

  // Correlation matrix
  if (contCols.length >= 3 && table.rows.length >= 6) {
    specs.push({
      id: `gen_corr_${table.id}`,
      renderer: 'generic_corr_heatmap',
      category: 'correlation',
      title: `Spearman Correlation Heatmap (${Math.min(10, contCols.length)} Variables)`,
      graphTypeLabel: 'Annotated Correlation Matrix',
      variablesText: contCols.slice(0, 10).join(', '),
      calculationsText: 'Pairwise Spearman ρ & two-sided p-value significance stars',
      scientificPurpose: 'Survey global covariance structure and identify collinear predictors.',
      expectedInterpretation: 'Strong off-diagonal cells (|ρ| > 0.7) flag potential regression collinearity.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { cols: contCols.slice(0, 10) },
      defaultStyle: { title: `Correlation Matrix — ${table.name}`, width: 820, height: 520 },
    });
  }

  // PCA biplot + K-means++ clustering
  if (contCols.length >= 3 && table.rows.length >= 10 && !signals.spectralCols) {
    specs.push({
      id: `gen_pca_${table.id}`,
      renderer: 'generic_pca',
      category: 'multivariable',
      paperSection: 'Statistical Analysis',
      originSource: 'heuristic',
      title: `PCA Biplot (${Math.min(8, contCols.length)} Standardised Variables)`,
      graphTypeLabel: 'Principal Component Score & Loading Biplot',
      variablesText: contCols.slice(0, 8).join(', '),
      calculationsText: 'Z-score correlation matrix eigendecomposition, PC1/PC2 variance %',
      scientificPurpose: 'Reduce dimensionality and visualise multivariate group separation and outliers.',
      expectedInterpretation: 'Closely aligned arrows indicate positively correlated variables driving separation.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { cols: contCols.slice(0, 8), groupCol: groupCol ?? '' },
      defaultStyle: { title: `PCA Biplot — ${table.name}`, width: 840, height: 480 },
    });

    specs.push({
      id: `gen_kmeans_${table.id}`,
      renderer: 'adv_kmeans_cluster',
      category: 'multivariable',
      paperSection: 'Statistical Analysis',
      originSource: 'heuristic',
      title: `K-Means++ Multivariate Clustering (${Math.min(8, contCols.length)} Variables)`,
      graphTypeLabel: 'Cluster Scatter + Convex Hulls + Silhouette Score',
      variablesText: contCols.slice(0, 8).join(', '),
      calculationsText: 'Deterministic farthest-point k-means++ on Z-scores, 2D PCA projection, mean silhouette width',
      scientificPurpose: 'Discover latent experimental regimes, patient phenotypes, or material subgroups without supervised labels.',
      expectedInterpretation: 'Higher silhouette scores (> 0.5) indicate well-separated, cohesive clusters.',
      availability: 'available',
      provenance: 'calculated',
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { cols: contCols.slice(0, 8), k: table.rows.length >= 20 ? 3 : 2 },
      defaultStyle: {
        title: `Unsupervised K-Means++ Clustering — ${table.name}`,
        subtitle: 'Standardised features projected onto PC1/PC2 with convex hulls & centroids',
        width: 860,
        height: 470,
      },
    });
  }

  // Stacked categorical bar
  if (catCols.length >= 2) {
    specs.push({
      id: `gen_stack_${table.id}`,
      renderer: 'generic_stacked_bar',
      category: 'distribution',
      title: `Cross-Tabulation Stacked Bars (${catCols[1]} by ${catCols[0]})`,
      graphTypeLabel: '100% Stacked Proportion Bar Chart',
      variablesText: `${catCols[1]} across ${catCols[0]}`,
      calculationsText: 'Column proportions (%), Pearson χ² / Fisher exact test',
      scientificPurpose: 'Compare categorical outcome distributions across experimental groups.',
      expectedInterpretation: 'Differences in segment heights reflect group association tested by χ².',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultParams: { xCol: catCols[0], fillCol: catCols[1] },
      defaultStyle: { title: `${catCols[1]} Distribution by ${catCols[0]}`, xLabel: catCols[0], yLabel: 'Share (%)' },
    });
  }

  // Missingness heatmap (if any missing values exist)
  const hasMissing = table.profiles.some((p) => p.missing > 0);
  if (hasMissing) {
    specs.push({
      id: `gen_miss_${table.id}`,
      renderer: 'generic_missingness',
      category: 'diagnostic',
      title: `Missingness Matrix (${table.name})`,
      graphTypeLabel: 'Binary Missingness Raster Heatmap',
      variablesText: `${table.rows.length} rows × variables with missing observations`,
      calculationsText: 'Missing counts and % per variable',
      scientificPurpose: 'Detect structured or block missingness before statistical modeling.',
      expectedInterpretation: 'Clustered blanks indicate non-random missingness requiring explicit reporting.',
      availability: 'available',
      provenance: table.provenance,
      isOriginalReproduction: false,
      tableId: table.id,
      defaultStyle: { title: `Missingness Map — ${table.name}`, width: 880, height: 400 },
    });
  }

  return specs.map((s) => {
    const ds = s.defaultStyle ? { ...s.defaultStyle } : undefined;
    if (ds && table.mapping) {
      if (typeof ds.xLabel === 'string' && table.columns.includes(ds.xLabel)) {
        ds.xLabel = lbl(ds.xLabel);
      }
      if (typeof ds.yLabel === 'string' && table.columns.includes(ds.yLabel)) {
        ds.yLabel = lbl(ds.yLabel);
      }
    }
    return {
      ...s,
      defaultStyle: ds ?? s.defaultStyle,
      paperSection: inferPaperSection(s),
      originSource: s.originSource ?? 'heuristic',
    };
  });
}
