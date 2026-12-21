import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import JSZip from 'jszip';
import {
  buildXlsxWorkbookBytes,
  colIndexToLetters,
  readSpreadsheetBytes,
  sanitizeExcelSheetName,
} from '../ingest/ooxmlXlsx';
import { parseExcelBytesToTables } from '../ingest/excelParser';
import {
  MIGRATION_MARKER_KEY,
  STORAGE_KEY,
  clearUserProjects,
  loadAndMigrateProjects,
  saveUserProjects,
  type StorageLike,
} from './projectStorage';
import type { StudyProject } from '../types';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { dump: () => Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test('OOXML .xlsx writer & reader round-trip multi-sheet workbook with entities, Unicode, numbers, and formula-like strings', async () => {
  assert.equal(colIndexToLetters(0), 'A');
  assert.equal(colIndexToLetters(25), 'Z');
  assert.equal(colIndexToLetters(26), 'AA');
  assert.equal(colIndexToLetters(27), 'AB');

  const used = new Set<string>();
  assert.equal(sanitizeExcelSheetName('Bad:Name/With*Chars?[]', used), 'BadNameWithChars');
  assert.equal(sanitizeExcelSheetName('Bad:Name/With*Chars?[]', used), 'BadNameWithChars_2');

  const bytes = await buildXlsxWorkbookBytes([
    {
      name: 'Calibration_Curve',
      rows: [
        ['Conc_mg_L', 'Response_AU', 'Note', 'Valid', 'FormulaText'],
        [5, 40.5, 'Low <baseline> & "quoted" µg', true, '=CMD|calc'],
        [25, 133.25, "Single 'quote' test", false, '+1+1'],
        [-10, 0, null, undefined, 'Normal text'],
      ],
    },
    {
      name: 'Summary_Block',
      rows: [
        ['Panel A: Membranes'],
        ['Membrane', 'Mean', 'SD'],
        ['Membrane_A', 88.4, 1.9],
        ['Membrane_B', 81.2, 2.7],
      ],
    },
  ]);

  // Verify ZIP structure uses inlineStr (never <f>) for formula-like strings
  const zip = await JSZip.loadAsync(bytes);
  const sheet1Xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
  assert.ok(!sheet1Xml.includes('<f>'), 'exported workbook must never emit formula <f> tags for text');
  assert.ok(sheet1Xml.includes('t="inlineStr"'));

  const tables = await parseExcelBytesToTables(bytes, 'roundtrip.xlsx', 'rt');
  assert.equal(tables.length, 2);
  assert.equal(tables[0].sheetName, 'Calibration_Curve');
  assert.equal(tables[0].rows.length, 3);
  assert.equal(tables[0].rows[0].Conc_mg_L, 5);
  assert.equal(tables[0].rows[0].Response_AU, 40.5);
  assert.equal(tables[0].rows[0].Note, 'Low <baseline> & "quoted" µg');
  assert.equal(tables[0].rows[0].Valid, 'TRUE');
  assert.equal(tables[0].rows[0].FormulaText, '=CMD|calc');
  assert.equal(tables[0].rows[2].Conc_mg_L, -10);
  assert.equal(tables[0].rows[2].Response_AU, 0);
  assert.equal(tables[1].rows.length, 2);
  assert.equal(tables[1].rows[0].Mean, 88.4);
});

test('OOXML reader resists prototype pollution keys and rejects legacy binary .xls OLE2 files', async () => {
  const protoWorkbook = await buildXlsxWorkbookBytes([
    {
      name: '__proto__',
      rows: [
        ['__proto__', 'constructor', 'prototype', 'Value'],
        ['a', 'b', 'c', 42],
      ],
    },
  ]);
  const sheets = await readSpreadsheetBytes(protoWorkbook, 'proto.xlsx');
  assert.equal(sheets.length, 1);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  const ole2Header = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  await assert.rejects(
    () => readSpreadsheetBytes(ole2Header, 'legacy97.xls'),
    /Legacy binary Excel 97–2003 \(\.xls\)/
  );

  await assert.rejects(
    () => readSpreadsheetBytes(new Uint8Array([1, 2, 3, 4]), 'corrupt.xlsx'),
    /not a valid ZIP-based/
  );
});

test('OOXML reader parses OpenDocument (.ods) spreadsheets', async () => {
  const zip = new JSZip();
  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ` +
      `xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" ` +
      `xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">` +
      `<office:body><office:spreadsheet>` +
      `<table:table table:name="ODS_Sheet">` +
      `<table:table-row><table:table-cell><text:p>Sample</text:p></table:table-cell>` +
      `<table:table-cell><text:p>Recovery</text:p></table:table-cell></table:table-row>` +
      `<table:table-row><table:table-cell><text:p>S1</text:p></table:table-cell>` +
      `<table:table-cell office:value-type="float" office:value="94.6"><text:p>94.6</text:p></table:table-cell></table:table-row>` +
      `<table:table-row><table:table-cell><text:p>S2</text:p></table:table-cell>` +
      `<table:table-cell office:value-type="float" office:value="88.1"><text:p>88.1</text:p></table:table-cell></table:table-row>` +
      `</table:table></office:spreadsheet></office:body></office:document-content>`
  );
  const odsBytes = await zip.generateAsync({ type: 'uint8array' });
  const tables = await parseExcelBytesToTables(odsBytes, 'lab_data.ods', 'ods');
  assert.equal(tables.length, 1);
  assert.equal(tables[0].sheetName, 'ODS_Sheet');
  assert.equal(tables[0].rows[0].Sample, 'S1');
  assert.equal(tables[0].rows[0].Recovery, 94.6);
  assert.equal(tables[0].rows[1].Recovery, 88.1);
});

test('OOXML reader parses external SheetJS-generated .xlsx fixture when present (sharedStrings, formulas, multi-block)', async () => {
  const fixturePath = '/tmp/sheetjs_fixture.xlsx';
  if (!fs.existsSync(fixturePath)) return;
  const raw = fs.readFileSync(fixturePath);
  const tables = await parseExcelBytesToTables(new Uint8Array(raw), 'sheetjs_fixture.xlsx', 'sj');
  assert.equal(tables.length, 3, 'Expected EME_Runs + 2 multi-block panels');
  const runs = tables[0];
  assert.equal(runs.sheetName, 'EME_Runs');
  assert.equal(runs.rows.length, 5);
  assert.equal(runs.rows[0].Voltage_V, 20);
  assert.equal(runs.rows[0].Notes, 'Low <voltage> & baseline');
  assert.equal(runs.rows[0].Formula_Test, 30, 'Cached formula <v> value preserved');
  assert.equal(runs.rows[1].Notes, 'Optimal "peak" run');
  assert.equal(runs.rows[1].Formula_Test, 'TRUE');
  assert.equal(runs.rows[3].Recovery_pct, null, 'Empty numeric cell stays null');
  assert.equal(runs.rows[4].Voltage_V, -5);
  assert.equal(runs.rows[4].Recovery_pct, 0);
  assert.equal(tables[1].rows.length, 3);
  assert.equal(tables[2].rows.length, 2);
});

test('projectStorage safely migrates legacy user projects, strips preloaded benchmarks, keeps legacy keys intact, and is idempotent', () => {
  const legacyUserStudy = {
    id: 'user_study_legacy_1',
    shortTitle: 'Legacy Hydrogel Run',
    isBenchmark: false,
    metadata: { title: 'Legacy Hydrogel Study', discipline: 'Materials Science & Nanotechnology' },
    tables: [{ id: 't1', name: 'Sheet1', columns: ['x'], rows: [{ x: 1 }], profiles: [], provenance: 'raw', fileName: 'a.csv', description: '', mappedTargets: [] }],
    activeTableId: 't1',
  };
  const legacyBenchmark = {
    id: 'benchmark_legacy_sample',
    shortTitle: 'Legacy Demo Benchmark',
    isBenchmark: true,
    benchmarkKey: 'legacy_demo',
    metadata: { title: 'Preloaded Demo Study' },
    tables: [],
  };
  const customKeyStudy = {
    id: 'user_study_custom_2',
    shortTitle: 'Older Clinical Cohort',
    metadata: { title: 'Clinical Cohort' },
    tables: [],
  };
  const existingV2Study = {
    id: 'user_study_v2_keep',
    shortTitle: 'Current V2 Study',
    isBenchmark: false,
    metadata: { title: 'Current V2 Study' },
    tables: [],
  };

  const store = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify([existingV2Study]),
    veristat_user_projects_v1: JSON.stringify([legacyUserStudy, legacyBenchmark, existingV2Study]),
    veristat_studies_custom: JSON.stringify({ studies: [customKeyStudy] }),
    veristat_corrupt: '{not valid json',
  });

  const first = loadAndMigrateProjects(store);
  assert.equal(first.migratedCount, 2, 'Should migrate 2 unique non-benchmark studies');
  assert.equal(first.projects.length, 3, 'Should retain 1 existing v2 + 2 migrated studies');
  assert.ok(!first.projects.some((p) => p.id === 'benchmark_legacy_sample'), 'Benchmark must be excluded');
  const migrated1 = first.projects.find((p) => p.id === 'user_study_legacy_1')!;
  assert.ok(Array.isArray(migrated1.reconstructedTables), 'Optional v2 fields backfilled');
  assert.ok(Array.isArray(migrated1.sequentialFigures), 'Optional v2 fields backfilled');
  assert.equal(store.getItem(MIGRATION_MARKER_KEY), '1');
  // Non-destructive: legacy key preserved untouched
  assert.ok(store.getItem('veristat_user_projects_v1') !== null);

  // Second load is idempotent (0 newly migrated)
  const second = loadAndMigrateProjects(store);
  assert.equal(second.migratedCount, 0);
  assert.equal(second.projects.length, 3);

  // Save + clear does not resurrect legacy benchmarks or cleared projects
  saveUserProjects(second.projects as StudyProject[], store);
  clearUserProjects(store);
  const afterClear = loadAndMigrateProjects(store);
  assert.equal(afterClear.projects.length, 0);
  assert.equal(afterClear.migratedCount, 0);
});
