import type { DataProvenance, DataTableAsset } from '../types';
import {
  buildRowsFromStrings,
  detectSummarySpec,
  profileColumns,
  splitMultiBlockGrid,
} from './csvParser';
import { readSpreadsheetBytes } from './ooxmlXlsx';

/**
 * Parses an Excel OOXML (.xlsx) or OpenDocument (.ods) workbook in the browser using
 * the hardened JSZip-based OOXML parser (replacing vulnerable xlsx@0.18.5).
 * Returns one or more DataTableAssets per worksheet (handles multi-block panels too).
 */
export async function parseExcelBytesToTables(
  bytes: ArrayBuffer | Uint8Array,
  fileName: string,
  idPrefix: string,
  defaultProvenance?: DataProvenance
): Promise<DataTableAsset[]> {
  const worksheets = await readSpreadsheetBytes(bytes, fileName);
  const results: DataTableAsset[] = [];

  worksheets.forEach((ws, sIdx) => {
    const sheetName = ws.name;
    const rawSnapshot = ws.rows.slice(0, 250).map((r) => r.slice(0, 80));
    const blocks = splitMultiBlockGrid(ws.rows);
    blocks.forEach((blk, bIdx) => {
      const rows = buildRowsFromStrings(blk.headers, blk.dataRows);
      if (rows.length === 0) return;
      const profiles = profileColumns(blk.headers, rows);
      const summarySpec = detectSummarySpec(
        blk.title !== 'Primary Table' ? blk.title : sheetName,
        blk.headers
      );
      const provenance: DataProvenance = defaultProvenance ?? (summarySpec ? 'summary' : 'raw');
      const displayTitle = blocks.length > 1 ? `${sheetName} — ${blk.title}` : sheetName;
      results.push({
        id: `${idPrefix}_s${sIdx + 1}_b${bIdx + 1}`,
        name: displayTitle,
        fileName,
        sheetName,
        provenance,
        description: summarySpec
          ? `Worksheet "${sheetName}" summary data (mean ± SD, n = ${summarySpec.n}).`
          : `Worksheet "${sheetName}" (${rows.length} rows × ${blk.headers.length} columns) from ${fileName}.`,
        encodingNote: /\.ods$/i.test(fileName)
          ? 'OpenDocument (.ods) via hardened XML parser'
          : 'Excel OOXML (.xlsx) via hardened JSZip parser',
        mappedTargets: [],
        columns: blk.headers,
        rows,
        profiles,
        summarySpec,
        rawSheetGrid: blocks.length === 1 ? rawSnapshot : [blk.headers, ...blk.dataRows.slice(0, 249)],
        detectedHeaderRowIndex: 0,
      });
    });
  });

  return results;
}
