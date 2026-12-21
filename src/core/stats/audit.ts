import type { DataTableAsset, DatasetRow } from '../types';
import { quantileType7 } from '../ingest/csvParser';

export interface DuplicateGroup {
  rowIndices: number[];
  preview: string;
}

export interface MissingnessByGroupItem {
  column: string;
  totalMissing: number;
  totalPct: number;
  byGroup: Record<string, { nonMissing: number; total: number; missing: number; pct: number }>;
  isDifferential: boolean;
}

export interface OutlierRecord {
  column: string;
  group: string;
  n: number;
  q1: number;
  q3: number;
  iqr: number;
  mildCount: number;
  extremeCount: number;
  mildValues: { rowIndex: number; value: number }[];
  extremeValues: { rowIndex: number; value: number }[];
}

export interface FriedewaldRecord {
  rowIndex: number;
  group: string;
  tc: number;
  tg: number;
  hdl: number;
  ldl: number;
  friedewaldSum: number;
  diff: number; // TC - (HDL + LDL + TG/5)
  hdlPlusLdl: number;
  impossibleSum: boolean; // HDL + LDL > TC
}

export interface AuditFlagMismatch {
  rawCol: string;
  derivedCol: string;
  mismatchCount: number;
  extraWhenMissing: number;
  note: string;
  examples: string[];
}

export interface DatasetAuditReport {
  rowCount: number;
  colCount: number;
  exactDuplicates: DuplicateGroup[];
  missingness: MissingnessByGroupItem[];
  outliers: OutlierRecord[];
  friedewald?: {
    checked: number;
    within1: number;
    over2: number;
    over10: number;
    impossibleCount: number;
    impossibleRows: FriedewaldRecord[];
    allRecords: FriedewaldRecord[];
  };
  flagMismatches: AuditFlagMismatch[];
  nonAsciiColumns: { column: string; uniqueNonAscii: { value: string; count: number }[] }[];
  constantColumns: string[];
}

function numVal(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Runs general-purpose + domain-aware integrity diagnostics on any DataTableAsset */
export function auditDataset(
  table: DataTableAsset,
  groupCol?: string,
  excludeRowIndices: number[] = []
): DatasetAuditReport {
  const excl = new Set(excludeRowIndices);
  const rows: DatasetRow[] = table.rows.filter((r) => !excl.has(r.__rowIndex));
  const cols = table.columns;

  // 1. Exact duplicate rows (ignoring __rowIndex)
  const sigMap = new Map<string, number[]>();
  for (const r of rows) {
    const key = cols.map((c) => (r[c] === null || r[c] === undefined ? '' : String(r[c]))).join('\u001f');
    const arr = sigMap.get(key) ?? [];
    arr.push(r.__rowIndex);
    sigMap.set(key, arr);
  }
  const exactDuplicates: DuplicateGroup[] = [];
  for (const [, idxs] of sigMap) {
    if (idxs.length > 1) {
      const sample = rows.find((r) => r.__rowIndex === idxs[0])!;
      const preview = cols
        .slice(0, 8)
        .map((c) => `${c}=${sample[c] ?? '—'}`)
        .join(', ');
      exactDuplicates.push({ rowIndices: idxs, preview });
    }
  }

  // 2. Missingness overall & by group
  const groupKeys = groupCol
    ? Array.from(new Set(rows.map((r) => (r[groupCol] === null ? 'Missing' : String(r[groupCol]))))).sort()
    : ['All'];
  const missingness: MissingnessByGroupItem[] = [];
  for (const c of cols) {
    const totalMissing = rows.filter((r) => r[c] === null || r[c] === undefined || r[c] === '').length;
    if (totalMissing === 0) continue;
    const byGroup: MissingnessByGroupItem['byGroup'] = {};
    const pcts: number[] = [];
    for (const gk of groupKeys) {
      const grpRows = groupCol
        ? rows.filter((r) => (r[groupCol] === null ? 'Missing' : String(r[groupCol])) === gk)
        : rows;
      const miss = grpRows.filter((r) => r[c] === null || r[c] === undefined || r[c] === '').length;
      const pct = grpRows.length > 0 ? (miss / grpRows.length) * 100 : 0;
      byGroup[gk] = { nonMissing: grpRows.length - miss, total: grpRows.length, missing: miss, pct };
      pcts.push(pct);
    }
    const spread = pcts.length >= 2 ? Math.max(...pcts) - Math.min(...pcts) : 0;
    missingness.push({
      column: c,
      totalMissing,
      totalPct: rows.length > 0 ? (totalMissing / rows.length) * 100 : 0,
      byGroup,
      isDifferential: spread >= 10 && spread < 99.9,
    });
  }

  // 3. Tukey 1.5xIQR & 3xIQR outliers on continuous columns
  const outliers: OutlierRecord[] = [];
  const contCols = table.profiles.filter((p) => p.kind === 'continuous').map((p) => p.name);
  for (const c of contCols) {
    for (const gk of groupKeys) {
      const grpRows = groupCol
        ? rows.filter((r) => (r[groupCol] === null ? 'Missing' : String(r[groupCol])) === gk)
        : rows;
      const pairs = grpRows
        .map((r) => ({ rowIndex: r.__rowIndex, value: numVal(r[c]) }))
        .filter((it): it is { rowIndex: number; value: number } => it.value !== null);
      if (pairs.length < 6) continue;
      const sorted = pairs.map((p) => p.value).sort((a, b) => a - b);
      const q1 = quantileType7(sorted, 0.25);
      const q3 = quantileType7(sorted, 0.75);
      const iqr = q3 - q1;
      if (iqr <= 0) continue;
      const mild = pairs.filter((p) => p.value < q1 - 1.5 * iqr || p.value > q3 + 1.5 * iqr);
      const extreme = pairs.filter((p) => p.value < q1 - 3.0 * iqr || p.value > q3 + 3.0 * iqr);
      if (mild.length > 0) {
        outliers.push({
          column: c,
          group: gk,
          n: pairs.length,
          q1,
          q3,
          iqr,
          mildCount: mild.length,
          extremeCount: extreme.length,
          mildValues: mild.sort((a, b) => a.value - b.value),
          extremeValues: extreme.sort((a, b) => a.value - b.value),
        });
      }
    }
  }

  // 4. Domain-aware Friedewald lipid check (auto-activates whenever TC, TG, HDL, LDL exist!)
  const findCol = (re: RegExp) => cols.find((c) => re.test(c));
  const tcCol = findCol(/^(tc|total_?chol|cholesterol)$/i);
  const tgCol = findCol(/^(tg|triglycerides?)$/i);
  const hdlCol = findCol(/^(hdl|hdl_?c)$/i);
  const ldlCol = findCol(/^(ldl|ldl_?c)$/i);
  let friedewald: DatasetAuditReport['friedewald'] | undefined;
  if (tcCol && tgCol && hdlCol && ldlCol) {
    const allRecords: FriedewaldRecord[] = [];
    for (const r of rows) {
      const tc = numVal(r[tcCol]);
      const tg = numVal(r[tgCol]);
      const hdl = numVal(r[hdlCol]);
      const ldl = numVal(r[ldlCol]);
      if (tc !== null && tg !== null && hdl !== null && ldl !== null) {
        const fSum = hdl + ldl + tg / 5;
        const hdlPlusLdl = hdl + ldl;
        allRecords.push({
          rowIndex: r.__rowIndex,
          group: groupCol ? String(r[groupCol] ?? '') : 'All',
          tc,
          tg,
          hdl,
          ldl,
          friedewaldSum: fSum,
          diff: tc - fSum,
          hdlPlusLdl,
          impossibleSum: hdlPlusLdl > tc,
        });
      }
    }
    if (allRecords.length > 0) {
      friedewald = {
        checked: allRecords.length,
        within1: allRecords.filter((x) => Math.abs(x.diff) <= 1).length,
        over2: allRecords.filter((x) => Math.abs(x.diff) > 2).length,
        over10: allRecords.filter((x) => Math.abs(x.diff) > 10).length,
        impossibleCount: allRecords.filter((x) => x.impossibleSum).length,
        impossibleRows: allRecords.filter((x) => x.impossibleSum),
        allRecords,
      };
    }
  }

  // 5. Generic raw-vs-derived categorical flag discrepancy check (e.g. *_raw vs derived column)
  const flagMismatches: AuditFlagMismatch[] = [];
  const candidatePairs: [string, string, string][] = [];
  const colLowerMap = new Map<string, string>(cols.map((c) => [c.toLowerCase(), c]));
  for (const c of cols) {
    const m = c.match(/^(.+?)(?:_catraw|_raw|_orig|_legacy)$/i);
    if (!m) continue;
    const base = m[1].toLowerCase();
    for (const suffix of ['', '_derived', '_prot', '_high', '_cat', '_flag']) {
      const match = colLowerMap.get(`${base}${suffix}`);
      if (match && match !== c) {
        candidatePairs.push([c, match, 'Raw categorical flag differs from protocol-derived classification']);
        break;
      }
    }
  }
  for (const [rawC, derC, note] of candidatePairs) {
    if (!cols.includes(rawC) || !cols.includes(derC)) continue;
    const mism: string[] = [];
    let extra = 0;
    for (const r of rows) {
      const rv = r[rawC];
      const dv = r[derC];
      if (dv === null && rv !== null && rv !== '') {
        extra++;
      } else if (dv !== null && rv !== null && Number(rv) !== Number(dv)) {
        mism.push(`R${r.__rowIndex}: ${rv} vs ${dv}`);
      }
    }
    if (mism.length > 0 || extra > 0) {
      flagMismatches.push({
        rawCol: rawC,
        derivedCol: derC,
        mismatchCount: mism.length,
        extraWhenMissing: extra,
        note,
        examples: mism.slice(0, 6),
      });
    }
  }

  // 6. Non-ASCII string columns (e.g. Persian spelling inconsistencies)
  const nonAsciiColumns: DatasetAuditReport['nonAsciiColumns'] = [];
  for (const c of cols) {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const v = r[c];
      if (typeof v === 'string' && /[^\x00-\x7F]/.test(v)) {
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    if (counts.size > 0) {
      nonAsciiColumns.push({
        column: c,
        uniqueNonAscii: Array.from(counts.entries())
          .map(([value, count]) => ({ value, count }))
          .sort((a, b) => b.count - a.count),
      });
    }
  }

  // 7. Constant columns (zero variance)
  const constantColumns = table.profiles
    .filter((p) => p.nonMissing > 0 && p.uniqueCount === 1)
    .map((p) => p.name);

  return {
    rowCount: rows.length,
    colCount: cols.length,
    exactDuplicates,
    missingness,
    outliers,
    friedewald,
    flagMismatches,
    nonAsciiColumns,
    constantColumns,
  };
}
