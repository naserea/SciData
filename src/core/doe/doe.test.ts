import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildDoeScientificTables,
  compareDoeModels,
  fitDoeModel,
  generateDoeDesign,
  optimiseDesirability,
  type DoeFactorDef,
} from './doeEngine';
import { loadValidationDataset } from './doeSampleDatasets';
import {
  checkComparisonAssumptions,
  classifyEmeColumns,
  computeMethodValidation,
  fitCalibrationSuite,
  fitPls1,
  parsePastedScientificTable,
  reconstructedTableToWorksheet,
} from '../chem/analyticalChem';
import {
  buildAllFiguresZipBytes,
  buildAllTablesZipBytes,
  escapeCsvCell,
  safeZipEntryName,
} from '../export/bulkExporter';
import { detectSummarySpec, parseCsvBytesToTables } from '../ingest/csvParser';
import { isPlottableTable, recommendChartsForStudy } from '../viz/recommender';
import { generateAllRelevantFiguresAutomatically } from '../viz/sequentialGenerator';
import type { StudyProject } from '../types';

const THREE_FACTORS: DoeFactorDef[] = [
  { id: 'a', name: 'Voltage_V', symbol: 'A', unit: 'V', type: 'numeric', low: 20, high: 60 },
  { id: 'b', name: 'Time_min', symbol: 'B', unit: 'min', type: 'numeric', low: 10, high: 30 },
  { id: 'c', name: 'Donor_pH', symbol: 'C', unit: 'pH', type: 'numeric', low: 5, high: 9 },
];

test('DOE Generator: Full 2^3, Fractional 2^(4-1), CCD, BBD, PB-12, Taguchi L9, Mixture leave blank responses', () => {
  const full = generateDoeDesign({
    designType: 'full_factorial',
    factors: THREE_FACTORS,
    responseNames: ['Recovery_pct'],
    centerPoints: 3,
    replicates: 1,
    blocks: 1,
    randomise: true,
    seed: 101,
  });
  assert.equal(full.totalRuns, 11);
  assert.ok(full.table.rows.every((r) => r['Recovery_pct'] === null), 'Responses must be blank null until measured');

  const fourFactors: DoeFactorDef[] = [
    ...THREE_FACTORS,
    { id: 'd', name: 'Stirring_rpm', symbol: 'D', unit: 'rpm', type: 'numeric', low: 200, high: 800 },
  ];
  const frac = generateDoeDesign({
    designType: 'fractional_factorial',
    factors: fourFactors,
    responseNames: ['Y'],
    centerPoints: 0,
    replicates: 1,
    blocks: 1,
    randomise: false,
    seed: 1,
    fractionP: 1,
  });
  assert.equal(frac.totalRuns, 8);

  const ccdRot = generateDoeDesign({
    designType: 'ccd',
    factors: THREE_FACTORS,
    responseNames: ['Y'],
    centerPoints: 6,
    replicates: 1,
    blocks: 1,
    randomise: true,
    seed: 7,
    ccdAlphaMode: 'rotatable',
  });
  assert.equal(ccdRot.totalRuns, 20);
  assert.ok(Math.abs((ccdRot.alphaValue ?? 0) - 1.6817928) < 1e-4);

  const ccdFace = generateDoeDesign({
    designType: 'ccd',
    factors: THREE_FACTORS,
    responseNames: ['Y'],
    centerPoints: 2,
    replicates: 1,
    blocks: 2,
    randomise: false,
    seed: 7,
    ccdAlphaMode: 'face_centred',
  });
  assert.equal(ccdFace.totalRuns, 16);
  assert.equal(ccdFace.alphaValue, 1);

  const bbd = generateDoeDesign({
    designType: 'bbd',
    factors: THREE_FACTORS,
    responseNames: ['Y'],
    centerPoints: 3,
    replicates: 1,
    blocks: 1,
    randomise: false,
    seed: 1,
  });
  assert.equal(bbd.totalRuns, 15);

  const pb = generateDoeDesign({
    designType: 'plackett_burman',
    factors: fourFactors,
    responseNames: ['Y'],
    centerPoints: 0,
    replicates: 1,
    blocks: 1,
    randomise: false,
    seed: 1,
  });
  assert.equal(pb.totalRuns, 8);

  const eightFactors: DoeFactorDef[] = Array.from({ length: 8 }, (_, i) => ({
    id: `f${i}`,
    name: `F${i + 1}`,
    symbol: String.fromCharCode(65 + i),
    unit: '',
    type: 'numeric',
    low: -1,
    high: 1,
  }));
  const pb12 = generateDoeDesign({
    designType: 'plackett_burman',
    factors: eightFactors,
    responseNames: ['Y'],
    centerPoints: 0,
    replicates: 1,
    blocks: 1,
    randomise: false,
    seed: 1,
  });
  assert.equal(pb12.totalRuns, 12);

  const tagL9 = generateDoeDesign({
    designType: 'taguchi',
    factors: fourFactors,
    responseNames: ['Y'],
    centerPoints: 0,
    replicates: 1,
    blocks: 1,
    randomise: false,
    seed: 1,
    taguchiArray: 'L9',
  });
  assert.equal(tagL9.totalRuns, 9);

  const mix = generateDoeDesign({
    designType: 'mixture',
    factors: THREE_FACTORS,
    responseNames: ['Y'],
    centerPoints: 0,
    replicates: 1,
    blocks: 1,
    randomise: false,
    seed: 1,
    mixtureDegree: 2,
    mixtureTotal: 100,
  });
  assert.equal(mix.totalRuns, 7);
  for (const r of mix.table.rows) {
    const sum = Number(r.Voltage_V) + Number(r.Time_min) + Number(r.Donor_pH);
    assert.ok(Math.abs(sum - 100) < 0.05, `Mixture row should sum to 100, got ${sum}`);
  }
});

test('2^3 Factorial exact ANOVA verification against orthogonal contrast SS', () => {
  const tbl = loadValidationDataset('factorial');
  const fit = fitDoeModel(
    tbl.rows.slice(0, 8),
    ['Applied_Voltage_V', 'Extraction_Time_min', 'Donor_pH'],
    'Extraction_Recovery_pct',
    '2fi'
  );
  assert.ok(fit);
  // Hand calculation for main effect A (Voltage: 20 vs 60) across the 8 factorial runs
  const ys = tbl.rows.slice(0, 8).map((r) => Number(r.Extraction_Recovery_pct));
  const signsA = [-1, 1, -1, 1, -1, 1, -1, 1];
  const contrastA = ys.reduce((acc, y, i) => acc + y * signsA[i], 0);
  const expectedSsA = (contrastA * contrastA) / 8;
  const rowA = fit.anova.find((r) => r.shortLabel === 'A');
  assert.ok(rowA);
  assert.ok(Math.abs(rowA.ss - expectedSsA) < 1e-6, `SS_A mismatch: ${rowA.ss} vs ${expectedSsA}`);
  assert.ok(Math.abs(fit.coefficients[1].effect! - contrastA / 4) < 1e-6);
});

test('CCD 20-run quadratic RSM fit, lack-of-fit, leverage sum, and coded vs actual equation identity', () => {
  const tbl = loadValidationDataset('ccd');
  const fCols = ['Applied_Voltage_V', 'Extraction_Time_min', 'Donor_pH'];
  const cmp = compareDoeModels(tbl.rows, fCols, 'Extraction_Recovery_pct', 0.05, 'Run_Order');
  assert.equal(cmp.suggestedOrder, 'quadratic');

  const fit = fitDoeModel(tbl.rows, fCols, 'Extraction_Recovery_pct', 'quadratic', 0.05, 'Run_Order');
  assert.ok(fit);
  assert.equal(fit.n, 20);
  assert.equal(fit.p, 10);
  assert.equal(fit.dfPureError, 5); // 6 centre points -> 5 pure error df
  assert.ok(fit.r2 > 0.95);
  assert.ok(fit.predR2 > 0.8);
  assert.ok(fit.adequatePrecision > 4);
  assert.ok(fit.lofP !== null && fit.lofP > 0);

  // Sum of leverages must equal p
  const hSum = fit.diagnostics.reduce((a, d) => a + d.leverage, 0);
  assert.ok(Math.abs(hSum - fit.p) < 1e-6, `Sum of leverages ${hSum} !== p (${fit.p})`);

  // Coded vs actual prediction identity across arbitrary points
  const testPt = [52, 26, 7.9];
  const xCoded = fit.factors.map((f, i) => (testPt[i] - f.center) / f.halfRange);
  assert.ok(Math.abs(fit.predictActual(testPt) - fit.predictCoded(xCoded)) < 1e-8);

  // Extrapolation check
  const out = fit.predictActualWithIntervals([120, 22.5, 7.25]);
  assert.equal(out.extrapolated, true);

  // Export scientific tables
  const sciTables = buildDoeScientificTables(fit, cmp.rows, undefined, tbl.name);
  assert.ok(sciTables.length >= 3);
});

test('BBD Multi-Analyte EME: distinct per-analyte optima vs bounded simultaneous compromise D', () => {
  const tbl = loadValidationDataset('bbd');
  const fCols = ['Agarose_pct', 'DES_Conc_pct', 'Applied_Voltage_V'];
  const fitCaf = fitDoeModel(tbl.rows, fCols, 'Recovery_Caffeine_pct', 'quadratic');
  const fitIbu = fitDoeModel(tbl.rows, fCols, 'Recovery_Ibuprofen_pct', 'quadratic');
  assert.ok(fitCaf && fitIbu);

  const gCaf = { responseCol: 'Recovery_Caffeine_pct', goal: 'maximize' as const, lower: 58, upper: 93, weightLow: 1, weightHigh: 1, importance: 3 };
  const gIbu = { responseCol: 'Recovery_Ibuprofen_pct', goal: 'maximize' as const, lower: 49, upper: 87, weightLow: 1, weightHigh: 1, importance: 3 };

  const optCaf = optimiseDesirability([fitCaf], [gCaf], 1)[0];
  const optIbu = optimiseDesirability([fitIbu], [gIbu], 1)[0];
  const optJoint = optimiseDesirability([fitCaf, fitIbu], [gCaf, gIbu], 3)[0];

  assert.ok(optCaf && optIbu && optJoint);
  // Caffeine favours lower Agarose%, Ibuprofen favours higher Agarose%
  assert.ok(optCaf.actualFactors.Agarose_pct < optIbu.actualFactors.Agarose_pct);
  assert.ok(optJoint.compositeDesirability > 0.5 && optJoint.compositeDesirability <= 1);
  // Strictly inside design bounds
  assert.ok(optJoint.actualFactors.Agarose_pct >= 1.5 && optJoint.actualFactors.Agarose_pct <= 3.5);
  assert.ok(optJoint.actualFactors.Applied_Voltage_V >= 20 && optJoint.actualFactors.Applied_Voltage_V <= 60);
});

test('Analytical Chemistry: EME recognition, Calibration OLS/WLS + Mandel + 4 LOD/LOQ + Validation + PLS1', () => {
  const cls = classifyEmeColumns([
    'Applied_Voltage_V',
    'Extraction_Time_min',
    'Donor_pH',
    'Acceptor_pH',
    'DES_Conc_pct',
    'Agarose_pct',
    'Extraction_Recovery_pct',
    'Enrichment_Factor',
    'RSD_pct',
    'Run_Order',
  ]);
  assert.equal(cls.filter((c) => c.role === 'factor').length, 6);
  assert.equal(cls.filter((c) => c.role === 'response').length, 3);
  assert.equal(cls.filter((c) => c.role === 'meta').length, 1);

  const calTbl = loadValidationDataset('calibration');
  const xs = calTbl.rows.map((r) => Number(r.Analyte_Conc_mg_L));
  const ys = calTbl.rows.map((r) => Number(r.Peak_Area_mAU_s));
  const mYs = calTbl.rows.map((r) => Number(r.Matrix_Peak_Area_mAU_s));

  const ols = fitCalibrationSuite(xs, ys, 'none', { blankSd: 0.4, noiseSd: 0.35, matrixYs: mYs });
  const wls = fitCalibrationSuite(xs, ys, 'inv_x2');
  assert.ok(ols && wls);
  assert.ok(ols.r2 > 0.999);
  assert.ok(ols.lodLoq.ichResidual.lod > 0 && ols.lodLoq.ichResidual.loq > ols.lodLoq.ichResidual.lod);
  assert.ok(ols.lodLoq.blankSd !== null && ols.lodLoq.snrRef !== null);
  assert.ok(ols.matrixEffectPct !== null && ols.matrixEffectPct > -10 && ols.matrixEffectPct < 0);
  assert.ok(wls.meanAbsPctBias < ols.meanAbsPctBias + 2);

  const val = computeMethodValidation(
    [
      { label: 'Low', nominal: 5, day1: [4.9, 5.1, 4.95], day2: [5.05, 4.88, 5.02] },
      { label: 'High', nominal: 50, day1: [49.4, 50.2, 49.8], day2: [50.6, 49.5, 50.1] },
    ],
    1.0,
    2
  );
  assert.equal(val.length, 2);
  assert.ok(val[0].recoveryPct > 95 && val[0].recoveryPct < 105);
  assert.ok(val[0].intermediateRsdPct !== null && val[0].expandedUncertaintyPct > val[0].combinedUncertaintyPct);

  // PLS1 on CCD dataset
  const ccd = loadValidationDataset('ccd');
  const pls = fitPls1(ccd.rows, ['Applied_Voltage_V', 'Extraction_Time_min', 'Donor_pH'], 'Current_mA', 2);
  assert.ok(pls);
  assert.ok(pls.r2Y > 0.8 && pls.q2Loo > 0.7);
  assert.equal(pls.vipScores.length, 3);

  // Assumption advisor
  const mem = loadValidationDataset('membrane');
  const aCheck = checkComparisonAssumptions([
    { name: 'Plain', values: mem.rows.slice(0, 4).map((r) => Number(r.Recovery_AnalyteA_pct)) },
    { name: 'Polymer', values: mem.rows.slice(4, 8).map((r) => Number(r.Recovery_AnalyteA_pct)) },
    { name: 'DES', values: mem.rows.slice(8, 12).map((r) => Number(r.Recovery_AnalyteA_pct)) },
  ]);
  assert.equal(aCheck.groupCount, 3);
  assert.ok(aCheck.recommendedTest.length > 0);
});

test('Published Table Reconstruction, Sequential Figures & Real ZIP Archive Verification', async () => {
  const pasted = `Voltage_V\tRecovery_pct\tEF
20\t48.2 ± 2.1\t9.6
40\t88.4 ± 1.8\t17.7
60\t81.0 ± 2.9\t16.2`;
  const rec = parsePastedScientificTable(pasted, { title: 'Voltage Study', refLabel: 'Table 2', provenance: 'extracted' });
  assert.ok(rec);
  assert.equal(rec.rows.length, 3);
  const ws = reconstructedTableToWorksheet(rec);
  assert.ok(ws.columns.some((c) => c.includes('Mean') || c.includes('Recovery')));
  assert.equal(ws.rows.length, 3);

  // CSV formula neutralization must preserve negative numbers while neutralizing =CMD()
  assert.equal(escapeCsvCell(-1.23), '-1.23');
  assert.equal(escapeCsvCell('-4.56'), '-4.56');
  assert.ok(escapeCsvCell('=SUM(A1:A2)').startsWith("'=SUM"));
  assert.ok(!safeZipEntryName('../../etc/passwd').includes('..'));

  const ccd = loadValidationDataset('ccd');
  const mockStudy: StudyProject = {
    id: 'test_proj',
    shortTitle: 'CCD Test Study',
    isBenchmark: false,
    createdAt: new Date().toISOString(),
    metadata: {
      title: 'CCD Test Study',
      authors: 'Lab',
      affiliation: '',
      discipline: 'Analytical Chemistry',
      studyDesign: 'CCD',
      abstract: 'Test',
      keywords: [],
      objectives: [],
      instruments: [],
      independentVars: [],
      dependentVars: [],
      controlledVars: [],
      groups: [],
      statisticalMethods: [],
      equations: [],
      placeholdersFound: [],
      source: 'manual',
    },
    tables: [ccd],
    activeTableId: ccd.id,
    missingSlots: [],
    referenceFigures: [],
    discrepancies: [],
    reconstructedTables: [rec],
    roleConfig: { covariateCols: [], outcomeCols: [] },
  };

  const seq = generateAllRelevantFiguresAutomatically(mockStudy);
  assert.ok(seq.length >= 8, `Expected >= 8 sequential figures for CCD, got ${seq.length}`);
  assert.equal(seq[0].figureNumber, 1);
  assert.equal(seq[seq.length - 1].figureNumber, seq.length);

  const fit = fitDoeModel(ccd.rows, ['Applied_Voltage_V', 'Extraction_Time_min', 'Donor_pH'], 'Extraction_Recovery_pct', 'quadratic')!;
  const tables = buildDoeScientificTables(fit);

  // Build All Tables ZIP and re-open with JSZip
  const tZip = await buildAllTablesZipBytes(mockStudy, tables, [rec]);
  const loadedT = await JSZip.loadAsync(tZip.bytes);
  const tNames = Object.keys(loadedT.files);
  assert.ok(tNames.some((n) => n.endsWith('.xlsx')), 'Tables ZIP missing Excel .xlsx');
  assert.ok(tNames.some((n) => n.endsWith('.csv')), 'Tables ZIP missing CSV');
  assert.ok(tNames.some((n) => n.endsWith('.pdf')), 'Tables ZIP missing PDF');
  assert.ok(tNames.some((n) => n.endsWith('.tex')), 'Tables ZIP missing LaTeX');
  assert.ok(tNames.some((n) => n.endsWith('.md')), 'Tables ZIP missing Markdown');
  assert.ok(tNames.includes('TABLE_INDEX.md'));
  assert.ok(tNames.includes('manifest.json'));

  // Build All Figures ZIP (SVG + index + captions + manifest in Node)
  const fZip = await buildAllFiguresZipBytes(
    mockStudy,
    seq.slice(0, 3).map((s) => ({
      figureNumber: s.figureNumber,
      id: s.id,
      title: s.title,
      caption: s.caption,
      interpretation: s.interpretation,
      sectionGroup: s.sectionGroup,
      provenance: s.spec.provenance,
      isOriginalReproduction: false,
      renderer: s.spec.renderer,
      sourceLabel: s.sourceLabel,
      analysisLabel: s.analysisLabel,
      svgXml: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/></svg>',
      width: 100,
      height: 100,
    })),
    { includePng300: false, includePng600: false, includePdf: false }
  );
  const loadedF = await JSZip.loadAsync(fZip.bytes);
  const fNames = Object.keys(loadedF.files);
  assert.equal(fNames.filter((n) => n.endsWith('.svg')).length, 3);
  assert.ok(fNames.includes('FIGURE_INDEX.md'));
  assert.ok(fNames.includes('captions_and_metadata.json'));
  assert.ok(fNames.includes('manifest.json'));
});

test('Multi-sheet workbook automatically prepares figures for every plottable worksheet and skips metadata blocks', () => {
  // Broadened summary header detection
  assert.ok(detectSummarySpec('S1', ['Membrane', 'Recovery (%)', 'Recovery_SD']));
  assert.ok(detectSummarySpec('S2', ['pH', 'Mean', 'StdDev']));
  assert.ok(detectSummarySpec('S3', ['Voltage', 'ER (%)', 'SEM (n=3)']));
  assert.ok(detectSummarySpec('S4', ['Time (min)', 'Response', 'Error']));
  assert.equal(detectSummarySpec('S5', ['Assigned', 'Dose', 'Concentration']), undefined);

  const enc = (csv: string, name: string, id: string) =>
    parseCsvBytesToTables(new TextEncoder().encode(csv), 'multi.xlsx', id)[0];

  const tFig3 = {
    ...enc(
      [
        'Membrane,Recovery (%),SD (n = 3)',
        ...Array.from({ length: 12 }, (_, i) => `M${i + 1},${40 + i * 3},${2 + (i % 3)}`),
      ].join('\n'),
      'Fig 3 - Membrane screening',
      'fig3'
    ),
    name: 'Fig 3 - Membrane screening',
  };
  const tFig4 = {
    ...enc(
      [
        'PA/AG ratio,Recovery (%),Recovery_SD',
        '0.5,52,2.1',
        '1.0,68,1.9',
        '1.5,83,2.3',
        '2.0,77,2.0',
        '2.5,65,2.4',
      ].join('\n'),
      'Fig 4 - Membrane composition',
      'fig4'
    ),
    name: 'Fig 4 - Membrane composition',
  };
  const tFig5 = {
    ...enc(
      [
        'Donor pH,Recovery (%),Error',
        '3,45,2.0',
        '5,72,1.8',
        '7,84,2.2',
        '9,61,1.9',
      ].join('\n'),
      'Fig 5 - pH effect',
      'fig5'
    ),
    name: 'Fig 5 - pH effect',
  };
  const tFig6Time = {
    ...enc(
      [
        'Time (min),Recovery (%),SD (n = 3)',
        '5,35,2.1',
        '10,58,1.8',
        '15,74,1.9',
        '20,82,1.6',
        '30,86,1.5',
      ].join('\n'),
      'Fig 6 - Extraction time',
      'fig6'
    ),
    name: 'Fig 6 - Extraction time',
  };
  const tFig8Cal = {
    ...enc(
      [
        'Concentration (ng/mL),Peak Area',
        '1,120',
        '5,590',
        '10,1180',
        '20,2340',
        '50,5900',
        '100,11750',
        '200,23600',
        '500,58900',
      ].join('\n'),
      'Fig 8 - Calibration curve — Block 1',
      'fig8_cal'
    ),
    name: 'Fig 8 - Calibration curve — Block 1',
  };
  const tFig8Meta1 = {
    ...enc(
      ['Parameter,Value', 'Slope,117.8', 'Intercept,4.2'].join('\n'),
      'Fig 8 - Calibration curve — Regression parameters reported in the paper',
      'fig8_meta1'
    ),
    name: 'Fig 8 - Calibration curve — Regression parameters reported in the paper',
  };
  const tFig8Meta2 = {
    ...enc(
      ['Label,Text', 'Equation,y = 117.8x + 4.2', 'R2,0.9999'].join('\n'),
      'Fig 8 - Calibration curve — Equation box shown inside the chart',
      'fig8_meta2'
    ),
    name: 'Fig 8 - Calibration curve — Equation box shown inside the chart',
  };

  assert.equal(isPlottableTable(tFig3), true);
  assert.equal(isPlottableTable(tFig4), true);
  assert.equal(isPlottableTable(tFig5), true);
  assert.equal(isPlottableTable(tFig6Time), true);
  assert.equal(isPlottableTable(tFig8Cal), true);
  assert.equal(isPlottableTable(tFig8Meta1), false);
  assert.equal(isPlottableTable(tFig8Meta2), false);

  const study: StudyProject = {
    id: 'multi_wb_test',
    shortTitle: 'Multi-Sheet Test',
    isBenchmark: false,
    createdAt: '2026-12-23',
    metadata: {
      title: 'Multi-sheet EME workbook',
      authors: 'Test',
      affiliation: '',
      discipline: 'Analytical Chemistry',
      studyDesign: 'Multi-sheet',
      abstract: 'Test',
      keywords: [],
      objectives: [],
      instruments: [],
      independentVars: [],
      dependentVars: [],
      controlledVars: [],
      groups: [],
      statisticalMethods: [],
      equations: [],
      placeholdersFound: [],
      source: 'manual',
    },
    tables: [tFig3, tFig4, tFig5, tFig6Time, tFig8Cal, tFig8Meta1, tFig8Meta2],
    activeTableId: tFig3.id,
    missingSlots: [],
    referenceFigures: [],
    discrepancies: [],
    roleConfig: { covariateCols: [], outcomeCols: [] },
  };

  const seq = generateAllRelevantFiguresAutomatically(study);
  const covered = new Set(seq.map((f) => f.spec.tableId));

  // Every plottable worksheet gets automatically prepared
  assert.ok(covered.has(tFig3.id), 'Fig 3 missing from auto-generated sequence');
  assert.ok(covered.has(tFig4.id), 'Fig 4 missing from auto-generated sequence');
  assert.ok(covered.has(tFig5.id), 'Fig 5 missing from auto-generated sequence');
  assert.ok(covered.has(tFig6Time.id), 'Fig 6 missing from auto-generated sequence');
  assert.ok(covered.has(tFig8Cal.id), 'Fig 8 calibration curve missing from auto-generated sequence');

  // Non-plottable metadata/equation blocks do NOT spam junk charts
  assert.equal(covered.has(tFig8Meta1.id), false);
  assert.equal(covered.has(tFig8Meta2.id), false);

  // Time-series summary sheet generates BOTH ANOVA bar and kinetic fit
  assert.ok(seq.some((f) => f.spec.tableId === tFig6Time.id && f.spec.renderer === 'generic_line_kinetic'));
  // Calibration curve sheet generates calibration renderer
  assert.ok(seq.some((f) => f.spec.tableId === tFig8Cal.id && f.spec.renderer === 'generic_calibration'));
  // Sequential numbering 1..N is contiguous
  seq.forEach((f, idx) => assert.equal(f.figureNumber, idx + 1));

  // Studio recommendations also cover all plottable worksheets
  const studioRecs = recommendChartsForStudy(study);
  const recCovered = new Set(studioRecs.map((r) => r.tableId));
  for (const id of [tFig3.id, tFig4.id, tFig5.id, tFig6Time.id, tFig8Cal.id]) {
    assert.ok(recCovered.has(id), `Studio recommender missed table ${id}`);
  }
});
