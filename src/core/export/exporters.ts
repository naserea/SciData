import { jsPDF } from 'jspdf';
import type { ScientificTableOutput, StudyProject } from '../types';
import { buildXlsxWorkbookBytes, type SheetInput } from '../ingest/ooxmlXlsx';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Serialise an SVG element with clean XML namespace and white background */
export function serializeSvgElement(svgEl: SVGSVGElement): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  const vb = clone.getAttribute('viewBox');
  if (vb) {
    const [, , w, h] = vb.split(/\s+/).map(Number);
    if (w && h) {
      clone.setAttribute('width', String(w));
      clone.setAttribute('height', String(h));
    }
  }
  const source = new XMLSerializer().serializeToString(clone);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + source;
}

export function exportSvgFile(svgEl: SVGSVGElement, filenameBase: string) {
  const xml = serializeSvgElement(svgEl);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(filenameBase)}.svg`);
}

/** Render SVG to high-DPI PNG (300 DPI = 3.125x, 600 DPI = 6.25x relative to 96 dpi) */
export async function svgToPngDataUrl(svgEl: SVGSVGElement, dpi: 150 | 300 | 600 = 300): Promise<{ dataUrl: string; width: number; height: number }> {
  const scale = dpi / 96;
  const vb = svgEl.getAttribute('viewBox')?.split(/\s+/).map(Number);
  const baseW = vb && vb[2] ? vb[2] : svgEl.clientWidth || 860;
  const baseH = vb && vb[3] ? vb[3] : svgEl.clientHeight || 460;
  const xml = serializeSvgElement(svgEl);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = (err) => reject(err);
      image.src = url;
    });
    // Clamp max canvas edge to 8192px for browser safety
    const maxScale = Math.min(scale, 8192 / Math.max(baseW, baseH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(baseW * maxScale);
    canvas.height = Math.round(baseH * maxScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(maxScale, maxScale);
    ctx.drawImage(img, 0, 0, baseW, baseH);
    return { dataUrl: canvas.toDataURL('image/png'), width: baseW, height: baseH };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPngFile(svgEl: SVGSVGElement, filenameBase: string, dpi: 150 | 300 | 600 = 300) {
  const { dataUrl } = await svgToPngDataUrl(svgEl, dpi);
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  triggerDownload(blob, `${sanitizeFilename(filenameBase)}_${dpi}dpi.png`);
}

export async function exportChartPdfFile(svgEl: SVGSVGElement, filenameBase: string, title: string, caption?: string) {
  const { dataUrl, width, height } = await svgToPngDataUrl(svgEl, 300);
  const landscape = width >= height;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2 - 26;
  const ratio = Math.min(maxW / width, maxH / height);
  const drawW = width * ratio;
  const drawH = height * ratio;
  const x = (pageW - drawW) / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(title.slice(0, 120), margin, margin + 4);
  doc.addImage(dataUrl, 'PNG', x, margin + 10, drawW, drawH);
  if (caption) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const lines = doc.splitTextToSize(caption, maxW);
    doc.text(lines.slice(0, 4), margin, margin + 14 + drawH);
  }
  doc.save(`${sanitizeFilename(filenameBase)}.pdf`);
}

/** Export a single scientific table to CSV */
export function exportTableCsv(table: ScientificTableOutput) {
  const escape = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    table.headers.map(escape).join(','),
    ...table.rows.map((r) => r.map(escape).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(table.title)}.csv`);
}

/** Convert a scientific table to publication-grade LaTeX (booktabs) */
export function tableToLatex(table: ScientificTableOutput): string {
  const esc = (v: string | number) =>
    String(v ?? '')
      .replace(/\\/g, '\\textbackslash{}')
      .replace(/([%&_#$])/g, '\\$1')
      .replace(/±/g, '$\\pm$')
      .replace(/≤/g, '$\\le$')
      .replace(/≥/g, '$\\ge$')
      .replace(/χ²/g, '$\\chi^2$')
      .replace(/ρ/g, '$\\rho$');
  const align = table.headers.map((_, i) => (table.numericColIndices.includes(i) ? 'r' : 'l')).join('');
  const body = table.rows.map((r) => r.map(esc).join(' & ') + ' \\\\').join('\n');
  return [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\caption{${esc(table.title)}}`,
    `\\begin{tabular}{${align}}`,
    '\\toprule',
    table.headers.map(esc).join(' & ') + ' \\\\',
    '\\midrule',
    body,
    '\\bottomrule',
    '\\end{tabular}',
    `\\\\[4pt]\\footnotesize{\\textit{Note:} ${esc(table.footnote)} [Provenance: ${table.provenance.toUpperCase()}]}`,
    '\\end{table}',
  ].join('\n');
}

/** Convert a scientific table to Markdown */
export function tableToMarkdown(table: ScientificTableOutput): string {
  const h = `| ${table.headers.join(' | ')} |`;
  const sep = `| ${table.headers.map((_, i) => (table.numericColIndices.includes(i) ? '---:' : '---')).join(' | ')} |`;
  const rows = table.rows.map((r) => `| ${r.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`);
  return [`### ${table.title}`, '', h, sep, ...rows, '', `*${table.footnote}*`].join('\n');
}

/** Export ALL reconstructed tables + raw datasets + discrepancies into a multi-sheet Excel workbook */
export async function exportStudyWorkbookXlsx(study: StudyProject, tables: ScientificTableOutput[]) {
  const sheets: SheetInput[] = [];

  // Summary sheet
  const metaRows: (string | number)[][] = [
    ['Field', 'Value'],
    ['Study Title', study.metadata.title],
    ['Discipline', study.metadata.discipline],
    ['Study Design', study.metadata.studyDesign],
    ['Authors', study.metadata.authors],
    ['Ethics / Grant', study.metadata.ethicsOrGrant ?? '—'],
    ['Data Tables Loaded', study.tables.length],
    ['Missing Data Slots', study.missingSlots.filter((s) => !s.fulfilledByTableId).length],
    ['Exported At', new Date().toISOString()],
    ['Platform', 'VeriStat Lab (Local Browser Engine)'],
  ];
  sheets.push({ name: 'Study_Overview', rows: metaRows });

  // Reconstructed scientific tables
  for (const t of tables) {
    const aoa: (string | number)[][] = [
      [t.title],
      [`Provenance: ${t.provenance.toUpperCase()}${t.originalRef ? ` | Source: ${t.originalRef}` : ''}`],
      [],
      t.headers,
      ...t.rows,
      [],
      [`Footnote: ${t.footnote}`],
    ];
    sheets.push({ name: t.originalRef ?? t.title, rows: aoa });
  }

  // Discrepancy audit sheet
  if (study.discrepancies.length > 0) {
    const dRows = [
      ['Severity', 'Location', 'Item', 'Published', 'Recalculated', 'Delta', 'Provenance', 'Explanation'],
      ...study.discrepancies.map((d) => [
        d.severity.toUpperCase(),
        d.location,
        d.item,
        d.published,
        d.recalculated,
        d.delta,
        d.provenance,
        d.explanation,
      ]),
    ];
    sheets.push({ name: 'Discrepancy_Audit', rows: dRows });
  }

  // Raw uploaded datasets
  for (const dt of study.tables) {
    const aoa = [dt.columns, ...dt.rows.map((r) => dt.columns.map((c) => r[c] ?? ''))];
    sheets.push({ name: `Data_${dt.name}`, rows: aoa });
  }

  const out = await buildXlsxWorkbookBytes(sheets);
  const blob = new Blob([out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `${sanitizeFilename(study.shortTitle)}_VeriStat_Workbook.xlsx`);
}

/** Export a concise publication-grade PDF summary report of metadata, tables, and discrepancies */
export function exportStudyAuditPdf(study: StudyProject, tables: ScientificTableOutput[]) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = 14;
  const maxW = pageW - m * 2;
  let y = m;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - m) {
      doc.addPage();
      y = m;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const tLines = doc.splitTextToSize(study.metadata.title, maxW);
  doc.text(tLines, m, y + 4);
  y += tLines.length * 6 + 4;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(80, 90, 105);
  doc.text(`${study.metadata.discipline}  ·  ${study.metadata.studyDesign}  ·  Generated ${new Date().toLocaleDateString()}`, m, y);
  y += 6;
  doc.setDrawColor(200, 210, 220);
  doc.line(m, y, pageW - m, y);
  y += 6;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Abstract & Design Summary', m, y);
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const absLines = doc.splitTextToSize(study.metadata.abstract.slice(0, 1200), maxW);
  doc.text(absLines, m, y);
  y += absLines.length * 3.8 + 6;

  // Tables summary
  for (const t of tables.slice(0, 10)) {
    ensureSpace(28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`${t.title} [${t.provenance.toUpperCase()}]`, m, y);
    y += 4.5;
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.5);
    const colW = maxW / Math.max(1, t.headers.length);
    t.headers.forEach((h, i) => {
      doc.text(String(h).slice(0, 18), m + i * colW, y);
    });
    y += 3.2;
    doc.line(m, y - 0.8, pageW - m, y - 0.8);
    for (const row of t.rows.slice(0, 14)) {
      ensureSpace(4);
      row.forEach((cell, i) => {
        doc.text(String(cell).slice(0, 20), m + i * colW, y);
      });
      y += 3.3;
    }
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.5);
    const fnLines = doc.splitTextToSize(t.footnote, maxW);
    doc.text(fnLines.slice(0, 2), m, y + 1);
    y += fnLines.slice(0, 2).length * 2.8 + 5;
  }

  // Discrepancies
  if (study.discrepancies.length > 0) {
    ensureSpace(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Discrepancy & Integrity Audit Findings', m, y);
    y += 5;
    for (const d of study.discrepancies) {
      ensureSpace(12);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(`[${d.severity.toUpperCase()}] ${d.location} — ${d.item}`, m, y);
      y += 3.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      const exLines = doc.splitTextToSize(`Published: ${d.published} | Recalculated: ${d.recalculated} — ${d.explanation}`, maxW);
      doc.text(exLines, m, y);
      y += exLines.length * 3.2 + 2.5;
    }
  }

  doc.save(`${sanitizeFilename(study.shortTitle)}_Audit_Report.pdf`);
}

/** Export complete provenance audit bundle as JSON */
export function exportStudyJson(study: StudyProject, tables: ScientificTableOutput[]) {
  const payload = {
    exportedAt: new Date().toISOString(),
    platform: 'VeriStat Lab',
    study: {
      id: study.id,
      shortTitle: study.shortTitle,
      metadata: { ...study.metadata, rawExtractedText: undefined },
      missingSlots: study.missingSlots,
      discrepancies: study.discrepancies,
      tablesSummary: study.tables.map((t) => ({
        id: t.id,
        name: t.name,
        fileName: t.fileName,
        provenance: t.provenance,
        rows: t.rows.length,
        columns: t.columns.length,
        encodingNote: t.encodingNote,
      })),
    },
    reproducedTables: tables,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(study.shortTitle)}_audit_bundle.json`);
}

export function sanitizeFilename(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64) || 'export';
}
