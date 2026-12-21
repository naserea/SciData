/**
 * Backward-compatible, non-destructive browser project storage & migration.
 *
 * Reads user projects from `veristat_user_projects_v2` and, on first upgrade,
 * safely scans legacy `veristat_*` storage keys (such as `veristat_user_projects_v1`,
 * `veristat_user_projects`, `veristat_studies_v1`, `veristat_studies`, etc.) to
 * migrate user-created StudyProjects without losing data or re-introducing the
 * two preloaded legacy benchmark papers.
 *
 * Legacy keys are left untouched (non-destructive) so no data is ever discarded
 * on migration failure.
 */

import type { StudyProject } from '../types';

export const STORAGE_KEY = 'veristat_user_projects_v2';
export const MIGRATION_MARKER_KEY = 'veristat_migration_done_v2';

const KNOWN_LEGACY_KEYS = [
  'veristat_user_projects_v1',
  'veristat_user_projects',
  'veristat_projects_v1',
  'veristat_projects',
  'veristat_studies_v1',
  'veristat_studies',
];

export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function isLegacyBenchmark(raw: Record<string, unknown>): boolean {
  if (raw.isBenchmark === true) return true;
  if (typeof raw.benchmarkKey === 'string' && raw.benchmarkKey.length > 0) return true;
  if (typeof raw.id === 'string' && /^(benchmark_|paper[12]_)/i.test(raw.id)) return true;
  return false;
}

/** Validate minimum shape and backfill optional v2 fields without mutating/dropping user data. */
function normalizeStudyProject(item: unknown): StudyProject | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const raw = item as Record<string, unknown>;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) return null;
  if (isLegacyBenchmark(raw)) return null;

  const meta =
    raw.metadata && typeof raw.metadata === 'object' && !Array.isArray(raw.metadata)
      ? (raw.metadata as Record<string, unknown>)
      : {};
  const tables = Array.isArray(raw.tables) ? raw.tables : [];
  const shortTitle =
    typeof raw.shortTitle === 'string' && raw.shortTitle.trim().length > 0
      ? raw.shortTitle
      : typeof meta.title === 'string' && meta.title.trim().length > 0
      ? meta.title.slice(0, 64)
      : 'Restored Project';

  const firstTableId =
    tables[0] && typeof (tables[0] as Record<string, unknown>).id === 'string'
      ? ((tables[0] as Record<string, unknown>).id as string)
      : '';

  const rc =
    raw.roleConfig && typeof raw.roleConfig === 'object' && !Array.isArray(raw.roleConfig)
      ? (raw.roleConfig as Record<string, unknown>)
      : {};

  return {
    ...(raw as unknown as StudyProject),
    id: raw.id,
    shortTitle,
    isBenchmark: false,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    metadata: {
      ...(meta as Partial<StudyProject['metadata']>),
      title: typeof meta.title === 'string' ? meta.title : shortTitle,
      authors: typeof meta.authors === 'string' ? meta.authors : '',
      affiliation: typeof meta.affiliation === 'string' ? meta.affiliation : '',
      discipline:
        typeof meta.discipline === 'string'
          ? (meta.discipline as StudyProject['metadata']['discipline'])
          : 'General Experimental',
      studyDesign: typeof meta.studyDesign === 'string' ? meta.studyDesign : '',
      abstract: typeof meta.abstract === 'string' ? meta.abstract : '',
      keywords: Array.isArray(meta.keywords) ? meta.keywords : [],
      objectives: Array.isArray(meta.objectives) ? meta.objectives : [],
      instruments: Array.isArray(meta.instruments) ? meta.instruments : [],
      independentVars: Array.isArray(meta.independentVars) ? meta.independentVars : [],
      dependentVars: Array.isArray(meta.dependentVars) ? meta.dependentVars : [],
      controlledVars: Array.isArray(meta.controlledVars) ? meta.controlledVars : [],
      groups: Array.isArray(meta.groups) ? meta.groups : [],
      statisticalMethods: Array.isArray(meta.statisticalMethods) ? meta.statisticalMethods : [],
      equations: Array.isArray(meta.equations) ? meta.equations : [],
      placeholdersFound: Array.isArray(meta.placeholdersFound) ? meta.placeholdersFound : [],
      source:
        meta.source === 'pdf_parsed' || meta.source === 'pdf'
          ? 'pdf_parsed'
          : meta.source === 'benchmark_verified' || meta.source === 'benchmark'
          ? 'benchmark_verified'
          : 'manual',
    },
    tables: tables as StudyProject['tables'],
    activeTableId:
      typeof raw.activeTableId === 'string' && raw.activeTableId.length > 0
        ? raw.activeTableId
        : firstTableId,
    missingSlots: Array.isArray(raw.missingSlots) ? raw.missingSlots : [],
    referenceFigures: Array.isArray(raw.referenceFigures) ? raw.referenceFigures : [],
    discrepancies: Array.isArray(raw.discrepancies) ? raw.discrepancies : [],
    reconstructedTables: Array.isArray(raw.reconstructedTables) ? raw.reconstructedTables : [],
    generatedTables: Array.isArray(raw.generatedTables) ? raw.generatedTables : [],
    customCharts: Array.isArray(raw.customCharts) ? raw.customCharts : [],
    sequentialFigures: Array.isArray(raw.sequentialFigures) ? raw.sequentialFigures : [],
    groupPalette:
      raw.groupPalette && typeof raw.groupPalette === 'object' && !Array.isArray(raw.groupPalette)
        ? (raw.groupPalette as StudyProject['groupPalette'])
        : undefined,
    roleConfig: {
      groupCol: typeof rc.groupCol === 'string' ? rc.groupCol : undefined,
      ageCol: typeof rc.ageCol === 'string' ? rc.ageCol : undefined,
      covariateCols: Array.isArray(rc.covariateCols) ? rc.covariateCols : [],
      outcomeCols: Array.isArray(rc.outcomeCols) ? rc.outcomeCols : [],
    },
  };
}

function parseProjectArray(rawJson: string | null): StudyProject[] {
  if (!rawJson) return [];
  try {
    const parsed: unknown = JSON.parse(rawJson);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as Record<string, unknown>).projects)
      ? ((parsed as Record<string, unknown>).projects as unknown[])
      : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as Record<string, unknown>).studies)
      ? ((parsed as Record<string, unknown>).studies as unknown[])
      : [];
    const out: StudyProject[] = [];
    for (const entry of list) {
      const norm = normalizeStudyProject(entry);
      if (norm) out.push(norm);
    }
    return out;
  } catch {
    return [];
  }
}

export interface MigrationLoadResult {
  projects: StudyProject[];
  migratedCount: number;
  migratedFromKeys: string[];
}

/**
 * Load saved v2 projects and perform a one-time non-destructive migration from
 * any legacy `veristat_*` storage key containing valid user-created projects.
 */
export function loadAndMigrateProjects(storage?: StorageLike | null): MigrationLoadResult {
  const store =
    storage !== undefined
      ? storage
      : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage as StorageLike)
      : null;

  if (!store) {
    return { projects: [], migratedCount: 0, migratedFromKeys: [] };
  }

  let currentV2: StudyProject[] = [];
  try {
    currentV2 = parseProjectArray(store.getItem(STORAGE_KEY));
  } catch {
    currentV2 = [];
  }

  let alreadyMigrated = false;
  try {
    alreadyMigrated = store.getItem(MIGRATION_MARKER_KEY) === '1';
  } catch {
    alreadyMigrated = false;
  }

  if (alreadyMigrated) {
    return { projects: currentV2, migratedCount: 0, migratedFromKeys: [] };
  }

  // Collect known legacy keys plus any other `veristat_*` keys present in storage
  const candidateKeys = new Set<string>(KNOWN_LEGACY_KEYS);
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith('veristat_') && k !== STORAGE_KEY && k !== MIGRATION_MARKER_KEY) {
        candidateKeys.add(k);
      }
    }
  } catch {
    // Ignore restricted storage iteration errors
  }

  const seenIds = new Set(currentV2.map((p) => p.id));
  const migrated: StudyProject[] = [];
  const migratedFromKeys: string[] = [];

  for (const key of candidateKeys) {
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const found = parseProjectArray(raw);
      let addedFromKey = 0;
      for (const proj of found) {
        if (!seenIds.has(proj.id)) {
          seenIds.add(proj.id);
          migrated.push(proj);
          addedFromKey++;
        }
      }
      if (addedFromKey > 0) migratedFromKeys.push(key);
    } catch {
      // Skip unreadable/corrupt legacy key without touching it
    }
  }

  const merged = [...currentV2, ...migrated];

  try {
    if (migrated.length > 0) {
      store.setItem(STORAGE_KEY, JSON.stringify(merged.slice(0, 20)));
    }
    store.setItem(MIGRATION_MARKER_KEY, '1');
  } catch {
    // Keep legacy data untouched and still return merged projects in memory
  }

  return {
    projects: merged,
    migratedCount: migrated.length,
    migratedFromKeys,
  };
}

/** Save user projects into `veristat_user_projects_v2` safely (trimming oversized raw PDF text). */
export function saveUserProjects(studies: StudyProject[], storage?: StorageLike | null): void {
  const store =
    storage !== undefined
      ? storage
      : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage as StorageLike)
      : null;
  if (!store) return;

  const compact = studies.slice(0, 12).map((s) => ({
    ...s,
    metadata: {
      ...s.metadata,
      rawExtractedText: s.metadata.rawExtractedText
        ? s.metadata.rawExtractedText.slice(0, 24000)
        : undefined,
    },
  }));

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Retry without bulky rawSheetGrid snapshots while preserving user mappings & rows
    try {
      const lean = compact.map((s) => ({
        ...s,
        tables: s.tables.map((t) => {
          if (!t.rawSheetGrid) return t;
          const rest = { ...t };
          delete rest.rawSheetGrid;
          return rest;
        }),
      }));
      store.setItem(STORAGE_KEY, JSON.stringify(lean));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }
}

/** Clear v2 project history and mark migration complete so legacy entries are not silently resurrected. */
export function clearUserProjects(storage?: StorageLike | null): void {
  const store =
    storage !== undefined
      ? storage
      : typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? (globalThis.localStorage as StorageLike)
      : null;
  if (!store) return;

  try {
    store.removeItem(STORAGE_KEY);
    store.setItem(MIGRATION_MARKER_KEY, '1');
  } catch {
    // ignore
  }
}
