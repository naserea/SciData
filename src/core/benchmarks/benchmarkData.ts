import type { DatasetRow, SensitivityOptions } from '../types';

export const DEFAULT_SENSITIVITY: SensitivityOptions = {
  excludeRowIndices: [],
  ageMax: null,
  simulateWithinGroupMeanImpute: false,
  yatesCorrection: false,
  multiplicityMethod: 'holm',
  alpha: 0.05,
  hlBins: 10,
};

/** Apply non-destructive sensitivity filters (never mutates raw source table). */
export function applySensitivityToRows(
  rows: DatasetRow[],
  sens: SensitivityOptions,
  options?: { groupCol?: string; ageCol?: string; imputeCols?: string[] }
): DatasetRow[] {
  const excl = new Set(sens.excludeRowIndices);
  let filtered = rows.filter((r) => !excl.has(r.__rowIndex));

  if (sens.ageMax !== null && sens.ageMax !== undefined && options?.ageCol) {
    const ac = options.ageCol;
    filtered = filtered.filter((r) => {
      const v = r[ac];
      return typeof v !== 'number' || v <= sens.ageMax!;
    });
  }

  if (sens.simulateWithinGroupMeanImpute && options?.groupCol && options.imputeCols?.length) {
    const gc = options.groupCol;
    const cols = options.imputeCols;
    const groupMeans = new Map<string, Map<string, number>>();
    const groups = Array.from(new Set(filtered.map((r) => String(r[gc] ?? ''))));
    for (const g of groups) {
      const gRows = filtered.filter((r) => String(r[gc] ?? '') === g);
      const mMap = new Map<string, number>();
      for (const c of cols) {
        const vals = gRows.map((r) => r[c]).filter((v): v is number => typeof v === 'number');
        if (vals.length > 0) {
          mMap.set(c, vals.reduce((a, b) => a + b, 0) / vals.length);
        }
      }
      groupMeans.set(g, mMap);
    }
    return filtered.map((r) => {
      const g = String(r[gc] ?? '');
      const mMap = groupMeans.get(g);
      if (!mMap) return r;
      const copy: DatasetRow = { ...r };
      for (const c of cols) {
        if (copy[c] === null || copy[c] === undefined || copy[c] === '') {
          const mv = mMap.get(c);
          if (mv !== undefined) copy[c] = mv;
        }
      }
      return copy;
    });
  }

  return filtered;
}
