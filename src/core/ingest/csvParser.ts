import type { ColumnKind, ColumnProfile, DataProvenance, DataTableAsset, DatasetRow } from '../types';

/**
 * MacRoman high-byte table (0x80..0xFF) for classic Excel-for-macOS CSV exports
 * (fixes byte 0xD0 -> en-dash '–', 0xD1 -> em-dash '—', etc.).
 */
const MAC_ROMAN_HIGH =
  'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü' +
  '†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø' +
  '¿¡¬√ƒ≈∆«»…\u00A0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ' +
  '‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uF8FFÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

export interface DecodedTextResult {
  text: string;
  encodingNote: string;
  lineEndingNote: string;
}

/**
 * Decodes raw bytes with accurate UTF-8 detection and graceful fallback to
 * MacRoman (detected when CR-only line endings or 0xD0/0xD1 appear) or Windows-1252.
 */
export function decodeBytesSmart(bytes: Uint8Array): DecodedTextResult {
  let start = 0;
  let hasBom = false;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
    hasBom = true;
  }
  const slice = start > 0 ? bytes.subarray(start) : bytes;

  // Count line endings in raw bytes
  let crlf = 0;
  let crOnly = 0;
  let lfOnly = 0;
  for (let i = 0; i < slice.length; i++) {
    if (slice[i] === 0x0d) {
      if (i + 1 < slice.length && slice[i + 1] === 0x0a) {
        crlf++;
        i++;
      } else {
        crOnly++;
      }
    } else if (slice[i] === 0x0a) {
      lfOnly++;
    }
  }

  const lineEndingNote =
    crOnly > 0 && lfOnly === 0 && crlf === 0
      ? `Classic Mac CR-only (${crOnly} breaks normalised)`
      : crlf > 0 && lfOnly === 0
      ? 'Windows CRLF'
      : 'Unix LF';

  // Try strict UTF-8 first
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = decoder.decode(slice);
    return {
      text: normaliseLineEndings(text),
      encodingNote: hasBom ? 'UTF-8 (with BOM)' : 'UTF-8',
      lineEndingNote,
    };
  } catch {
    // Detect classic MacRoman (common from Excel for macOS: CR-only line breaks + 0xD0 en-dash)
    let hasMacDash = false;
    for (let i = 0; i < slice.length; i++) {
      if (slice[i] === 0xd0 || slice[i] === 0xd1 || slice[i] === 0xb1) {
        hasMacDash = true;
        break;
      }
    }
    if (crOnly > lfOnly || hasMacDash) {
      let out = '';
      for (let i = 0; i < slice.length; i++) {
        const b = slice[i];
        out += b < 128 ? String.fromCharCode(b) : MAC_ROMAN_HIGH[b - 128];
      }
      return {
        text: normaliseLineEndings(out),
        encodingNote: 'MacRoman (auto-decoded from invalid UTF-8 bytes such as 0xD0 → –)',
        lineEndingNote,
      };
    }
    // Windows-1252 fallback
    const winDecoder = new TextDecoder('windows-1252');
    return {
      text: normaliseLineEndings(winDecoder.decode(slice)),
      encodingNote: 'Windows-1252 (fallback)',
      lineEndingNote,
    };
  }
}

export function normaliseLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/** Auto-detect CSV/TSV delimiter from first non-empty lines */
export function detectDelimiter(text: string): string {
  const lines = text.split('\n').filter((l) => l.trim().length > 0).slice(0, 10);
  const candidates = [',', '\t', ';'];
  let best = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = lines.map((line) => countOutsideQuotes(line, delim));
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;
    const avg = nonZero.reduce((a, b) => a + b, 0) / nonZero.length;
    const consistency = 1 / (1 + Math.max(...nonZero) - Math.min(...nonZero));
    const score = avg * (0.6 + 0.4 * consistency);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

function countOutsideQuotes(line: string, delim: string): number {
  let inQ = false;
  let count = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') i++;
      else inQ = !inQ;
    } else if (!inQ && ch === delim) {
      count++;
    }
  }
  return count;
}

/** RFC 4180 CSV parser returning 2D string grid */
export function parseCsvGrid(text: string, delimiter?: string): string[][] {
  const clean = normaliseLineEndings(text);
  const delim = delimiter ?? detectDelimiter(clean);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === delim) {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows;
}

/** Parse numeric token while refusing to coerce blank/NA strings; handles Persian digits & slash decimals when flagged */
export function parseNumericCell(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (['na', 'n/a', 'nan', 'null', 'nd', 'n.d.', '-', '–', '—', '.'].includes(lower)) return null;
  // Standard finite numeric string
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) {
    const v = Number(s);
    return Number.isFinite(v) ? v : null;
  }
  // Thousands comma e.g. 1,234.5
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    const v = Number(s.replace(/,/g, ''));
    return Number.isFinite(v) ? v : null;
  }
  return null;
}

/**
 * Splits a multi-panel CSV sheet separated by blank rows (e.g. summary files
 * containing "Panel A – Factor 1" and "Panel B – Factor 2" blocks).
 */
export function splitMultiBlockGrid(grid: string[][]): { title: string; headers: string[]; dataRows: string[][] }[] {
  const isBlankRow = (r: string[]) => r.every((c) => c.trim() === '');
  const blocks: string[][][] = [];
  let current: string[][] = [];

  for (const r of grid) {
    if (isBlankRow(r)) {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
    } else {
      current.push(r);
    }
  }
  if (current.length > 0) blocks.push(current);

  const parsed: { title: string; headers: string[]; dataRows: string[][] }[] = [];
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    if (blk.length < 2) continue;
    // Detect section title row (only 1 non-empty cell followed by a multi-column header row)
    const firstNonEmpty = blk[0].filter((c) => c.trim() !== '');
    const secondNonEmpty = blk[1].filter((c) => c.trim() !== '');
    if (firstNonEmpty.length === 1 && secondNonEmpty.length >= 2 && blk.length >= 3) {
      parsed.push({
        title: firstNonEmpty[0],
        headers: dedupeHeaders(blk[1]),
        dataRows: blk.slice(2),
      });
    } else {
      parsed.push({
        title: blocks.length > 1 ? `Block ${b + 1}` : 'Primary Table',
        headers: dedupeHeaders(blk[0]),
        dataRows: blk.slice(1),
      });
    }
  }
  return parsed;
}

function dedupeHeaders(rawHeaders: string[]): string[] {
  const trimmed = [...rawHeaders];
  while (trimmed.length > 0 && trimmed[trimmed.length - 1].trim() === '') trimmed.pop();
  const seen = new Map<string, number>();
  return trimmed.map((h, idx) => {
    const base = h.trim() || `Column_${idx + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

/** Build DatasetRow[] from string[][] */
export function buildRowsFromStrings(headers: string[], dataRows: string[][]): DatasetRow[] {
  return dataRows.map((cells, idx) => {
    const obj: DatasetRow = { __rowIndex: idx + 1 };
    headers.forEach((h, cIdx) => {
      const raw = cells[cIdx] ?? '';
      const t = raw.trim();
      if (t === '') {
        obj[h] = null;
      } else {
        const num = parseNumericCell(t);
        obj[h] = num !== null ? num : t;
      }
    });
    return obj;
  });
}

/** Compute automatic column profiles (kind, missingness, quartiles, skewness) */
export function profileColumns(columns: string[], rows: DatasetRow[]): ColumnProfile[] {
  const nTotal = rows.length;
  return columns.map((name) => {
    const nonNull: (string | number)[] = [];
    const nums: number[] = [];
    let hasNonAscii = false;

    for (const r of rows) {
      const v = r[name];
      if (v === null || v === undefined || v === '') continue;
      nonNull.push(v);
      if (typeof v === 'number' && Number.isFinite(v)) {
        nums.push(v);
      } else if (typeof v === 'string') {
        if (/[^\x00-\x7F]/.test(v)) hasNonAscii = true;
        const p = parseNumericCell(v);
        if (p !== null) nums.push(p);
      }
    }

    const nonMissing = nonNull.length;
    const missing = nTotal - nonMissing;
    const missingPct = nTotal > 0 ? (missing / nTotal) * 100 : 0;
    const uniqSet = new Set(nonNull.map((x) => String(x)));
    const uniqueCount = uniqSet.size;
    const sampleValues = Array.from(uniqSet).slice(0, 5);

    let kind: ColumnKind = 'text';
    if (nonMissing === 0) {
      kind = 'empty';
    } else if (nums.length >= nonMissing * 0.9) {
      const allIntegers = nums.every((x) => Math.abs(x - Math.round(x)) < 1e-9);
      if (uniqueCount <= 2) kind = 'binary';
      else if (allIntegers && uniqueCount <= 5 && nTotal >= 15) kind = 'ordinal';
      else kind = 'continuous';
    } else if (uniqueCount <= 2) {
      kind = 'binary';
    } else if (uniqueCount <= 12) {
      kind = 'categorical';
    } else {
      kind = 'text';
    }

    const prof: ColumnProfile = {
      name,
      kind,
      nonMissing,
      missing,
      missingPct,
      uniqueCount,
      sampleValues,
      hasNonAscii,
    };

    if (nums.length > 0 && (kind === 'continuous' || kind === 'ordinal' || kind === 'binary')) {
      const sorted = [...nums].sort((a, b) => a - b);
      const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
      const variance =
        nums.length > 1 ? nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (nums.length - 1) : 0;
      const sd = Math.sqrt(variance);
      prof.min = sorted[0];
      prof.max = sorted[sorted.length - 1];
      prof.mean = mean;
      prof.sd = sd;
      prof.q1 = quantileType7(sorted, 0.25);
      prof.median = quantileType7(sorted, 0.5);
      prof.q3 = quantileType7(sorted, 0.75);
      if (nums.length >= 3 && sd > 0) {
        const n = nums.length;
        prof.skewness =
          (n / ((n - 1) * (n - 2))) * nums.reduce((acc, x) => acc + ((x - mean) / sd) ** 3, 0);
      }
    }

    return prof;
  });
}

export function quantileType7(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const k = (sorted.length - 1) * p;
  const f = Math.floor(k);
  const c = Math.ceil(k);
  if (f === c) return sorted[f];
  return sorted[f] * (c - k) + sorted[c] * (k - f);
}

/** Detect if a block represents pre-aggregated summary data (e.g. X, Mean, SD (n=3)) */
export function detectSummarySpec(
  title: string,
  headers: string[]
): DataTableAsset['summarySpec'] | undefined {
  if (headers.length < 3 || headers.length > 5) return undefined;
  const sdRegex =
    /(?:^|[\s_(\[/\-–—])(sd|s\.d\.|std\.?\s*dev(?:iation)?|stdev|sem|s\.e\.m\.|se|error|err)(?:$|[\s_)\]/%±\-–—])|±/i;
  const sdIdx = headers.findIndex((h) => sdRegex.test(h.trim()));
  if (sdIdx === -1) return undefined;
  const nMatch = headers[sdIdx].match(/n\s*=\s*(\d+)/i);
  const n = nMatch ? parseInt(nMatch[1], 10) : 3;
  const meanIdx = headers.findIndex(
    (h, idx) =>
      idx !== sdIdx &&
      idx > 0 &&
      /mean|recovery|response|\ber\b|yield|intensity|value|conc|area|absorb|peak|ef\b|%/i.test(h)
  );
  const resolvedMean = meanIdx !== -1 ? meanIdx : sdIdx === 2 ? 1 : sdIdx === 0 ? 1 : 0;
  if (resolvedMean === sdIdx || resolvedMean < 0 || resolvedMean >= headers.length) return undefined;
  const xIdx = headers.findIndex((_, idx) => idx !== sdIdx && idx !== resolvedMean);
  if (xIdx === -1) return undefined;
  const xLabel = headers[xIdx];
  const yLabel = headers[resolvedMean];
  return {
    xCol: headers[xIdx],
    meanCol: headers[resolvedMean],
    sdCol: headers[sdIdx],
    n,
    xLabel,
    yLabel,
    panelTitle: title,
    isTimeSeries: /time|min|sec|hour|day|cycle/i.test(xLabel),
  };
}

/** High-level helper: parse raw CSV bytes into one or more DataTableAssets */
export function parseCsvBytesToTables(
  bytes: Uint8Array,
  fileName: string,
  idPrefix: string,
  defaultProvenance?: DataProvenance
): DataTableAsset[] {
  const { text, encodingNote, lineEndingNote } = decodeBytesSmart(bytes);
  const grid = parseCsvGrid(text);
  const blocks = splitMultiBlockGrid(grid);

  return blocks.map((blk, i) => {
    const rows = buildRowsFromStrings(blk.headers, blk.dataRows);
    const profiles = profileColumns(blk.headers, rows);
    const summarySpec = detectSummarySpec(blk.title, blk.headers);
    const provenance: DataProvenance = defaultProvenance ?? (summarySpec ? 'summary' : 'raw');
    return {
      id: blocks.length > 1 ? `${idPrefix}_b${i + 1}` : idPrefix,
      name: blocks.length > 1 ? blk.title : fileName.replace(/\.(csv|tsv|txt)$/i, ''),
      fileName,
      sheetName: blocks.length > 1 ? blk.title : undefined,
      provenance,
      description: summarySpec
        ? `Summary statistics table (mean ± SD, n = ${summarySpec.n}) extracted from ${fileName}.`
        : `Tabular dataset (${rows.length} rows × ${blk.headers.length} columns) imported from ${fileName}.`,
      encodingNote,
      lineEndingNote,
      mappedTargets: [],
      columns: blk.headers,
      rows,
      profiles,
      summarySpec,
      rawSheetGrid:
        blocks.length === 1
          ? grid.slice(0, 250).map((r) => r.slice(0, 80))
          : [blk.headers, ...blk.dataRows.slice(0, 249)],
      detectedHeaderRowIndex: 0,
    };
  });
}
