/**
 * Bulk ZIP Export & Complete Scientific Report Generator.
 * - Download All Figures (.zip): SVG + 300 DPI PNG + optional 600 DPI PNG + PDF + index + captions + manifest
 * - Download All Tables (.zip): Multi-sheet Excel (.xlsx) + CSVs + PDFs + LaTeX + Markdown + index + manifest
 * - Complete Scientific Report (.pdf): Cover, metadata, equations, embedded figures, tables, provenance
 */

import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { buildXlsxWorkbookBytes, type SheetInput } from '../ingest/ooxmlXlsx';
import type {
  ReconstructedTableAsset,
  ScientificTableOutput,
  SequentialFigureItem,
  StudyProject,
} from '../types';
import {
  sanitizeFilename,
  tableToLatex,
  tableToMarkdown,
} from './exporters';
import { reconstructedToScientificTable } from '../chem/analyticalChem';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Strict safe ZIP entry filename preventing path traversal or invalid chars */
export function safeZipEntryName(raw: string, fallback = 'item'): string {
  const cleaned = raw
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 68);
  return cleaned || fallback;
}

/** CSV cell escaper preserving exact numeric values while neutralizing spreadsheet formula prefixes on text */
export function escapeCsvCell(v: string | number): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  let s = String(v ?? '');
  // Guard non-numeric text starting with formula triggers (=, @, tab, cr)
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-]?\d/.test(s))) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function tableToCsvString(table: ScientificTableOutput): string {
  return [
    table.headers.map(escapeCsvCell).join(','),
    ...table.rows.map((r) => r.map(escapeCsvCell).join(',')),
  ].join('\n');
}

/** Build a single publication-formatted table PDF as Uint8Array */
export function tableToPdfBytes(table: ScientificTableOutput, tableNum: number): Uint8Array {
  const landscape = table.headers.length >= 6;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = 13;
  const maxW = pageW - m * 2;
  let y = m + 3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  const titleLines = doc.splitTextToSize(`Table ${tableNum}. ${table.title}`, maxW);
  doc.text(titleLines, m, y);
  y += titleLines.length * 4.8 + 1.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  const meta = `Provenance: ${table.provenance.toUpperCase()}${table.originalRef ? ` · Source: ${table.originalRef}` : ''}${table.subtitle ? ` · ${table.subtitle}` : ''}`;
  const metaLines = doc.splitTextToSize(meta, maxW);
  doc.text(metaLines, m, y);
  y += metaLines.length * 3.5 + 3;

  doc.setTextColor(15, 23, 42);
  const nCols = Math.max(1, table.headers.length);
  const firstColW = Math.min(maxW * 0.28, Math.max(30, maxW / nCols * 1.45));
  const otherColW = nCols > 1 ? (maxW - firstColW) / (nCols - 1) : maxW;
  const colX = (i: number) => (i === 0 ? m : m + firstColW + (i - 1) * otherColW);
  const colW = (i: number) => (i === 0 ? firstColW : otherColW);

  const drawHeader = () => {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.line(m, y - 3, pageW - m, y - 3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(nCols > 8 ? 6.5 : 7.5);
    table.headers.forEach((h, i) => {
      const txt = String(h).slice(0, Math.max(8, Math.floor(colW(i) / 1.7)));
      const isNum = table.numericColIndices.includes(i);
      doc.text(txt, isNum ? colX(i) + colW(i) - 1.2 : colX(i) + 0.8, y, {
        align: isNum ? 'right' : 'left',
      });
    });
    y += 2;
    doc.setLineWidth(0.35);
    doc.line(m, y, pageW - m, y);
    y += 3.8;
  };

  drawHeader();
  doc.setFont('courier', 'normal');
  doc.setFontSize(nCols > 8 ? 6.2 : 7.0);

  for (const row of table.rows) {
    if (y > pageH - m - 16) {
      doc.addPage();
      y = m + 6;
      drawHeader();
      doc.setFont('courier', 'normal');
      doc.setFontSize(nCols > 8 ? 6.2 : 7.0);
    }
    row.forEach((cell, i) => {
      const maxChars = Math.max(8, Math.floor(colW(i) / 1.55));
      const txt = String(cell ?? '').slice(0, maxChars);
      const isNum = table.numericColIndices.includes(i);
      doc.text(txt, isNum ? colX(i) + colW(i) - 1.2 : colX(i) + 0.8, y, {
        align: isNum ? 'right' : 'left',
      });
    });
    y += 3.8;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.12);
    doc.line(m, y - 2.6, pageW - m, y - 2.6);
  }

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.line(m, y - 1.8, pageW - m, y - 1.8);
  y += 3;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  const fnText = `${table.footnote}${table.equationNote ? ` Formula/Summary: ${table.equationNote}` : ''}`;
  const fnLines = doc.splitTextToSize(fnText, maxW);
  doc.text(fnLines.slice(0, 6), m, y);

  const ab = doc.output('arraybuffer');
  return new Uint8Array(ab);
}

/** Rasterise raw SVG XML string to PNG bytes (browser only) */
export async function svgXmlToPngBytes(
  svgXml: string,
  widthHint: number,
  heightHint: number,
  dpi: 150 | 300 | 600 = 300
): Promise<{ bytes: Uint8Array; dataUrl: string; width: number; height: number }> {
  const scale = dpi / 96;
  const maxScale = Math.min(scale, 6400 / Math.max(widthHint, heightHint, 100));
  const svgBlob = new Blob([svgXml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = (e) => reject(e);
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(widthHint * maxScale));
    canvas.height = Math.max(1, Math.round(heightHint * maxScale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(maxScale, maxScale);
    ctx.drawImage(img, 0, 0, widthHint, heightHint);
    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.split(',')[1] ?? '';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, dataUrl, width: widthHint, height: heightHint };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function figureToPdfBytes(
  pngDataUrl: string,
  width: number,
  height: number,
  figNumber: number,
  title: string,
  caption: string,
  sourceNote: string
): Uint8Array {
  const landscape = width >= height;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2 - 32;
  const ratio = Math.min(maxW / Math.max(1, width), maxH / Math.max(1, height));
  const drawW = width * ratio;
  const drawH = height * ratio;
  const x = (pageW - drawW) / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Figure ${figNumber}. ${title}`.slice(0, 120), margin, margin + 4);
  doc.addImage(pngDataUrl, 'PNG', x, margin + 10, drawW, drawH);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  const capLines = doc.splitTextToSize(caption, maxW);
  doc.text(capLines.slice(0, 4), margin, margin + 14 + drawH);

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text(sourceNote.slice(0, 140), margin, pageH - 8);

  return new Uint8Array(doc.output('arraybuffer'));
}

// ---------------------------------------------------------------------------
// 1. Download All Tables Together (.zip) — Node-safe builder + browser trigger
// ---------------------------------------------------------------------------

export async function buildAllTablesZipBytes(
  study: StudyProject,
  tables: ScientificTableOutput[],
  reconstructedTables: ReconstructedTableAsset[] = []
): Promise<{ bytes: Uint8Array; fileList: string[]; tableCount: number }> {
  const recSci = reconstructedTables.map(reconstructedToScientificTable);
  const combined: ScientificTableOutput[] = [...tables, ...recSci];
  const zip = new JSZip();
  const exportedAt = new Date().toISOString();

  // 1. Multi-sheet Excel workbook (.xlsx)
  const wbSheets: SheetInput[] = [
    {
      name: 'Overview',
      rows: [
        ['Field', 'Value'],
        ['Project Title', study.metadata.title],
        ['Discipline', study.metadata.discipline],
        ['Study Design', study.metadata.studyDesign],
        ['Tables Included', combined.length],
        ['Raw Worksheets', study.tables.length],
        ['Reconstructed Published Tables', recSci.length],
        ['Exported At', exportedAt],
        ['Platform', 'VeriStat Lab'],
      ],
    },
  ];

  const manifestEntries: Record<string, unknown>[] = [];
  const mdIndexLines: string[] = [
    `# Table Index — ${study.metadata.title}`,
    '',
    `Exported: ${exportedAt} · Total tables: ${combined.length}`,
    '',
    '| # | Title | Provenance | Section | Rows × Cols | Source / Ref | Files |',
    '| ---: | --- | --- | --- | --- | --- | --- |',
  ];
  const csvIndexRows: (string | number)[][] = [
    ['Table_Number', 'Title', 'Provenance', 'Section', 'Rows', 'Columns', 'Source_Ref', 'CSV_File', 'PDF_File', 'LaTeX_File', 'Markdown_File'],
  ];
  const allLatex: string[] = [
    `% VeriStat Lab — All Tables (requires \\usepackage{booktabs})`,
    `% Project: ${study.metadata.title}`,
    `% Exported: ${exportedAt}`,
    '',
  ];
  const allMarkdown: string[] = [`# All Scientific Tables — ${study.metadata.title}`, ''];

  combined.forEach((t, idx) => {
    const num = idx + 1;
    const pad = String(num).padStart(2, '0');
    const slug = safeZipEntryName(t.originalRef ? `${t.originalRef}_${t.title}` : t.title, `table_${pad}`);
    const baseName = `Table_${pad}_${slug}`;

    // Worksheet in workbook
    const aoa: (string | number)[][] = [
      [`Table ${num}. ${t.title}`],
      [`Provenance: ${t.provenance.toUpperCase()}${t.originalRef ? ` | Ref: ${t.originalRef}` : ''}`],
      t.subtitle ? [t.subtitle] : [],
      [],
      t.headers,
      ...t.rows,
      [],
      [`Footnote: ${t.footnote}`],
      ...(t.equationNote ? [[`Formula: ${t.equationNote}`]] : []),
    ];
    wbSheets.push({ name: `T${pad}_${t.title}`, rows: aoa });

    // Individual CSV
    const csvPath = `csv/${baseName}.csv`;
    zip.file(csvPath, tableToCsvString(t));

    // Individual LaTeX
    const tex = tableToLatex(t);
    const texPath = `latex/${baseName}.tex`;
    zip.file(texPath, tex);
    allLatex.push(`% --- Table ${num} ---`, tex, '');

    // Individual Markdown
    const md = tableToMarkdown(t);
    const mdPath = `markdown/${baseName}.md`;
    zip.file(mdPath, md);
    allMarkdown.push(md, '', '---', '');

    // Individual PDF
    const pdfPath = `pdf/${baseName}.pdf`;
    zip.file(pdfPath, tableToPdfBytes(t, num));

    mdIndexLines.push(
      `| ${num} | ${t.title.replace(/\|/g, '\\|')} | ${t.provenance.toUpperCase()} | ${t.paperSection ?? 'Results'} | ${t.rows.length} × ${t.headers.length} | ${t.originalRef ?? 'Active dataset'} | \`${csvPath}\`, \`${pdfPath}\`, \`${texPath}\`, \`${mdPath}\` |`
    );
    csvIndexRows.push([
      num,
      t.title,
      t.provenance,
      t.paperSection ?? 'Results',
      t.rows.length,
      t.headers.length,
      t.originalRef ?? 'Active dataset',
      csvPath,
      pdfPath,
      texPath,
      mdPath,
    ]);
    manifestEntries.push({
      tableNumber: num,
      id: t.id,
      title: t.title,
      subtitle: t.subtitle ?? '',
      provenance: t.provenance,
      isOriginalReproduction: t.isOriginalReproduction,
      originalRef: t.originalRef ?? null,
      paperSection: t.paperSection ?? 'Results',
      rowCount: t.rows.length,
      columnCount: t.headers.length,
      headers: t.headers,
      equationNote: t.equationNote ?? null,
      footnote: t.footnote,
      files: { csv: csvPath, pdf: pdfPath, latex: texPath, markdown: mdPath },
    });
  });

  // Also include raw project worksheets in Excel workbook & raw_data/
  study.tables.forEach((dt, idx) => {
    const aoa = [dt.columns, ...dt.rows.map((r) => dt.columns.map((c) => r[c] ?? ''))];
    wbSheets.push({ name: `Raw${idx + 1}_${dt.name}`, rows: aoa });
  });

  const xlsxBytes = await buildXlsxWorkbookBytes(wbSheets);
  const wbPath = `workbook/${safeZipEntryName(study.shortTitle, 'study')}_All_Tables.xlsx`;
  zip.file(wbPath, xlsxBytes);
  zip.file('latex/all_tables.tex', allLatex.join('\n'));
  zip.file('markdown/all_tables.md', allMarkdown.join('\n'));
  zip.file('TABLE_INDEX.md', mdIndexLines.join('\n'));
  zip.file('TABLE_INDEX.csv', csvIndexRows.map((r) => r.map(escapeCsvCell).join(',')).join('\n'));
  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        platform: 'VeriStat Lab',
        bundleType: 'all_tables',
        exportedAt,
        project: {
          id: study.id,
          title: study.metadata.title,
          shortTitle: study.shortTitle,
          discipline: study.metadata.discipline,
          studyDesign: study.metadata.studyDesign,
        },
        workbookFile: wbPath,
        tableCount: combined.length,
        tables: manifestEntries,
      },
      null,
      2
    )
  );

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const fileList = Object.keys(zip.files).sort();
  return { bytes, fileList, tableCount: combined.length };
}

export async function downloadAllTablesZip(
  study: StudyProject,
  tables: ScientificTableOutput[],
  reconstructedTables: ReconstructedTableAsset[] = []
): Promise<{ tableCount: number; fileCount: number }> {
  const { bytes, fileList, tableCount } = await buildAllTablesZipBytes(study, tables, reconstructedTables);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  triggerDownload(blob, `${sanitizeFilename(study.shortTitle)}_All_Tables.zip`);
  return { tableCount, fileCount: fileList.length };
}

// ---------------------------------------------------------------------------
// 2. Download All Figures Together (.zip) — Node-safe SVG builder + Browser PNG/PDF
// ---------------------------------------------------------------------------

export interface RenderedFigurePayload {
  figureNumber: number;
  id: string;
  title: string;
  caption: string;
  interpretation: string;
  sectionGroup: string;
  provenance: string;
  isOriginalReproduction: boolean;
  renderer: string;
  sourceLabel: string;
  analysisLabel: string;
  svgXml: string;
  width: number;
  height: number;
}

export interface BulkFiguresZipOptions {
  includePng300: boolean;
  includePng600: boolean;
  includePdf: boolean;
  onProgress?: (done: number, total: number, label: string) => void;
}

/** Pure/Node-safe ZIP builder for figures when pre-rasterised bytes are optional */
export async function buildAllFiguresZipBytes(
  study: StudyProject,
  figures: RenderedFigurePayload[],
  opts: BulkFiguresZipOptions = { includePng300: true, includePng600: false, includePdf: true }
): Promise<{ bytes: Uint8Array; fileList: string[]; figureCount: number }> {
  const zip = new JSZip();
  const exportedAt = new Date().toISOString();
  const canRaster = typeof document !== 'undefined' && typeof Image !== 'undefined';

  const mdIndex: string[] = [
    `# Figure Index — ${study.metadata.title}`,
    '',
    `Exported: ${exportedAt} · Total figures: ${figures.length}`,
    `Formats: Editable SVG${opts.includePng300 && canRaster ? ', PNG (300 DPI)' : ''}${opts.includePng600 && canRaster ? ', PNG (600 DPI)' : ''}${opts.includePdf && canRaster ? ', PDF' : ''}`,
    '',
    '| Fig # | Title | Category | Section | Provenance | Source Data | Analysis |',
    '| ---: | --- | --- | --- | --- | --- | --- |',
  ];
  const csvIndex: (string | number)[][] = [
    ['Figure_Number', 'Title', 'Category', 'Section', 'Provenance', 'Renderer', 'Source_Data', 'Analysis', 'Caption', 'Interpretation', 'SVG_File'],
  ];
  const manifestFigures: Record<string, unknown>[] = [];
  const captionsMeta: Record<string, unknown>[] = [];

  for (let i = 0; i < figures.length; i++) {
    const fig = figures[i];
    const pad = String(fig.figureNumber).padStart(2, '0');
    const slug = safeZipEntryName(fig.title, `figure_${pad}`);
    const base = `Fig_${pad}_${slug}`;
    opts.onProgress?.(i, figures.length, `Packaging Figure ${fig.figureNumber}: ${fig.title.slice(0, 42)}…`);

    const svgPath = `svg/${base}.svg`;
    zip.file(svgPath, fig.svgXml);

    const files: Record<string, string> = { svg: svgPath };

    let png300DataUrl: string | null = null;
    if (canRaster && (opts.includePng300 || opts.includePdf)) {
      try {
        const res300 = await svgXmlToPngBytes(fig.svgXml, fig.width, fig.height, 300);
        png300DataUrl = res300.dataUrl;
        if (opts.includePng300) {
          const p300 = `png_300dpi/${base}_300dpi.png`;
          zip.file(p300, res300.bytes);
          files.png_300dpi = p300;
        }
      } catch {
        // Keep SVG even if browser canvas rejects a specific font/image
      }
    }

    if (canRaster && opts.includePng600) {
      try {
        const res600 = await svgXmlToPngBytes(fig.svgXml, fig.width, fig.height, 600);
        const p600 = `png_600dpi/${base}_600dpi.png`;
        zip.file(p600, res600.bytes);
        files.png_600dpi = p600;
      } catch {
        // Skip 600 DPI on memory limit
      }
    }

    if (canRaster && opts.includePdf && png300DataUrl) {
      try {
        const pdfBytes = figureToPdfBytes(
          png300DataUrl,
          fig.width,
          fig.height,
          fig.figureNumber,
          fig.title,
          fig.caption,
          `Source: ${fig.sourceLabel} · Method: ${fig.analysisLabel} · Provenance: ${fig.provenance.toUpperCase()}`
        );
        const pdfPath = `pdf/${base}.pdf`;
        zip.file(pdfPath, pdfBytes);
        files.pdf = pdfPath;
      } catch {
        // Skip individual PDF on error
      }
    }

    const catLabel = fig.isOriginalReproduction ? 'A. Original Reproduction' : 'B. Additional Visualisation';
    mdIndex.push(
      `| ${fig.figureNumber} | ${fig.title.replace(/\|/g, '\\|')} | ${catLabel} | ${fig.sectionGroup} | ${fig.provenance.toUpperCase()} | ${fig.sourceLabel.replace(/\|/g, '\\|')} | ${fig.analysisLabel.replace(/\|/g, '\\|')} |`
    );
    csvIndex.push([
      fig.figureNumber,
      fig.title,
      catLabel,
      fig.sectionGroup,
      fig.provenance,
      fig.renderer,
      fig.sourceLabel,
      fig.analysisLabel,
      fig.caption,
      fig.interpretation,
      svgPath,
    ]);
    captionsMeta.push({
      figureNumber: fig.figureNumber,
      title: fig.title,
      caption: fig.caption,
      interpretation: fig.interpretation,
      section: fig.sectionGroup,
      provenance: fig.provenance,
    });
    manifestFigures.push({
      figureNumber: fig.figureNumber,
      id: fig.id,
      title: fig.title,
      category: catLabel,
      section: fig.sectionGroup,
      provenance: fig.provenance,
      renderer: fig.renderer,
      dimensionsPx: { width: fig.width, height: fig.height },
      sourceData: fig.sourceLabel,
      statisticalAnalysis: fig.analysisLabel,
      files,
    });
  }

  mdIndex.push('', '## Captions & Scientific Interpretations', '');
  figures.forEach((f) => {
    mdIndex.push(
      `### Figure ${f.figureNumber}. ${f.title}`,
      `- **Caption:** ${f.caption}`,
      `- **Interpretation:** ${f.interpretation}`,
      `- **Source & Method:** ${f.sourceLabel} · ${f.analysisLabel} (${f.provenance.toUpperCase()})`,
      ''
    );
  });

  zip.file('FIGURE_INDEX.md', mdIndex.join('\n'));
  zip.file('FIGURE_INDEX.csv', csvIndex.map((r) => r.map(escapeCsvCell).join(',')).join('\n'));
  zip.file('captions_and_metadata.json', JSON.stringify(captionsMeta, null, 2));
  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        platform: 'VeriStat Lab',
        bundleType: 'all_figures',
        exportedAt,
        project: {
          id: study.id,
          title: study.metadata.title,
          shortTitle: study.shortTitle,
          discipline: study.metadata.discipline,
        },
        options: {
          includeSvg: true,
          includePng300: opts.includePng300 && canRaster,
          includePng600: opts.includePng600 && canRaster,
          includePdf: opts.includePdf && canRaster,
        },
        figureCount: figures.length,
        figures: manifestFigures,
      },
      null,
      2
    )
  );

  opts.onProgress?.(figures.length, figures.length, 'Compressing ZIP archive…');
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { bytes, fileList: Object.keys(zip.files).sort(), figureCount: figures.length };
}

export async function downloadAllFiguresZip(
  study: StudyProject,
  figures: RenderedFigurePayload[],
  opts: BulkFiguresZipOptions
): Promise<{ figureCount: number; fileCount: number }> {
  const { bytes, fileList, figureCount } = await buildAllFiguresZipBytes(study, figures, opts);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  triggerDownload(blob, `${sanitizeFilename(study.shortTitle)}_All_Figures.zip`);
  return { figureCount, fileCount: fileList.length };
}

// ---------------------------------------------------------------------------
// 3. Complete Scientific Report PDF (Metadata + Figures + Tables + Provenance)
// ---------------------------------------------------------------------------

export async function downloadCompleteScientificReportPdf(
  study: StudyProject,
  tables: ScientificTableOutput[],
  reconstructedTables: ReconstructedTableAsset[],
  renderedFigures: RenderedFigurePayload[],
  sections: {
    includeAbstract: boolean;
    includeMethods: boolean;
    includeFigures: boolean;
    includeTables: boolean;
    includeDiscrepancies: boolean;
    includeLimitations: boolean;
  },
  onProgress?: (msg: string) => void
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = 15;
  const maxW = pageW - m * 2;
  let y = m + 8;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - m - 6) {
      doc.addPage();
      y = m + 6;
    }
  };

  // Header Banner (clean editorial typography)
  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(29, 78, 216);
  doc.text('VERISTAT LAB  ·  COMPLETE SCIENTIFIC ANALYSIS REPORT', m, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const tLines = doc.splitTextToSize(study.metadata.title || study.shortTitle, maxW);
  doc.text(tLines, m, y);
  y += tLines.length * 7 + 3;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${study.metadata.discipline}  ·  ${study.metadata.studyDesign || 'Quantitative Research Study'}`,
    m,
    y
  );
  y += 4.5;
  doc.text(
    `Generated: ${new Date().toLocaleString()}  ·  Worksheets: ${study.tables.length}  ·  Figures: ${renderedFigures.length}  ·  Tables: ${tables.length + reconstructedTables.length}`,
    m,
    y
  );
  y += 5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(m, y, pageW - m, y);
  y += 8;

  // Abstract & Objectives
  if (sections.includeAbstract) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('1. Executive Overview & Research Objectives', m, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(30, 41, 59);
    const absText = study.metadata.abstract || 'No abstract supplied. Analyses below were computed directly from imported experimental datasets.';
    const absLines = doc.splitTextToSize(absText.slice(0, 1800), maxW);
    doc.text(absLines, m, y);
    y += absLines.length * 4 + 4;

    if (study.metadata.objectives.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text('Objectives:', m, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      for (const obj of study.metadata.objectives.slice(0, 8)) {
        ensureSpace(6);
        const ol = doc.splitTextToSize(`• ${obj}`, maxW - 3);
        doc.text(ol, m + 2, y);
        y += ol.length * 3.8 + 1;
      }
      y += 3;
    }
  }

  // Datasets & Methods Summary
  if (sections.includeMethods) {
    ensureSpace(26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('2. Source Worksheets, Provenance & Statistical Methods', m, y);
    y += 5;
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(51, 65, 85);
    for (const dt of study.tables) {
      ensureSpace(6);
      doc.text(
        `• ${dt.name.slice(0, 50)}  |  ${dt.rows.length} rows × ${dt.columns.length} cols  |  [${dt.provenance.toUpperCase()}]  |  ${dt.fileName.slice(0, 32)}`,
        m + 1,
        y
      );
      y += 3.9;
    }
    if (study.metadata.statisticalMethods.length > 0) {
      y += 2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      const sm = doc.splitTextToSize(
        `Statistical methods: ${study.metadata.statisticalMethods.join('; ')}`,
        maxW
      );
      doc.text(sm, m, y);
      y += sm.length * 3.8 + 3;
    }
    if (study.metadata.equations.length > 0) {
      y += 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.text('Key Equations:', m, y);
      y += 4;
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.5);
      for (const eq of study.metadata.equations.slice(0, 6)) {
        ensureSpace(7);
        const el = doc.splitTextToSize(`${eq.label}: ${eq.formula}`, maxW);
        doc.text(el, m + 1, y);
        y += el.length * 3.5 + 1.2;
      }
    }
    y += 4;
  }

  // Embedded Figures
  if (sections.includeFigures && renderedFigures.length > 0) {
    doc.addPage();
    y = m + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`3. Scientific Figures (${renderedFigures.length})`, m, y);
    y += 7;

    for (let i = 0; i < renderedFigures.length; i++) {
      const fig = renderedFigures[i];
      onProgress?.(`Embedding Figure ${fig.figureNumber} of ${renderedFigures.length}…`);
      let pngUrl: string | null = null;
      try {
        const r = await svgXmlToPngBytes(fig.svgXml, fig.width, fig.height, 150);
        pngUrl = r.dataUrl;
      } catch {
        pngUrl = null;
      }
      const targetW = maxW;
      const targetH = Math.min(98, (fig.height / Math.max(1, fig.width)) * targetW);
      ensureSpace(targetH + 28);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`Figure ${fig.figureNumber}. ${fig.title}`.slice(0, 95), m, y);
      y += 3.5;
      if (pngUrl) {
        doc.addImage(pngUrl, 'PNG', m, y, targetW, targetH);
        y += targetH + 3.5;
      } else {
        y += 6;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      const cl = doc.splitTextToSize(`${fig.caption} Interpretation: ${fig.interpretation}`, maxW);
      doc.text(cl.slice(0, 4), m, y);
      y += cl.slice(0, 4).length * 3.3 + 2;
      doc.setFont('courier', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(100, 116, 139);
      doc.text(`Source: ${fig.sourceLabel} · [${fig.provenance.toUpperCase()}]`.slice(0, 110), m, y);
      y += 7;
    }
  }

  // Scientific Tables
  const allTables = [...tables, ...reconstructedTables.map(reconstructedToScientificTable)];
  if (sections.includeTables && allTables.length > 0) {
    doc.addPage();
    y = m + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`4. Scientific Tables (${allTables.length})`, m, y);
    y += 7;

    allTables.forEach((t, idx) => {
      ensureSpace(32);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.3);
      doc.setTextColor(15, 23, 42);
      const tl = doc.splitTextToSize(`Table ${idx + 1}. ${t.title} [${t.provenance.toUpperCase()}]`, maxW);
      doc.text(tl, m, y);
      y += tl.length * 4 + 1.5;

      const nC = Math.max(1, t.headers.length);
      const cW = maxW / nC;
      doc.setFont('courier', 'bold');
      doc.setFontSize(nC > 7 ? 5.6 : 6.4);
      doc.setDrawColor(15, 23, 42);
      doc.line(m, y - 2.3, pageW - m, y - 2.3);
      t.headers.forEach((h, ci) => {
        doc.text(String(h).slice(0, Math.max(6, Math.floor(cW / 1.45))), m + ci * cW + 0.5, y);
      });
      y += 1.6;
      doc.line(m, y, pageW - m, y);
      y += 3.1;

      doc.setFont('courier', 'normal');
      for (const row of t.rows.slice(0, 30)) {
        ensureSpace(4.2);
        row.forEach((cell, ci) => {
          doc.text(String(cell ?? '').slice(0, Math.max(6, Math.floor(cW / 1.38))), m + ci * cW + 0.5, y);
        });
        y += 3.2;
      }
      if (t.rows.length > 30) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(6.5);
        doc.text(`… ${t.rows.length - 30} additional rows omitted (see Excel/CSV inside All Tables ZIP).`, m, y);
        y += 3.2;
      }
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      const fl = doc.splitTextToSize(t.footnote, maxW);
      doc.text(fl.slice(0, 3), m, y + 0.8);
      y += fl.slice(0, 3).length * 2.9 + 5.5;
    });
  }

  // Limitations & Missing Data
  if (sections.includeLimitations) {
    const openSlots = study.missingSlots.filter((s) => !s.fulfilledByTableId);
    const aiLims = study.aiAnalysis?.missingDataAndLimitations ?? [];
    const recMissing = study.reconstructedPaper?.missingInformation ?? [];
    if (openSlots.length > 0 || aiLims.length > 0 || recMissing.length > 0) {
      ensureSpace(24);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text('5. Missing Data, Assumptions & Scientific Limitations', m, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(51, 65, 85);
      for (const sl of openSlots) {
        ensureSpace(8);
        const l = doc.splitTextToSize(`• [MISSING SLOT] ${sl.title}: ${sl.reason}`, maxW);
        doc.text(l, m + 1, y);
        y += l.length * 3.5 + 1.2;
      }
      for (const al of aiLims.slice(0, 10)) {
        ensureSpace(8);
        const l = doc.splitTextToSize(`• [${al.severity.toUpperCase()}] ${al.title} (${al.section}): ${al.impact}`, maxW);
        doc.text(l, m + 1, y);
        y += l.length * 3.5 + 1.2;
      }
      for (const rm of recMissing.slice(0, 10)) {
        ensureSpace(8);
        const l = doc.splitTextToSize(`• [${rm.severity.toUpperCase()}] ${rm.item} (${rm.affectedTarget}): ${rm.reason}`, maxW);
        doc.text(l, m + 1, y);
        y += l.length * 3.5 + 1.2;
      }
    }
  }

  // Footer page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `VeriStat Lab · ${study.shortTitle.slice(0, 48)} · Predicted optima require experimental confirmation · Page ${p} / ${totalPages}`,
      m,
      pageH - 7
    );
  }

  doc.save(`${sanitizeFilename(study.shortTitle)}_Complete_Scientific_Report.pdf`);
}

export function buildSequentialCaption(item: SequentialFigureItem): string {
  return `Figure ${item.figureNumber}. ${item.title}. ${item.caption}`;
}
