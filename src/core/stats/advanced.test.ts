import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKMeans,
  computeKaplanMeier,
  computePrecisionRecall,
  convexHull2D,
  detectDatasetSignals,
  detectSpectralPeaks,
  fitQuadraticRsm,
} from './advanced.ts';
import {
  buildPrivacySafeTableSchemas,
  validateAiAnalysisAgainstTables,
} from '../ai/analysisSchema.ts';
import { detectDiscipline, segmentPaperSections } from '../ingest/sectionSegmenter.ts';
import type { AiPaperAnalysisResult, DataTableAsset, DatasetRow } from '../types.ts';

function makeTable(
  id: string,
  cols: string[],
  rows: Record<string, string | number | null>[]
): DataTableAsset {
  const datasetRows: DatasetRow[] = rows.map((r, i) => ({ __rowIndex: i + 1, ...r }));
  const profiles = cols.map((name) => {
    const vals = datasetRows.map((r) => r[name]).filter((v) => v !== null && v !== undefined && v !== '');
    const nums = vals.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const unique = new Set(vals.map((v) => String(v)));
    const isBinary = unique.size === 2;
    const isNum = nums.length === vals.length && vals.length > 0;
    return {
      name,
      kind: (isBinary ? 'binary' : isNum ? 'continuous' : 'categorical') as DataTableAsset['profiles'][number]['kind'],
      nonMissing: vals.length,
      missing: datasetRows.length - vals.length,
      missingPct: ((datasetRows.length - vals.length) / Math.max(1, datasetRows.length)) * 100,
      uniqueCount: unique.size,
      min: isNum ? Math.min(...nums) : undefined,
      max: isNum ? Math.max(...nums) : undefined,
      mean: isNum ? nums.reduce((a, b) => a + b, 0) / nums.length : undefined,
      sd: isNum ? 1 : undefined,
      sampleValues: Array.from(unique).slice(0, 6),
    };
  });
  return {
    id,
    name: id,
    fileName: `${id}.csv`,
    provenance: 'raw',
    description: 'unit test fixture',
    mappedTargets: [],
    columns: cols,
    rows: datasetRows,
    profiles,
  };
}

test('computeKaplanMeier reproduces median survival, censoring, and significant Mantel–Cox log-rank', () => {
  const records = [
    // Arm A: early events
    { time: 2, event: 1, group: 'A' },
    { time: 4, event: 1, group: 'A' },
    { time: 5, event: 1, group: 'A' },
    { time: 6, event: 1, group: 'A' },
    { time: 7, event: 1, group: 'A' },
    { time: 8, event: 0, group: 'A' },
    // Arm B: long survival
    { time: 18, event: 0, group: 'B' },
    { time: 22, event: 1, group: 'B' },
    { time: 26, event: 0, group: 'B' },
    { time: 30, event: 0, group: 'B' },
    { time: 32, event: 1, group: 'B' },
    { time: 36, event: 0, group: 'B' },
  ];
  const res = computeKaplanMeier(records);
  assert.equal(res.groups.length, 2);
  const armA = res.groups.find((g) => g.label === 'A')!;
  const armB = res.groups.find((g) => g.label === 'B')!;
  assert.equal(armA.medianSurvival, 5);
  // Arm B: cens at 18 -> 5 at risk; event at 22 -> S=0.8; cens at 26,30 -> 2 at risk; event at 32 -> S=0.4 <= 0.5
  assert.equal(armB.medianSurvival, 32);
  assert.equal(armA.censorTicks.length, 1);
  assert.equal(armB.censorTicks.length, 4);
  assert.equal(res.atRiskAt('A', 5), 4);
  assert.ok(res.logRankChi2 !== null && res.logRankChi2 > 6);
  assert.ok(res.logRankP !== null && res.logRankP < 0.015);
});

test('computePrecisionRecall returns AP = 1.0 on perfectly separable scores', () => {
  const y = [1, 1, 1, 0, 0, 0];
  const scores = [0.95, 0.85, 0.75, 0.3, 0.2, 0.1];
  const pr = computePrecisionRecall(y, scores);
  assert.ok(Math.abs(pr.ap - 1.0) < 1e-9);
  assert.ok(Math.abs(pr.bestF1 - 1.0) < 1e-9);
  assert.equal(pr.prevalence, 0.5);
});

test('fitQuadraticRsm recovers exact 2D quadratic surface with R² = 1', () => {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const fn = (x: number, y: number) => 10 + 2 * x - 3 * y - x * x - 0.5 * y * y + x * y;
  for (const x of [-2, -1, 0, 1, 2]) {
    for (const y of [-2, -1, 0, 1, 2]) {
      xs.push(x);
      ys.push(y);
      zs.push(fn(x, y));
    }
  }
  const rsm = fitQuadraticRsm(xs, ys, zs);
  assert.ok(rsm !== null);
  assert.ok(rsm!.r2 > 0.999999);
  assert.ok(Math.abs(rsm!.predict(0.5, -0.5) - fn(0.5, -0.5)) < 1e-6);
});

test('computeKMeans cleanly separates 3 tight clusters (silhouette > 0.7) and convexHull2D closes triangle', () => {
  const pts: number[][] = [
    [0, 0], [0.1, 0.1], [-0.1, 0.05], [0.05, -0.1],
    [10, 10], [10.1, 9.9], [9.9, 10.1], [10.05, 10.05],
    [0, 10], [0.1, 10.1], [-0.1, 9.9], [0.05, 10.0],
  ];
  const km = computeKMeans(pts, 3);
  assert.equal(km.k, 3);
  assert.ok(km.silhouette > 0.7, `expected silhouette > 0.7, got ${km.silhouette}`);
  const hull = convexHull2D([[0, 0], [2, 0], [1, 2], [1, 0.5]]);
  assert.equal(hull.length, 3);
});

test('detectSpectralPeaks locates prominent Gaussian peaks accurately', () => {
  const xs = Array.from({ length: 100 }, (_, i) => 500 + i * 20);
  const ys = xs.map(
    (x) =>
      0.05 +
      1.0 * Math.exp(-0.5 * ((x - 1000) / 40) ** 2) +
      0.75 * Math.exp(-0.5 * ((x - 1800) / 45) ** 2)
  );
  const peaks = detectSpectralPeaks(xs, ys, 5, 0.1);
  assert.equal(peaks.length, 2);
  assert.equal(peaks[0].x, 1000);
  assert.equal(peaks[1].x, 1800);
});

test('detectDatasetSignals & buildPrivacySafeTableSchemas redact PII and never expose raw rows', () => {
  const tbl = makeTable(
    'clinical_tbl',
    ['patient_name', 'email', 'months', 'event', 'arm'],
    [
      { patient_name: 'Alice Secret', email: 'alice@example.com', months: 12, event: 1, arm: 'Drug' },
      { patient_name: 'Bob Secret', email: 'bob@example.com', months: 24, event: 0, arm: 'Placebo' },
      { patient_name: 'Cara Secret', email: 'cara@example.com', months: 18, event: 1, arm: 'Drug' },
      { patient_name: 'Dan Secret', email: 'dan@example.com', months: 30, event: 0, arm: 'Placebo' },
    ]
  );
  const sig = detectDatasetSignals(tbl);
  assert.deepEqual(sig.potentialPiiColumns.sort(), ['email', 'patient_name']);
  assert.ok(sig.structures.includes('survival_time_to_event'));

  // Regression: underscore-separated names like Months_FollowUp / Event_Status must match survival
  const survTbl = makeTable(
    'surv2',
    ['Treatment_Arm', 'Months_FollowUp', 'Event_Status'],
    [
      { Treatment_Arm: 'A', Months_FollowUp: 5, Event_Status: 1 },
      { Treatment_Arm: 'A', Months_FollowUp: 12, Event_Status: 0 },
      { Treatment_Arm: 'B', Months_FollowUp: 24, Event_Status: 0 },
      { Treatment_Arm: 'B', Months_FollowUp: 18, Event_Status: 1 },
    ]
  );
  assert.ok(detectDatasetSignals(survTbl).survivalCols);

  // Regression: 3-level ordinal + fractional continuous DOE factors (incl. Feed_Rate_mm_rev) trigger RSM contour detection
  const rsmRows = [];
  for (const s of [80, 120, 160]) {
    for (const f of [0.08, 0.14, 0.2]) {
      rsmRows.push({ Cutting_Speed_m_min: s, Feed_Rate_mm_rev: f, Yield_Efficiency_pct: 80 + s * 0.05 - f * 20 });
    }
  }
  const rsmTbl = makeTable('rsm', ['Cutting_Speed_m_min', 'Feed_Rate_mm_rev', 'Yield_Efficiency_pct'], rsmRows);
  rsmTbl.profiles[0].kind = 'ordinal';
  // Keep Feed_Rate_mm_rev as continuous (fractional 3-level factor) — must NOT be mistaken for response via "rate"
  rsmTbl.profiles[1].kind = 'continuous';
  const rsmSig = detectDatasetSignals(rsmTbl);
  assert.ok(rsmSig.rsmCols);
  assert.equal(rsmSig.rsmCols?.zCol, 'Yield_Efficiency_pct');
  assert.deepEqual([rsmSig.rsmCols?.xCol, rsmSig.rsmCols?.yCol].sort(), ['Cutting_Speed_m_min', 'Feed_Rate_mm_rev']);

  // Regression: "tc" (total cholesterol) must NOT falsely trigger time_series
  const lipidTbl = makeTable('lip', ['tc', 'hdl', 'ldl'], [
    { tc: 180, hdl: 50, ldl: 100 },
    { tc: 200, hdl: 45, ldl: 120 },
    { tc: 165, hdl: 55, ldl: 90 },
  ]);
  assert.equal(detectDatasetSignals(lipidTbl).structures.includes('time_series'), false);

  const schemas = buildPrivacySafeTableSchemas([tbl]);
  const serialized = JSON.stringify(schemas);
  assert.equal(serialized.includes('Alice Secret'), false);
  assert.equal(serialized.includes('alice@example.com'), false);
  assert.equal(schemas[0].columns.find((c) => c.name === 'patient_name')?.kind, 'redacted_identifier');
});

test('detectDiscipline & segmentPaperSections recognise diverse fields and split IMRaD headings', () => {
  assert.equal(
    detectDiscipline('CNC turning machining with cutting speed, feed rate, surface roughness, tool wear, and finite element von Mises stress.'),
    'Mechanical Engineering'
  );
  assert.equal(
    detectDiscipline('Prospective clinical trial cohort using Kaplan-Meier survival, log-rank test, hazard ratio, and Cox regression in oncology patients.'),
    'Medicine & Clinical Research'
  );
  assert.equal(
    detectDiscipline('HPLC-UV calibration curve, LOD, LOQ, electromembrane extraction recovery and analyte enrichment factor.'),
    'Chemistry & Analytical Chemistry'
  );

  const paper = `
Abstract
We tested cutting speed (120 m/min) and feed rate (0.14 mm/rev), achieving 94.8% efficiency (p = 0.002).

1. Introduction
Machining efficiency governs industrial energy demand.

2. Materials and Methods
Trials used a CNC lathe with 18 experimental runs.

3. Results
Efficiency peaked at 94.8% (p < 0.001) while roughness dropped to 0.96 um.
Table 1. Experimental DOE matrix of 18 CNC runs.
Figure 1. Response surface contour of yield efficiency.

4. Conclusion
Optimal settings saved 18.4% power.
`;
  const segs = segmentPaperSections(paper);
  const names = segs.map((s) => s.section);
  assert.ok(names.includes('Abstract'));
  assert.ok(names.includes('Materials and Methods'));
  assert.ok(names.includes('Results'));
  assert.ok(names.includes('Conclusion'));
  assert.ok(names.includes('Tables and Figure Captions'));
  const resSeg = segs.find((s) => s.section === 'Results')!;
  assert.equal(resSeg.hasQuantitativeContent, true);
  assert.ok(resSeg.pValueCount >= 1);
});

test('validateAiAnalysisAgainstTables downgrades hallucinated columns to awaiting_data (never fabricates)', () => {
  const tbl = makeTable('t1', ['speed', 'feed', 'yield'], [
    { speed: 80, feed: 0.1, yield: 75 },
    { speed: 120, feed: 0.15, yield: 92 },
  ]);

  const fakeAi: AiPaperAnalysisResult = {
    analyzedAt: new Date().toISOString(),
    model: 'gemini-4-hydrogen',
    analyzedSections: ['Results'],
    detectedDiscipline: 'Mechanical Engineering',
    subDiscipline: 'Machining',
    disciplineConfidence: 'high',
    disciplineRationale: 'test',
    detectedDataStructures: ['engineering_performance'],
    observationIndependence: 'independent',
    privacyNotice: 'none',
    researchObjectives: [],
    experimentalMethodology: {
      summary: '',
      designType: 'DOE',
      apparatusOrSoftware: [],
      workflowSteps: [],
      experimentalDesignGroups: [],
    },
    identifiedVariables: [],
    statisticalMethodsIdentified: [],
    sectionAnalyses: [],
    originalFiguresToReproduce: [
      {
        id: 'f_good',
        refLabel: 'Fig 1',
        title: 'Valid RSM Contour',
        section: 'Results',
        isOriginal: true,
        status: 'reproducible_raw',
        renderer: 'adv_contour_rsm',
        graphTypeLabel: 'RSM',
        tableId: 't1',
        xCol: 'SPEED', // case-insensitive match should succeed
        yCol: 'feed',
        zCol: 'yield',
        groupCol: '',
        fillCol: '',
        timeCol: '',
        eventCol: '',
        cols: [],
        statisticalMethod: 'RSM',
        whyUseful: 'ok',
        expectedInterpretation: 'ok',
        missingVariables: [],
      },
    ],
    additionalRecommendedFigures: [
      {
        id: 'f_bad',
        refLabel: 'Add 1',
        title: 'Hallucinated Column Scatter',
        section: 'Results',
        isOriginal: false,
        status: 'reproducible_raw',
        renderer: 'generic_scatter',
        graphTypeLabel: 'Scatter',
        tableId: 't1',
        xCol: 'speed',
        yCol: 'non_existent_temperature',
        zCol: '',
        groupCol: '',
        fillCol: '',
        timeCol: '',
        eventCol: '',
        cols: [],
        statisticalMethod: 'OLS',
        whyUseful: 'test',
        expectedInterpretation: 'test',
        missingVariables: [],
      },
    ],
    reconstructableTables: [],
    missingDataAndLimitations: [],
    literatureComparisons: [],
    executiveQuantitativeSummary: [],
    validationNotes: [],
  };

  const validated = validateAiAnalysisAgainstTables(fakeAi, [tbl]);
  assert.equal(validated.originalFiguresToReproduce[0].status, 'reproducible_raw');
  assert.equal(validated.originalFiguresToReproduce[0].xCol, 'speed');
  assert.equal(validated.additionalRecommendedFigures[0].status, 'awaiting_data');
  assert.equal(validated.additionalRecommendedFigures[0].renderer, 'awaiting_placeholder');
  assert.ok(validated.additionalRecommendedFigures[0].missingVariables.some((m) => m.includes('non_existent_temperature')));
  assert.ok(validated.validationNotes.length >= 1);
});
