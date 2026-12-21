/**
 * Hardened OOXML (.xlsx) and OpenDocument (.ods) spreadsheet reader + .xlsx writer
 * built exclusively on JSZip — zero dependency on vulnerable xlsx@0.18.5 (SheetJS).
 *
 * Security properties:
 * - Immune to Prototype Pollution (uses Map / Object.create(null); never writes
 *   untrusted keys onto plain objects).
 * - Immune to ReDoS (linear character/index XML scanning; no nested quantifiers).
 * - Enforces bounded decompression limits to reject ZIP bombs.
 * - Writes string cells strictly as OOXML `inlineStr` (never `<f>` formulas),
 *   preventing spreadsheet formula execution on exported text values.
 * - Explicitly detects legacy binary OLE2 `.xls` files (Excel 97–2003) and returns
 *   an actionable conversion error rather than unsafe binary parsing.
 */

import JSZip from 'jszip';

export type CellValue = string | number | boolean | null | undefined;

export interface ParsedWorksheet {
  name: string;
  rows: string[][];
}

export interface SheetInput {
  name: string;
  rows: CellValue[][];
}

const MAX_SHEETS = 200;
const MAX_XML_BYTES = 25 * 1024 * 1024; // 25 MB per XML entry
const MAX_TOTAL_XML_BYTES = 60 * 1024 * 1024; // 60 MB total per workbook
const MAX_ROWS_PER_SHEET = 200_000;
const MAX_COLS_PER_ROW = 2_000;
const MAX_COL_REPEAT = 512;

/** XML 1.0 forbids C0 control characters except HT (0x09), LF (0x0A), CR (0x0D). */
function stripIllegalXmlChars(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      out += s[i];
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const low = s.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        out += s[i] + s[i + 1];
        i++;
      }
    }
  }
  return out;
}

function escapeXml(raw: string): string {
  const clean = stripIllegalXmlChars(raw);
  let out = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '&') out += '&amp;';
    else if (ch === '<') out += '&lt;';
    else if (ch === '>') out += '&gt;';
    else if (ch === '"') out += '&quot;';
    else if (ch === "'") out += '&apos;';
    else out += ch;
  }
  return out;
}

/** Decode standard XML entities and OOXML `_xHHHH_` escapes in a single linear pass. */
function decodeXmlText(raw: string): string {
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '&') {
      const semi = raw.indexOf(';', i + 1);
      if (semi > i + 1 && semi - i <= 12) {
        const ent = raw.slice(i + 1, semi);
        if (ent === 'amp') {
          out += '&';
          i = semi + 1;
          continue;
        }
        if (ent === 'lt') {
          out += '<';
          i = semi + 1;
          continue;
        }
        if (ent === 'gt') {
          out += '>';
          i = semi + 1;
          continue;
        }
        if (ent === 'quot') {
          out += '"';
          i = semi + 1;
          continue;
        }
        if (ent === 'apos') {
          out += "'";
          i = semi + 1;
          continue;
        }
        if (ent.startsWith('#x') || ent.startsWith('#X')) {
          const cp = parseInt(ent.slice(2), 16);
          if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
            out += String.fromCodePoint(cp);
            i = semi + 1;
            continue;
          }
        } else if (ent.startsWith('#')) {
          const cp = parseInt(ent.slice(1), 10);
          if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
            out += String.fromCodePoint(cp);
            i = semi + 1;
            continue;
          }
        }
      }
    } else if (ch === '_' && i + 6 < raw.length && raw[i + 1] === 'x' && raw[i + 6] === '_') {
      const hex = raw.slice(i + 2, i + 6);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        const cp = parseInt(hex, 16);
        out += String.fromCharCode(cp);
        i += 7;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/** Convert 0-based column index to Excel letters (0 -> A, 25 -> Z, 26 -> AA). */
export function colIndexToLetters(idx: number): string {
  let n = idx;
  let s = '';
  while (n >= 0) {
    s = String.fromCharCode((n % 26) + 65) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

/** Parse Excel cell reference ("AB12") -> 0-based column index (27), or -1 if invalid. */
function cellRefToColIndex(ref: string): number {
  let col = 0;
  let seen = false;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c >= 65 && c <= 90) {
      col = col * 26 + (c - 64);
      seen = true;
    } else if (c >= 97 && c <= 122) {
      col = col * 26 + (c - 96);
      seen = true;
    } else {
      break;
    }
  }
  return seen ? col - 1 : -1;
}

/** Parse attributes of a single XML opening tag slice (between tag name and '>' or '/>'). */
function parseXmlAttrs(attrSlice: string): Map<string, string> {
  const map = new Map<string, string>();
  let i = 0;
  const len = attrSlice.length;
  while (i < len) {
    while (i < len && attrSlice.charCodeAt(i) <= 32) i++;
    if (i >= len || attrSlice[i] === '/') break;
    const nameStart = i;
    while (i < len && attrSlice[i] !== '=' && attrSlice.charCodeAt(i) > 32 && attrSlice[i] !== '/') {
      i++;
    }
    const name = attrSlice.slice(nameStart, i);
    while (i < len && attrSlice.charCodeAt(i) <= 32) i++;
    if (i >= len || attrSlice[i] !== '=') continue;
    i++;
    while (i < len && attrSlice.charCodeAt(i) <= 32) i++;
    if (i >= len) break;
    const quote = attrSlice[i];
    if (quote !== '"' && quote !== "'") continue;
    i++;
    const valStart = i;
    const valEnd = attrSlice.indexOf(quote, valStart);
    if (valEnd === -1) break;
    const val = decodeXmlText(attrSlice.slice(valStart, valEnd));
    map.set(name, val);
    // Also index local name without namespace prefix (e.g. r:id -> id) when absent
    const colon = name.indexOf(':');
    if (colon !== -1) {
      const local = name.slice(colon + 1);
      if (!map.has(local)) map.set(local, val);
    }
    i = valEnd + 1;
  }
  return map;
}

function localTagName(raw: string): string {
  const colon = raw.indexOf(':');
  return colon === -1 ? raw : raw.slice(colon + 1);
}

/** Read a ZIP entry text with strict decompression size cap. */
async function readBoundedXml(
  zip: JSZip,
  entryPath: string,
  budget: { remaining: number }
): Promise<string | null> {
  const normalized = entryPath.replace(/^\/+/, '');
  const entry =
    zip.file(normalized) ??
    zip.file(
      Object.keys(zip.files).find((k) => k.toLowerCase() === normalized.toLowerCase()) ?? ''
    );
  if (!entry || entry.dir) return null;
  const bytes = await entry.async('uint8array');
  if (bytes.byteLength > MAX_XML_BYTES || bytes.byteLength > budget.remaining) {
    throw new Error(
      `Spreadsheet XML entry "${normalized}" exceeds the safe decompression limit (${Math.round(MAX_XML_BYTES / (1024 * 1024))} MB).`
    );
  }
  budget.remaining -= bytes.byteLength;
  return new TextDecoder('utf-8').decode(bytes);
}

/** Check for legacy OLE2 Compound Document magic bytes (Excel 97–2003 binary .xls). */
function isLegacyOle2Binary(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

/** Extract concatenated text inside all `<t>...</t>` elements within an XML fragment. */
function collectTElements(fragment: string): string {
  let out = '';
  let pos = 0;
  while (pos < fragment.length) {
    const lt = fragment.indexOf('<', pos);
    if (lt === -1) break;
    const gt = fragment.indexOf('>', lt + 1);
    if (gt === -1) break;
    const inner = fragment.slice(lt + 1, gt);
    if (!inner.startsWith('/') && !inner.startsWith('!') && !inner.startsWith('?')) {
      const selfClosing = inner.endsWith('/');
      let nameEnd = 0;
      while (nameEnd < inner.length && inner.charCodeAt(nameEnd) > 32 && inner[nameEnd] !== '/') {
        nameEnd++;
      }
      const tag = inner.slice(0, nameEnd);
      if (localTagName(tag) === 't' && !selfClosing) {
        const closeTag = `</${tag}>`;
        const closeIdx = fragment.indexOf(closeTag, gt + 1);
        if (closeIdx !== -1) {
          out += decodeXmlText(fragment.slice(gt + 1, closeIdx));
          pos = closeIdx + closeTag.length;
          continue;
        }
      }
    }
    pos = gt + 1;
  }
  return out;
}

/** Parse `xl/sharedStrings.xml` in a single linear pass. */
function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let pos = 0;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) break;
    const gt = xml.indexOf('>', lt + 1);
    if (gt === -1) break;
    const inner = xml.slice(lt + 1, gt);
    if (!inner.startsWith('/') && !inner.startsWith('!') && !inner.startsWith('?')) {
      const selfClosing = inner.endsWith('/');
      let nameEnd = 0;
      while (nameEnd < inner.length && inner.charCodeAt(nameEnd) > 32 && inner[nameEnd] !== '/') {
        nameEnd++;
      }
      const tag = inner.slice(0, nameEnd);
      if (localTagName(tag) === 'si') {
        if (selfClosing) {
          strings.push('');
          pos = gt + 1;
          continue;
        }
        const closeTag = `</${tag}>`;
        const closeIdx = xml.indexOf(closeTag, gt + 1);
        if (closeIdx === -1) break;
        strings.push(collectTElements(xml.slice(gt + 1, closeIdx)));
        pos = closeIdx + closeTag.length;
        continue;
      }
    }
    pos = gt + 1;
  }
  return strings;
}

/** Parse `xl/_rels/workbook.xml.rels` -> Map<rId, targetPath>. */
function parseWorkbookRels(xml: string): Map<string, string> {
  const rels = new Map<string, string>();
  let pos = 0;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) break;
    const gt = xml.indexOf('>', lt + 1);
    if (gt === -1) break;
    const inner = xml.slice(lt + 1, gt);
    if (!inner.startsWith('/') && !inner.startsWith('!') && !inner.startsWith('?')) {
      let nameEnd = 0;
      while (nameEnd < inner.length && inner.charCodeAt(nameEnd) > 32 && inner[nameEnd] !== '/') {
        nameEnd++;
      }
      if (localTagName(inner.slice(0, nameEnd)) === 'Relationship') {
        const attrs = parseXmlAttrs(inner.slice(nameEnd));
        const id = attrs.get('Id');
        const target = attrs.get('Target');
        if (id && target) {
          // Resolve relative to xl/ while blocking traversal
          const clean = target.replace(/\\/g, '/');
          if (!clean.includes('..')) {
            const full = clean.startsWith('/')
              ? clean.replace(/^\/+/, '')
              : clean.startsWith('xl/')
              ? clean
              : `xl/${clean}`;
            rels.set(id, full);
          }
        }
      }
    }
    pos = gt + 1;
  }
  return rels;
}

/** Parse `xl/workbook.xml` -> list of { name, relId }. */
function parseWorkbookSheets(xml: string): { name: string; relId: string }[] {
  const sheets: { name: string; relId: string }[] = [];
  let pos = 0;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) break;
    const gt = xml.indexOf('>', lt + 1);
    if (gt === -1) break;
    const inner = xml.slice(lt + 1, gt);
    if (!inner.startsWith('/') && !inner.startsWith('!') && !inner.startsWith('?')) {
      let nameEnd = 0;
      while (nameEnd < inner.length && inner.charCodeAt(nameEnd) > 32 && inner[nameEnd] !== '/') {
        nameEnd++;
      }
      if (localTagName(inner.slice(0, nameEnd)) === 'sheet') {
        const attrs = parseXmlAttrs(inner.slice(nameEnd));
        const name = attrs.get('name');
        const relId = attrs.get('r:id') ?? attrs.get('id');
        if (name && relId) {
          sheets.push({ name, relId });
          if (sheets.length >= MAX_SHEETS) break;
        }
      }
    }
    pos = gt + 1;
  }
  return sheets;
}

/** Extract inner text of first direct `<v>...</v>` child in a cell fragment. */
function extractVElement(cellBody: string): string | null {
  let pos = 0;
  while (pos < cellBody.length) {
    const lt = cellBody.indexOf('<', pos);
    if (lt === -1) return null;
    const gt = cellBody.indexOf('>', lt + 1);
    if (gt === -1) return null;
    const inner = cellBody.slice(lt + 1, gt);
    if (!inner.startsWith('/') && !inner.startsWith('!') && !inner.startsWith('?')) {
      const selfClosing = inner.endsWith('/');
      let nameEnd = 0;
      while (nameEnd < inner.length && inner.charCodeAt(nameEnd) > 32 && inner[nameEnd] !== '/') {
        nameEnd++;
      }
      const tag = inner.slice(0, nameEnd);
      if (localTagName(tag) === 'v') {
        if (selfClosing) return '';
        const closeTag = `</${tag}>`;
        const closeIdx = cellBody.indexOf(closeTag, gt + 1);
        if (closeIdx === -1) return null;
        return decodeXmlText(cellBody.slice(gt + 1, closeIdx));
      }
    }
    pos = gt + 1;
  }
  return null;
}

/** Parse a single OOXML worksheet XML (`xl/worksheets/sheetN.xml`) into a dense 2D string grid. */
function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  let currentRowIdx = 0;
  let pos = 0;

  while (pos < xml.length && rows.length < MAX_ROWS_PER_SHEET) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) break;
    const gt = xml.indexOf('>', lt + 1);
    if (gt === -1) break;
    const inner = xml.slice(lt + 1, gt);
    if (!inner.startsWith('/') && !inner.startsWith('!') && !inner.startsWith('?')) {
      const selfClosing = inner.endsWith('/');
      let nameEnd = 0;
      while (nameEnd < inner.length && inner.charCodeAt(nameEnd) > 32 && inner[nameEnd] !== '/') {
        nameEnd++;
      }
      const tag = inner.slice(0, nameEnd);
      if (localTagName(tag) === 'row') {
        const rowAttrs = parseXmlAttrs(inner.slice(nameEnd));
        const rAttr = rowAttrs.get('r');
        const targetRowIdx = rAttr ? Math.max(0, parseInt(rAttr, 10) - 1) : currentRowIdx;
        // Preserve blank rows between multi-block panels without exploding on huge empty gaps
        if (targetRowIdx > rows.length && targetRowIdx < MAX_ROWS_PER_SHEET) {
          const gap = Math.min(targetRowIdx - rows.length, 4);
          for (let g = 0; g < gap; g++) rows.push([]);
        }
        if (selfClosing) {
          rows.push([]);
          currentRowIdx = targetRowIdx + 1;
          pos = gt + 1;
          continue;
        }
        const closeTag = `</${tag}>`;
        const closeIdx = xml.indexOf(closeTag, gt + 1);
        if (closeIdx === -1) break;
        const rowBody = xml.slice(gt + 1, closeIdx);
        const cells: string[] = [];
        let nextCol = 0;
        let cPos = 0;
        while (cPos < rowBody.length) {
          const cLt = rowBody.indexOf('<', cPos);
          if (cLt === -1) break;
          const cGt = rowBody.indexOf('>', cLt + 1);
          if (cGt === -1) break;
          const cInner = rowBody.slice(cLt + 1, cGt);
          if (!cInner.startsWith('/') && !cInner.startsWith('!') && !cInner.startsWith('?')) {
            const cSelf = cInner.endsWith('/');
            let cNameEnd = 0;
            while (
              cNameEnd < cInner.length &&
              cInner.charCodeAt(cNameEnd) > 32 &&
              cInner[cNameEnd] !== '/'
            ) {
              cNameEnd++;
            }
            const cTag = cInner.slice(0, cNameEnd);
            if (localTagName(cTag) === 'c') {
              const cAttrs = parseXmlAttrs(cInner.slice(cNameEnd));
              const ref = cAttrs.get('r');
              const cType = cAttrs.get('t') ?? 'n';
              const colIdx = ref ? cellRefToColIndex(ref) : nextCol;
              let value = '';
              if (!cSelf) {
                const cClose = `</${cTag}>`;
                const cCloseIdx = rowBody.indexOf(cClose, cGt + 1);
                if (cCloseIdx === -1) break;
                const cBody = rowBody.slice(cGt + 1, cCloseIdx);
                if (cType === 'inlineStr') {
                  value = collectTElements(cBody);
                } else {
                  const rawV = extractVElement(cBody);
                  if (rawV !== null) {
                    if (cType === 's') {
                      const sIdx = parseInt(rawV, 10);
                      value = sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : '';
                    } else if (cType === 'b') {
                      value = rawV === '1' || rawV.toLowerCase() === 'true' ? 'TRUE' : 'FALSE';
                    } else if (cType === 'e') {
                      value = '';
                    } else {
                      value = rawV;
                    }
                  }
                }
                cPos = cCloseIdx + cClose.length;
              } else {
                cPos = cGt + 1;
              }
              if (colIdx >= 0 && colIdx < MAX_COLS_PER_ROW) {
                while (cells.length <= colIdx) cells.push('');
                cells[colIdx] = value.trim();
                nextCol = colIdx + 1;
              }
              continue;
            }
          }
          cPos = cGt + 1;
        }
        rows.push(cells);
        currentRowIdx = targetRowIdx + 1;
        pos = closeIdx + closeTag.length;
        continue;
      }
    }
    pos = gt + 1;
  }

  return rows;
}

/** Parse OpenDocument Spreadsheet (.ods) `content.xml`. */
function parseOdsContentXml(xml: string): ParsedWorksheet[] {
  const sheets: ParsedWorksheet[] = [];
  let pos = 0;
  while (pos < xml.length && sheets.length < MAX_SHEETS) {
    const tStart = xml.indexOf('<table:table', pos);
    if (tStart === -1) break;
    const afterName = xml.charCodeAt(tStart + 12);
    if (afterName > 32 && xml[tStart + 12] !== '>' && xml[tStart + 12] !== '/') {
      pos = tStart + 12;
      continue;
    }
    const tGt = xml.indexOf('>', tStart);
    if (tGt === -1) break;
    const attrs = parseXmlAttrs(xml.slice(tStart + 12, tGt));
    const sheetName = attrs.get('table:name') ?? attrs.get('name') ?? `Sheet${sheets.length + 1}`;
    const tClose = xml.indexOf('</table:table>', tGt + 1);
    if (tClose === -1) break;
    const body = xml.slice(tGt + 1, tClose);

    const rows: string[][] = [];
    let rPos = 0;
    while (rPos < body.length && rows.length < MAX_ROWS_PER_SHEET) {
      const rStart = body.indexOf('<table:table-row', rPos);
      if (rStart === -1) break;
      const rGt = body.indexOf('>', rStart);
      if (rGt === -1) break;
      const rSelf = body[rGt - 1] === '/';
      if (rSelf) {
        rows.push([]);
        rPos = rGt + 1;
        continue;
      }
      const rClose = body.indexOf('</table:table-row>', rGt + 1);
      if (rClose === -1) break;
      const rBody = body.slice(rGt + 1, rClose);

      const cells: string[] = [];
      let cPos = 0;
      while (cPos < rBody.length && cells.length < MAX_COLS_PER_ROW) {
        const cStart = rBody.indexOf('<table:table-cell', cPos);
        if (cStart === -1) break;
        const cGt = rBody.indexOf('>', cStart);
        if (cGt === -1) break;
        const cSelf = rBody[cGt - 1] === '/';
        const cAttrs = parseXmlAttrs(rBody.slice(cStart + 17, cGt));
        const repeatRaw = parseInt(cAttrs.get('number-columns-repeated') ?? '1', 10);
        const repeat = Number.isFinite(repeatRaw) && repeatRaw > 0 ? Math.min(repeatRaw, MAX_COL_REPEAT) : 1;
        let text = '';
        if (!cSelf) {
          const cClose = rBody.indexOf('</table:table-cell>', cGt + 1);
          if (cClose === -1) break;
          const cBody = rBody.slice(cGt + 1, cClose);
          const vType = cAttrs.get('value-type');
          if ((vType === 'float' || vType === 'percentage' || vType === 'currency') && cAttrs.has('value')) {
            text = cAttrs.get('value') ?? '';
          } else {
            // Strip tags inside <text:p> linearly
            let pOut = '';
            let inTag = false;
            for (let k = 0; k < cBody.length; k++) {
              if (cBody[k] === '<') inTag = true;
              else if (cBody[k] === '>') inTag = false;
              else if (!inTag) pOut += cBody[k];
            }
            text = decodeXmlText(pOut).trim();
          }
          cPos = cClose + 19;
        } else {
          cPos = cGt + 1;
        }
        // Skip trailing massive empty repeats
        if (text === '' && repeat > 20 && rBody.indexOf('<table:table-cell', cPos) === -1) {
          break;
        }
        for (let rep = 0; rep < repeat && cells.length < MAX_COLS_PER_ROW; rep++) {
          cells.push(text);
        }
      }
      // Trim trailing empty cells
      while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
      rows.push(cells);
      rPos = rClose + 18;
    }

    // Trim trailing empty rows
    while (rows.length > 0 && rows[rows.length - 1].length === 0) rows.pop();
    sheets.push({ name: sheetName, rows });
    pos = tClose + 14;
  }
  return sheets;
}

/**
 * Read an `.xlsx` (OOXML) or `.ods` (OpenDocument) workbook from raw bytes.
 * Rejects legacy binary `.xls` (OLE2 97–2003) with a clear guidance message.
 */
export async function readSpreadsheetBytes(
  input: ArrayBuffer | Uint8Array,
  fileName = 'workbook.xlsx'
): Promise<ParsedWorksheet[]> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength === 0) {
    throw new Error(`File "${fileName}" is empty.`);
  }
  if (isLegacyOle2Binary(bytes) || (/\.xls$/i.test(fileName) && !(bytes[0] === 0x50 && bytes[1] === 0x4b))) {
    throw new Error(
      `Legacy binary Excel 97–2003 (.xls) files are not supported after removing vulnerable SheetJS (xlsx@0.18.5). Please open "${fileName}" in Excel, LibreOffice Calc, or Apple Numbers and save it as .xlsx or .csv.`
    );
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    throw new Error(`"${fileName}" is not a valid ZIP-based .xlsx or .ods spreadsheet.`);
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error(`Could not decompress "${fileName}" — ensure it is a valid, unencrypted .xlsx or .ods file.`);
  }

  const budget = { remaining: MAX_TOTAL_XML_BYTES };

  // OpenDocument (.ods)
  const odsContent = await readBoundedXml(zip, 'content.xml', budget);
  if (odsContent && !zip.file('xl/workbook.xml')) {
    return parseOdsContentXml(odsContent);
  }

  // OOXML (.xlsx)
  const wbXml = await readBoundedXml(zip, 'xl/workbook.xml', budget);
  if (!wbXml) {
    throw new Error(`"${fileName}" is missing xl/workbook.xml (not a standard .xlsx workbook).`);
  }

  const relsXml = await readBoundedXml(zip, 'xl/_rels/workbook.xml.rels', budget);
  const rels = relsXml ? parseWorkbookRels(relsXml) : new Map<string, string>();

  const sharedXml = await readBoundedXml(zip, 'xl/sharedStrings.xml', budget);
  const sharedStrings = sharedXml ? parseSharedStrings(sharedXml) : [];

  const sheetDefs = parseWorkbookSheets(wbXml);
  const worksheets: ParsedWorksheet[] = [];

  for (let i = 0; i < sheetDefs.length; i++) {
    const def = sheetDefs[i];
    const target = rels.get(def.relId) ?? `xl/worksheets/sheet${i + 1}.xml`;
    const sheetXml = await readBoundedXml(zip, target, budget);
    if (!sheetXml) continue;
    worksheets.push({
      name: def.name,
      rows: parseWorksheetXml(sheetXml, sharedStrings),
    });
  }

  return worksheets;
}

/** Sanitise and deduplicate an Excel worksheet tab name (<= 31 chars, no forbidden chars). */
export function sanitizeExcelSheetName(raw: string, used: Set<string>): string {
  const cleaned =
    stripIllegalXmlChars(raw)
      .replace(/[\\/*?:[\]]/g, '')
      .replace(/^'+|'+$/g, '')
      .trim()
      .slice(0, 28) || 'Sheet';
  let candidate = cleaned;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${n++}`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Build a standards-compliant multi-sheet OOXML `.xlsx` workbook as `Uint8Array`.
 * Compatible with Microsoft Excel (macOS/Windows/Web), LibreOffice Calc, Apple Numbers,
 * Google Sheets, pandas/openpyxl, and `readSpreadsheetBytes`.
 */
export async function buildXlsxWorkbookBytes(sheets: SheetInput[]): Promise<Uint8Array> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const finalSheets = (sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [] }]).map((s) => ({
    name: sanitizeExcelSheetName(s.name, usedNames),
    rows: s.rows,
  }));

  const sheetContentTypes = finalSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      sheetContentTypes +
      `</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`
  );

  const wbSheetEntries = finalSheets
    .map(
      (s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheetEntries}</sheets>` +
      `</workbook>`
  );

  const wbRelEntries = finalSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');
  const styleRelId = `rId${finalSheets.length + 1}`;

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      wbRelEntries +
      `<Relationship Id="${styleRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`
  );

  // Minimal valid styles.xml (required by Excel & Numbers for reliable opening)
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="1"><font><sz val="10"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>` +
      `</styleSheet>`
  );

  for (let sIdx = 0; sIdx < finalSheets.length; sIdx++) {
    const sheet = finalSheets[sIdx];
    const rowXmlParts: string[] = [];
    let maxCol = 0;

    for (let rIdx = 0; rIdx < sheet.rows.length; rIdx++) {
      const row = sheet.rows[rIdx];
      if (!row || row.length === 0) continue;
      const cellParts: string[] = [];
      for (let cIdx = 0; cIdx < row.length; cIdx++) {
        const val = row[cIdx];
        if (val === null || val === undefined || val === '') continue;
        if (cIdx + 1 > maxCol) maxCol = cIdx + 1;
        const ref = `${colIndexToLetters(cIdx)}${rIdx + 1}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          cellParts.push(`<c r="${ref}" t="n"><v>${val}</v></c>`);
        } else if (typeof val === 'boolean') {
          cellParts.push(`<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`);
        } else {
          // Strict inlineStr prevents Excel from evaluating text as formulas
          const escaped = escapeXml(String(val));
          cellParts.push(
            `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escaped}</t></is></c>`
          );
        }
      }
      if (cellParts.length > 0) {
        rowXmlParts.push(`<row r="${rIdx + 1}">${cellParts.join('')}</row>`);
      }
    }

    const dim =
      sheet.rows.length > 0 && maxCol > 0
        ? `<dimension ref="A1:${colIndexToLetters(maxCol - 1)}${sheet.rows.length}"/>`
        : '<dimension ref="A1"/>';

    zip.file(
      `xl/worksheets/sheet${sIdx + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        dim +
        `<sheetData>${rowXmlParts.join('')}</sheetData>` +
        `</worksheet>`
    );
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
