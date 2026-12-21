/**
 * Predefined Experimental Membrane Library & Persistent Storage.
 *
 * Preserves the exact 12 gel-based membrane names (M01–M12) without expanding
 * abbreviations without user confirmation, plus separate predefined entries for:
 *  - DES1: Choline Chloride (ChCl) : Acrylic Acid : Acrylamide = 1 : 1 : 1
 *  - DES3: Choline Chloride (ChCl) : Methacrylic Acid : Glutamic Acid (editable molar ratio; NOT assumed)
 *
 * Zero fabricated experimental performance measurements are embedded.
 */

import type { StorageLike } from '../storage/projectStorage';
import type {
  CustomMembraneFamily,
  MembraneFormulation,
  MembraneLibraryStore,
} from './types';

export const MEMBRANE_LIBRARY_STORAGE_KEY = 'veristat_membrane_library_v1';

/** Colour palette directly aligned with the 3 gel-based membrane families + DES families */
export const PREDEFINED_MEMBRANE_FAMILIES: CustomMembraneFamily[] = [
  {
    id: 'gel_ag',
    label: 'AG-based Gel Membranes',
    labelFa: 'غشاهای ژلی بر پایه AG',
    color: '#7cb9cc',
    description: 'Predefined gel-based formulations M01–M04 (AG series; abbreviations preserved verbatim).',
    isPredefined: true,
  },
  {
    id: 'gel_ag_st',
    label: 'AG/ST-based Gel Membranes',
    labelFa: 'غشاهای ژلی بر پایه AG/ST',
    color: '#a4c0a8',
    description: 'Predefined gel-based formulations M05–M08 (AG/ST series; abbreviations preserved verbatim).',
    isPredefined: true,
  },
  {
    id: 'gel_ag_pa',
    label: 'AG/PA-based Gel Membranes',
    labelFa: 'غشاهای ژلی بر پایه AG/PA',
    color: '#e26b68',
    description: 'Predefined gel-based formulations M09–M12 (AG/PA series; abbreviations preserved verbatim).',
    isPredefined: true,
  },
  {
    id: 'des_modified',
    label: 'DES-Modified Membranes',
    labelFa: 'غشاهای اصلاح‌شده با DES',
    color: '#4674a6',
    description: 'Deep Eutectic Solvent (DES1, DES3, and user-defined DES) membrane systems.',
    isPredefined: true,
  },
  {
    id: 'polymer_modified',
    label: 'Polymer-Modified Membranes',
    labelFa: 'غشاهای اصلاح‌شده با پلیمر',
    color: '#c98a4b',
    description: 'User-defined polymer-modified membrane formulations.',
    isPredefined: true,
  },
];

const STAMP = '2026-01-01T00:00:00.000Z';

function makeGelEntry(
  id: string,
  name: string,
  family: 'gel_ag' | 'gel_ag_st' | 'gel_ag_pa',
  baseMatrix: string,
  color: string,
  tokens: { name: string; role: 'base_matrix' | 'co_polymer' | 'additive' | 'surfactant' }[]
): MembraneFormulation {
  return {
    id,
    name,
    family,
    isPredefined: true,
    isDesSystem: false,
    baseMatrix,
    baseMatrixPercentage: null,
    baseMatrixUnit: '% w/v',
    constituents: tokens.map((t, i) => ({
      id: `${id}_c${i + 1}`,
      name: t.name,
      role: t.role,
      concentration: null,
      concentrationUnit: '% w/v',
      percentage: null,
      percentageBasis: '% w/w',
    })),
    totalMembraneConcentration: null,
    totalMembraneUnit: '% w/v',
    preparationMethod: '',
    preparationDate: '',
    notes: 'Predefined experimental formulation. Abbreviations preserved verbatim without assumed expansion.',
    associatedAnalyte: '',
    color,
    abbreviationsUnexpanded: true,
    createdAt: STAMP,
    updatedAt: STAMP,
  };
}

/** Exact 12 experimentally investigated gel-based membranes + DES1 & DES3 */
export function buildPredefinedMembranes(): MembraneFormulation[] {
  return [
    // AG family (M01–M04) — sky/steel cyan (#7cb9cc)
    makeGelEntry('M01', 'AG', 'gel_ag', 'AG', '#7cb9cc', [
      { name: 'AG', role: 'base_matrix' },
    ]),
    makeGelEntry('M02', 'AG/AA', 'gel_ag', 'AG', '#7cb9cc', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'AA', role: 'additive' },
    ]),
    makeGelEntry('M03', 'AG/CTAB', 'gel_ag', 'AG', '#7cb9cc', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'CTAB', role: 'surfactant' },
    ]),
    makeGelEntry('M04', 'AG/urea', 'gel_ag', 'AG', '#7cb9cc', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'urea', role: 'additive' },
    ]),

    // AG/ST family (M05–M08) — sage green (#a4c0a8)
    makeGelEntry('M05', 'AG/ST', 'gel_ag_st', 'AG/ST', '#a4c0a8', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'ST', role: 'co_polymer' },
    ]),
    makeGelEntry('M06', 'AG/ST/AA', 'gel_ag_st', 'AG/ST', '#a4c0a8', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'ST', role: 'co_polymer' },
      { name: 'AA', role: 'additive' },
    ]),
    makeGelEntry('M07', 'AG/ST/CTAB', 'gel_ag_st', 'AG/ST', '#a4c0a8', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'ST', role: 'co_polymer' },
      { name: 'CTAB', role: 'surfactant' },
    ]),
    makeGelEntry('M08', 'AG/ST/urea', 'gel_ag_st', 'AG/ST', '#a4c0a8', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'ST', role: 'co_polymer' },
      { name: 'urea', role: 'additive' },
    ]),

    // AG/PA family (M09–M12) — coral red (#e26b68)
    makeGelEntry('M09', 'AG/PA', 'gel_ag_pa', 'AG/PA', '#e26b68', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'PA', role: 'co_polymer' },
    ]),
    makeGelEntry('M10', 'AG/PA/AA', 'gel_ag_pa', 'AG/PA', '#e26b68', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'PA', role: 'co_polymer' },
      { name: 'AA', role: 'additive' },
    ]),
    makeGelEntry('M11', 'AG/PA/CTAB', 'gel_ag_pa', 'AG/PA', '#e26b68', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'PA', role: 'co_polymer' },
      { name: 'CTAB', role: 'surfactant' },
    ]),
    makeGelEntry('M12', 'AG/PA/urea', 'gel_ag_pa', 'AG/PA', '#e26b68', [
      { name: 'AG', role: 'base_matrix' },
      { name: 'PA', role: 'co_polymer' },
      { name: 'urea', role: 'additive' },
    ]),

    // DES1 — ChCl : Acrylic Acid : Acrylamide (1 : 1 : 1)
    {
      id: 'DES1',
      name: 'DES1',
      family: 'des_modified',
      isPredefined: true,
      isDesSystem: true,
      baseMatrix: '',
      baseMatrixPercentage: null,
      baseMatrixUnit: '% w/v',
      constituents: [
        {
          id: 'DES1_c1',
          name: 'Choline Chloride (ChCl)',
          role: 'hba',
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w',
        },
        {
          id: 'DES1_c2',
          name: 'Acrylic Acid',
          role: 'hbd',
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w',
        },
        {
          id: 'DES1_c3',
          name: 'Acrylamide',
          role: 'des_component',
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w',
        },
      ],
      desSpec: {
        desCode: 'DES1',
        constituents: [
          { id: 'DES1_d1', name: 'Choline Chloride (ChCl)', role: 'HBA', molarPart: 1 },
          { id: 'DES1_d2', name: 'Acrylic Acid', role: 'HBD', molarPart: 1 },
          { id: 'DES1_d3', name: 'Acrylamide', role: 'Additional', molarPart: 1 },
        ],
        molarRatioConfigured: true,
        preparationConditions: '',
        desConcentration: null,
        desConcentrationUnit: '% w/v',
        desPercentageInMembrane: null,
      },
      totalMembraneConcentration: null,
      totalMembraneUnit: '% w/v',
      preparationMethod: '',
      preparationDate: '',
      notes: 'Predefined ternary Deep Eutectic Solvent system (ChCl : Acrylic Acid : Acrylamide, molar ratio 1 : 1 : 1).',
      associatedAnalyte: '',
      color: '#4674a6',
      abbreviationsUnexpanded: false,
      createdAt: STAMP,
      updatedAt: STAMP,
    },

    // DES3 — ChCl : Methacrylic Acid : Glutamic Acid (molar ratio intentionally user-configurable, NOT assumed!)
    {
      id: 'DES3',
      name: 'DES3',
      family: 'des_modified',
      isPredefined: true,
      isDesSystem: true,
      baseMatrix: '',
      baseMatrixPercentage: null,
      baseMatrixUnit: '% w/v',
      constituents: [
        {
          id: 'DES3_c1',
          name: 'Choline Chloride (ChCl)',
          role: 'hba',
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w',
        },
        {
          id: 'DES3_c2',
          name: 'Methacrylic Acid',
          role: 'hbd',
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w',
        },
        {
          id: 'DES3_c3',
          name: 'Glutamic Acid',
          role: 'des_component',
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w',
        },
      ],
      desSpec: {
        desCode: 'DES3',
        constituents: [
          { id: 'DES3_d1', name: 'Choline Chloride (ChCl)', role: 'HBA', molarPart: null },
          { id: 'DES3_d2', name: 'Methacrylic Acid', role: 'HBD', molarPart: null },
          { id: 'DES3_d3', name: 'Glutamic Acid', role: 'Additional', molarPart: null },
        ],
        molarRatioConfigured: false,
        molarRatioNote: 'Exact molar ratio is user-configurable and intentionally not assumed.',
        preparationConditions: '',
        desConcentration: null,
        desConcentrationUnit: '% w/v',
        desPercentageInMembrane: null,
      },
      totalMembraneConcentration: null,
      totalMembraneUnit: '% w/v',
      preparationMethod: '',
      preparationDate: '',
      notes: 'Predefined ternary Deep Eutectic Solvent system (ChCl : Methacrylic Acid : Glutamic Acid). Define the exact experimental molar ratio before reporting.',
      associatedAnalyte: '',
      color: '#7c5ea8',
      abbreviationsUnexpanded: false,
      createdAt: STAMP,
      updatedAt: STAMP,
    },
  ];
}

export function buildDefaultMembraneLibrary(): MembraneLibraryStore {
  return {
    version: 1,
    formulations: buildPredefinedMembranes(),
    families: PREDEFINED_MEMBRANE_FAMILIES.map((f) => ({ ...f })),
  };
}

/** Canonical display order for the 12 predefined gel membranes */
export const PREDEFINED_GEL_ORDER = [
  'AG',
  'AG/AA',
  'AG/CTAB',
  'AG/urea',
  'AG/ST',
  'AG/ST/AA',
  'AG/ST/CTAB',
  'AG/ST/urea',
  'AG/PA',
  'AG/PA/AA',
  'AG/PA/CTAB',
  'AG/PA/urea',
] as const;

export function formatDesMolarRatio(m: MembraneFormulation): string {
  if (!m.desSpec || m.desSpec.constituents.length === 0) return '—';
  const parts = m.desSpec.constituents.map((c) =>
    c.molarPart !== null && Number.isFinite(c.molarPart) && c.molarPart > 0
      ? String(c.molarPart)
      : '?'
  );
  if (parts.every((p) => p === '?')) return 'User-configurable (unspecified)';
  return parts.join(' : ');
}

export function isDesMolarRatioComplete(m: MembraneFormulation): boolean {
  if (!m.desSpec || m.desSpec.constituents.length === 0) return false;
  return m.desSpec.constituents.every(
    (c) => c.molarPart !== null && Number.isFinite(c.molarPart) && c.molarPart > 0
  );
}

/** Validate optional user-defined composition sum constraint (only when enabled!) */
export function checkFormulationConstraint(m: MembraneFormulation): {
  status: 'unchecked' | 'valid' | 'incomplete' | 'violation';
  sum: number;
  message: string;
} {
  const c = m.compositionConstraint;
  if (!c || !c.enabled) {
    return {
      status: 'unchecked',
      sum: NaN,
      message: 'No composition sum constraint active (independent concentrations allowed).',
    };
  }
  const vals = m.constituents
    .map((item) => item.percentage)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (vals.length === 0) {
    return {
      status: 'incomplete',
      sum: 0,
      message: `Constraint enabled (target Σ = ${c.targetTotal} ${c.unit}), but no component percentages entered yet.`,
    };
  }
  const sum = vals.reduce((a, b) => a + b, 0);
  const diff = Math.abs(sum - c.targetTotal);
  if (diff <= c.tolerance) {
    return {
      status: 'valid',
      sum,
      message: `Sum = ${sum.toFixed(3)} ${c.unit} (within ±${c.tolerance} of ${c.targetTotal}).`,
    };
  }
  return {
    status: 'violation',
    sum,
    message: `Sum = ${sum.toFixed(3)} ${c.unit} deviates from target ${c.targetTotal} by ${(sum - c.targetTotal).toFixed(3)}.`,
  };
}

/** Match a dataset label (e.g. "AG/PA/urea", "M12", "DES1", "AG/PA/urea + DES1") to a library entry */
export function matchMembraneLabel(
  rawLabel: string,
  library: MembraneFormulation[]
): MembraneFormulation | null {
  const clean = rawLabel.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const exact = library.find(
    (m) => m.name.toLowerCase() === lower || m.id.toLowerCase() === lower
  );
  if (exact) return exact;
  // Compact whitespace around slashes
  const norm = lower.replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
  const byNorm = library.find(
    (m) => m.name.toLowerCase().replace(/\s*\/\s*/g, '/') === norm
  );
  return byNorm ?? null;
}

/** Detect if a membrane label refers to a DES-modified formulation */
export function isDesLabel(label: string, library: MembraneFormulation[]): boolean {
  const matched = matchMembraneLabel(label, library);
  if (matched) return matched.isDesSystem || matched.family === 'des_modified';
  return /\bdes[\s_-]*\d*\b|deep\s+eutectic/i.test(label);
}

/** Resolve publication colour for a label using library colours + deterministic fallback */
export function resolveMembraneColor(
  label: string,
  library: MembraneFormulation[],
  index: number
): string {
  const matched = matchMembraneLabel(label, library);
  if (matched?.color) return matched.color;
  const lower = label.toLowerCase();
  if (/des[\s_-]*1\b/.test(lower)) return '#4674a6';
  if (/des[\s_-]*3\b/.test(lower)) return '#7c5ea8';
  if (/\bdes/.test(lower)) return '#2d8b8b';
  if (/ag\s*\/\s*pa/.test(lower)) return '#e26b68';
  if (/ag\s*\/\s*st/.test(lower)) return '#a4c0a8';
  if (/^ag(\s*\/|$)/.test(lower)) return '#7cb9cc';
  const fallback = ['#5b8fb9', '#88b391', '#d9726f', '#7c5ea8', '#c98a4b', '#3f9393', '#7f8c9a', '#b56576'];
  return fallback[index % fallback.length];
}

/** Sort labels keeping predefined M01–M12 order first, then DES1, DES3, then custom alphabetically */
export function sortMembraneLabels(labels: string[], library: MembraneFormulation[]): string[] {
  const orderMap = new Map<string, number>();
  PREDEFINED_GEL_ORDER.forEach((n, i) => orderMap.set(n.toLowerCase(), i));
  orderMap.set('des1', 100);
  orderMap.set('des3', 101);
  library.forEach((m, i) => {
    const k = m.name.toLowerCase();
    if (!orderMap.has(k)) orderMap.set(k, 200 + i);
  });
  return [...labels].sort((a, b) => {
    const ma = matchMembraneLabel(a, library)?.name.toLowerCase() ?? a.trim().toLowerCase();
    const mb = matchMembraneLabel(b, library)?.name.toLowerCase() ?? b.trim().toLowerCase();
    const oa = orderMap.get(ma) ?? 999;
    const ob = orderMap.get(mb) ?? 999;
    if (oa !== ob) return oa - ob;
    return a.localeCompare(b);
  });
}

function getStore(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
    return globalThis.localStorage as StorageLike;
  }
  return null;
}

/** Load membrane library from storage, ensuring all 14 predefined entries exist without overwriting user edits */
export function loadMembraneLibrary(storage?: StorageLike | null): MembraneLibraryStore {
  const defaults = buildDefaultMembraneLibrary();
  const store = getStore(storage);
  if (!store) return defaults;
  try {
    const raw = store.getItem(MEMBRANE_LIBRARY_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<MembraneLibraryStore>;
    if (!parsed || !Array.isArray(parsed.formulations)) return defaults;

    const existingIds = new Set(parsed.formulations.map((f) => f.id));
    const missingPredefined = defaults.formulations.filter((d) => !existingIds.has(d.id));
    const formulations = [...parsed.formulations, ...missingPredefined];

    const savedFamilies = Array.isArray(parsed.families) ? parsed.families : [];
    const famIds = new Set(savedFamilies.map((f) => f.id));
    const missingFams = defaults.families.filter((f) => !famIds.has(f.id));
    const families = [...missingFams, ...savedFamilies];

    return { version: 1, formulations, families };
  } catch {
    return defaults;
  }
}

export function saveMembraneLibrary(
  lib: MembraneLibraryStore,
  storage?: StorageLike | null
): boolean {
  const store = getStore(storage);
  if (!store) return false;
  try {
    store.setItem(MEMBRANE_LIBRARY_STORAGE_KEY, JSON.stringify(lib));
    return true;
  } catch {
    return false;
  }
}

export function resetPredefinedMembranes(current: MembraneLibraryStore): MembraneLibraryStore {
  const defaults = buildDefaultMembraneLibrary();
  const predefinedIds = new Set(defaults.formulations.map((f) => f.id));
  const customOnly = current.formulations.filter((f) => !predefinedIds.has(f.id));
  const preFamIds = new Set(defaults.families.map((f) => f.id));
  const customFams = current.families.filter((f) => !preFamIds.has(f.id));
  return {
    version: 1,
    formulations: [...defaults.formulations, ...customOnly],
    families: [...defaults.families, ...customFams],
  };
}

export function duplicateFormulation(
  src: MembraneFormulation,
  existing: MembraneFormulation[]
): MembraneFormulation {
  const now = new Date().toISOString();
  const prefix = src.isDesSystem ? 'DES' : 'M';
  let idx = existing.length + 1;
  let newId = `${prefix}${String(idx).padStart(2, '0')}`;
  const used = new Set(existing.map((e) => e.id.toLowerCase()));
  while (used.has(newId.toLowerCase())) {
    idx++;
    newId = `${prefix}${String(idx).padStart(2, '0')}`;
  }
  return {
    ...src,
    id: newId,
    name: `${src.name} (Copy)`,
    isPredefined: false,
    constituents: src.constituents.map((c, i) => ({ ...c, id: `${newId}_c${i + 1}` })),
    desSpec: src.desSpec
      ? {
          ...src.desSpec,
          desCode: newId,
          constituents: src.desSpec.constituents.map((d, i) => ({
            ...d,
            id: `${newId}_d${i + 1}`,
          })),
        }
      : undefined,
    compositionConstraint: src.compositionConstraint
      ? { ...src.compositionConstraint }
      : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

/** Generate clean CSV string for exporting membrane formulation metadata */
export function serializeMembranesToCsv(formulations: MembraneFormulation[]): string {
  const headers = [
    'ID',
    'Name',
    'Family',
    'Is_DES',
    'Base_Matrix',
    'Base_Matrix_Pct',
    'Base_Matrix_Unit',
    'Total_Membrane_Conc',
    'Total_Membrane_Unit',
    'Constituents',
    'Component_Concentrations',
    'Component_Percentages',
    'DES_Code',
    'DES_Molar_Ratio',
    'DES_Conc_In_Membrane',
    'DES_Conc_Unit',
    'DES_Pct_In_Membrane',
    'DES_Prep_Conditions',
    'Preparation_Method',
    'Preparation_Date',
    'Associated_Analyte',
    'Associated_Dataset',
    'Color',
    'Notes',
  ];
  const esc = (v: string | number | null | undefined) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = formulations.map((m) => [
    m.id,
    m.name,
    m.family,
    m.isDesSystem ? 'YES' : 'NO',
    m.baseMatrix,
    m.baseMatrixPercentage ?? '',
    m.baseMatrixUnit ?? '',
    m.totalMembraneConcentration ?? '',
    m.totalMembraneUnit ?? '',
    m.constituents.map((c) => `${c.name}[${c.role}]`).join('; '),
    m.constituents
      .filter((c) => c.concentration !== null && c.concentration !== undefined)
      .map((c) => `${c.name}=${c.concentration}${c.concentrationUnit ? ' ' + c.concentrationUnit : ''}`)
      .join('; '),
    m.constituents
      .filter((c) => c.percentage !== null && c.percentage !== undefined)
      .map((c) => `${c.name}=${c.percentage}${c.percentageBasis ? ' ' + c.percentageBasis : ''}`)
      .join('; '),
    m.desSpec?.desCode ?? '',
    m.desSpec
      ? m.desSpec.constituents.map((d) => (d.molarPart !== null ? d.molarPart : '')).join(':')
      : '',
    m.desSpec?.desConcentration ?? '',
    m.desSpec?.desConcentrationUnit ?? '',
    m.desSpec?.desPercentageInMembrane ?? '',
    m.desSpec?.preparationConditions ?? '',
    m.preparationMethod,
    m.preparationDate,
    m.associatedAnalyte,
    m.associatedDatasetName ?? '',
    m.color,
    m.notes,
  ]);
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

/** Parse formulation metadata rows (from CSV or Excel worksheet) into MembraneFormulation[] */
export function parseMembraneMetadataRows(
  rows: Record<string, string | number | null | undefined>[],
  existing: MembraneFormulation[]
): { imported: MembraneFormulation[]; warnings: string[] } {
  const warnings: string[] = [];
  const imported: MembraneFormulation[] = [];
  const now = new Date().toISOString();
  const usedIds = new Set(existing.map((e) => e.id.toLowerCase()));

  const getField = (row: Record<string, unknown>, patterns: RegExp[]): string => {
    for (const [k, v] of Object.entries(row)) {
      if (v === null || v === undefined) continue;
      if (patterns.some((p) => p.test(k.trim()))) {
        const s = String(v).trim();
        if (s !== '') return s;
      }
    }
    return '';
  };

  const toNum = (s: string): number | null => {
    if (!s) return null;
    const n = Number(s.replace(/,/g, '.'));
    return Number.isFinite(n) ? n : null;
  };

  rows.forEach((row, idx) => {
    const name = getField(row, [/^name$/i, /^membrane[\s_]*(name|formulation)?$/i, /^formulation$/i]);
    if (!name) return;
    let id = getField(row, [/^(membrane[\s_]*)?id$/i, /^code$/i]);
    if (!id) {
      id = `M_IMP_${idx + 1}`;
    }
    if (usedIds.has(id.toLowerCase())) {
      const orig = id;
      let suffix = 2;
      while (usedIds.has(`${orig}_${suffix}`.toLowerCase())) suffix++;
      id = `${orig}_${suffix}`;
      warnings.push(`Row ${idx + 1}: ID "${orig}" already exists; assigned "${id}".`);
    }
    usedIds.add(id.toLowerCase());

    const familyRaw = getField(row, [/^family$/i, /^membrane[\s_]*family$/i, /^type$/i]);
    const isDesStr = getField(row, [/^is[\s_]*des$/i, /^des[\s_]*code$/i, /^des[\s_]*molar/i]);
    const isDes =
      /^(yes|true|1)$/i.test(isDesStr) ||
      /des/i.test(familyRaw) ||
      /^des[\s_-]*\d/i.test(name) ||
      Boolean(getField(row, [/^des[\s_]*molar/i, /^des[\s_]*code$/i]));

    const family = familyRaw || (isDes ? 'des_modified' : 'polymer_modified');
    const baseMatrix = getField(row, [/^base[\s_]*(matrix|gel|polymer)$/i, /^matrix$/i]);
    const constituentsRaw = getField(row, [/^constituents$/i, /^components$/i, /^composition$/i]);
    const constituents = (constituentsRaw ? constituentsRaw.split(/[;,]+/) : name.split('/'))
      .map((token) => token.trim())
      .filter(Boolean)
      .map((token, ci) => {
        const m = token.match(/^(.+?)\s*\[(\w+)\]$/);
        const cname = m ? m[1].trim() : token;
        const role = (m ? m[2] : ci === 0 ? 'base_matrix' : 'additive') as MembraneFormulation['constituents'][number]['role'];
        return {
          id: `${id}_c${ci + 1}`,
          name: cname,
          role,
          concentration: null,
          concentrationUnit: '% w/v',
          percentage: null,
          percentageBasis: '% w/w' as const,
        };
      });

    const molarStr = getField(row, [/des[\s_]*molar/i, /molar[\s_]*ratio/i]);
    let desSpec: MembraneFormulation['desSpec'] = undefined;
    if (isDes) {
      const ratioParts = molarStr ? molarStr.split(':').map((s) => toNum(s.trim())) : [];
      const dConst = constituents.map((c, ci) => ({
        id: `${id}_d${ci + 1}`,
        name: c.name,
        role: (ci === 0 ? 'HBA' : ci === 1 ? 'HBD' : 'Additional') as 'HBA' | 'HBD' | 'Additional',
        molarPart: ratioParts[ci] ?? null,
      }));
      desSpec = {
        desCode: getField(row, [/^des[\s_]*code$/i]) || name,
        constituents: dConst,
        molarRatioConfigured: dConst.length > 0 && dConst.every((d) => d.molarPart !== null && d.molarPart > 0),
        molarRatioNote: molarStr ? undefined : 'Imported without molar ratio; configure explicitly.',
        preparationConditions: getField(row, [/des[\s_]*prep/i]),
        desConcentration: toNum(getField(row, [/des[\s_]*conc/i])),
        desConcentrationUnit: getField(row, [/des[\s_]*conc[\s_]*unit/i]) || '% w/v',
        desPercentageInMembrane: toNum(getField(row, [/des[\s_]*pct/i, /des[\s_]*percent/i])),
      };
    }

    imported.push({
      id,
      name,
      family,
      isPredefined: false,
      isDesSystem: isDes,
      baseMatrix,
      baseMatrixPercentage: toNum(getField(row, [/base[\s_]*matrix[\s_]*pct/i, /base[\s_]*gel[\s_]*pct/i])),
      baseMatrixUnit: getField(row, [/base[\s_]*matrix[\s_]*unit/i]) || '% w/v',
      constituents,
      desSpec,
      totalMembraneConcentration: toNum(getField(row, [/total[\s_]*membrane[\s_]*(conc|pct|percent)/i, /^concentration$/i])),
      totalMembraneUnit: getField(row, [/total[\s_]*membrane[\s_]*unit/i]) || '% w/v',
      preparationMethod: getField(row, [/prep(aration)?[\s_]*method/i, /^method$/i]),
      preparationDate: getField(row, [/prep(aration)?[\s_]*date/i, /^date$/i]),
      associatedAnalyte: getField(row, [/analyte/i]),
      associatedDatasetName: getField(row, [/dataset/i]),
      color: getField(row, [/^colou?r$/i]) || resolveMembraneColor(name, existing, idx),
      notes: getField(row, [/^notes?$/i, /^comment/i]),
      createdAt: now,
      updatedAt: now,
    });
  });

  if (imported.length === 0) {
    warnings.push('No valid membrane formulation rows found (expected a "Name" or "Membrane" column).');
  }
  return { imported, warnings };
}
