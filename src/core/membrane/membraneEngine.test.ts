import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultMembraneLibrary,
  checkFormulationConstraint,
  duplicateFormulation,
  formatDesMolarRatio,
  isDesMolarRatioComplete,
  loadMembraneLibrary,
  matchMembraneLabel,
  parseMembraneMetadataRows,
  PREDEFINED_GEL_ORDER,
  resetPredefinedMembranes,
  resolveMembraneColor,
  saveMembraneLibrary,
  serializeMembranesToCsv,
  sortMembraneLabels,
} from './membraneLibrary';
import {
  adjustPValuesFull,
  brownForsytheTest,
  buildCompactLetterDisplay,
  dunnPostHoc,
  gamesHowellPostHoc,
  pairwiseMannWhitney,
  runMembraneScreening,
  welchAnova,
} from './membraneStats';
import {
  analyseConcentrationEffect,
  autoDetectMembraneMapping,
  buildBatchExtractionTable,
  buildMembraneScientificReport,
  checkMixtureConstraints,
  computeExtractionMetrics,
  fitScheffeModel,
  generateSimplexDesign,
  individualDesirability,
  rankMembranes,
} from './membraneModels';
import { parseCsvBytesToTables, profileColumns } from '../ingest/csvParser';
import type { DataTableAsset, DatasetRow } from '../types';
import type { StorageLike } from '../storage/projectStorage';

function makeMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Predefined 12 Gel Membranes + DES1 + DES3 (verbatim, zero fabricated data)
// ---------------------------------------------------------------------------
test('Predefined library contains exact 12 gel membranes verbatim + DES1 (1:1:1) + DES3 (unassumed ratio)', () => {
  const lib = buildDefaultMembraneLibrary();
  assert.equal(lib.formulations.length, 14);

  const gel = lib.formulations.filter((f) => !f.isDesSystem);
  assert.equal(gel.length, 12);
  assert.deepEqual(
    gel.map((g) => `${g.id}:${g.name}`),
    [
      'M01:AG',
      'M02:AG/AA',
      'M03:AG/CTAB',
      'M04:AG/urea',
      'M05:AG/ST',
      'M06:AG/ST/AA',
      'M07:AG/ST/CTAB',
      'M08:AG/ST/urea',
      'M09:AG/PA',
      'M10:AG/PA/AA',
      'M11:AG/PA/CTAB',
      'M12:AG/PA/urea',
    ]
  );

  // Verify exact family colours aligned with reference figure
  for (let i = 0; i < 4; i++) assert.equal(gel[i].color, '#7cb9cc');
  for (let i = 4; i < 8; i++) assert.equal(gel[i].color, '#a4c0a8');
  for (let i = 8; i < 12; i++) assert.equal(gel[i].color, '#e26b68');

  // Verify no unconfirmed abbreviation expansion and zero fabricated concentrations
  for (const g of gel) {
    assert.equal(g.abbreviationsUnexpanded, true);
    assert.equal(g.totalMembraneConcentration, null);
    assert.equal(g.baseMatrixPercentage, null);
  }

  // DES1 exact stoichiometry 1 : 1 : 1
  const des1 = lib.formulations.find((f) => f.id === 'DES1');
  assert.ok(des1);
  assert.equal(des1.isDesSystem, true);
  assert.equal(isDesMolarRatioComplete(des1), true);
  assert.equal(formatDesMolarRatio(des1), '1 : 1 : 1');
  assert.deepEqual(
    des1.desSpec?.constituents.map((c) => `${c.role}:${c.name}`),
    [
      'HBA:Choline Chloride (ChCl)',
      'HBD:Acrylic Acid',
      'Additional:Acrylamide',
    ]
  );

  // DES3 molar ratio intentionally unassumed (null)
  const des3 = lib.formulations.find((f) => f.id === 'DES3');
  assert.ok(des3);
  assert.equal(des3.isDesSystem, true);
  assert.equal(des3.desSpec?.molarRatioConfigured, false);
  assert.equal(isDesMolarRatioComplete(des3), false);
  assert.equal(formatDesMolarRatio(des3), 'User-configurable (unspecified)');
  assert.deepEqual(
    des3.desSpec?.constituents.map((c) => c.molarPart),
    [null, null, null]
  );
  assert.deepEqual(
    des3.desSpec?.constituents.map((c) => `${c.role}:${c.name}`),
    [
      'HBA:Choline Chloride (ChCl)',
      'HBD:Methacrylic Acid',
      'Additional:Glutamic Acid',
    ]
  );
});

// ---------------------------------------------------------------------------
// 2. Custom DES editing, duplication, persistence, CSV round-trip & reset
// ---------------------------------------------------------------------------
test('Library supports editing DES3 ratio, duplicating, localStorage persistence, CSV export/import & reset', () => {
  const storage = makeMemoryStorage();
  const lib = buildDefaultMembraneLibrary();

  // Edit DES3 ratio to 1:2:1
  const des3 = lib.formulations.find((f) => f.id === 'DES3')!;
  des3.desSpec!.constituents[0].molarPart = 1;
  des3.desSpec!.constituents[1].molarPart = 2;
  des3.desSpec!.constituents[2].molarPart = 1;
  des3.desSpec!.molarRatioConfigured = true;
  assert.equal(formatDesMolarRatio(des3), '1 : 2 : 1');
  assert.equal(isDesMolarRatioComplete(des3), true);

  // Duplicate DES1 into custom DES
  const dup = duplicateFormulation(lib.formulations.find((f) => f.id === 'DES1')!, lib.formulations);
  dup.name = 'DES4-Custom';
  lib.formulations.push(dup);

  assert.equal(saveMembraneLibrary(lib, storage), true);
  const reloaded = loadMembraneLibrary(storage);
  assert.equal(reloaded.formulations.length, 15);
  assert.equal(formatDesMolarRatio(reloaded.formulations.find((f) => f.id === 'DES3')!), '1 : 2 : 1');
  assert.ok(reloaded.formulations.find((f) => f.name === 'DES4-Custom'));

  // CSV serialize & parse round-trip
  const csv = serializeMembranesToCsv(reloaded.formulations);
  const parsedTables = parseCsvBytesToTables(new TextEncoder().encode(csv), 'membranes.csv', 'mem_rt');
  const { imported } = parseMembraneMetadataRows(parsedTables[0].rows, []);
  assert.equal(imported.length, 15);
  const impDes1 = imported.find((f) => f.name === 'DES1');
  assert.ok(impDes1?.isDesSystem);
  assert.equal(formatDesMolarRatio(impDes1!), '1 : 1 : 1');

  // Reset predefined restores DES3 to unassumed while keeping custom DES4-Custom
  const reset = resetPredefinedMembranes(reloaded);
  assert.equal(reset.formulations.length, 15);
  assert.equal(isDesMolarRatioComplete(reset.formulations.find((f) => f.id === 'DES3')!), false);
  assert.ok(reset.formulations.find((f) => f.name === 'DES4-Custom'));

  // Label matching & canonical sort order
  assert.equal(matchMembraneLabel('ag / pa / urea', reset.formulations)?.id, 'M12');
  assert.equal(resolveMembraneColor('AG/ST/AA', reset.formulations, 0), '#a4c0a8');
  const shuffled = ['DES3', 'AG/PA/urea', 'AG', 'DES1', 'AG/ST'];
  assert.deepEqual(sortMembraneLabels(shuffled, reset.formulations), [
    'AG',
    'AG/ST',
    'AG/PA/urea',
    'DES1',
    'DES3',
  ]);
  assert.equal(PREDEFINED_GEL_ORDER.length, 12);
});

// ---------------------------------------------------------------------------
// 3. Optional composition sum constraint validator
// ---------------------------------------------------------------------------
test('Optional formulation composition constraint validates only when enabled', () => {
  const lib = buildDefaultMembraneLibrary();
  const m12 = structuredClone(lib.formulations.find((f) => f.id === 'M12')!);
  assert.equal(checkFormulationConstraint(m12).status, 'unchecked');

  m12.compositionConstraint = { enabled: true, targetTotal: 100, unit: '% w/w', tolerance: 0.5 };
  assert.equal(checkFormulationConstraint(m12).status, 'incomplete');

  m12.constituents[0].percentage = 60;
  m12.constituents[1].percentage = 25;
  m12.constituents[2].percentage = 15;
  assert.equal(checkFormulationConstraint(m12).status, 'valid');

  m12.constituents[2].percentage = 22;
  assert.equal(checkFormulationConstraint(m12).status, 'violation');
});

// ---------------------------------------------------------------------------
// 4. Multiplicity corrections (Bonferroni, Holm, BH-FDR)
// ---------------------------------------------------------------------------
test('adjustPValuesFull matches exact Bonferroni, Holm–Bonferroni, and Benjamini–Hochberg values', () => {
  const p = [0.005, 0.011, 0.04, 0.25];
  const bonf = adjustPValuesFull(p, 'bonferroni');
  assert.ok(Math.abs(bonf[0] - 0.02) < 1e-12);
  assert.ok(Math.abs(bonf[1] - 0.044) < 1e-12);
  assert.ok(Math.abs(bonf[2] - 0.16) < 1e-12);
  assert.ok(Math.abs(bonf[3] - 1.0) < 1e-12);

  const holm = adjustPValuesFull(p, 'holm');
  assert.ok(Math.abs(holm[0] - 0.02) < 1e-12);
  assert.ok(Math.abs(holm[1] - 0.033) < 1e-12);
  assert.ok(Math.abs(holm[2] - 0.08) < 1e-12);
  assert.ok(Math.abs(holm[3] - 0.25) < 1e-12);

  const bh = adjustPValuesFull(p, 'bh');
  assert.ok(Math.abs(bh[0] - 0.02) < 1e-12);
  assert.ok(Math.abs(bh[1] - 0.022) < 1e-12);
  assert.ok(Math.abs(bh[2] - 0.05333333333333334) < 1e-12);
  assert.ok(Math.abs(bh[3] - 0.25) < 1e-12);

  const none = adjustPValuesFull(p, 'none');
  assert.deepEqual(none, p);
});

// ---------------------------------------------------------------------------
// 5. Brown–Forsythe, Welch ANOVA, Games–Howell, Dunn (w/ ties) & Mann–Whitney
// ---------------------------------------------------------------------------
test('Brown–Forsythe, Welch ANOVA, Games–Howell, Dunn (with ties) and Mann–Whitney compute accurate statistics', () => {
  // Known heteroscedastic groups
  const g1 = [10, 11, 10.5, 10.2, 10.8]; // tight variance
  const g2 = [20, 35, 5, 42, 12];        // huge variance
  const g3 = [50, 51, 50.4, 49.8, 50.6]; // tight variance, high mean

  const bf = brownForsytheTest([g1, g2, g3], 'median', 0.05);
  assert.ok(bf);
  assert.equal(bf.homoscedastic, false);
  assert.ok(bf.varianceRatio > 50);

  const w = welchAnova([g1, g2, g3]);
  assert.ok(w);
  assert.equal(w.df1, 2);
  assert.ok(w.F > 500);
  assert.ok(w.p < 1e-6);

  const gh = gamesHowellPostHoc(
    [
      { label: 'A', values: g1 },
      { label: 'B', values: g2 },
      { label: 'C', values: g3 },
    ],
    'holm'
  );
  assert.equal(gh.length, 3);
  const ac = gh.find((r) => r.labelA === 'A' && r.labelB === 'C')!;
  assert.equal(ac.sig05, true);

  // Dunn's test with ties
  const dunn = dunnPostHoc(
    [
      { label: 'G1', values: [10, 10, 12, 14] },
      { label: 'G2', values: [14, 15, 16, 16] },
      { label: 'G3', values: [30, 32, 35, 35] },
    ],
    'holm'
  );
  assert.equal(dunn.length, 3);
  const g1g3 = dunn.find((r) => r.labelA === 'G1' && r.labelB === 'G3')!;
  assert.equal(g1g3.significant, true);
  assert.ok(g1g3.z < -2.5);

  const mw = pairwiseMannWhitney(
    [
      { label: 'G1', values: [10, 11, 12, 13] },
      { label: 'G2', values: [40, 41, 42, 43] },
    ],
    'none'
  );
  assert.equal(mw.length, 1);
  assert.equal(mw[0].Umin, 0);
  assert.ok(mw[0].rawP < 0.05);
});

// ---------------------------------------------------------------------------
// 6. Assumption-guided screening recommendation & k > 12 clamp disclosure
// ---------------------------------------------------------------------------
test('runMembraneScreening selects ANOVA/Welch/Kruskal-Wallis based on assumptions and warns for k > 12', () => {
  // Normal + homoscedastic → anova_tukey
  const normalRes = runMembraneScreening({
    groupCol: 'Membrane',
    responseCol: 'Recovery',
    groups: [
      { label: 'AG', values: [49, 50, 51, 52], rowIndices: [1, 2, 3, 4], color: '#7cb9cc', isDes: false },
      { label: 'AG/ST', values: [59, 60, 61, 62], rowIndices: [5, 6, 7, 8], color: '#a4c0a8', isDes: false },
      { label: 'AG/PA', values: [79, 80, 81, 82], rowIndices: [9, 10, 11, 12], color: '#e26b68', isDes: false },
    ],
  });
  assert.equal(normalRes.recommendedMode, 'anova_tukey');
  assert.equal(normalRes.highestMeanGroup, 'AG/PA');

  // Strongly non-normal (severe outlier skew) → kw_dunn
  const nonNormRes = runMembraneScreening({
    groupCol: 'Membrane',
    responseCol: 'Recovery',
    groups: [
      { label: 'AG', values: [10, 10.1, 10.2, 10.3, 10.4, 95], rowIndices: [1, 2, 3, 4, 5, 6], color: '#7cb9cc', isDes: false },
      { label: 'AG/PA', values: [60, 61, 62, 63, 64, 65], rowIndices: [7, 8, 9, 10, 11, 12], color: '#e26b68', isDes: false },
    ],
  });
  assert.equal(nonNormRes.recommendedMode, 'kw_dunn');

  // Heteroscedastic normal → welch_gh
  const heteroRes = runMembraneScreening({
    groupCol: 'Membrane',
    responseCol: 'Recovery',
    groups: [
      { label: 'AG', values: [49.8, 50.0, 50.2, 50.4], rowIndices: [1, 2, 3, 4], color: '#7cb9cc', isDes: false },
      { label: 'AG/PA', values: [60, 70, 80, 90], rowIndices: [5, 6, 7, 8], color: '#e26b68', isDes: false },
    ],
  });
  assert.equal(heteroRes.recommendedMode, 'welch_gh');

  // k = 14 formulations triggers explicit q_crit clamp warning
  const k14Groups = Array.from({ length: 14 }, (_, i) => ({
    label: `M${i + 1}`,
    values: [30 + i * 3, 31 + i * 3, 32 + i * 3],
    rowIndices: [i * 3 + 1, i * 3 + 2, i * 3 + 3],
    color: '#7cb9cc',
    isDes: i >= 12,
  }));
  const k14 = runMembraneScreening({
    groupCol: 'Membrane',
    responseCol: 'Recovery',
    groups: k14Groups,
  });
  assert.ok(k14.warnings.some((w) => w.includes('k = 12')));

  // CLD for >26 groups uses double-letter fallback cleanly
  const k28Loc = Array.from({ length: 28 }, (_, i) => 100 - i);
  const k28Sig = Array.from({ length: 28 }, (_, i) =>
    Array.from({ length: 28 }, (_, j) => i !== j)
  );
  const clds = buildCompactLetterDisplay(k28Loc, k28Sig);
  assert.equal(clds.length, 28);
  assert.equal(clds[0], 'a');
  assert.equal(clds[26], 'aa');
});

// ---------------------------------------------------------------------------
// 7. Extraction Recovery (%) & Enrichment Factor — strict missing-volume guard
// ---------------------------------------------------------------------------
test('computeExtractionMetrics handles conc+vol, amount, molar conversion, and blocks ER% without volumes', () => {
  // Valid conc + vol: C0=10 µg/mL, Ca=160 µg/mL, V0=4 mL, Va=200 µL -> EF=16, EF_max=20, ER=80%
  const ok = computeExtractionMetrics({
    mode: 'conc_volume',
    cInitial: 10,
    cInitialUnit: 'µg/mL',
    cAcceptor: 160,
    cAcceptorUnit: 'µg/mL',
    vDonor: 4,
    vDonorUnit: 'mL',
    vAcceptor: 200,
    vAcceptorUnit: 'µL',
  });
  assert.equal(ok.errors.length, 0);
  assert.ok(Math.abs(ok.enrichmentFactor! - 16) < 1e-12);
  assert.ok(Math.abs(ok.maxTheoreticalEf! - 20) < 1e-12);
  assert.ok(Math.abs(ok.recoveryPct! - 80) < 1e-12);

  // Missing acceptor volume -> EF computed, ER% strictly null with warning!
  const noVol = computeExtractionMetrics({
    mode: 'conc_volume',
    cInitial: 10,
    cInitialUnit: 'µg/mL',
    cAcceptor: 50,
    cAcceptorUnit: 'µg/mL',
    vDonor: 4,
    vDonorUnit: 'mL',
    vAcceptor: null,
    vAcceptorUnit: 'µL',
  });
  assert.ok(Math.abs(noVol.enrichmentFactor! - 5) < 1e-12);
  assert.equal(noVol.recoveryPct, null);
  assert.ok(noVol.warnings.some((w) => w.includes('NOT computed')));

  // Dimensional mismatch without molar mass -> error
  const mismatch = computeExtractionMetrics({
    mode: 'conc_volume',
    cInitial: 10,
    cInitialUnit: 'µg/mL',
    cAcceptor: 1,
    cAcceptorUnit: 'mM',
  });
  assert.ok(mismatch.errors.some((e) => e.includes('Dimensional mismatch')));
  assert.equal(mismatch.enrichmentFactor, null);

  // Dimensional conversion with molar mass (M = 200 g/mol): 100 µM = 20 mg/L = 20 µg/mL
  const conv = computeExtractionMetrics({
    mode: 'conc_volume',
    cInitial: 10,
    cInitialUnit: 'µg/mL',
    cAcceptor: 100,
    cAcceptorUnit: 'µM',
    vDonor: 2,
    vDonorUnit: 'mL',
    vAcceptor: 500,
    vAcceptorUnit: 'µL',
    molarMassGPerMol: 200,
  });
  assert.equal(conv.errors.length, 0);
  assert.ok(Math.abs(conv.enrichmentFactor! - 2) < 1e-12);
  assert.ok(Math.abs(conv.recoveryPct! - 50) < 1e-12);

  // Direct amount mode: 42 µg / 0.05 mg = 84%
  const amt = computeExtractionMetrics({
    mode: 'amount',
    nInitial: 0.05,
    nInitialUnit: 'mg',
    nExtracted: 42,
    nExtractedUnit: 'µg',
  });
  assert.equal(amt.errors.length, 0);
  assert.ok(Math.abs(amt.recoveryPct! - 84) < 1e-12);

  // Batch table derivation preserves raw columns and appends Calc_EF & Calc_Recovery (%)
  const srcRows: DatasetRow[] = [
    { __rowIndex: 1, Run: 1, C0: 10, Ca: 80, V0: 4, Va: 200 },
    { __rowIndex: 2, Run: 2, C0: 10, Ca: 160, V0: 4, Va: 200 },
  ];
  const src: DataTableAsset = {
    id: 't1',
    name: 'BatchTest',
    fileName: 'batch.csv',
    provenance: 'raw',
    description: '',
    mappedTargets: [],
    columns: ['Run', 'C0', 'Ca', 'V0', 'Va'],
    rows: srcRows,
    profiles: profileColumns(['Run', 'C0', 'Ca', 'V0', 'Va'], srcRows),
  };
  const batch = buildBatchExtractionTable({
    sourceTable: src,
    cInitialCol: 'C0',
    cInitialUnit: 'µg/mL',
    cAcceptorCol: 'Ca',
    cAcceptorUnit: 'µg/mL',
    vDonorCol: 'V0',
    vDonorUnit: 'mL',
    vAcceptorCol: 'Va',
    vAcceptorUnit: 'µL',
  });
  assert.equal(batch.computedEf, 2);
  assert.equal(batch.computedEr, 2);
  assert.equal(batch.table.rows[0]['Calc_Recovery (%)'], 40);
  assert.equal(batch.table.rows[1]['Calc_Recovery (%)'], 80);
});

// ---------------------------------------------------------------------------
// 8. Total Membrane Percentage regression, PRESS Pred R² & over-concentration decline
// ---------------------------------------------------------------------------
test('analyseConcentrationEffect fits exact quadratic peak, separates observed vs predicted, detects over-conc. decline', () => {
  // Exact curve y = 90 - 20*(x - 2.1)^2 across levels [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5] with tiny symmetric replicate noise
  const levels = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5];
  const obs: { x: number; y: number; rowIndex: number }[] = [];
  let r = 1;
  for (const x of levels) {
    const base = 90 - 20 * (x - 2.1) ** 2;
    for (const d of [-0.4, 0, 0.4]) {
      obs.push({ x, y: base + d, rowIndex: r++ });
    }
  }
  const res = analyseConcentrationEffect({
    obs,
    xCol: 'Total_Membrane_%',
    yCol: 'Recovery_%',
    unit: '% w/v',
  });
  assert.ok(res);
  assert.equal(res.observedBest.x, 2.0);
  assert.equal(res.observedBest.isHighestTested, false);
  assert.equal(res.overConcentrationDetected, true);
  assert.ok(res.overConcentrationNote?.includes('Highest concentration is NOT optimal'));

  const quad = res.models.find((m) => m.kind === 'quadratic')!;
  assert.ok(quad);
  assert.ok(Math.abs(quad.predictedOptimumX - 2.1) < 1e-6);
  assert.ok(Math.abs(quad.predictedOptimumY - 90) < 1e-6);
  assert.ok(quad.r2 > 0.999);
  assert.ok(quad.predR2 !== null && quad.predR2 > 0.998);
  assert.equal(quad.optimumIsBoundary, false);
});

// ---------------------------------------------------------------------------
// 9. Strict Mixture Constraint Validator, Simplex Generator & Scheffé Models
// ---------------------------------------------------------------------------
test('Mixture engine rejects unconstrained data, generates blank Simplex designs, and fits exact Scheffé polynomials', () => {
  // Reject unconstrained rows (sums vary: 60, 80, 120)
  const badRows: DatasetRow[] = [
    { __rowIndex: 1, AG: 20, PA: 20, urea: 20, Recovery: 50 },
    { __rowIndex: 2, AG: 40, PA: 20, urea: 20, Recovery: 60 },
    { __rowIndex: 3, AG: 50, PA: 40, urea: 30, Recovery: 70 },
  ];
  const badCheck = checkMixtureConstraints(badRows, ['AG', 'PA', 'urea']);
  assert.equal(badCheck.valid, false);
  const badFit = fitScheffeModel({
    rows: badRows,
    componentCols: ['AG', 'PA', 'urea'],
    responseCol: 'Recovery',
    order: 'linear',
  });
  assert.equal(badFit.fit, null);
  assert.ok(badFit.error?.includes('Mixture constraint violated'));

  // Reject negative values
  const negRows: DatasetRow[] = [
    { __rowIndex: 1, AG: 110, PA: -10, urea: 0, Recovery: 50 },
    { __rowIndex: 2, AG: 50, PA: 50, urea: 0, Recovery: 60 },
    { __rowIndex: 3, AG: 0, PA: 50, urea: 50, Recovery: 70 },
  ];
  assert.equal(checkMixtureConstraints(negRows, ['AG', 'PA', 'urea'], 100, 0.1).valid, false);

  // Simplex-Lattice {3, 2} generator leaves response cells strictly null
  const design = generateSimplexDesign({
    designKind: 'simplex_lattice',
    components: ['AG', 'PA', 'urea'],
    degree: 2,
    total: 100,
    augmentAxial: true,
    responseName: 'Recovery (%)',
  });
  assert.equal(design.rows.length, 10); // 3 vertices + 3 binary + 1 centroid + 3 axial
  for (const row of design.rows) {
    assert.equal(row['Recovery (%)'], null);
    const s = (row.AG as number) + (row.PA as number) + (row.urea as number);
    assert.ok(Math.abs(s - 100) < 0.01);
  }

  // Fit exact Scheffé Special Cubic on populated simplex design
  // y = 50*x1 + 60*x2 + 40*x3 + 80*x1*x2 + 40*x1*x3 + 20*x2*x3 + 120*x1*x2*x3
  const populated: DatasetRow[] = design.rows.map((row) => {
    const x1 = (row.AG as number) / 100;
    const x2 = (row.PA as number) / 100;
    const x3 = (row.urea as number) / 100;
    const y =
      50 * x1 + 60 * x2 + 40 * x3 + 80 * x1 * x2 + 40 * x1 * x3 + 20 * x2 * x3 + 120 * x1 * x2 * x3;
    return { ...row, 'Recovery (%)': y };
  });
  const fitRes = fitScheffeModel({
    rows: populated,
    componentCols: ['AG', 'PA', 'urea'],
    responseCol: 'Recovery (%)',
    order: 'special_cubic',
  });
  assert.ok(fitRes.fit);
  assert.ok(Math.abs(fitRes.fit.r2 - 1) < 1e-10);
  const expectedBetas = [50, 60, 40, 80, 40, 20, 120];
  fitRes.fit.terms.forEach((t, i) => {
    assert.ok(Math.abs(t.beta - expectedBetas[i]) < 1e-3, `Term ${t.label}: got ${t.beta}`);
  });
});

// ---------------------------------------------------------------------------
// 10. Multi-response ranking penalizes high-recovery / poor-RSD formulation
// ---------------------------------------------------------------------------
test('rankMembranes computes exact Derringer–Suich D, Pareto frontier, and penalizes high RSD%', () => {
  assert.ok(Math.abs(individualDesirability(75, 'maximize', 50, 100) - 0.5) < 1e-12);
  assert.ok(Math.abs(individualDesirability(5, 'minimize', 0, 20) - 0.75) < 1e-12);

  const lib = buildDefaultMembraneLibrary();
  const rows: DatasetRow[] = [
    // M_HighNoisy: mean ~90, huge SD/RSD (~18%)
    { __rowIndex: 1, Membrane: 'AG/AA', Recovery: 72, EF: 18 },
    { __rowIndex: 2, Membrane: 'AG/AA', Recovery: 108, EF: 18 },
    { __rowIndex: 3, Membrane: 'AG/AA', Recovery: 90, EF: 18 },
    // M_Balanced: mean 86, very tight SD/RSD (~1.2%)
    { __rowIndex: 4, Membrane: 'AG/PA/urea', Recovery: 85, EF: 17.5 },
    { __rowIndex: 5, Membrane: 'AG/PA/urea', Recovery: 86, EF: 17.6 },
    { __rowIndex: 6, Membrane: 'AG/PA/urea', Recovery: 87, EF: 17.4 },
    // M_Low: mean 40, moderate RSD (~5%)
    { __rowIndex: 7, Membrane: 'AG/CTAB', Recovery: 38, EF: 8 },
    { __rowIndex: 8, Membrane: 'AG/CTAB', Recovery: 40, EF: 8 },
    { __rowIndex: 9, Membrane: 'AG/CTAB', Recovery: 42, EF: 8 },
  ];

  const ranked = rankMembranes({
    rows,
    groupCol: 'Membrane',
    library: lib.formulations,
    criteria: [
      { id: 'rec_m', column: 'Recovery', label: 'Recovery (mean)', metric: 'mean', goal: 'maximize', weight: 2, enabled: true },
      { id: 'rec_r', column: 'Recovery', label: 'Recovery RSD%', metric: 'rsd', goal: 'minimize', weight: 3, enabled: true },
      { id: 'ef_m', column: 'EF', label: 'EF (mean)', metric: 'mean', goal: 'maximize', weight: 1, enabled: true },
    ],
  });
  assert.ok(ranked);
  assert.equal(ranked.rows[0].label, 'AG/PA/urea'); // beats noisy AG/AA!
  assert.equal(ranked.rows[0].isParetoOptimal, true);
  const noisy = ranked.rows.find((r) => r.label === 'AG/AA')!;
  assert.equal(noisy.isParetoOptimal, true); // non-dominated on mean recovery
  assert.equal(noisy.compositeDesirability, 0); // worst RSD bound => d=0
  const low = ranked.rows.find((r) => r.label === 'AG/CTAB')!;
  assert.equal(low.isParetoOptimal, false); // dominated by AG/PA/urea
});

// ---------------------------------------------------------------------------
// 11. Auto-detect mapping & 4-part scientific report separates predicted vs confirmed
// ---------------------------------------------------------------------------
test('autoDetectMembraneMapping and buildMembraneScientificReport separate observed, predicted, and validated optima', () => {
  const rows: DatasetRow[] = [
    { __rowIndex: 1, Membrane_Name: 'AG', Total_Membrane_Pct: 1.0, DES_Conc: 2.0, 'Recovery (%)': 52, EF: 10 },
    { __rowIndex: 2, Membrane_Name: 'AG/PA/urea', Total_Membrane_Pct: 2.0, DES_Conc: 4.0, 'Recovery (%)': 84, EF: 16 },
  ];
  const cols = ['Membrane_Name', 'Total_Membrane_Pct', 'DES_Conc', 'Recovery (%)', 'EF'];
  const tbl: DataTableAsset = {
    id: 'auto1',
    name: 'AutoDetect',
    fileName: 'a.xlsx',
    provenance: 'raw',
    description: '',
    mappedTargets: [],
    columns: cols,
    rows,
    profiles: profileColumns(cols, rows),
  };
  const map = autoDetectMembraneMapping(tbl);
  assert.equal(map.membraneCol, 'Membrane_Name');
  assert.equal(map.membraneConcCol, 'Total_Membrane_Pct');
  assert.equal(map.desConcCol, 'DES_Conc');
  assert.equal(map.recoveryCol, 'Recovery (%)');
  assert.equal(map.efCol, 'EF');

  const lib = buildDefaultMembraneLibrary();
  const pendingReport = buildMembraneScientificReport({
    projectTitle: 'EME Audit',
    datasetName: 'AutoDetect',
    library: lib.formulations,
    workspace: { selectedMembraneId: 'M12', columnMapping: map },
    screening: null,
    concAnalysis: null,
    desConcAnalysis: null,
    ranking: null,
    scheffeFit: null,
  });
  assert.ok(pendingReport.markdown.includes('## A. Membrane Screening'));
  assert.ok(pendingReport.markdown.includes('## B. Composition Optimisation'));
  assert.ok(pendingReport.markdown.includes('## C. Final Selected Membrane'));
  assert.ok(pendingReport.markdown.includes('## D. Scientific Validation'));
  assert.ok(pendingReport.markdown.includes('Pending laboratory confirmation'));
  assert.ok(pendingReport.markdown.includes('AG/PA/urea'));

  const confirmedReport = buildMembraneScientificReport({
    projectTitle: 'EME Audit',
    datasetName: 'AutoDetect',
    library: lib.formulations,
    workspace: {
      selectedMembraneId: 'M12',
      columnMapping: map,
      validationRecord: {
        validatedMembraneId: 'M12',
        validatedMembraneName: 'AG/PA/urea',
        experimentDate: '2026-05-01',
        observedRecovery: 83.4,
        observedRecoverySd: 1.9,
        observedEf: 16.7,
        observedRsd: 2.28,
        replicateN: 5,
      },
    },
    screening: null,
    concAnalysis: null,
    desConcAnalysis: null,
    ranking: null,
    scheffeFit: null,
  });
  assert.ok(confirmedReport.markdown.includes('Confirmed on 2026-05-01'));
  assert.ok(confirmedReport.markdown.includes('83.40%'));
});
