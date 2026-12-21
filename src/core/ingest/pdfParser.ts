import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ExtractedPaperMetadata, PaperEquation, SectionSegment } from '../types';
import {
  detectDiscipline,
  extractCaptionsFromText,
  segmentPaperSections,
} from './sectionSegmenter';

export { detectDiscipline, segmentPaperSections };

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedPdfResult {
  pageCount: number;
  fullText: string;
  pages: { pageNumber: number; text: string }[];
  sections: SectionSegment[];
  metadata: ExtractedPaperMetadata;
  detectedTables: string[];
  detectedFigures: string[];
}

/**
 * Extracts text client-side from any PDF using pdfjs-dist (no external API required)
 * and runs structured scientific heuristics for sections, discipline, abstract, keywords,
 * equations, methods, variables, captions, and unfilled draft placeholders.
 */
export async function parseScientificPdf(
  source: ArrayBuffer | string,
  fallbackTitle = 'Uploaded Scientific Paper'
): Promise<ParsedPdfResult> {
  const loadingTask =
    typeof source === 'string'
      ? pdfjsLib.getDocument({ url: source })
      : pdfjsLib.getDocument({ data: new Uint8Array(source) });

  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const pages: { pageNumber: number; text: string }[] = [];

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    const lines: string[] = [];
    let cur = '';
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 5) {
        lines.push(cur.trim());
        cur = item.str;
      } else {
        cur += (cur && !cur.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
      }
      lastY = y;
    }
    if (cur.trim()) lines.push(cur.trim());
    pages.push({ pageNumber: p, text: lines.join('\n') });
  }

  const fullText = pages.map((p) => p.text).join('\n\n');
  const sections = segmentPaperSections(fullText);
  const detectedTables = extractCaptionsFromText(fullText, /^(?:Supplementary\s+)?Table\s+S?\d+[\.:]\s*.+/gim);
  const detectedFigures = extractCaptionsFromText(fullText, /^(?:Supplementary\s+)?(?:Fig(?:ure)?\.?)\s+S?\d+[\.:]\s*.+/gim);
  const metadata = {
    ...extractStructuredMetadata(fullText, pages[0]?.text ?? '', fallbackTitle, pageCount),
    sections,
    detectedTableCaptions: detectedTables,
    detectedFigureCaptions: detectedFigures,
  };

  return {
    pageCount,
    fullText,
    pages,
    sections,
    metadata,
    detectedTables,
    detectedFigures,
  };
}

export function extractStructuredMetadata(
  fullText: string,
  page1Text: string,
  fallbackTitle: string,
  pageCount: number
): ExtractedPaperMetadata {
  const p1Lines = page1Text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^(page\s*\d|running title|manuscript|draft)/i.test(l));

  // Heuristic title: first 1-3 lines before Abstract / author affiliation markers
  const titleLines: string[] = [];
  for (const line of p1Lines.slice(0, 5)) {
    if (/^abstract\b/i.test(line) || /@|corresponding author|university|department/i.test(line)) break;
    if (line.length > 10 && titleLines.join(' ').length < 180) {
      titleLines.push(line);
    } else if (titleLines.length > 0) {
      break;
    }
  }
  const title = titleLines.length > 0 ? titleLines.join(' ').replace(/\s+/g, ' ') : fallbackTitle;

  // Abstract extraction
  const absMatch = fullText.match(
    /\bAbstract\b[\s:]*\n?([\s\S]{80,2600}?)(?=\n\s*(?:Keywords?|Key\s+words|1\.\s*Introduction|Introduction|Highlights)\b)/i
  );
  const abstract = absMatch
    ? absMatch[1].replace(/\s+/g, ' ').trim()
    : 'Abstract section not detected automatically; inspect the extracted PDF text below.';

  // Keywords
  const kwMatch = fullText.match(/\bKey\s*words?\b[\s:]*([^\n]{5,300})/i);
  const keywords = kwMatch
    ? kwMatch[1]
        .split(/[;,·•]/)
        .map((k) => k.trim().replace(/\.$/, ''))
        .filter((k) => k.length >= 2 && k.length <= 50)
        .slice(0, 12)
    : [];

  // Statistical methods detected
  const methodCatalog: [RegExp, string][] = [
    [/shapiro[–-]wilk/i, 'Shapiro–Wilk normality test'],
    [/kolmogorov[–-]smirnov/i, 'Kolmogorov–Smirnov test'],
    [/welch['’]?s?\s*t/i, "Welch's two-sample t-test"],
    [/student['’]?s?\s*t|independent[- ]samples?\s*t/i, "Student's t-test"],
    [/mann[–-]whitney/i, 'Mann–Whitney U test'],
    [/wilcoxon/i, 'Wilcoxon signed-rank test'],
    [/kruskal[–-]wallis/i, 'Kruskal–Wallis H test'],
    [/one[- ]way\s*anova|\banova\b/i, 'Analysis of Variance (ANOVA)'],
    [/tukey/i, 'Tukey HSD post-hoc test'],
    [/holm/i, 'Holm–Bonferroni multiplicity correction'],
    [/bonferroni/i, 'Bonferroni correction'],
    [/benjamini[–-]hochberg|\bfdr\b/i, 'Benjamini–Hochberg FDR'],
    [/hedges['’]?\s*g/i, "Hedges' g effect size"],
    [/cohen['’]?\s*d/i, "Cohen's d effect size"],
    [/chi[- ]square|χ2|χ²/i, 'Pearson chi-square test'],
    [/fisher['’]?s?\s*exact/i, "Fisher's exact test"],
    [/spearman/i, "Spearman's rank correlation (ρ)"],
    [/pearson.*correl/i, "Pearson's correlation (r)"],
    [/logistic regression/i, 'Binary logistic regression (MLE)'],
    [/ordinary least squares|\bols\b|linear regression/i, 'Linear regression (OLS)'],
    [/\bhc3\b|heteroskedasticity[- ]robust/i, 'HC3 heteroskedasticity-robust SEs'],
    [/nagelkerke/i, 'Nagelkerke pseudo-R²'],
    [/hosmer[–-]lemeshow/i, 'Hosmer–Lemeshow calibration test'],
    [/\broc\b|\bauc\b/i, 'ROC curve & AUC discrimination'],
    [/\bvif\b|variance inflation/i, 'Variance Inflation Factor (VIF)'],
    [/\bpca\b|principal component/i, 'Principal Component Analysis (PCA)'],
    [/response surface|\brsm\b|box[–-]behnken/i, 'Response Surface Methodology (RSM)'],
  ];
  const statisticalMethods = methodCatalog
    .filter(([re]) => re.test(fullText))
    .map(([, label]) => label);

  // Equations detected
  const equations: PaperEquation[] = [];
  const eqPatterns: [RegExp, string][] = [
    [/y\s*=\s*[\d.]+\s*x\s*[+-]\s*[\d.]+/gi, 'Linear Calibration Regression'],
    [/LOD\s*=\s*[^\n;]{3,40}/gi, 'Limit of Detection (LOD)'],
    [/LOQ\s*=\s*[^\n;]{3,40}/gi, 'Limit of Quantification (LOQ)'],
    [/ER\s*\(%\)\s*=\s*[^\n]{5,80}/gi, 'Extraction Recovery (ER%)'],
    [/RSD\s*\(%\)\s*=\s*[^\n]{4,60}/gi, 'Relative Standard Deviation (RSD%)'],
    [/R[²2]\s*=\s*0\.\d+/gi, 'Coefficient of Determination (R²)'],
  ];
  let eqIdx = 1;
  const seenEq = new Set<string>();
  for (const [re, label] of eqPatterns) {
    const ms = fullText.match(re) ?? [];
    for (const m of ms.slice(0, 2)) {
      const f = m.replace(/\s+/g, ' ').trim();
      if (!seenEq.has(f)) {
        seenEq.add(f);
        equations.push({
          id: `eq_${eqIdx++}`,
          label,
          formula: f,
          variables: 'Detected directly from PDF text',
        });
      }
    }
  }

  // Placeholders / unfilled draft markers
  const placeholdersFound: string[] = [];
  const bulletCount = (fullText.match(/\[●\]|\[\s*•\s*\]/g) ?? []).length;
  if (bulletCount > 0) placeholdersFound.push(`${bulletCount} unfilled [●] numeric placeholders detected`);
  const bracketMatches = fullText.match(/\[(?:to be completed|add [^\]]+|please state[^\]]+|insert [^\]]+|name[^\]]+)\]/gi) ?? [];
  for (const bm of Array.from(new Set(bracketMatches)).slice(0, 8)) {
    placeholdersFound.push(bm);
  }

  // Study design hint
  let studyDesign = 'Experimental / observational study';
  if (/case[–-]control/i.test(fullText)) studyDesign = 'Case–control observational study';
  else if (/randomized controlled|randomised controlled/i.test(fullText)) studyDesign = 'Randomised controlled trial';
  else if (/electromembrane extraction|optimis|one[- ]factor[- ]at[- ]a[- ]time/i.test(fullText))
    studyDesign = 'Analytical method development & OFAT optimisation';
  else if (/cross[- ]sectional/i.test(fullText)) studyDesign = 'Cross-sectional study';

  const discipline = detectDiscipline(fullText);

  // Ethics / grant identifier
  const ethicsMatch = fullText.match(/(?:IR\.[A-Z0-9.]+|grant\s*(?:no\.?|number)?\s*[:#]?\s*[A-Z0-9-]+)/i);

  return {
    title,
    authors: 'Extracted via local PDF parser (editable)',
    affiliation: '',
    discipline,
    studyDesign,
    ethicsOrGrant: ethicsMatch ? ethicsMatch[0] : undefined,
    abstract,
    keywords,
    objectives: extractObjectives(fullText),
    instruments: extractInstruments(fullText),
    independentVars: [],
    dependentVars: [],
    controlledVars: [],
    groups: [],
    statisticalMethods,
    equations,
    placeholdersFound,
    pageCount,
    rawExtractedText: fullText.slice(0, 40000),
    source: 'pdf_parsed',
  };
}

function extractObjectives(text: string): string[] {
  const m = text.match(/(?:Objective|Aim|Purpose)s?\s*[:\-]\s*([^\n]{20,380})/i);
  if (m) return [m[1].trim()];
  const m2 = text.match(/(?:aimed to|we therefore conducted|study was designed to)\s+([^.]{20,260}\.)/i);
  if (m2) return [m2[1].trim()];
  return [];
}

function extractInstruments(text: string): string[] {
  const found: string[] = [];
  const patterns = [
    /Shimadzu\s+[A-Z0-9-]+/gi,
    /Hitachi\s+[A-Z0-9-]+/gi,
    /Agilent\s+[A-Z0-9-]+/gi,
    /Sysmex[^.,;\n]{0,40}/gi,
    /Waters\s+[A-Z0-9-]+/gi,
    /Thermo\s+[A-Z0-9 -]{3,30}/gi,
    /ELISA[^.,;\n]{0,40}/gi,
  ];
  for (const re of patterns) {
    const ms = text.match(re) ?? [];
    for (const m of ms.slice(0, 2)) {
      const c = m.trim();
      if (!found.includes(c)) found.push(c);
    }
  }
  return found.slice(0, 8);
}
