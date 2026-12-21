import type { Discipline, PaperSectionName, SectionSegment } from '../types';

const DISCIPLINE_RULES: { discipline: Discipline; re: RegExp; weight?: number }[] = [
  {
    discipline: 'Chemistry & Analytical Chemistry',
    re: /\b(chromatograph\w*|spectrofluor\w*|electromembrane|hplc|uhplc|gc[-–]ms|lc[-–]ms|icp[-–]ms|lod|loq|calibration curve|extraction recovery|enrichment factor|titration|reagent|solvent|analyte|voltammetr\w*|capillary electrophoresis)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Chemical Engineering',
    re: /\b(reactor|distillation|mass transfer|heat exchanger|catalyst|catalytic|kinetics|packed bed|fluidized|adsorption isotherm|langmuir|freundlich|residence time|reynolds number|nusselt|conversion rate|selectivity|process optimization|membrane flux)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Mechanical Engineering',
    re: /\b(finite element|\bfem\b|\bcfd\b|navier[-–]stokes|machining|cnc|turning|milling|surface roughness|tool wear|fatigue life|fracture toughness|von mises|turbine|aerodynamic|drag coefficient|thermal efficiency|vibration|torque|cutting speed|feed rate|depth of cut|tribology)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Electrical & Computer Engineering',
    re: /\b(mosfet|cmos|fpga|microcontroller|neural network|transformer|signal[- ]to[- ]noise|\bsnr\b|antenna|bandwidth|impedance|inverter|photovoltaic|power grid|latency|throughput|packet loss|deep learning|convolutional|precision[- ]recall|f1[- ]score|radar|ber\b)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Materials Science & Nanotechnology',
    re: /\b(nanoparticle\w*|nanocomposite\w*|graphene|carbon nanotube|\bxrd\b|\bsem\b|\btem\b|\bafm\b|\bftir\b|\bxps\b|raman|hydrogel|polymer|alloy|microstructure|grain size|band gap|young['’]?s modulus|tensile strength|hardness|crystallin\w*|sintering|raman shift)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Biomedical Engineering',
    re: /\b(scaffold|biocompatib\w*|implant|prosthe\w*|biomechanic\w*|ecg|eeg|emg|biosensor|microfluidic|tissue engineering|organ[- ]on[- ]a[- ]chip|mri segmentation|wearable sensor|hydrogel scaffold|stent)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Dermatology & Pharmaceutical Sciences',
    re: /\b(acne|dermatolog\w*|psoriasis|eczema|epiderm\w*|sebum|gags|pharmacokinetic\w*|pharmacodynamic\w*|dissolution|bioavailability|tablet|excipient|ic50|formulation|drug release|transdermal|liposome|cmax|tmax|dosage form)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Medicine & Clinical Research',
    re: /\b(case[-–]control|cohort|randomi[sz]ed controlled|odds ratio|hazard ratio|kaplan[-–]meier|log[- ]rank|cox regression|patients|clinical trial|hospital|serum|plasma|haemoglobin|hemoglobin|cholesterol|dyslipid|strobe|consort|survival|mortality|diagnosis|oncolog\w*|hypertension|diabetes)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Biology & Biotechnology',
    re: /\b(gene expression|rna[- ]seq|qpcr|\bpcr\b|western blot|crispr|enzyme|fermentation|cell line|apoptosis|microbiome|phylogen\w*|species|protein|antibody|elisa|plasmid|transcriptom\w*|metabolom\w*|bioreactor|bacterial|yeast)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Environmental Science',
    re: /\b(wastewater|effluent|soil contamination|pollutant\w*|heavy metal\w*|photocatal\w*|pm2\.5|air quality|greenhouse gas|carbon sequestration|watershed|biodiversity|ecotoxic\w*|biochar|microplastic\w*|remediation|bod5|cod\b)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Physics',
    re: /\b(quantum|hamiltonian|superconduct\w*|phonon|photon|laser|interferometr\w*|magnetic field|hall effect|diffraction|relativistic|plasma physics|wavefunction|eigenstate|optical cavity|cross[- ]section|boltzmann)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Agriculture & Food Science',
    re: /\b(crop yield|cultivar|agronom\w*|irrigation|fertilizer|soil moisture|antioxidant|polyphenol|shelf[- ]life|sensory evaluation|pasteuri[sz]ation|dairy|starch|protein content|livestock|grain yield|germination|postharvest)\b/gi,
    weight: 2,
  },
  {
    discipline: 'Social, Survey & Quantitative Sciences',
    re: /\b(likert|questionnaire|survey|cronbach|psychometric|factor analysis|structural equation|\bsem model\b|respondents|demographic|regression discontinuity|panel data|policy intervention|educational outcome)\b/gi,
    weight: 1.5,
  },
];

/**
 * Automatically detects the primary scientific discipline from paper text and/or dataset column names.
 * Scores keyword density across 13+ scientific fields without requiring manual selection.
 */
export function detectDiscipline(text: string): Discipline {
  if (!text || !text.trim()) return 'General Experimental';
  let bestDiscipline: Discipline = 'General Experimental';
  let bestScore = 0;

  for (const rule of DISCIPLINE_RULES) {
    const matches = text.match(rule.re);
    if (!matches) continue;
    // Reward distinct keyword diversity in addition to frequency
    const uniqueHits = new Set(matches.map((m) => m.toLowerCase())).size;
    const score = (uniqueHits * 2.5 + Math.min(matches.length, 20) * 0.4) * (rule.weight ?? 1);
    if (score > bestScore) {
      bestScore = score;
      bestDiscipline = rule.discipline;
    }
  }

  return bestScore >= 4 ? bestDiscipline : 'General Experimental';
}

const SECTION_HEADING_PATTERNS: { section: PaperSectionName; re: RegExp }[] = [
  {
    section: 'Abstract',
    re: /^(?:(?:\d+\.?\s*)?abstract|summary)\s*[:.]?$/i,
  },
  {
    section: 'Introduction',
    re: /^(?:(?:\d+\.?\s*)?(?:introduction|background(?:\s+and\s+objectives?)?))\s*[:.]?$/i,
  },
  {
    section: 'Experimental Design',
    re: /^(?:(?:\d+(?:\.\d+)*\.?\s*)?(?:experimental\s+design|study\s+design|design\s+of\s+experiments|response\s+surface\s+design|trial\s+design))\s*[:.]?$/i,
  },
  {
    section: 'Statistical Analysis',
    re: /^(?:(?:\d+(?:\.\d+)*\.?\s*)?(?:statistical\s+analys(?:is|es)|data\s+analys(?:is|es)|statistical\s+methods?|biostatistics|error\s+analysis))\s*[:.]?$/i,
  },
  {
    section: 'Materials and Methods',
    re: /^(?:(?:\d+\.?\s*)?(?:materials?\s*(?:and|&)\s*methods?|methods?(?:\s+and\s+materials?)?|methodology|experimental(?:\s+(?:section|procedure|setup|methods?))?|patients?\s+and\s+methods?|apparatus\s+and\s+procedure))\s*[:.]?$/i,
  },
  {
    section: 'Results',
    re: /^(?:(?:\d+\.?\s*)?(?:results?(?:\s*(?:and|&)\s*discussion)?|experimental\s+results?|findings|outcomes|performance\s+evaluation))\s*[:.]?$/i,
  },
  {
    section: 'Discussion',
    re: /^(?:(?:\d+\.?\s*)?(?:discussion|general\s+discussion|interpretation|comparison\s+with\s+literature))\s*[:.]?$/i,
  },
  {
    section: 'Conclusion',
    re: /^(?:(?:\d+\.?\s*)?(?:conclusions?(?:\s+and\s+future\s+work)?|concluding\s+remarks|summary\s+and\s+conclusions?))\s*[:.]?$/i,
  },
  {
    section: 'Supplementary Materials',
    re: /^(?:(?:\d+\.?\s*)?(?:supplementary\s+(?:materials?|data|information|files?|appendix)|supporting\s+information|appendix(?:\s+[a-z0-9]+)?))\s*[:.]?$/i,
  },
  {
    section: 'Tables and Figure Captions',
    re: /^(?:(?:list\s+of\s+)?(?:figures?|tables?|figure\s+captions?|table\s+captions?|figure\s+legends?|tables?\s+and\s+figures?))\s*[:.]?$/i,
  },
];

function matchHeading(line: string): PaperSectionName | null {
  const clean = line.replace(/\s+/g, ' ').trim();
  if (clean.length < 4 || clean.length > 72) return null;
  // Exclude prose sentences ending with punctuation after many words
  if (clean.split(' ').length > 8) return null;
  for (const p of SECTION_HEADING_PATTERNS) {
    if (p.re.test(clean)) return p.section;
  }
  return null;
}

export function extractCaptionsFromText(text: string, re: RegExp): string[] {
  const matches = text.match(re) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const clean = m.replace(/\s+/g, ' ').trim().slice(0, 240);
    const key = clean.slice(0, 32).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function countSegmentStats(text: string) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const nums = (text.match(/(?<!\w)\d+(?:[.,]\d+)?(?:\s*(?:%|mg|g|kg|µg|ug|mL|µL|L|mm|cm|nm|µm|V|mV|A|W|Hz|kHz|MPa|GPa|K|°C|min|s|h|d|mol|ppm|a\.u\.))?/g) ?? []).length;
  const pVals = (text.match(/\bp\s*[<≤=>]\s*0?\.\d+/gi) ?? []).length;
  return {
    wordCount: words,
    numericTokenCount: nums,
    pValueCount: pVals,
    hasQuantitativeContent: nums >= 4 || pVals >= 1,
  };
}

/**
 * Pure deterministic section segmenter for extracted scientific paper text.
 * Splits a manuscript into standard IMRaD + Supplementary + Captions blocks and profiles quantitative density.
 */
export function segmentPaperSections(fullText: string): SectionSegment[] {
  if (!fullText || !fullText.trim()) return [];
  const lines = fullText.replace(/\r\n?/g, '\n').split('\n');

  // Stop accumulating body prose once References / Bibliography starts (still capture captions if separated)
  const stopRefRe = /^(?:\d+\.?\s*)?(?:references|bibliography|works\s+cited|acknowledg(?:e)?ments|funding|conflicts?\s+of\s+interest|competing\s+interests|author\s+contributions|ethics\s+statement)\s*[:.]?$/i;

  const buckets = new Map<PaperSectionName, { heading: string; lines: string[] }>();
  let currentSection: PaperSectionName | null = null;
  let inReferences = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Inline "Abstract:" prefix on single line
    const inlineAbs = trimmed.match(/^abstract\s*[:\-–]\s*(.{20,})$/i);
    if (inlineAbs) {
      currentSection = 'Abstract';
      inReferences = false;
      if (!buckets.has('Abstract')) buckets.set('Abstract', { heading: 'Abstract', lines: [] });
      buckets.get('Abstract')!.lines.push(inlineAbs[1].trim());
      continue;
    }

    const matched = matchHeading(trimmed);
    if (matched) {
      currentSection = matched;
      inReferences = false;
      if (!buckets.has(matched)) {
        buckets.set(matched, { heading: trimmed, lines: [] });
      }
      continue;
    }

    if (stopRefRe.test(trimmed)) {
      inReferences = true;
      continue;
    }

    if (inReferences) continue;

    if (currentSection) {
      buckets.get(currentSection)!.lines.push(trimmed);
    }
  }

  // Always synthesize Tables & Figure Captions segment if captions were detected anywhere in the paper
  const tblCaps = extractCaptionsFromText(fullText, /^(?:Supplementary\s+)?Table\s+S?\d+[\.:]\s*.+/gim);
  const figCaps = extractCaptionsFromText(fullText, /^(?:Supplementary\s+)?(?:Fig(?:ure)?\.?)\s+S?\d+[\.:]\s*.+/gim);
  if (tblCaps.length > 0 || figCaps.length > 0) {
    const existing = buckets.get('Tables and Figure Captions');
    const capLines = [...tblCaps, ...figCaps];
    if (!existing) {
      buckets.set('Tables and Figure Captions', {
        heading: 'Detected Table & Figure Captions',
        lines: capLines,
      });
    } else if (existing.lines.length < capLines.length) {
      const merged = Array.from(new Set([...existing.lines, ...capLines]));
      existing.lines = merged;
    }
  }

  // Fallback: if no standard headings matched (e.g., pasted excerpt), treat as Results / Abstract body
  if (buckets.size === 0) {
    const body = fullText.trim();
    const stats = countSegmentStats(body);
    return [
      {
        section: body.length < 1800 ? 'Abstract' : 'Results',
        heading: 'Unsegmented Paper Excerpt',
        text: body,
        ...stats,
      },
    ];
  }

  const order: PaperSectionName[] = [
    'Abstract',
    'Introduction',
    'Materials and Methods',
    'Experimental Design',
    'Statistical Analysis',
    'Results',
    'Discussion',
    'Conclusion',
    'Supplementary Materials',
    'Tables and Figure Captions',
  ];

  const segments: SectionSegment[] = [];
  for (const sec of order) {
    const b = buckets.get(sec);
    if (!b || b.lines.length === 0) continue;
    const text = b.lines.join('\n').trim();
    if (!text) continue;
    const stats = countSegmentStats(text);
    segments.push({
      section: sec,
      heading: b.heading,
      text,
      ...stats,
    });
  }

  return segments;
}

/** Build a compact sectioned text payload limited to the user's selected sections */
export function assembleSelectedSectionsText(
  fullText: string,
  segments: SectionSegment[],
  selectedSections: PaperSectionName[],
  maxChars = 68000
): string {
  const wanted = new Set(selectedSections);
  const matched = segments.filter((s) => wanted.has(s.section));
  if (matched.length === 0) {
    return fullText.slice(0, maxChars);
  }
  const perSectionBudget = Math.max(2500, Math.floor(maxChars / matched.length));
  return matched
    .map((seg) => `=== SECTION: ${seg.section.toUpperCase()} (${seg.heading}) ===\n${seg.text.slice(0, perSectionBudget)}`)
    .join('\n\n')
    .slice(0, maxChars);
}
