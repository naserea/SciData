/**
 * Automatic Sequential Figure Generator ("Generate All Relevant Figures Automatically").
 * Inspects the active study's actual datasets (DOE/RSM design, EME multi-analyte,
 * analytical calibration, spectral, survival, or general comparative data) and
 * constructs a logically ordered, sequentially numbered list of scientifically justified figures.
 * Never fabricates data or adds charts unsupported by the real columns.
 */

import type {
  DataTableAsset,
  RecommendedChartSpec,
  SequentialFigureItem,
  StudyProject,
} from '../types';
import { classifyEmeColumns } from '../chem/analyticalChem';
import { compareDoeModels, fitDoeModel } from '../doe/doeEngine';
import { buildGenericRecommendations, isPlottableTable, recommendChartsForStudy } from './recommender';

/** Identify numeric factor candidates and response candidates strictly from real column profiles */
export function autoDetectFactorsAndResponses(table: DataTableAsset): {
  factorCols: string[];
  responseCols: string[];
  catCols: string[];
  runOrderCol?: string;
} {
  const classified = classifyEmeColumns(table.columns);
  const runOrderCol = table.columns.find((c) => /^run([_ ]?order)?$/i.test(c.trim()));

  const numericProfs = table.profiles.filter(
    (p) =>
      (p.kind === 'continuous' || p.kind === 'ordinal' || p.kind === 'binary') &&
      p.min !== undefined &&
      p.max !== undefined &&
      p.nonMissing >= 4 &&
      p.uniqueCount >= 2
  );
  const metaSet = new Set(classified.filter((c) => c.role === 'meta').map((c) => c.column));
  const usableNum = numericProfs.filter((p) => !metaSet.has(p.name));

  let responseCols = usableNum
    .filter((p) => classified.find((c) => c.column === p.name)?.role === 'response')
    .map((p) => p.name);

  let factorCols = usableNum
    .filter((p) => classified.find((c) => c.column === p.name)?.role === 'factor')
    .filter((p) => !responseCols.includes(p.name))
    .map((p) => p.name);

  // If no explicit EME naming matched, separate lower-cardinality input columns from higher-cardinality response columns
  if (factorCols.length === 0 && usableNum.length >= 3) {
    const sorted = [...usableNum].sort((a, b) => a.uniqueCount - b.uniqueCount);
    const maxFactorUniq = Math.max(5, Math.floor(table.rows.length * 0.6));
    const lowCard = sorted.filter((p) => p.uniqueCount <= maxFactorUniq && !responseCols.includes(p.name));
    factorCols = lowCard.slice(0, Math.min(4, lowCard.length)).map((p) => p.name);
  }
  if (responseCols.length === 0) {
    const remaining = usableNum
      .filter((p) => !factorCols.includes(p.name) && p.uniqueCount >= 3)
      .sort((a, b) => b.uniqueCount - a.uniqueCount);
    responseCols = remaining.slice(0, 3).map((p) => p.name);
  }

  const catCols = table.profiles
    .filter(
      (p) =>
        (p.kind === 'categorical' || p.kind === 'binary') &&
        !metaSet.has(p.name) &&
        !usableNum.some((u) => u.name === p.name && u.kind !== 'binary') &&
        p.uniqueCount >= 2 &&
        p.uniqueCount <= 10 &&
        typeof table.rows.find((r) => r[p.name] !== null)?.[p.name] === 'string'
    )
    .map((p) => p.name);

  return { factorCols, responseCols, catCols, runOrderCol };
}

/** Generate a complete, logically ordered sequence of figures justified by the active study */
export function generateAllRelevantFiguresAutomatically(
  study: StudyProject
): SequentialFigureItem[] {
  const items: SequentialFigureItem[] = [];
  const activeTable =
    study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0];

  const pushItem = (
    spec: RecommendedChartSpec,
    sectionGroup: string,
    caption: string,
    interpretation: string,
    sourceLabel: string,
    analysisLabel: string
  ) => {
    items.push({
      id: `seq_${items.length + 1}_${spec.id}`,
      figureNumber: items.length + 1,
      title: spec.title,
      caption,
      interpretation,
      sectionGroup,
      sourceLabel,
      analysisLabel,
      spec,
    });
  };

  if (activeTable && activeTable.rows.length >= 6) {
    const { factorCols, responseCols, catCols, runOrderCol } = autoDetectFactorsAndResponses(activeTable);
    const primaryResp = responseCols[0];

    // Check if dataset supports a real DOE / RSM model (≥ 2 numeric factors + ≥ 1 numeric response)
    if (factorCols.length >= 2 && primaryResp) {
      const comp = compareDoeModels(activeTable.rows, factorCols, primaryResp, 0.05, runOrderCol);
      const fit = fitDoeModel(
        activeTable.rows,
        factorCols,
        primaryResp,
        comp.suggestedOrder,
        0.05,
        runOrderCol
      );

      if (fit) {
        const fA = factorCols[0];
        const fB = factorCols[1];
        const fC = factorCols[2];
        const src = `${activeTable.name} (n = ${fit.n})`;
        const modelTag = `${fit.order.toUpperCase()} OLS (R² = ${fit.r2.toFixed(3)}, Adj R² = ${fit.adjR2.toFixed(3)})`;
        const baseParams: Record<string, string | string[] | number | boolean> = {
          factorCols,
          responseCol: primaryResp,
          order: fit.order,
          xFactor: fA,
          yFactor: fB,
          zFactor: fC ?? '',
          coded: false,
          runOrderCol: runOrderCol ?? '',
        };

        // 1. Experimental design & factor distribution
        pushItem(
          {
            id: `auto_doe_design_${activeTable.id}`,
            renderer: 'doe_design_space',
            category: 'methodology',
            paperSection: 'Experimental Design',
            originSource: 'heuristic',
            title: `Experimental Design Space (${fA} × ${fB})`,
            graphTypeLabel: 'DOE Design-Space & Point-Type Map',
            variablesText: `Factors: ${factorCols.join(', ')}`,
            calculationsText: 'Classified factorial corners, axial stars, centre points & replicate counts',
            scientificPurpose: 'Verify experimental coverage, orthogonality, and replication before interpreting fitted models.',
            expectedInterpretation: 'Balanced coverage across corners, axial points, and replicated centre points enables unbiased estimation of pure error and lack-of-fit.',
            availability: 'available',
            provenance: activeTable.provenance,
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Experimental Design Space: ${fA} vs ${fB}`, xLabel: fA, yLabel: fB, width: 880, height: 450 },
          },
          'Experimental Design',
          `Distribution of the n = ${fit.n} experimental runs projected onto ${fA} and ${fB}, distinguishing factorial, axial, and centre-point replicates.`,
          `Confirms ${fit.dfPureError > 0 ? `${fit.dfPureError} pure-error df available for lack-of-fit testing` : 'no exact replicate points (pure error unseparated)'}.`,
          src,
          'Design-space geometry audit'
        );

        // 2. Main effects plot
        pushItem(
          {
            id: `auto_doe_main_${activeTable.id}`,
            renderer: 'doe_main_effects',
            category: 'optimisation',
            paperSection: 'Results',
            originSource: 'heuristic',
            title: `Main Effects Plot for ${primaryResp}`,
            graphTypeLabel: 'Multi-Factor Main Effects Profile',
            variablesText: `${primaryResp} vs ${factorCols.join(', ')}`,
            calculationsText: 'Factor-level observed means ± SD relative to grand mean',
            scientificPurpose: 'Compare direction and magnitude of each individual factor across tested levels.',
            expectedInterpretation: 'Steeper slopes indicate larger marginal factor shifts; interpret alongside interaction plots and ANOVA p-values.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Main Effects Plot — ${primaryResp}`, yLabel: primaryResp, width: 920, height: 420 },
          },
          'Factor Effects & Screening',
          `Mean ${primaryResp} (± SD) at each tested level of ${factorCols.join(', ')} compared to the grand mean (${fit.grandMean.toFixed(2)}).`,
          'Highlights primary factor trends and potential curvature across discrete experimental levels.',
          src,
          'Marginal level means ± SD'
        );

        // 3. Interaction plot
        pushItem(
          {
            id: `auto_doe_inter_${activeTable.id}`,
            renderer: 'doe_interaction',
            category: 'optimisation',
            paperSection: 'Results',
            originSource: 'heuristic',
            title: `Two-Factor Interaction Plot (${fA} × ${fB} → ${primaryResp})`,
            graphTypeLabel: 'Two-Factor Interaction Profile',
            variablesText: `${fA} × ${fB} → ${primaryResp}`,
            calculationsText: 'Stratified fitted & observed interaction profiles across factor levels',
            scientificPurpose: 'Assess whether the effect of one factor depends on the level of a second factor.',
            expectedInterpretation: 'Parallel lines indicate additivity; converging or crossing lines denote two-factor interaction.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Interaction Plot: ${fA} × ${fB} → ${primaryResp}`, xLabel: fA, yLabel: primaryResp, width: 880, height: 430 },
          },
          'Factor Effects & Screening',
          `Interaction between ${fA} and ${fB} on ${primaryResp} with remaining factors held at centre values.`,
          'Non-parallel response profiles reveal synergistic or antagonistic coupling between factors.',
          src,
          modelTag
        );

        // 4. Pareto chart of standardised effects
        pushItem(
          {
            id: `auto_doe_pareto_${activeTable.id}`,
            renderer: 'doe_pareto',
            category: 'optimisation',
            paperSection: 'Statistical Analysis',
            originSource: 'heuristic',
            title: `Pareto Chart of Standardised Effects (${primaryResp})`,
            graphTypeLabel: 'Standardised |t| Pareto Chart',
            variablesText: `Model terms (${fit.terms.length - 1}) → ${primaryResp}`,
            calculationsText: `|t| vs α = 0.05 critical limit (t = ${fit.tCrit.toFixed(2)}) & Bonferroni limit (${fit.bonferroniT.toFixed(2)})`,
            scientificPurpose: 'Separate statistically significant effects from effects that are merely numerically large.',
            expectedInterpretation: 'Bars crossing the critical t-threshold are statistically significant at α = 0.05; colour indicates positive vs negative direction.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Pareto Chart of Standardised Effects — ${primaryResp}`, width: 900, height: 440 },
          },
          'Factor Effects & Screening',
          `Ranked absolute standardised t-statistics for all ${fit.terms.length - 1} terms in the ${fit.order} model for ${primaryResp}.`,
          `${fit.coefficients.slice(1).filter((c) => c.significant).length} of ${fit.terms.length - 1} model terms reach statistical significance (p < ${fit.alpha}).`,
          src,
          `Type-III ANOVA t-test (df = ${fit.dfResidual})`
        );

        // 5. Normal probability plot of residuals
        pushItem(
          {
            id: `auto_doe_normres_${activeTable.id}`,
            renderer: 'doe_diag_normal_res',
            category: 'diagnostic',
            paperSection: 'Statistical Analysis',
            originSource: 'heuristic',
            title: `Normal Probability Plot of Residuals (${primaryResp})`,
            graphTypeLabel: 'Residual Normality Q–Q Plot',
            variablesText: `Externally studentised / raw residuals (n = ${fit.n})`,
            calculationsText: `Blom normal quantiles${fit.residualShapiroP !== null ? `, Shapiro–Wilk W = ${fit.residualShapiroW?.toFixed(3)}, p = ${fit.residualShapiroP.toFixed(4)}` : ''}`,
            scientificPurpose: 'Verify the ANOVA normality assumption before trusting F- and p-values.',
            expectedInterpretation: 'Points lying near the straight line support Gaussian residual errors; heavy tails suggest outliers or need for transformation.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Normal Probability Plot of Residuals — ${primaryResp}`, width: 860, height: 430 },
          },
          'ANOVA Model Diagnostics',
          `Normal probability plot of residuals from the ${fit.order} model for ${primaryResp}.`,
          fit.residualShapiroP !== null
            ? fit.residualShapiroP >= 0.05
              ? `Consistent with normality (Shapiro–Wilk p = ${fit.residualShapiroP.toFixed(4)}).`
              : `Departure from normality flagged (Shapiro–Wilk p = ${fit.residualShapiroP.toFixed(4)}).`
            : 'Inspect linearity visually against reference line.',
          src,
          'Residual Shapiro–Wilk diagnostic'
        );

        // 6. Residuals vs predicted
        pushItem(
          {
            id: `auto_doe_respred_${activeTable.id}`,
            renderer: 'doe_diag_res_pred',
            category: 'diagnostic',
            paperSection: 'Statistical Analysis',
            originSource: 'heuristic',
            title: `Residuals vs Predicted Plot (${primaryResp})`,
            graphTypeLabel: 'Homoscedasticity Diagnostic Plot',
            variablesText: `Residuals vs ŷ (${primaryResp})`,
            calculationsText: 'Zero-mean reference with ±2σ and ±3σ residual bands',
            scientificPurpose: 'Check constant variance (homoscedasticity) and unmodelled curvature.',
            expectedInterpretation: 'Random horizontal scatter inside ±2σ supports constant variance; megaphone fanning signals need for transformation.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Residuals vs Predicted — ${primaryResp}`, width: 860, height: 420 },
          },
          'ANOVA Model Diagnostics',
          `Residuals plotted against model-fitted values for ${primaryResp} (RMSE = ${fit.rmse.toFixed(3)}).`,
          'Evaluates variance homogeneity and systematic bias across the response range.',
          src,
          modelTag
        );

        // 7. Predicted vs Actual
        pushItem(
          {
            id: `auto_doe_pva_${activeTable.id}`,
            renderer: 'doe_pred_vs_actual',
            category: 'diagnostic',
            paperSection: 'Results',
            originSource: 'heuristic',
            title: `Predicted vs Actual Response (${primaryResp})`,
            graphTypeLabel: 'Model Parity Plot',
            variablesText: `Observed vs predicted ${primaryResp}`,
            calculationsText: `R² = ${fit.r2.toFixed(4)}, Adj R² = ${fit.adjR2.toFixed(4)}, Pred R² = ${Number.isFinite(fit.predR2) ? fit.predR2.toFixed(4) : '—'}`,
            scientificPurpose: 'Evaluate overall goodness of fit and detect individual discrepant runs.',
            expectedInterpretation: 'Tight clustering along the 45° identity line confirms strong agreement between predicted and observed measurements.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Predicted vs Actual: ${primaryResp}`, width: 860, height: 440 },
          },
          'ANOVA Model Diagnostics',
          `Model-predicted versus experimentally measured ${primaryResp} across all n = ${fit.n} runs.`,
          `Explains ${(fit.r2 * 100).toFixed(1)}% of total variance (Adeq. Precision = ${fit.adequatePrecision.toFixed(2)}).`,
          src,
          modelTag
        );

        // 8. 3D Response Surface Plot (only if model has ≥2 factors & reasonable fit)
        pushItem(
          {
            id: `auto_doe_3d_${activeTable.id}`,
            renderer: 'doe_rsm_3d',
            category: 'optimisation',
            paperSection: 'Results',
            originSource: 'heuristic',
            title: `3D Response Surface: ${primaryResp} = f(${fA}, ${fB})`,
            graphTypeLabel: '3D Fitted Response Surface (Vector SVG)',
            variablesText: `${fA}, ${fB} → ${primaryResp} (other factors at centre)`,
            calculationsText: fit.codedEquation,
            scientificPurpose: 'Visualise three-dimensional curvature, ridges, saddle points, and factor interactions across the design space.',
            expectedInterpretation: 'Peaked domes locate interior maxima; compare actual overlaid observations against the fitted surface.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: { ...baseParams, azimuth: 38, elevation: 28 },
            defaultStyle: { title: `3D Response Surface: ${primaryResp}`, xLabel: fA, yLabel: fB, width: 920, height: 500 },
          },
          'Response Surface Methodology',
          `Fitted 3D ${fit.order} response surface for ${primaryResp} as a function of actual ${fA} and ${fB} (remaining factors held at midpoint).`,
          'Predicted peaks represent model estimates within the experimental bounds and require experimental confirmation.',
          src,
          modelTag
        );

        // 9. 2D Contour Plot
        pushItem(
          {
            id: `auto_doe_contour_${activeTable.id}`,
            renderer: 'doe_contour_2d',
            category: 'optimisation',
            paperSection: 'Results',
            originSource: 'heuristic',
            title: `2D Contour Plot: ${primaryResp} (${fA} × ${fB})`,
            graphTypeLabel: '2D RSM Iso-Response Contour Plot',
            variablesText: `${fA} × ${fB} → ${primaryResp}`,
            calculationsText: `Iso-response contour bands + design points + grid optimum`,
            scientificPurpose: 'Read exact quantitative operating windows for target response thresholds.',
            expectedInterpretation: 'Concentric elliptical bands show interaction and curvature; the star marks the predicted within-domain optimum.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `2D Contour Plot: ${primaryResp} (${fA} × ${fB})`, xLabel: fA, yLabel: fB, width: 900, height: 470 },
          },
          'Response Surface Methodology',
          `Two-dimensional iso-response contour projection of ${primaryResp} over ${fA} and ${fB} (actual factor units).`,
          'Identifies robust high-performance operating regions without extrapolating beyond the design space.',
          src,
          modelTag
        );

        // 10. Perturbation Plot (when ≥ 2 factors)
        pushItem(
          {
            id: `auto_doe_perturb_${activeTable.id}`,
            renderer: 'doe_perturbation',
            category: 'optimisation',
            paperSection: 'Results',
            originSource: 'heuristic',
            title: `Perturbation Sensitivity Plot (${primaryResp})`,
            graphTypeLabel: 'Multi-Factor Perturbation Plot',
            variablesText: `Coded deviation [−1, +1] for ${factorCols.join(', ')}`,
            calculationsText: 'Predicted response sweeping one factor at a time through reference midpoint',
            scientificPurpose: 'Compare relative sensitivity of the response to each factor around the design centre.',
            expectedInterpretation: 'Factors with steep curves or strong curvature exert greater influence on operational robustness.',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Perturbation Plot — ${primaryResp}`, yLabel: primaryResp, width: 880, height: 430 },
          },
          'Response Surface Methodology',
          `One-factor-at-a-time coded perturbation curves for ${primaryResp} evaluated around the centre reference point (0, 0, …).`,
          'Steeper profiles flag factors requiring tighter laboratory control during routine analytical operation.',
          src,
          modelTag
        );

        // 11. Multi-response Desirability / Overlay if ≥ 2 responses
        if (responseCols.length >= 2) {
          pushItem(
            {
              id: `auto_doe_desir_${activeTable.id}`,
              renderer: 'doe_desirability',
              category: 'optimisation',
              paperSection: 'Results',
              originSource: 'heuristic',
              title: `Multi-Response Desirability Surface (${responseCols.slice(0, 3).join(' + ')})`,
              graphTypeLabel: 'Derringer–Suich Composite Desirability Map',
              variablesText: `${fA} × ${fB} → Composite D (${responseCols.slice(0, 3).join(', ')})`,
              calculationsText: 'Geometric mean D = (∏ dᵢ^rᵢ)^(1/Σrᵢ) strictly inside observed factor bounds',
              scientificPurpose: 'Simultaneously optimise competing analytical responses (e.g. maximise recovery/EF while minimising RSD%/current).',
              expectedInterpretation: 'Regions approaching D = 1 satisfy all target criteria simultaneously; predicted optima require confirmation runs.',
              availability: 'available',
              provenance: 'calculated',
              isOriginalReproduction: false,
              tableId: activeTable.id,
              defaultParams: { ...baseParams, responseCols: responseCols.slice(0, 3) },
              defaultStyle: { title: `Composite Desirability Surface (${responseCols.slice(0, 3).join(', ')})`, xLabel: fA, yLabel: fB, width: 900, height: 470 },
            },
            'Optimisation & Desirability',
            `Derringer–Suich multi-response composite desirability D across ${fA} and ${fB} combining ${responseCols.slice(0, 3).join(', ')}.`,
            'Highlights compromise operating conditions balancing all responses simultaneously (predicted optimum, unconfirmed).',
            src,
            'Derringer–Suich desirability'
          );
        }

        // 12. Cook's Distance Influence diagnostic
        pushItem(
          {
            id: `auto_doe_cooks_${activeTable.id}`,
            renderer: 'doe_diag_cooks',
            category: 'diagnostic',
            paperSection: 'Statistical Analysis',
            originSource: 'heuristic',
            title: `Cook's Distance Influence Diagnostic (${primaryResp})`,
            graphTypeLabel: "Cook's D Run Influence Plot",
            variablesText: `Run order vs Cook's D (threshold 4/n = ${(4 / fit.n).toFixed(3)})`,
            calculationsText: 'Cook’s Dᵢ = rᵢ²·hᵢᵢ / (p·(1 − hᵢᵢ))',
            scientificPurpose: 'Identify influential runs that disproportionately pull regression coefficients or optimum coordinates.',
            expectedInterpretation: 'Points exceeding 4/n warrant experimental verification (do not delete runs without documented cause).',
            availability: 'available',
            provenance: 'calculated',
            isOriginalReproduction: false,
            tableId: activeTable.id,
            defaultParams: baseParams,
            defaultStyle: { title: `Cook's Distance — ${primaryResp}`, width: 880, height: 390 },
          },
          'ANOVA Model Diagnostics',
          `Cook’s distance across all n = ${fit.n} experimental runs relative to the 4/n = ${(4 / fit.n).toFixed(3)} screening threshold.`,
          `${fit.diagnostics.filter((d) => d.cooksD > 4 / fit.n).length} run(s) exceed the 4/n influence threshold.`,
          src,
          'Regression influence diagnostics'
        );
      }
    }

    // Multi-analyte / Membrane formulation comparison plot if categorical group + ≥ 2 responses
    if (catCols.length >= 1 && responseCols.length >= 2) {
      pushItem(
        {
          id: `auto_eme_multi_${activeTable.id}`,
          renderer: 'eme_multi_analyte',
          category: 'distribution',
          paperSection: 'Results',
          originSource: 'heuristic',
          title: `Multi-Response / Analyte Comparison by ${catCols[0]}`,
          graphTypeLabel: 'Grouped Multi-Analyte EME Performance Bar Chart',
          variablesText: `${responseCols.slice(0, 4).join(', ')} across ${catCols[0]}`,
          calculationsText: 'Group mean ± SD per response / analyte across formulations',
          scientificPurpose: 'Compare extraction performance across membrane formulations or conditions without assuming uniform analyte behaviour.',
          expectedInterpretation: 'Distinct peak formulations across analytes confirm analyte-specific transport/ionisation selectivity.',
          availability: 'available',
          provenance: activeTable.provenance,
          isOriginalReproduction: false,
          tableId: activeTable.id,
          defaultParams: { groupCol: catCols[0], responseCols: responseCols.slice(0, 4) },
          defaultStyle: { title: `Multi-Response Comparison by ${catCols[0]}`, xLabel: catCols[0], width: 900, height: 440 },
        },
        'Comparative & Membrane Performance',
        `Comparison of ${responseCols.slice(0, 4).join(', ')} (mean ± SD) across levels of ${catCols[0]}.`,
        'Evaluates whether all target analytes respond identically or require analyte-specific extraction conditions.',
        `${activeTable.name} (n = ${activeTable.rows.length})`,
        'Grouped mean ± SD'
      );
    }
  }

  // Multi-sheet / multi-block workbooks: automatically prepare the primary figure(s) for EVERY plottable worksheet/block
  const isMultiSheetWorkbook = study.tables.length > 1;
  const coveredTableIds = new Set<string>();
  const addedSpecIds = new Set<string>(items.map((i) => i.spec.id));

  if (isMultiSheetWorkbook) {
    const pushTablePrimary = (tbl: DataTableAsset) => {
      if (!isPlottableTable(tbl)) return;
      const tblRecs = buildGenericRecommendations(study, tbl.id);
      if (tblRecs.length === 0) return;

      // Pick the most informative publication chart for this sheet/panel
      let chosen: RecommendedChartSpec[] = [];
      if (tbl.summarySpec) {
        chosen = tblRecs.filter(
          (r) => r.renderer === 'generic_anova_tukey' || r.renderer === 'generic_line_kinetic'
        );
      } else {
        const isCalSheet =
          /calibrat|linear|standard|curve|regression/i.test(tbl.name) ||
          (tbl.columns.length === 2 &&
            tbl.profiles.filter((p) => p.kind === 'continuous' || p.kind === 'ordinal').length === 2);
        if (isCalSheet) {
          const cal = tblRecs.find((r) => r.renderer === 'generic_calibration');
          const scat = tblRecs.find((r) => r.renderer === 'generic_scatter');
          if (cal) chosen = [cal];
          else if (scat) chosen = [scat];
        }
        if (chosen.length === 0) {
          const priorityOrder: RecommendedChartSpec['renderer'][] = [
            'adv_kaplan_meier',
            'adv_spectrum',
            'adv_contour_rsm',
            'adv_time_series',
            'generic_bar_error',
            'generic_calibration',
            'generic_scatter',
            'generic_boxplot',
            'generic_anova_tukey',
            'adv_grouped_bar',
          ];
          for (const kind of priorityOrder) {
            const match = tblRecs.find((r) => r.renderer === kind);
            if (match) {
              chosen = [match];
              break;
            }
          }
        }
        if (chosen.length === 0) {
          chosen = tblRecs.slice(0, 1);
        }
      }

      for (const spec of chosen) {
        if (addedSpecIds.has(spec.id)) continue;
        addedSpecIds.add(spec.id);
        coveredTableIds.add(tbl.id);
        const titledSpec: RecommendedChartSpec = spec.title.includes(tbl.name)
          ? spec
          : { ...spec, title: `${tbl.name}: ${spec.title}` };
        pushItem(
          titledSpec,
          tbl.summarySpec
            ? 'Experimental Results (Summary)'
            : /calibrat/i.test(tbl.name)
            ? 'Calibration & Method Validation'
            : spec.paperSection ?? 'Worksheet Figures',
          `${titledSpec.graphTypeLabel} generated directly from worksheet "${tbl.name}" (${tbl.rows.length} rows × ${tbl.columns.length} columns).`,
          titledSpec.expectedInterpretation,
          `${tbl.name} (n = ${tbl.rows.length})`,
          titledSpec.calculationsText
        );
      }
    };

    for (const tbl of study.tables) {
      if (items.length >= 40) break;
      pushTablePrimary(tbl);
    }
  }

  // Merge non-duplicate available general recommendations from recommender (calibration, correlation heatmap, PCA, spectral, KM, etc.)
  const existingRenderers = new Set(items.map((i) => i.spec.renderer));
  const recs = recommendChartsForStudy(study).filter(
    (r) =>
      r.availability !== 'awaiting_data' &&
      r.renderer !== 'awaiting_placeholder' &&
      !r.renderer.startsWith('diagram_') &&
      r.renderer !== 'adv_graphical_summary'
  );

  for (const r of recs) {
    if (items.length >= 40) break;
    if (addedSpecIds.has(r.id)) continue;
    // Skip redundant contour if doe_contour_2d already added
    if (r.renderer === 'adv_contour_rsm' && existingRenderers.has('doe_contour_2d')) continue;
    // Avoid repeating same renderer for already-covered multi-sheet tables
    if (isMultiSheetWorkbook && r.tableId && coveredTableIds.has(r.tableId)) continue;
    if (!isMultiSheetWorkbook && existingRenderers.has(r.renderer) && !r.isOriginalReproduction) continue;
    addedSpecIds.add(r.id);
    existingRenderers.add(r.renderer);
    const srcTbl = r.tableId ? study.tables.find((t) => t.id === r.tableId) : activeTable;
    pushItem(
      r,
      r.isOriginalReproduction ? 'Original Figure Reproductions' : r.paperSection ?? 'Additional Analyses',
      `${r.graphTypeLabel} displaying ${r.variablesText}.`,
      r.expectedInterpretation,
      srcTbl ? `${srcTbl.name} (n = ${srcTbl.rows.length})` : study.shortTitle,
      r.calculationsText
    );
  }

  // Append any custom charts saved explicitly by the user from DOE/EME/Analytical Chem
  for (const cc of study.customCharts ?? []) {
    if (items.some((i) => i.spec.id === cc.id)) continue;
    pushItem(
      cc,
      cc.paperSection ?? 'Saved Custom Analyses',
      cc.defaultStyle.caption || `${cc.graphTypeLabel}: ${cc.variablesText}.`,
      cc.expectedInterpretation,
      activeTable?.name ?? study.shortTitle,
      cc.calculationsText
    );
  }

  // Re-index cleanly 1..N
  return items.map((it, idx) => ({ ...it, figureNumber: idx + 1 }));
}
