import React from 'react';
import type {
  AiDesignGroup,
  AiSummaryMetric,
  AiWorkflowStep,
  ChartRendererKind,
  ChartStyleConfig,
  DataTableAsset,
  DatasetRow,
  StudyProject,
} from '../../core/types';
import {
  JOURNAL_PRESETS,
  PALETTES,
  fontStackFor,
  formatP,
  formatTick,
  niceTicks,
} from '../../core/viz/palettes';
import {
  computeKMeans,
  computeKaplanMeier,
  computePrecisionRecall,
  convexHull2D,
  detectDatasetSignals,
  detectSpectralPeaks,
  fitQuadraticRsm,
} from '../../core/stats/advanced';
import { computePca, computeRoc, fitLogistic, fitOlsHc3 } from '../../core/stats/regression';
import { describe, mean, sd } from '../../core/stats/tests';

interface AdvancedChartProps {
  renderer: ChartRendererKind;
  study: StudyProject;
  table?: DataTableAsset;
  rows: DatasetRow[];
  params: Record<string, string | string[] | number | boolean | undefined>;
  style: ChartStyleConfig;
  svgRef?: React.Ref<SVGSVGElement>;
}

/** Viridis-inspired perceptually uniform sequential palette for 2D RSM contour surfaces */
function sequentialSurfaceColor(tRaw: number): string {
  const t = Math.max(0, Math.min(1, tRaw));
  const stops: [number, number, number][] = [
    [241, 245, 249], // cool slate mist (low)
    [186, 230, 253], // sky 200
    [56, 189, 248],  // sky 400
    [2, 132, 199],   // sky 600
    [29, 78, 216],   // cobalt 700
    [15, 118, 110],  // deep teal
    [245, 158, 11],  // amber peak (optimal high)
  ];
  const scaled = t * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const f = scaled - idx;
  const c0 = stops[idx];
  const c1 = stops[idx + 1];
  const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
  const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
  const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
  return `rgb(${r},${g},${b})`;
}

/** Simple word-wrapper for SVG text boxes (pure React tspans, no HTML injection) */
function wrapTextLines(text: string, maxChars: number, maxLines = 3): string[] {
  const words = (text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w;
    if (candidate.length <= maxChars) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = w.length > maxChars ? `${w.slice(0, maxChars - 1)}…` : w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 2) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.endsWith('…') ? last : `${last.slice(0, Math.max(1, maxChars - 1))}…`;
  }
  return lines;
}

function parseBinaryEvent(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    if (v === 0 || v === 1) return v;
    return null;
  }
  const s = String(v).trim().toLowerCase();
  if (['1', 'yes', 'true', 'event', 'dead', 'died', 'death', 'fail', 'failed', 'failure', 'case', 'positive', 'relapse'].includes(s)) return 1;
  if (['0', 'no', 'false', 'censored', 'alive', 'survived', 'pass', 'control', 'negative', 'none'].includes(s)) return 0;
  return null;
}

function buildFallbackWorkflowSteps(study: StudyProject): AiWorkflowStep[] {
  const m = study.metadata;
  const tblSummary = study.tables.length > 0
    ? `${study.tables.length} table(s), ${study.tables.reduce((a, t) => a + t.rows.length, 0)} rows`
    : 'Awaiting raw spreadsheet';
  return [
    {
      id: 'wf_1',
      stage: '1 · Design',
      title: m.discipline,
      detail: m.studyDesign || 'Experimental / quantitative design',
    },
    {
      id: 'wf_2',
      stage: '2 · Factors / Arms',
      title: m.groups.length > 0 ? `${m.groups.length} Study Groups` : 'Input Variables',
      detail: m.groups.slice(0, 3).join('; ') || m.independentVars.slice(0, 3).join(', ') || 'See Materials & Methods',
    },
    {
      id: 'wf_3',
      stage: '3 · Measurement',
      title: m.instruments[0] ? 'Instrumentation' : 'Data Acquisition',
      detail: m.instruments.slice(0, 2).join('; ') || m.dependentVars.slice(0, 3).join(', ') || 'Experimental assays',
    },
    {
      id: 'wf_4',
      stage: '4 · Dataset Audit',
      title: 'Ingested Records',
      detail: `${tblSummary} · ${study.missingSlots.filter((s) => !s.fulfilledByTableId).length} open data slot(s)`,
    },
    {
      id: 'wf_5',
      stage: '5 · Statistics',
      title: 'Verification & Models',
      detail: m.statisticalMethods.slice(0, 3).join('; ') || 'Descriptive & inferential recalculation',
    },
  ];
}

function buildFallbackDesignGroups(study: StudyProject, table?: DataTableAsset): AiDesignGroup[] {
  if (study.metadata.groups.length > 0) {
    return study.metadata.groups.slice(0, 6).map((g, i) => ({
      name: g.split('(')[0].trim() || `Group ${i + 1}`,
      role: i === 0 ? 'Primary / Arm A' : i === 1 ? 'Comparator / Arm B' : `Condition ${i + 1}`,
      nOrCondition: g.includes('(') ? g.slice(g.indexOf('(')) : 'See methods',
      factorLevels: study.metadata.independentVars.slice(0, 2).join(', ') || 'Controlled protocol',
    }));
  }
  if (table) {
    const grpProf = table.profiles.find(
      (p) => (p.kind === 'binary' || p.kind === 'categorical') && p.uniqueCount >= 2 && p.uniqueCount <= 6
    );
    if (grpProf) {
      const counts = new Map<string, number>();
      for (const r of table.rows) {
        const key = String(r[grpProf.name] ?? '').trim();
        if (!key) continue;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return Array.from(counts.entries()).map(([k, n], i) => ({
        name: k,
        role: `${grpProf.name} · Level ${i + 1}`,
        nOrCondition: `n = ${n} observations`,
        factorLevels: `${table.profiles.filter((p) => p.kind === 'continuous').length} continuous outcomes`,
      }));
    }
  }
  return [
    {
      name: 'Primary Cohort / Matrix',
      role: 'Experimental units',
      nOrCondition: table ? `n = ${table.rows.length} rows` : 'Pending dataset upload',
      factorLevels: study.metadata.independentVars.slice(0, 3).join(', ') || 'Run AI Paper Analysis for full extraction',
    },
  ];
}

export const AdvancedChartSvg: React.FC<AdvancedChartProps> = ({
  renderer,
  study,
  table,
  rows,
  params,
  style,
  svgRef,
}) => {
  const pal = PALETTES[style.palette].colors;
  const preset = JOURNAL_PRESETS[style.preset];
  const font = fontStackFor(style.font);
  const fs = style.fontSize;
  const W = style.width;
  const H = style.height;
  const axisCol = preset.axisStroke;
  const headerH = style.subtitle ? 58 : 38;

  const wrap = (body: React.ReactNode) => (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto block bg-white select-none"
      style={{ fontFamily: font }}
      role="img"
      aria-label={style.title}
    >
      <rect x={0} y={0} width={W} height={H} fill="#FFFFFF" />
      <text x={24} y={24} fontSize={fs + 3} fontWeight={700} fill="#0F172A">
        {style.title}
      </text>
      {style.subtitle && (
        <text x={24} y={42} fontSize={fs - 0.5} fill="#475569">
          {style.subtitle}
        </text>
      )}
      {body}
    </svg>
  );

  const empty = (msg: string) =>
    wrap(
      <g>
        <rect x={48} y={headerH + 24} width={W - 96} height={H - headerH - 56} rx={6} fill="#F8FAFC" stroke="#CBD5E1" strokeDasharray="5 4" />
        <text x={W / 2} y={H / 2 + 8} textAnchor="middle" fontSize={fs + 0.5} fill="#475569">
          {msg}
        </text>
      </g>
    );

  // =========================================================================
  // 1. MATERIALS & METHODS — EXPERIMENTAL WORKFLOW / PROCESS FLOWCHART
  // =========================================================================
  if (renderer === 'diagram_workflow') {
    const aiSteps = study.aiAnalysis?.experimentalMethodology.workflowSteps ?? [];
    const steps = (aiSteps.length >= 2 ? aiSteps : buildFallbackWorkflowSteps(study)).slice(0, 7);
    const sourceTag = aiSteps.length >= 2 ? 'AI-extracted methodology flowchart' : 'Structured metadata workflow (run AI Analysis for deeper extraction)';

    const perRow = steps.length <= 4 ? steps.length : Math.ceil(steps.length / 2);
    const numRows = Math.ceil(steps.length / perRow);
    const padX = 32;
    const gapX = 28;
    const gapY = 34;
    const topY = headerH + 28;
    const availH = H - topY - 46;
    const boxW = (W - padX * 2 - gapX * (perRow - 1)) / perRow;
    const boxH = Math.min(138, Math.max(92, (availH - gapY * (numRows - 1)) / numRows));

    const coords = steps.map((_, idx) => {
      const r = Math.floor(idx / perRow);
      const posInRow = idx % perRow;
      // Snake layout for 2 rows so arrows flow visually left→right then right→left or neatly down→right
      const c = posInRow;
      const itemsThisRow = r === numRows - 1 ? steps.length - r * perRow : perRow;
      const rowWidth = itemsThisRow * boxW + (itemsThisRow - 1) * gapX;
      const startX = (W - rowWidth) / 2;
      return {
        x: startX + c * (boxW + gapX),
        y: topY + r * (boxH + gapY),
        r,
        c,
      };
    });

    return wrap(
      <g>
        <defs>
          <marker id="vs_arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
          </marker>
        </defs>

        {/* Connecting arrows */}
        {steps.map((_, i) => {
          if (i === steps.length - 1) return null;
          const a = coords[i];
          const b = coords[i + 1];
          if (a.r === b.r) {
            return (
              <line
                key={`arr_${i}`}
                x1={a.x + boxW + 2}
                y1={a.y + boxH / 2}
                x2={b.x - 4}
                y2={b.y + boxH / 2}
                stroke="#475569"
                strokeWidth={1.6}
                markerEnd="url(#vs_arrow)"
              />
            );
          }
          // Step between rows
          const midY = a.y + boxH + gapY / 2;
          return (
            <path
              key={`arr_${i}`}
              d={`M ${a.x + boxW / 2} ${a.y + boxH + 2} L ${a.x + boxW / 2} ${midY} L ${b.x + boxW / 2} ${midY} L ${b.x + boxW / 2} ${b.y - 4}`}
              fill="none"
              stroke="#475569"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              markerEnd="url(#vs_arrow)"
            />
          );
        })}

        {/* Step cards */}
        {steps.map((st, i) => {
          const { x, y } = coords[i];
          const accent = pal[i % pal.length];
          const maxC = Math.max(18, Math.floor((boxW - 22) / (fs * 0.56)));
          const titleLines = wrapTextLines(st.title, Math.max(14, Math.floor(maxC * 0.9)), 2);
          const detailLines = wrapTextLines(st.detail, maxC, 3);
          return (
            <g key={st.id || i}>
              <rect x={x} y={y} width={boxW} height={boxH} rx={6} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={1.2} />
              <rect x={x} y={y} width={boxW} height={24} rx={6} fill={accent} fillOpacity={0.12} />
              <line x1={x} y1={y + 24} x2={x + boxW} y2={y + 24} stroke={accent} strokeWidth={1.5} />
              <text x={x + 10} y={y + 16} fontSize={Math.max(8.5, fs - 1.8)} fontWeight={700} fill={accent}>
                {st.stage.toUpperCase()}
              </text>
              {titleLines.map((ln, li) => (
                <text key={li} x={x + 10} y={y + 41 + li * (fs + 2)} fontSize={fs} fontWeight={700} fill="#0F172A">
                  {ln}
                </text>
              ))}
              {detailLines.map((ln, li) => (
                <text
                  key={li}
                  x={x + 10}
                  y={y + 45 + titleLines.length * (fs + 2) + li * (fs + 0.5)}
                  fontSize={Math.max(8.5, fs - 1.6)}
                  fill="#475569"
                >
                  {ln}
                </text>
              ))}
            </g>
          );
        })}

        {/* Footer provenance */}
        <line x1={24} y1={H - 28} x2={W - 24} y2={H - 28} stroke="#E2E8F0" />
        <text x={24} y={H - 12} fontSize={Math.max(8.5, fs - 2)} fill="#64748B">
          {sourceTag} · Category B: Additional Conceptual Visualisation · {study.metadata.discipline}
        </text>
      </g>
    );
  }

  // =========================================================================
  // 2. EXPERIMENTAL DESIGN SCHEMATIC (GROUPS / FACTORS → ASSAYS → ENDPOINTS)
  // =========================================================================
  if (renderer === 'diagram_exp_design') {
    const aiGroups = study.aiAnalysis?.experimentalMethodology.experimentalDesignGroups ?? [];
    const groups = (aiGroups.length > 0 ? aiGroups : buildFallbackDesignGroups(study, table)).slice(0, 6);
    const designType = study.aiAnalysis?.experimentalMethodology.designType || study.metadata.studyDesign;
    const endpoints =
      study.aiAnalysis?.identifiedVariables
        .filter((v) => v.role === 'dependent' || v.role === 'event')
        .map((v) => (v.unit ? `${v.name} (${v.unit})` : v.name))
        .slice(0, 6) ??
      (study.metadata.dependentVars.length > 0
        ? study.metadata.dependentVars.slice(0, 6)
        : table?.profiles.filter((p) => p.kind === 'continuous').map((p) => p.name).slice(0, 6) ?? ['Primary response']);
    const methods =
      study.aiAnalysis?.statisticalMethodsIdentified.map((m) => m.method).slice(0, 5) ??
      study.metadata.statisticalMethods.slice(0, 5);

    const colY = headerH + 34;
    const colH = H - colY - 40;
    const c1X = 28;
    const c1W = Math.round(W * 0.21);
    const c2X = c1X + c1W + 34;
    const c2W = Math.round(W * 0.34);
    const c3X = c2X + c2W + 34;
    const c3W = W - c3X - 28;

    const gGap = 10;
    const gH = Math.min(62, (colH - gGap * Math.max(0, groups.length - 1)) / Math.max(1, groups.length));
    const gStartY = colY + (colH - (gH * groups.length + gGap * Math.max(0, groups.length - 1))) / 2;

    const eList = endpoints.length > 0 ? endpoints : ['Measured outcomes'];
    const eGap = 8;
    const eH = Math.min(44, (colH * 0.62 - eGap * Math.max(0, eList.length - 1)) / Math.max(1, eList.length));

    return wrap(
      <g>
        <defs>
          <marker id="vs_arrow2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
          </marker>
        </defs>

        {/* Column Headers */}
        <text x={c1X + c1W / 2} y={colY - 12} textAnchor="middle" fontSize={Math.max(9, fs - 1.2)} fontWeight={700} fill="#334155">
          STUDY DESIGN &amp; SAMPLE
        </text>
        <text x={c2X + c2W / 2} y={colY - 12} textAnchor="middle" fontSize={Math.max(9, fs - 1.2)} fontWeight={700} fill="#334155">
          EXPERIMENTAL ARMS / FACTORS ({groups.length})
        </text>
        <text x={c3X + c3W / 2} y={colY - 12} textAnchor="middle" fontSize={Math.max(9, fs - 1.2)} fontWeight={700} fill="#334155">
          MEASURED ENDPOINTS &amp; ANALYSIS
        </text>

        {/* Column 1: Root study block */}
        <rect x={c1X} y={colY + colH * 0.22} width={c1W} height={colH * 0.56} rx={6} fill="#EFF6FF" stroke="#1D4ED8" strokeWidth={1.4} />
        <text x={c1X + 12} y={colY + colH * 0.22 + 22} fontSize={Math.max(8.5, fs - 1.8)} fontWeight={700} fill="#1D4ED8">
          {(study.aiAnalysis?.detectedDiscipline || study.metadata.discipline).toUpperCase().slice(0, 26)}
        </text>
        {wrapTextLines(designType, Math.max(16, Math.floor((c1W - 24) / (fs * 0.56))), 4).map((ln, i) => (
          <text key={i} x={c1X + 12} y={colY + colH * 0.22 + 42 + i * (fs + 2)} fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
            {ln}
          </text>
        ))}
        <text x={c1X + 12} y={colY + colH * 0.78 - 14} fontSize={Math.max(8.5, fs - 2)} fill="#475569">
          {table ? `Active table: ${table.rows.length} × ${table.columns.length}` : 'PDF conceptual schematic'}
        </text>

        {/* Column 2: Arms / Groups */}
        {groups.map((g, i) => {
          const gy = gStartY + i * (gH + gGap);
          const col = pal[i % pal.length];
          return (
            <g key={`${g.name}_${i}`}>
              <path
                d={`M ${c1X + c1W} ${colY + colH * 0.5} C ${c1X + c1W + 17} ${colY + colH * 0.5}, ${c2X - 17} ${gy + gH / 2}, ${c2X - 3} ${gy + gH / 2}`}
                fill="none"
                stroke="#94A3B8"
                strokeWidth={1.3}
                markerEnd="url(#vs_arrow2)"
              />
              <path
                d={`M ${c2X + c2W} ${gy + gH / 2} C ${c2X + c2W + 16} ${gy + gH / 2}, ${c3X - 16} ${colY + colH * 0.34}, ${c3X - 3} ${colY + colH * 0.34}`}
                fill="none"
                stroke="#CBD5E1"
                strokeWidth={1.1}
              />
              <rect x={c2X} y={gy} width={c2W} height={gH} rx={5} fill="#FFFFFF" stroke="#CBD5E1" strokeWidth={1.1} />
              <rect x={c2X} y={gy} width={5} height={gH} rx={2} fill={col} />
              <text x={c2X + 14} y={gy + 19} fontSize={fs - 0.3} fontWeight={700} fill="#0F172A">
                {g.name.slice(0, 34)}
              </text>
              <text x={c2X + c2W - 10} y={gy + 19} textAnchor="end" fontSize={Math.max(8.5, fs - 1.8)} fontWeight={600} fill={col}>
                {g.nOrCondition.slice(0, 22)}
              </text>
              <text x={c2X + 14} y={gy + 37} fontSize={Math.max(8.5, fs - 1.7)} fill="#475569">
                {`${g.role} · ${g.factorLevels}`.slice(0, 52)}
              </text>
            </g>
          );
        })}

        {/* Column 3: Measured Endpoints + Statistical Methods */}
        {eList.map((ep, i) => {
          const ey = colY + i * (eH + eGap);
          return (
            <g key={`${ep}_${i}`}>
              <rect x={c3X} y={ey} width={c3W} height={eH} rx={4} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={1} />
              <text x={c3X + 10} y={ey + eH / 2 + 4} fontSize={Math.max(8.5, fs - 1.2)} fontWeight={500} fill="#0F172A">
                {ep.slice(0, 40)}
              </text>
            </g>
          );
        })}

        {/* Statistical summary box at bottom of column 3 */}
        <rect
          x={c3X}
          y={colY + colH * 0.69}
          width={c3W}
          height={colH * 0.31}
          rx={5}
          fill="#F1F5F9"
          stroke="#94A3B8"
          strokeWidth={1}
        />
        <text x={c3X + 10} y={colY + colH * 0.69 + 17} fontSize={Math.max(8.5, fs - 1.8)} fontWeight={700} fill="#334155">
          STATISTICAL INFERENCE
        </text>
        {wrapTextLines(
          methods.length > 0 ? methods.join(' · ') : 'Parametric / non-parametric tests verified locally',
          Math.max(24, Math.floor((c3W - 20) / (fs * 0.54))),
          3
        ).map((ln, i) => (
          <text
            key={i}
            x={c3X + 10}
            y={colY + colH * 0.69 + 34 + i * (fs + 1)}
            fontSize={Math.max(8.5, fs - 1.8)}
            fill="#475569"
          >
            {ln}
          </text>
        ))}

        <line x1={24} y1={H - 26} x2={W - 24} y2={H - 26} stroke="#E2E8F0" />
        <text x={24} y={H - 10} fontSize={Math.max(8.5, fs - 2)} fill="#64748B">
          Experimental design schematic · Category B: Additional Conceptual Visualisation · Independence: {study.aiAnalysis?.observationIndependence ?? 'see protocol'}
        </text>
      </g>
    );
  }

  // =========================================================================
  // 3. CONCLUSION — GRAPHICAL SUMMARY & LITERATURE COMPARATOR DUMBBELLS
  // =========================================================================
  if (renderer === 'adv_graphical_summary') {
    const aiMetrics = study.aiAnalysis?.executiveQuantitativeSummary ?? [];
    const fallbackMetrics: AiSummaryMetric[] = [
      {
        label: 'Detected Discipline',
        value: study.metadata.discipline.split('&')[0].trim(),
        detail: study.metadata.studyDesign.slice(0, 48),
        direction: 'neutral',
      },
      {
        label: 'Available Datasets',
        value: `${study.tables.length} tbl`,
        detail: `${study.tables.reduce((a, t) => a + t.rows.length, 0)} measured / summary rows loaded`,
        direction: 'optimal',
      },
      {
        label: 'Audit Findings',
        value: `${study.discrepancies.length}`,
        detail: `${study.discrepancies.filter((d) => d.severity === 'critical' || d.severity === 'major').length} critical/major discrepancies flagged`,
        direction: study.discrepancies.some((d) => d.severity === 'critical') ? 'decrease' : 'neutral',
      },
      {
        label: 'Open Data Slots',
        value: `${study.missingSlots.filter((s) => !s.fulfilledByTableId).length}`,
        detail: 'Missing raw files flagged honestly (never fabricated)',
        direction: 'neutral',
      },
    ];
    const metrics = (aiMetrics.length > 0 ? aiMetrics : fallbackMetrics).slice(0, 6);
    const lit = (study.aiAnalysis?.literatureComparisons ?? [])
      .filter((c) => Number.isFinite(c.currentValue) && Number.isFinite(c.comparatorValue))
      .slice(0, 4);

    const cols = Math.min(3, Math.max(2, metrics.length));
    const cardRows = Math.ceil(metrics.length / cols);
    const padX = 28;
    const gap = 14;
    const cardW = (W - padX * 2 - gap * (cols - 1)) / cols;
    const topSectionH = lit.length > 0 ? (H - headerH - 54) * 0.56 : H - headerH - 58;
    const cardH = Math.min(130, (topSectionH - gap * (cardRows - 1)) / cardRows);
    const dirColor = (d: AiSummaryMetric['direction']) =>
      d === 'optimal' ? '#047857' : d === 'increase' ? '#1D4ED8' : d === 'decrease' ? '#B91C1C' : '#334155';
    const dirArrow = (d: AiSummaryMetric['direction']) =>
      d === 'increase' ? '↑ ' : d === 'decrease' ? '↓ ' : d === 'optimal' ? '★ ' : '';

    const litTopY = headerH + 20 + cardRows * cardH + (cardRows - 1) * gap + 28;
    const litRowH = lit.length > 0 ? Math.min(34, (H - litTopY - 38) / lit.length) : 0;

    return wrap(
      <g>
        {metrics.map((m, i) => {
          const r = Math.floor(i / cols);
          const c = i % cols;
          const x = padX + c * (cardW + gap);
          const y = headerH + 16 + r * (cardH + gap);
          const accent = dirColor(m.direction);
          const detailLines = wrapTextLines(m.detail, Math.max(20, Math.floor((cardW - 24) / (fs * 0.55))), 3);
          return (
            <g key={`${m.label}_${i}`}>
              <rect x={x} y={y} width={cardW} height={cardH} rx={6} fill="#F8FAFC" stroke="#CBD5E1" strokeWidth={1.1} />
              <line x1={x} y1={y + 2} x2={x + cardW} y2={y + 2} stroke={accent} strokeWidth={3} />
              <text x={x + 12} y={y + 22} fontSize={Math.max(8.5, fs - 1.8)} fontWeight={700} fill="#64748B">
                {m.label.toUpperCase().slice(0, 34)}
              </text>
              <text x={x + 12} y={y + 50} fontSize={Math.min(22, fs + 9)} fontWeight={700} fill={accent}>
                {`${dirArrow(m.direction)}${m.value}`.slice(0, 22)}
              </text>
              {detailLines.map((ln, li) => (
                <text key={li} x={x + 12} y={y + 70 + li * (fs + 1)} fontSize={Math.max(8.5, fs - 1.6)} fill="#475569">
                  {ln}
                </text>
              ))}
            </g>
          );
        })}

        {/* Optional verbatim literature comparison dumbbell chart */}
        {lit.length > 0 && (
          <g>
            <text x={padX} y={litTopY - 10} fontSize={Math.max(9, fs - 1)} fontWeight={700} fill="#0F172A">
              VERBATIM PUBLISHED COMPARATOR VALUES (DISCUSSION)
            </text>
            <text x={W - padX} y={litTopY - 10} textAnchor="end" fontSize={Math.max(8.5, fs - 2)} fill="#64748B">
              ● Current study   ○ Comparator
            </text>
            {lit.map((item, idx) => {
              const ry = litTopY + idx * litRowH + litRowH / 2;
              const lo = Math.min(0, item.currentValue, item.comparatorValue);
              const hi = Math.max(item.currentValue, item.comparatorValue, lo + 1) * 1.15;
              const x0 = padX + 210;
              const x1 = W - padX - 110;
              const sx = (v: number) => x0 + ((v - lo) / (hi - lo || 1)) * (x1 - x0);
              return (
                <g key={`${item.label}_${idx}`}>
                  <line x1={x0} y1={ry} x2={x1} y2={ry} stroke="#E2E8F0" strokeWidth={1} />
                  <text x={padX} y={ry + 4} fontSize={Math.max(8.5, fs - 1.3)} fill="#1E293B" fontWeight={600}>
                    {`${item.label} (${item.unit})`.slice(0, 32)}
                  </text>
                  <line x1={sx(item.comparatorValue)} y1={ry} x2={sx(item.currentValue)} y2={ry} stroke={pal[0]} strokeWidth={2.5} />
                  <circle cx={sx(item.comparatorValue)} cy={ry} r={5} fill="#FFFFFF" stroke="#475569" strokeWidth={1.8} />
                  <circle cx={sx(item.currentValue)} cy={ry} r={5.5} fill={pal[0]} />
                  <text x={x1 + 10} y={ry + 4} fontSize={Math.max(8, fs - 2)} fill="#475569">
                    {formatTick(item.currentValue)} vs {formatTick(item.comparatorValue)}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        <line x1={24} y1={H - 26} x2={W - 24} y2={H - 26} stroke="#E2E8F0" />
        <text x={24} y={H - 10} fontSize={Math.max(8.5, fs - 2)} fill="#64748B">
          {aiMetrics.length > 0 ? 'AI-synthesised conclusion summary (strictly grounded in paper & uploaded schemas)' : 'Baseline study summary — run AI Paper Analysis to extract quantitative paper conclusions'}
        </text>
      </g>
    );
  }

  // Remaining renderers require an active dataset table
  if (!table || rows.length === 0) {
    return empty('Upload a CSV or Excel dataset to render this quantitative figure.');
  }

  const signals = detectDatasetSignals(table);
  const contCols = table.profiles.filter((p) => p.kind === 'continuous').map((p) => p.name);
  const catCols = table.profiles
    .filter((p) => (p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal') && p.uniqueCount >= 2 && p.uniqueCount <= 10)
    .map((p) => p.name);

  // =========================================================================
  // 4. KAPLAN–MEIER SURVIVAL CURVE + GREENWOOD 95% CI + AT-RISK TABLE
  // =========================================================================
  if (renderer === 'adv_kaplan_meier') {
    const timeCol = String(params.timeCol || params.xCol || signals.survivalCols?.timeCol || contCols[0] || '');
    const eventCol = String(params.eventCol || signals.survivalCols?.eventCol || table.profiles.find((p) => p.kind === 'binary')?.name || '');
    const groupCol = String(params.groupCol ?? signals.survivalCols?.groupCol ?? '');

    if (!timeCol || !eventCol) {
      return empty('Select a non-negative Time column and a binary Event (0/1) column for Kaplan–Meier survival analysis.');
    }

    const records: { time: number; event: number; group: string }[] = [];
    for (const r of rows) {
      const t = r[timeCol];
      const ev = parseBinaryEvent(r[eventCol]);
      if (typeof t === 'number' && Number.isFinite(t) && t >= 0 && ev !== null) {
        const g = groupCol && r[groupCol] !== null && r[groupCol] !== undefined && String(r[groupCol]).trim() !== ''
          ? String(r[groupCol]).trim()
          : 'All Subjects';
        records.push({ time: t, event: ev, group: g });
      }
    }

    if (records.length < 4) {
      return empty(`Insufficient valid (time, event) pairs in "${timeCol}" / "${eventCol}". Events must be 0/1 or censored/event.`);
    }

    const km = computeKaplanMeier(records);
    const padL = 74;
    const padR = 28;
    const padT = headerH + 18;
    const riskH = 24 + km.groups.length * 18;
    const padB = 46 + riskH;
    const pw = W - padL - padR;
    const ph = Math.max(160, H - padT - padB);
    const xTicks = niceTicks(0, km.maxTime, 6);
    const xMax = Math.max(km.maxTime, xTicks[xTicks.length - 1] ?? 1);
    const yTicks = [0, 0.25, 0.5, 0.75, 1.0];
    const sx = (t: number) => padL + (t / (xMax || 1)) * pw;
    const sy = (s: number) => padT + (1 - s) * ph;

    const buildStepPath = (pts: { time: number; val: number }[]) => {
      if (pts.length === 0) return '';
      let d = `M ${sx(pts[0].time)} ${sy(pts[0].val)}`;
      for (let i = 1; i < pts.length; i++) {
        d += ` L ${sx(pts[i].time)} ${sy(pts[i - 1].val)} L ${sx(pts[i].time)} ${sy(pts[i].val)}`;
      }
      return d;
    };

    const buildCiPolygon = (pts: { time: number; ciLow: number; ciHigh: number }[]) => {
      if (pts.length < 2) return '';
      const top: string[] = [`${sx(pts[0].time)},${sy(pts[0].ciHigh)}`];
      for (let i = 1; i < pts.length; i++) {
        top.push(`${sx(pts[i].time)},${sy(pts[i - 1].ciHigh)}`);
        top.push(`${sx(pts[i].time)},${sy(pts[i].ciHigh)}`);
      }
      const bot: string[] = [];
      for (let i = pts.length - 1; i >= 1; i--) {
        bot.push(`${sx(pts[i].time)},${sy(pts[i].ciLow)}`);
        bot.push(`${sx(pts[i].time)},${sy(pts[i - 1].ciLow)}`);
      }
      bot.push(`${sx(pts[0].time)},${sy(pts[0].ciLow)}`);
      return [...top, ...bot].join(' ');
    };

    return wrap(
      <g>
        {/* Gridlines */}
        {style.showGrid &&
          yTicks.map((yt) => (
            <line key={yt} x1={padL} y1={sy(yt)} x2={padL + pw} y2={sy(yt)} stroke="#E2E8F0" strokeWidth={0.8} />
          ))}

        {/* Median 0.5 reference line */}
        {style.showRefLine && (
          <line x1={padL} y1={sy(0.5)} x2={padL + pw} y2={sy(0.5)} stroke="#94A3B8" strokeDasharray="4 3" strokeWidth={1} />
        )}

        {/* CI ribbons + step curves + censor ticks */}
        {km.groups.map((grp, gi) => {
          const col = pal[gi % pal.length];
          return (
            <g key={grp.label}>
              <polygon points={buildCiPolygon(grp.points)} fill={col} fillOpacity={0.12} />
              <path
                d={buildStepPath(grp.points.map((p) => ({ time: p.time, val: p.survival })))}
                fill="none"
                stroke={col}
                strokeWidth={2.2}
              />
              {style.showPoints &&
                grp.censorTicks.map((ct, ci) => (
                  <line
                    key={ci}
                    x1={sx(ct.time)}
                    y1={sy(ct.survival) - 4}
                    x2={sx(ct.time)}
                    y2={sy(ct.survival) + 4}
                    stroke={col}
                    strokeWidth={1.6}
                  />
                ))}
            </g>
          );
        })}

        {/* Axes */}
        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />

        {yTicks.map((yt) => (
          <g key={`yt_${yt}`}>
            <line x1={padL - 4} y1={sy(yt)} x2={padL} y2={sy(yt)} stroke={axisCol} />
            <text x={padL - 8} y={sy(yt) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">
              {(yt * 100).toFixed(0)}%
            </text>
          </g>
        ))}

        {xTicks.map((xt) => (
          <g key={`xt_${xt}`}>
            <line x1={sx(xt)} y1={padT + ph} x2={sx(xt)} y2={padT + ph + 4} stroke={axisCol} />
            <text x={sx(xt)} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">
              {formatTick(xt)}
            </text>
          </g>
        ))}

        <text x={padL + pw / 2} y={padT + ph + 33} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
          {style.xLabel || timeCol}
        </text>
        <text
          x={20}
          y={padT + ph / 2}
          textAnchor="middle"
          fontSize={fs - 0.5}
          fontWeight={600}
          fill="#0F172A"
          transform={`rotate(-90 20 ${padT + ph / 2})`}
        >
          {style.yLabel || 'Survival probability (%)'}
        </text>

        {/* Legend & Log-rank annotation */}
        {style.showLegend && (
          <g transform={`translate(${padL + pw - 210}, ${padT + 8})`}>
            <rect x={0} y={0} width={204} height={18 + km.groups.length * 16 + (km.logRankP !== null ? 20 : 0)} rx={4} fill="#FFFFFF" fillOpacity={0.92} stroke="#CBD5E1" strokeWidth={0.9} />
            {km.groups.map((grp, gi) => (
              <g key={grp.label} transform={`translate(8, ${14 + gi * 16})`}>
                <line x1={0} y1={-3} x2={14} y2={-3} stroke={pal[gi % pal.length]} strokeWidth={2.2} />
                <text x={20} y={1} fontSize={Math.max(8, fs - 2.1)} fill="#0F172A">
                  {grp.label.slice(0, 14)} (n={grp.n}, med={grp.medianSurvival !== null ? formatTick(grp.medianSurvival) : 'NR'})
                </text>
              </g>
            ))}
            {style.showAnnotations && km.logRankP !== null && km.logRankChi2 !== null && (
              <text x={8} y={24 + km.groups.length * 16} fontSize={Math.max(8, fs - 2.1)} fontWeight={600} fill="#1D4ED8">
                Log-rank χ²={km.logRankChi2.toFixed(2)} (df={km.logRankDf}), {formatP(km.logRankP)}
              </text>
            )}
          </g>
        )}

        {/* Number at risk table */}
        <g transform={`translate(0, ${padT + ph + 48})`}>
          <text x={padL - 8} y={12} textAnchor="end" fontSize={Math.max(8, fs - 2.2)} fontWeight={700} fill="#475569">
            At risk
          </text>
          <line x1={padL} y1={16} x2={padL + pw} y2={16} stroke="#CBD5E1" strokeWidth={0.8} />
          {km.groups.map((grp, gi) => (
            <g key={`rk_${grp.label}`} transform={`translate(0, ${30 + gi * 18})`}>
              <text x={padL - 8} y={0} textAnchor="end" fontSize={Math.max(8, fs - 2.1)} fontWeight={600} fill={pal[gi % pal.length]}>
                {grp.label.slice(0, 11)}
              </text>
              {xTicks.map((xt) => (
                <text key={xt} x={sx(xt)} y={0} textAnchor="middle" fontSize={Math.max(8, fs - 2.1)} fill="#334155">
                  {km.atRiskAt(grp.label, xt)}
                </text>
              ))}
            </g>
          ))}
        </g>
      </g>
    );
  }

  // =========================================================================
  // 5. DUAL-PANEL ROC + PRECISION–RECALL CURVE
  // =========================================================================
  if (renderer === 'adv_roc_pr') {
    const scoreCol = String(params.yCol || params.xCol || contCols[0] || '');
    const binCol = String(
      params.groupCol ||
        table.profiles.find((p) => p.kind === 'binary')?.name ||
        ''
    );

    const pairs: { y: number; s: number }[] = [];
    const distinctStrs = new Set<string>();
    for (const r of rows) {
      const sv = r[scoreCol];
      const bv = r[binCol];
      if (typeof sv === 'number' && Number.isFinite(sv) && bv !== null && bv !== undefined && String(bv).trim() !== '') {
        distinctStrs.add(String(bv).trim());
      }
    }
    const levels = Array.from(distinctStrs).sort();
    const posLevel = levels.length === 2 ? levels[1] : '';

    for (const r of rows) {
      const sv = r[scoreCol];
      const bv = r[binCol];
      if (typeof sv !== 'number' || !Number.isFinite(sv)) continue;
      let yv = parseBinaryEvent(bv);
      if (yv === null && posLevel && bv !== null && bv !== undefined) {
        yv = String(bv).trim() === posLevel ? 1 : 0;
      }
      if (yv === 0 || yv === 1) pairs.push({ y: yv, s: sv });
    }

    if (pairs.length < 6 || !pairs.some((p) => p.y === 1) || !pairs.some((p) => p.y === 0)) {
      return empty('ROC + Precision–Recall requires a continuous score column and a 2-class binary outcome column.');
    }

    const ys = pairs.map((p) => p.y);
    let scores = pairs.map((p) => p.s);
    let flipped = false;
    let roc = computeRoc(ys, scores);
    if (Number.isFinite(roc.auc) && roc.auc < 0.5) {
      flipped = true;
      scores = scores.map((s) => -s);
      roc = computeRoc(ys, scores);
    }
    const pr = computePrecisionRecall(ys, scores);

    const gap = 58;
    const padL = 62;
    const padR = 28;
    const padT = headerH + 26;
    const padB = 50;
    const pw = (W - padL - padR - gap) / 2;
    const ph = H - padT - padB;
    const ticks = [0, 0.25, 0.5, 0.75, 1.0];

    const renderPanel = (
      ox: number,
      panelTitle: string,
      xLab: string,
      yLab: string,
      pts: { x: number; y: number }[],
      color: string,
      refLine: React.ReactNode,
      statLine: string
    ) => {
      const sx = (v: number) => ox + v * pw;
      const sy = (v: number) => padT + (1 - v) * ph;
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${sx(p.x)} ${sy(p.y)}`).join(' ');
      const area = `${d} L ${sx(pts[pts.length - 1].x)} ${sy(0)} L ${sx(pts[0].x)} ${sy(0)} Z`;
      return (
        <g>
          <text x={ox} y={padT - 10} fontSize={fs} fontWeight={700} fill="#0F172A">
            {panelTitle}
          </text>
          {style.showGrid &&
            ticks.map((t) => (
              <g key={t}>
                <line x1={ox} y1={sy(t)} x2={ox + pw} y2={sy(t)} stroke="#E2E8F0" strokeWidth={0.8} />
                <line x1={sx(t)} y1={padT} x2={sx(t)} y2={padT + ph} stroke="#E2E8F0" strokeWidth={0.8} />
              </g>
            ))}
          {style.showRefLine && refLine}
          <path d={area} fill={color} fillOpacity={0.12} />
          <path d={d} fill="none" stroke={color} strokeWidth={2.2} />
          <line x1={ox} y1={padT} x2={ox} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
          <line x1={ox} y1={padT + ph} x2={ox + pw} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
          {ticks.map((t) => (
            <g key={`tk_${t}`}>
              <text x={ox - 6} y={sy(t) + 3.5} textAnchor="end" fontSize={fs - 1.8} fill="#334155">
                {t.toFixed(2)}
              </text>
              <text x={sx(t)} y={padT + ph + 15} textAnchor="middle" fontSize={fs - 1.8} fill="#334155">
                {t.toFixed(2)}
              </text>
            </g>
          ))}
          <text x={ox + pw / 2} y={padT + ph + 34} textAnchor="middle" fontSize={fs - 0.8} fontWeight={600} fill="#0F172A">
            {xLab}
          </text>
          <text
            x={ox - 40}
            y={padT + ph / 2}
            textAnchor="middle"
            fontSize={fs - 0.8}
            fontWeight={600}
            fill="#0F172A"
            transform={`rotate(-90 ${ox - 40} ${padT + ph / 2})`}
          >
            {yLab}
          </text>
          {style.showAnnotations && (
            <text x={ox + pw - 8} y={padT + ph - 10} textAnchor="end" fontSize={fs - 1.4} fontWeight={700} fill={color}>
              {statLine}
            </text>
          )}
        </g>
      );
    };

    return wrap(
      <g>
        {renderPanel(
          padL,
          `A. ROC Curve (${flipped ? `−${scoreCol}` : scoreCol} → ${binCol})`,
          'False Positive Rate (1 − Specificity)',
          'True Positive Rate (Sensitivity)',
          roc.points.map((p) => ({ x: p.fpr, y: p.tpr })),
          pal[0],
          <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT} stroke="#94A3B8" strokeDasharray="4 3" />,
          `AUC = ${roc.auc.toFixed(3)} (n = ${pairs.length})`
        )}
        {renderPanel(
          padL + pw + gap,
          `B. Precision–Recall Curve`,
          'Recall (Sensitivity)',
          'Precision (PPV)',
          pr.points.map((p) => ({ x: p.recall, y: p.precision })),
          pal[1 % pal.length],
          <line
            x1={padL + pw + gap}
            y1={padT + (1 - pr.prevalence) * ph}
            x2={padL + pw * 2 + gap}
            y2={padT + (1 - pr.prevalence) * ph}
            stroke="#94A3B8"
            strokeDasharray="4 3"
          />,
          `AP = ${pr.ap.toFixed(3)} · Best F1 = ${pr.bestF1.toFixed(2)}`
        )}
      </g>
    );
  }

  // =========================================================================
  // 6. 2D QUADRATIC RESPONSE SURFACE METHODOLOGY (RSM) CONTOUR PLOT
  // =========================================================================
  if (renderer === 'adv_contour_rsm') {
    const xCol = String(params.xCol || signals.rsmCols?.xCol || contCols[0] || '');
    const yCol = String(params.yCol || signals.rsmCols?.yCol || contCols[1] || '');
    const zCol = String(params.zCol || signals.rsmCols?.zCol || contCols[2] || '');

    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    for (const r of rows) {
      const xv = r[xCol];
      const yv = r[yCol];
      const zv = r[zCol];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv) && typeof zv === 'number' && Number.isFinite(zv)) {
        xs.push(xv);
        ys.push(yv);
        zs.push(zv);
      }
    }

    const rsm = fitQuadraticRsm(xs, ys, zs);
    if (!rsm) {
      return empty('2D RSM contour plot requires ≥ 6 observations with 3 continuous columns (X factor, Y factor, Z response).');
    }

    const padL = 74;
    const padR = 110;
    const padT = headerH + 20;
    const padB = 56;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const gridN = 32;
    const cellW = pw / gridN;
    const cellH = ph / gridN;
    const zSpan = rsm.zMax - rsm.zMin || 1;

    const sx = (x: number) => padL + ((x - rsm.xMin) / (rsm.xMax - rsm.xMin || 1)) * pw;
    const sy = (y: number) => padT + (1 - (y - rsm.yMin) / (rsm.yMax - rsm.yMin || 1)) * ph;

    const cells: React.ReactNode[] = [];
    for (let i = 0; i < gridN; i++) {
      const xc = rsm.xMin + ((i + 0.5) / gridN) * (rsm.xMax - rsm.xMin);
      for (let j = 0; j < gridN; j++) {
        const yc = rsm.yMin + ((j + 0.5) / gridN) * (rsm.yMax - rsm.yMin);
        const zVal = rsm.predict(xc, yc);
        const norm = (zVal - rsm.zMin) / zSpan;
        // Subtle contour banding every 12.5% for crisp isoline readability
        const band = Math.floor(norm * 8);
        const bandNorm = (band + 0.5) / 8;
        cells.push(
          <rect
            key={`${i}_${j}`}
            x={padL + i * cellW}
            y={padT + (gridN - 1 - j) * cellH}
            width={cellW + 0.6}
            height={cellH + 0.6}
            fill={sequentialSurfaceColor(bandNorm)}
          />
        );
      }
    }

    const xTicks = niceTicks(rsm.xMin, rsm.xMax, 5);
    const yTicks = niceTicks(rsm.yMin, rsm.yMax, 5);
    const cbX = padL + pw + 24;
    const cbW = 16;

    return wrap(
      <g>
        {cells}
        <rect x={padL} y={padT} width={pw} height={ph} fill="none" stroke={axisCol} strokeWidth={1.3} />

        {/* Experimental design points */}
        {style.showPoints &&
          xs.map((xv, i) => (
            <circle
              key={i}
              cx={sx(xv)}
              cy={sy(ys[i])}
              r={4}
              fill="#FFFFFF"
              stroke="#0F172A"
              strokeWidth={1.3}
            />
          ))}

        {/* Optimal maximum marker */}
        {style.showAnnotations && (
          <g transform={`translate(${sx(rsm.gridMax.x)}, ${sy(rsm.gridMax.y)})`}>
            <circle r={7} fill="#0F172A" fillOpacity={0.18} stroke="#0F172A" strokeWidth={1.6} />
            <circle r={2.5} fill="#FFFFFF" />
            <text
              x={rsm.gridMax.x > (rsm.xMin + rsm.xMax) / 2 ? -10 : 10}
              y={-9}
              textAnchor={rsm.gridMax.x > (rsm.xMin + rsm.xMax) / 2 ? 'end' : 'start'}
              fontSize={Math.max(8.5, fs - 1.8)}
              fontWeight={700}
              fill="#0F172A"
            >
              Max {formatTick(rsm.gridMax.z)} ({formatTick(rsm.gridMax.x)}, {formatTick(rsm.gridMax.y)})
            </text>
          </g>
        )}

        {/* Ticks & labels */}
        {xTicks.map((xt) => (
          <g key={`x_${xt}`}>
            <line x1={sx(xt)} y1={padT + ph} x2={sx(xt)} y2={padT + ph + 4} stroke={axisCol} />
            <text x={sx(xt)} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">
              {formatTick(xt)}
            </text>
          </g>
        ))}
        {yTicks.map((yt) => (
          <g key={`y_${yt}`}>
            <line x1={padL - 4} y1={sy(yt)} x2={padL} y2={sy(yt)} stroke={axisCol} />
            <text x={padL - 8} y={sy(yt) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">
              {formatTick(yt)}
            </text>
          </g>
        ))}
        <text x={padL + pw / 2} y={padT + ph + 35} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
          {style.xLabel || xCol}
        </text>
        <text
          x={20}
          y={padT + ph / 2}
          textAnchor="middle"
          fontSize={fs - 0.5}
          fontWeight={600}
          fill="#0F172A"
          transform={`rotate(-90 20 ${padT + ph / 2})`}
        >
          {style.yLabel || yCol}
        </text>

        {/* Colourbar */}
        {Array.from({ length: 16 }, (_, b) => {
          const frac = b / 15;
          const by = padT + ph - ((b + 1) / 16) * ph;
          return (
            <rect key={b} x={cbX} y={by} width={cbW} height={ph / 16 + 0.6} fill={sequentialSurfaceColor(frac)} />
          );
        })}
        <rect x={cbX} y={padT} width={cbW} height={ph} fill="none" stroke="#64748B" strokeWidth={0.8} />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <text key={f} x={cbX + cbW + 6} y={padT + (1 - f) * ph + 3.5} fontSize={fs - 2} fill="#334155">
            {formatTick(rsm.zMin + f * zSpan)}
          </text>
        ))}
        <text x={cbX + cbW / 2} y={padT - 6} textAnchor="middle" fontSize={Math.max(8, fs - 2.2)} fontWeight={700} fill="#0F172A">
          {zCol.slice(0, 14)}
        </text>

        {/* Model summary */}
        {style.showAnnotations && (
          <text x={padL} y={H - 10} fontSize={Math.max(8.5, fs - 2)} fill="#475569">
            Quadratic RSM: n = {rsm.n} · R² = {rsm.r2.toFixed(4)} · Adj R² = {rsm.adjR2.toFixed(4)} · RMSE = {formatTick(rsm.rmse)}
          </text>
        )}
      </g>
    );
  }

  // =========================================================================
  // 7. K-MEANS++ CLUSTERING WITH CONVEX HULLS & SILHOUETTE SCORE
  // =========================================================================
  if (renderer === 'adv_kmeans_cluster') {
    const reqCols = Array.isArray(params.cols) ? (params.cols as string[]).filter((c) => table.columns.includes(c)) : [];
    const useCols = (reqCols.length >= 2 ? reqCols : contCols).slice(0, 8);
    if (useCols.length < 2) {
      return empty('K-means clustering requires at least 2 continuous numeric columns.');
    }

    const matrix: number[][] = [];
    for (const r of rows) {
      const vals = useCols.map((c) => r[c]);
      if (vals.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        matrix.push(vals as number[]);
      }
    }
    if (matrix.length < 6) {
      return empty('Need at least 6 complete observations for K-means clustering.');
    }

    const kVal = Math.max(2, Math.min(5, Number(params.k) || (matrix.length >= 20 ? 3 : 2)));
    const km = computeKMeans(matrix, kVal);

    let coords2d: [number, number][];
    let xTitle = useCols[0];
    let yTitle = useCols[1];
    if (useCols.length >= 3) {
      const pca = computePca(matrix, useCols);
      coords2d = pca.scores;
      xTitle = `PC1 (${(pca.explainedVarPct[0] ?? 0).toFixed(1)}% var)`;
      yTitle = `PC2 (${(pca.explainedVarPct[1] ?? 0).toFixed(1)}% var)`;
    } else {
      coords2d = matrix.map((m) => [m[0], m[1]]);
    }

    const xs = coords2d.map((p) => p[0]);
    const ys = coords2d.map((p) => p[1]);
    const xTicks = niceTicks(Math.min(...xs), Math.max(...xs), 6);
    const yTicks = niceTicks(Math.min(...ys), Math.max(...ys), 5);
    const xLo = Math.min(...xs, xTicks[0]);
    const xHi = Math.max(...xs, xTicks[xTicks.length - 1]);
    const yLo = Math.min(...ys, yTicks[0]);
    const yHi = Math.max(...ys, yTicks[yTicks.length - 1]);

    const padL = 68;
    const padR = 28;
    const padT = headerH + 18;
    const padB = 54;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo || 1)) * pw;
    const sy = (v: number) => padT + (1 - (v - yLo) / (yHi - yLo || 1)) * ph;

    return wrap(
      <g>
        {style.showGrid && (
          <>
            {xTicks.map((xt) => <line key={xt} x1={sx(xt)} y1={padT} x2={sx(xt)} y2={padT + ph} stroke="#E2E8F0" strokeWidth={0.8} />)}
            {yTicks.map((yt) => <line key={yt} x1={padL} y1={sy(yt)} x2={padL + pw} y2={sy(yt)} stroke="#E2E8F0" strokeWidth={0.8} />)}
          </>
        )}

        {/* Cluster convex hulls */}
        {Array.from({ length: km.k }, (_, c) => {
          const pts = coords2d.filter((_, i) => km.assignments[i] === c);
          if (pts.length < 3) return null;
          const hull = convexHull2D(pts);
          const poly = hull.map((p) => `${sx(p[0])},${sy(p[1])}`).join(' ');
          return (
            <polygon
              key={`hull_${c}`}
              points={poly}
              fill={pal[c % pal.length]}
              fillOpacity={0.12}
              stroke={pal[c % pal.length]}
              strokeWidth={1.2}
              strokeDasharray="4 3"
            />
          );
        })}

        {/* Points */}
        {coords2d.map((p, i) => (
          <circle
            key={i}
            cx={sx(p[0])}
            cy={sy(p[1])}
            r={4.2}
            fill={pal[km.assignments[i] % pal.length]}
            fillOpacity={0.85}
            stroke="#FFFFFF"
            strokeWidth={0.8}
          />
        ))}

        {/* 2D projected cluster centroids */}
        {Array.from({ length: km.k }, (_, c) => {
          const pts = coords2d.filter((_, i) => km.assignments[i] === c);
          if (pts.length === 0) return null;
          const cx = sx(mean(pts.map((p) => p[0])));
          const cy = sy(mean(pts.map((p) => p[1])));
          return (
            <g key={`cent_${c}`} transform={`translate(${cx}, ${cy})`}>
              <rect x={-5.5} y={-5.5} width={11} height={11} transform="rotate(45)" fill="#FFFFFF" stroke={pal[c % pal.length]} strokeWidth={2.2} />
            </g>
          );
        })}

        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        {xTicks.map((xt) => (
          <text key={`xl_${xt}`} x={sx(xt)} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">
            {formatTick(xt)}
          </text>
        ))}
        {yTicks.map((yt) => (
          <text key={`yl_${yt}`} x={padL - 8} y={sy(yt) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">
            {formatTick(yt)}
          </text>
        ))}
        <text x={padL + pw / 2} y={padT + ph + 35} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
          {style.xLabel || xTitle}
        </text>
        <text x={20} y={padT + ph / 2} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A" transform={`rotate(-90 20 ${padT + ph / 2})`}>
          {style.yLabel || yTitle}
        </text>

        {style.showLegend && (
          <g transform={`translate(${padL + pw - 165}, ${padT + 8})`}>
            <rect width={158} height={16 + km.k * 16 + 18} rx={4} fill="#FFFFFF" fillOpacity={0.92} stroke="#CBD5E1" strokeWidth={0.9} />
            {Array.from({ length: km.k }, (_, c) => {
              const cnt = km.assignments.filter((a) => a === c).length;
              return (
                <g key={c} transform={`translate(10, ${14 + c * 16})`}>
                  <circle r={4} cy={-3} fill={pal[c % pal.length]} />
                  <text x={10} y={1} fontSize={Math.max(8, fs - 2.1)} fill="#0F172A">
                    Cluster {c + 1} (n = {cnt})
                  </text>
                </g>
              );
            })}
            <text x={10} y={24 + km.k * 16} fontSize={Math.max(8, fs - 2.2)} fontWeight={700} fill="#1D4ED8">
              Silhouette = {km.silhouette.toFixed(3)}
            </text>
          </g>
        )}
      </g>
    );
  }

  // =========================================================================
  // 8. GENERIC FOREST PLOT (PRE-AGGREGATED META-ANALYSIS OR AUTO REGRESSION)
  // =========================================================================
  if (renderer === 'adv_forest_generic') {
    interface ForestItem {
      label: string;
      est: number;
      lo: number;
      hi: number;
      pText?: string;
    }
    let items: ForestItem[] = [];
    let nullVal = 0;
    let isRatio = false;
    let modeLabel = '';

    if (signals.forestSummaryCols) {
      const { labelCol, estCol, lowCol, highCol } = signals.forestSummaryCols;
      isRatio = /^(or|hr|rr)$/i.test(estCol);
      nullVal = isRatio ? 1 : 0;
      modeLabel = `Pre-aggregated ${estCol} (95% CI)`;
      for (const r of rows.slice(0, 16)) {
        const e = r[estCol];
        const l = r[lowCol];
        const h = r[highCol];
        if (typeof e === 'number' && typeof l === 'number' && typeof h === 'number' && Number.isFinite(e)) {
          items.push({ label: String(r[labelCol] ?? 'Item'), est: e, lo: l, hi: h });
        }
      }
    } else {
      // Auto multivariable standardised regression (logistic if binary outcome, OLS-HC3 otherwise)
      const binOut = String(params.groupCol || table.profiles.find((p) => p.kind === 'binary')?.name || '');
      const yOut = String(params.yCol || contCols[0] || '');
      const predictors = contCols.filter((c) => c !== yOut && c !== binOut).slice(0, 8);

      if (binOut && predictors.length >= 2) {
        const cleanX: number[][] = [];
        const cleanY: number[] = [];
        const rawVals = rows
          .map((r) => r[binOut])
          .filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
        const uniqStr = Array.from(new Set(rawVals.map((v) => String(v).trim()))).sort();
        const parsedAll = uniqStr.map((s) => {
          const num = Number(s);
          return parseBinaryEvent(Number.isFinite(num) && s !== '' ? num : s);
        });
        const useEventParser =
          uniqStr.length === 2 &&
          parsedAll.every((v) => v === 0 || v === 1) &&
          new Set(parsedAll).size === 2;
        const pos = uniqStr.length === 2 ? uniqStr[1] : undefined;
        for (const r of rows) {
          const pv = predictors.map((c) => r[c]);
          const rv = r[binOut];
          const rs = rv !== null && rv !== undefined ? String(rv).trim() : '';
          const bv =
            rs === ''
              ? null
              : useEventParser
              ? parseBinaryEvent(rv)
              : pos !== undefined
              ? rs === pos
                ? 1
                : 0
              : null;
          if (bv !== null && pv.every((v) => typeof v === 'number' && Number.isFinite(v))) {
            cleanX.push(pv as number[]);
            cleanY.push(bv);
          }
        }
        const nPos = cleanY.filter((v) => v === 1).length;
        const nNeg = cleanY.length - nPos;
        if (cleanX.length >= predictors.length + 6 && nPos >= 3 && nNeg >= 3) {
          const means = predictors.map((_, j) => mean(cleanX.map((r) => r[j])));
          const sds = predictors.map((_, j) => Math.max(1e-9, sd(cleanX.map((r) => r[j]))));
          const Z = cleanX.map((r) => [1, ...r.map((v, j) => (v - means[j]) / sds[j])]);
          try {
            const fit = fitLogistic(Z, cleanY, { computeVif: false });
            isRatio = true;
            nullVal = 1;
            modeLabel = `Standardised Logistic OR per 1-SD → ${binOut} (n = ${fit.n})`;
            items = predictors.map((p, j) => ({
              label: p,
              est: fit.or[j + 1],
              lo: fit.orLow[j + 1],
              hi: fit.orHigh[j + 1],
              pText: formatP(fit.pval[j + 1]),
            }));
          } catch {
            // fall through to OLS
          }
        }
      }

      if (items.length === 0 && yOut && predictors.length >= 1) {
        const cleanX: number[][] = [];
        const cleanY: number[] = [];
        for (const r of rows) {
          const yv = r[yOut];
          const pv = predictors.map((c) => r[c]);
          if (typeof yv === 'number' && Number.isFinite(yv) && pv.every((v) => typeof v === 'number' && Number.isFinite(v))) {
            cleanX.push(pv as number[]);
            cleanY.push(yv);
          }
        }
        if (cleanX.length >= predictors.length + 4) {
          const means = predictors.map((_, j) => mean(cleanX.map((r) => r[j])));
          const sds = predictors.map((_, j) => Math.max(1e-9, sd(cleanX.map((r) => r[j]))));
          const Z = cleanX.map((r) => [1, ...r.map((v, j) => (v - means[j]) / sds[j])]);
          try {
            const fit = fitOlsHc3(Z, cleanY);
            nullVal = 0;
            modeLabel = `Standardised OLS β (HC3 95% CI) per 1-SD → ${yOut} (n = ${fit.n}, R² = ${fit.r2.toFixed(3)})`;
            items = predictors.map((p, j) => ({
              label: p,
              est: fit.beta[j + 1],
              lo: fit.ciLow[j + 1],
              hi: fit.ciHigh[j + 1],
              pText: formatP(fit.pHc3[j + 1]),
            }));
          } catch {
            items = [];
          }
        }
      }
    }

    if (items.length === 0) {
      return empty('Forest plot needs either pre-aggregated (estimate, ci_low, ci_high) columns or ≥ 2 numeric predictors.');
    }

    const padL = 165;
    const padR = 175;
    const padT = headerH + 26;
    const padB = 50;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const rowH = ph / items.length;

    const toScale = (v: number) => (isRatio ? Math.log(Math.max(0.02, Math.min(50, v))) : v);
    const allScaled = items.flatMap((it) => [toScale(it.lo), toScale(it.hi), toScale(it.est), toScale(nullVal)]);
    const sMin = Math.min(...allScaled);
    const sMax = Math.max(...allScaled);
    const sPad = (sMax - sMin || 1) * 0.1;
    const sx = (v: number) => padL + ((toScale(v) - (sMin - sPad)) / (sMax - sMin + 2 * sPad || 1)) * pw;
    const ticks = isRatio ? [0.1, 0.25, 0.5, 1, 2, 4, 8].filter((t) => toScale(t) >= sMin - sPad && toScale(t) <= sMax + sPad) : niceTicks(sMin, sMax, 5);

    return wrap(
      <g>
        <text x={padL} y={padT - 10} fontSize={Math.max(8.5, fs - 1.5)} fontWeight={600} fill="#475569">
          {modeLabel}
        </text>
        <text x={padL + pw + 12} y={padT - 10} fontSize={Math.max(8.5, fs - 1.8)} fontWeight={700} fill="#475569">
          {isRatio ? 'OR (95% CI)' : 'β (95% CI)'}
        </text>

        {/* Null line */}
        <line x1={sx(nullVal)} y1={padT} x2={sx(nullVal)} y2={padT + ph} stroke="#64748B" strokeDasharray="4 3" strokeWidth={1.2} />

        {items.map((it, i) => {
          const cy = padT + (i + 0.5) * rowH;
          const sig = isRatio ? it.hi < 1 || it.lo > 1 : it.hi < 0 || it.lo > 0;
          const col = sig ? pal[0] : '#64748B';
          return (
            <g key={`${it.label}_${i}`}>
              {i % 2 === 1 && <rect x={24} y={padT + i * rowH} width={W - 48} height={rowH} fill="#F8FAFC" />}
              <text x={padL - 10} y={cy + 4} textAnchor="end" fontSize={fs - 1.2} fontWeight={600} fill="#0F172A">
                {it.label.slice(0, 22)}
              </text>
              <line x1={sx(it.lo)} y1={cy} x2={sx(it.hi)} y2={cy} stroke={col} strokeWidth={2} />
              <line x1={sx(it.lo)} y1={cy - 4} x2={sx(it.lo)} y2={cy + 4} stroke={col} strokeWidth={1.5} />
              <line x1={sx(it.hi)} y1={cy - 4} x2={sx(it.hi)} y2={cy + 4} stroke={col} strokeWidth={1.5} />
              <rect x={sx(it.est) - 4.5} y={cy - 4.5} width={9} height={9} fill={col} />
              <text x={padL + pw + 12} y={cy + 4} fontSize={Math.max(8, fs - 2)} fill="#1E293B">
                {it.est.toFixed(2)} ({it.lo.toFixed(2)}, {it.hi.toFixed(2)}){it.pText ? ` ${it.pText}` : ''}
              </text>
            </g>
          );
        })}

        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={sx(tk)} y1={padT + ph} x2={sx(tk)} y2={padT + ph + 4} stroke={axisCol} />
            <text x={sx(tk)} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.6} fill="#334155">
              {formatTick(tk)}
            </text>
          </g>
        ))}
        <text x={padL + pw / 2} y={padT + ph + 34} textAnchor="middle" fontSize={fs - 0.6} fontWeight={600} fill="#0F172A">
          {style.xLabel || (isRatio ? 'Odds / Hazard Ratio (log scale)' : 'Standardised Effect Size β (95% CI)')}
        </text>
      </g>
    );
  }

  // =========================================================================
  // 9. SPECTRAL / CHROMATOGRAPHIC PROFILE WITH AUTOMATIC PEAK DETECTION
  // =========================================================================
  if (renderer === 'adv_spectrum') {
    const xCol = String(params.xCol || signals.spectralCols?.xCol || contCols[0] || '');
    const yCol = String(params.yCol || signals.spectralCols?.yCol || contCols[1] || '');
    const reversedX = Boolean(
      params.reversedX !== undefined
        ? params.reversedX
        : signals.spectralCols?.reversedX ?? /(wavenumber|cm[-^]?1|ppm|chemical_?shift)/i.test(xCol)
    );

    const pts = rows
      .map((r) => ({ x: r[xCol], y: r[yCol] }))
      .filter((p): p is { x: number; y: number } => typeof p.x === 'number' && Number.isFinite(p.x) && typeof p.y === 'number' && Number.isFinite(p.y))
      .sort((a, b) => a.x - b.x);

    if (pts.length < 5) {
      return empty('Spectral / chromatographic plot requires ≥ 5 numeric (X, Y) points.');
    }

    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const peaks = detectSpectralPeaks(xs, ys, 7, 0.09);

    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);
    const yPad = (yMax - yMin || 1) * 0.14;
    const xTicks = niceTicks(xMin, xMax, 7);
    const yTicks = niceTicks(Math.min(0, yMin), yMax + yPad, 5);

    const padL = 72;
    const padR = 28;
    const padT = headerH + 20;
    const padB = 52;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const sx = (v: number) => {
      const frac = (v - xMin) / (xMax - xMin || 1);
      return reversedX ? padL + (1 - frac) * pw : padL + frac * pw;
    };
    const yLo = yTicks[0];
    const yHi = Math.max(yMax + yPad, yTicks[yTicks.length - 1]);
    const sy = (v: number) => padT + (1 - (v - yLo) / (yHi - yLo || 1)) * ph;

    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${sx(p.x)} ${sy(p.y)}`).join(' ');
    const areaD = `${lineD} L ${sx(pts[pts.length - 1].x)} ${sy(yLo)} L ${sx(pts[0].x)} ${sy(yLo)} Z`;

    const fmtSpecX = (v: number) =>
      Math.abs(v) >= 100 && Math.abs(v) < 100000 && Math.abs(v - Math.round(v)) < 0.05
        ? String(Math.round(v))
        : formatTick(v);

    return wrap(
      <g>
        {style.showGrid &&
          yTicks.map((yt) => (
            <line key={yt} x1={padL} y1={sy(yt)} x2={padL + pw} y2={sy(yt)} stroke="#E2E8F0" strokeWidth={0.8} />
          ))}
        <path d={areaD} fill={pal[0]} fillOpacity={0.08} />
        <path d={lineD} fill="none" stroke={pal[0]} strokeWidth={1.9} />

        {/* Detected peak markers */}
        {style.showAnnotations &&
          peaks.map((pk, idx) => (
            <g key={idx}>
              <line x1={sx(pk.x)} y1={sy(pk.y) - 4} x2={sx(pk.x)} y2={sy(pk.y) - 18} stroke={pal[1 % pal.length]} strokeWidth={1.1} />
              <circle cx={sx(pk.x)} cy={sy(pk.y)} r={3.2} fill={pal[1 % pal.length]} />
              <text
                x={sx(pk.x)}
                y={sy(pk.y) - 22}
                textAnchor="middle"
                fontSize={Math.max(8, fs - 2.2)}
                fontWeight={700}
                fill="#0F172A"
              >
                {fmtSpecX(pk.x)}
              </text>
            </g>
          ))}

        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        {xTicks.map((xt) => (
          <g key={xt}>
            <line x1={sx(xt)} y1={padT + ph} x2={sx(xt)} y2={padT + ph + 4} stroke={axisCol} />
            <text x={sx(xt)} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">
              {fmtSpecX(xt)}
            </text>
          </g>
        ))}
        {yTicks.map((yt) => (
          <g key={yt}>
            <line x1={padL - 4} y1={sy(yt)} x2={padL} y2={sy(yt)} stroke={axisCol} />
            <text x={padL - 8} y={sy(yt) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">
              {formatTick(yt)}
            </text>
          </g>
        ))}
        <text x={padL + pw / 2} y={padT + ph + 35} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
          {style.xLabel || xCol}{reversedX ? ' (reversed axis)' : ''}
        </text>
        <text x={20} y={padT + ph / 2} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A" transform={`rotate(-90 20 ${padT + ph / 2})`}>
          {style.yLabel || yCol}
        </text>
        {style.showAnnotations && (
          <text x={padL + pw} y={padT + 14} textAnchor="end" fontSize={Math.max(8, fs - 2)} fill="#475569">
            {peaks.length} prominent peak{peaks.length === 1 ? '' : 's'} auto-detected · n = {pts.length} pts
          </text>
        )}
      </g>
    );
  }

  // =========================================================================
  // 10. TIME-SERIES & LONGITUDINAL TRAJECTORY PLOT (MEAN ± SD/SEM/CI RIBBON)
  // =========================================================================
  if (renderer === 'adv_time_series') {
    const xCol = String(params.xCol || params.timeCol || signals.timeSeriesCols?.timeCol || contCols[0] || '');
    const yCol = String(params.yCol || signals.timeSeriesCols?.yCol || contCols[1] || contCols[0] || '');
    const groupCol = String(params.groupCol ?? signals.timeSeriesCols?.groupCol ?? '');

    const grouped = new Map<string, Map<number, number[]>>();
    for (const r of rows) {
      const xv = r[xCol];
      const yv = r[yCol];
      if (typeof xv !== 'number' || !Number.isFinite(xv) || typeof yv !== 'number' || !Number.isFinite(yv)) continue;
      const g = groupCol && r[groupCol] !== null && r[groupCol] !== undefined && String(r[groupCol]).trim() !== ''
        ? String(r[groupCol]).trim()
        : yCol;
      if (!grouped.has(g)) grouped.set(g, new Map());
      const tm = grouped.get(g)!;
      if (!tm.has(xv)) tm.set(xv, []);
      tm.get(xv)!.push(yv);
    }

    const series = Array.from(grouped.entries()).map(([label, tm]) => {
      const pts = Array.from(tm.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([x, vals]) => {
          const d = describe(vals);
          const err =
            vals.length < 2
              ? 0
              : style.errorBarMode === 'sd'
              ? d.sd
              : style.errorBarMode === 'sem'
              ? d.sd / Math.sqrt(vals.length)
              : 1.96 * (d.sd / Math.sqrt(vals.length));
          return { x, m: d.mean, err, n: vals.length };
        });
      return { label, pts };
    });

    const allPts = series.flatMap((s) => s.pts);
    if (allPts.length < 2) {
      return empty('Time-series plot requires ≥ 2 numeric (time, response) observations.');
    }

    const xLoRaw = Math.min(...allPts.map((p) => p.x));
    const xHiRaw = Math.max(...allPts.map((p) => p.x));
    const xSpanRaw = xHiRaw - xLoRaw || 1;
    const xTicks = niceTicks(xLoRaw, xHiRaw, 6);
    const yLoRaw = Math.min(...allPts.map((p) => p.m - p.err));
    const yHiRaw = Math.max(...allPts.map((p) => p.m + p.err));
    const ySpanRaw = yHiRaw - yLoRaw || 1;
    const yTicks = niceTicks(yLoRaw, yHiRaw, 5);
    const xLo = Math.min(xLoRaw - xSpanRaw * 0.03, xTicks[0] ?? xLoRaw);
    const xHi = Math.max(xHiRaw + xSpanRaw * 0.03, xTicks[xTicks.length - 1] ?? xHiRaw);
    const yLo = Math.min(yLoRaw - ySpanRaw * 0.06, yTicks[0] ?? yLoRaw);
    const yHi = Math.max(yHiRaw + ySpanRaw * 0.08, yTicks[yTicks.length - 1] ?? yHiRaw);

    const padL = 70;
    const padR = 28;
    const padT = headerH + 20;
    const padB = 52;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const sx = (v: number) => padL + ((v - xLo) / (xHi - xLo || 1)) * pw;
    const sy = (v: number) => padT + (1 - (v - yLo) / (yHi - yLo || 1)) * ph;

    return wrap(
      <g>
        {style.showGrid &&
          yTicks.map((yt) => <line key={yt} x1={padL} y1={sy(yt)} x2={padL + pw} y2={sy(yt)} stroke="#E2E8F0" strokeWidth={0.8} />)}

        {series.map((s, si) => {
          const col = pal[si % pal.length];
          const ribbonPts =
            s.pts.some((p) => p.err > 0) && s.pts.length >= 2
              ? [
                  ...s.pts.map((p) => `${sx(p.x)},${sy(p.m + p.err)}`),
                  ...[...s.pts].reverse().map((p) => `${sx(p.x)},${sy(p.m - p.err)}`),
                ].join(' ')
              : '';
          const d = s.pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${sx(p.x)} ${sy(p.m)}`).join(' ');
          return (
            <g key={s.label}>
              {ribbonPts && <polygon points={ribbonPts} fill={col} fillOpacity={0.14} />}
              <path d={d} fill="none" stroke={col} strokeWidth={2.2} />
              {style.showPoints &&
                s.pts.map((p, i) => (
                  <g key={i}>
                    {p.err > 0 && (
                      <line x1={sx(p.x)} y1={sy(p.m - p.err)} x2={sx(p.x)} y2={sy(p.m + p.err)} stroke={col} strokeWidth={1.1} />
                    )}
                    <circle cx={sx(p.x)} cy={sy(p.m)} r={3.6} fill={col} stroke="#FFFFFF" strokeWidth={0.9} />
                  </g>
                ))}
            </g>
          );
        })}

        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        <line x1={padL} y1={padT + ph} x2={padL + pw} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        {xTicks.map((xt) => (
          <text key={xt} x={sx(xt)} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.5} fill="#334155">
            {formatTick(xt)}
          </text>
        ))}
        {yTicks.map((yt) => (
          <text key={yt} x={padL - 8} y={sy(yt) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">
            {formatTick(yt)}
          </text>
        ))}
        <text x={padL + pw / 2} y={padT + ph + 35} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
          {style.xLabel || xCol}
        </text>
        <text x={20} y={padT + ph / 2} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A" transform={`rotate(-90 20 ${padT + ph / 2})`}>
          {style.yLabel || `${yCol} (mean ± ${style.errorBarMode.toUpperCase()})`}
        </text>

        {style.showLegend && series.length > 1 && (
          <g transform={`translate(${padL + 10}, ${padT + 8})`}>
            {series.map((s, si) => (
              <g key={s.label} transform={`translate(${si * 120}, 0)`}>
                <line x1={0} y1={0} x2={14} y2={0} stroke={pal[si % pal.length]} strokeWidth={2.2} />
                <text x={18} y={4} fontSize={Math.max(8, fs - 2)} fill="#0F172A">
                  {s.label.slice(0, 14)}
                </text>
              </g>
            ))}
          </g>
        )}
      </g>
    );
  }

  // =========================================================================
  // 11. TWO-FACTOR GROUPED BAR CHART WITH ERROR BARS
  // =========================================================================
  if (renderer === 'adv_grouped_bar') {
    const yCol = String(params.yCol || contCols[0] || '');
    const groupCol = String(params.groupCol || catCols[0] || '');
    const fillCol = String(params.fillCol || catCols.find((c) => c !== groupCol) || '');

    if (!yCol || !groupCol || !fillCol) {
      return empty('Two-factor grouped bar chart requires 1 continuous Y column and 2 categorical factor columns.');
    }

    const gLevels = Array.from(new Set(rows.map((r) => String(r[groupCol] ?? '').trim()).filter(Boolean))).sort().slice(0, 8);
    const fLevels = Array.from(new Set(rows.map((r) => String(r[fillCol] ?? '').trim()).filter(Boolean))).sort().slice(0, 6);
    if (gLevels.length === 0 || fLevels.length === 0) {
      return empty('No valid factor combinations found for grouped bar chart.');
    }

    const stats: { g: string; f: string; m: number; err: number; n: number }[] = [];
    for (const g of gLevels) {
      for (const f of fLevels) {
        const vals = rows
          .filter((r) => String(r[groupCol] ?? '').trim() === g && String(r[fillCol] ?? '').trim() === f)
          .map((r) => r[yCol])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
        if (vals.length === 0) {
          stats.push({ g, f, m: 0, err: 0, n: 0 });
        } else {
          const d = describe(vals);
          const err =
            vals.length < 2
              ? 0
              : style.errorBarMode === 'sd'
              ? d.sd
              : style.errorBarMode === 'sem'
              ? d.sd / Math.sqrt(vals.length)
              : 1.96 * (d.sd / Math.sqrt(vals.length));
          stats.push({ g, f, m: d.mean, err, n: vals.length });
        }
      }
    }

    const yMin = Math.min(0, ...stats.map((s) => s.m - s.err));
    const yMax = Math.max(...stats.map((s) => s.m + s.err), 1) * 1.12;
    const yTicks = niceTicks(yMin, yMax, 5);
    const yLo = Math.min(yMin, yTicks[0] ?? yMin);
    const yHi = Math.max(yMax, yTicks[yTicks.length - 1] ?? yMax);

    const padL = 70;
    const padR = 28;
    const padT = headerH + 30;
    const padB = 56;
    const pw = W - padL - padR;
    const ph = H - padT - padB;
    const sy = (v: number) => padT + (1 - (v - yLo) / (yHi - yLo || 1)) * ph;
    const clusterW = pw / gLevels.length;
    const innerW = clusterW * 0.74;
    const barW = innerW / fLevels.length;

    return wrap(
      <g>
        {style.showGrid &&
          yTicks.map((yt) => <line key={yt} x1={padL} y1={sy(yt)} x2={padL + pw} y2={sy(yt)} stroke="#E2E8F0" strokeWidth={0.8} />)}

        {gLevels.map((g, gi) => {
          const cx0 = padL + gi * clusterW + (clusterW - innerW) / 2;
          return (
            <g key={g}>
              {fLevels.map((f, fi) => {
                const st = stats.find((s) => s.g === g && s.f === f)!;
                if (st.n === 0) return null;
                const bx = cx0 + fi * barW + 1.5;
                const bw = Math.max(4, barW - 3);
                const topY = Math.min(sy(st.m), sy(0));
                const bh = Math.abs(sy(st.m) - sy(0));
                const col = pal[fi % pal.length];
                return (
                  <g key={f}>
                    <rect x={bx} y={topY} width={bw} height={bh} fill={col} fillOpacity={0.86} />
                    {st.err > 0 && (
                      <>
                        <line x1={bx + bw / 2} y1={sy(st.m - st.err)} x2={bx + bw / 2} y2={sy(st.m + st.err)} stroke="#0F172A" strokeWidth={1.2} />
                        <line x1={bx + bw / 2 - 4} y1={sy(st.m + st.err)} x2={bx + bw / 2 + 4} y2={sy(st.m + st.err)} stroke="#0F172A" strokeWidth={1.2} />
                        <line x1={bx + bw / 2 - 4} y1={sy(st.m - st.err)} x2={bx + bw / 2 + 4} y2={sy(st.m - st.err)} stroke="#0F172A" strokeWidth={1.2} />
                      </>
                    )}
                  </g>
                );
              })}
              <text x={padL + (gi + 0.5) * clusterW} y={padT + ph + 16} textAnchor="middle" fontSize={fs - 1.4} fill="#334155">
                {g.slice(0, 14)}
              </text>
            </g>
          );
        })}

        <line x1={padL} y1={padT} x2={padL} y2={padT + ph} stroke={axisCol} strokeWidth={1.2} />
        <line x1={padL} y1={sy(0)} x2={padL + pw} y2={sy(0)} stroke={axisCol} strokeWidth={1.2} />
        {yTicks.map((yt) => (
          <text key={yt} x={padL - 8} y={sy(yt) + 3.5} textAnchor="end" fontSize={fs - 1.5} fill="#334155">
            {formatTick(yt)}
          </text>
        ))}
        <text x={padL + pw / 2} y={padT + ph + 36} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A">
          {style.xLabel || groupCol}
        </text>
        <text x={20} y={padT + ph / 2} textAnchor="middle" fontSize={fs - 0.5} fontWeight={600} fill="#0F172A" transform={`rotate(-90 20 ${padT + ph / 2})`}>
          {style.yLabel || `${yCol} (mean ± ${style.errorBarMode.toUpperCase()})`}
        </text>

        {style.showLegend && (
          <g transform={`translate(${padL}, ${padT - 14})`}>
            {fLevels.map((f, fi) => (
              <g key={f} transform={`translate(${fi * 115}, 0)`}>
                <rect x={0} y={-8} width={10} height={10} fill={pal[fi % pal.length]} />
                <text x={14} y={1} fontSize={Math.max(8, fs - 2)} fill="#0F172A">
                  {f.slice(0, 14)}
                </text>
              </g>
            ))}
          </g>
        )}
      </g>
    );
  }

  return empty(`Unsupported advanced renderer: ${renderer}`);
};
