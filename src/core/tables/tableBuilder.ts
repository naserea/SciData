import type {
  DataTableAsset,
  DatasetRow,
  ScientificTableOutput,
  SensitivityOptions,
  StudyProject,
} from '../types';
import {
  adjustPValues,
  compareTwoGroups,
  describe,
  kruskalWallis,
  mean,
  oneWayAnovaFromSummary,
  oneWayAnovaRaw,
  sd,
} from '../stats/tests';
import { applySensitivityToRows } from '../benchmarks/benchmarkData';
import { formatP } from '../viz/palettes';
import {
  getColumnDisplayLabel,
  getGroupIdentityMap,
  getRowGroupValue,
} from '../mapping/dataMappingEngine';
import { ROW_ANNOTATION_GROUP_KEY } from '../mapping/types';

function numArr(rows: DatasetRow[], col: string): number[] {
  return rows.map((r) => r[col]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

function fmt(v: number, d = 2): string {
  return Number.isFinite(v) ? v.toFixed(d) : '—';
}

/** Build all publication tables for the active study */
export function buildTablesForStudy(
  study: StudyProject,
  sens: SensitivityOptions
): ScientificTableOutput[] {
  const active = study.tables.find((t) => t.id === study.activeTableId) ?? study.tables[0];
  const base = active
    ? buildGenericTables(active, study.roleConfig.groupCol, sens, study.roleConfig.ageCol, study)
    : [];
  const extra = study.generatedTables ?? [];
  if (extra.length === 0) return base;
  const seen = new Set(base.map((t) => t.id));
  return [...extra.filter((t) => !seen.has(t.id)), ...base];
}

/** General-purpose table builder for ANY uploaded dataset */
export function buildGenericTables(
  tbl: DataTableAsset,
  groupCol: string | undefined,
  sens: SensitivityOptions,
  ageCol?: string,
  study?: StudyProject
): ScientificTableOutput[] {
  const mapping = tbl.mapping;
  const isExcludedCol = (col: string) => mapping?.columns?.[col]?.role === 'excluded';
  const numCols = tbl.profiles
    .filter((p) => p.kind === 'continuous' && !isExcludedCol(p.name))
    .map((p) => p.name);
  const sensRows = applySensitivityToRows(tbl.rows, sens, {
    groupCol,
    ageCol,
    imputeCols: sens.simulateWithinGroupMeanImpute ? numCols : undefined,
  });
  const rows = mapping?.rowAnnotations
    ? sensRows.filter((r) => !mapping.rowAnnotations[r.__rowIndex]?.excluded)
    : sensRows;
  const groupIdMap = getGroupIdentityMap(study, tbl);
  const gLabel = (rawKey: string) => groupIdMap[rawKey]?.displayLabel || rawKey;
  const out: ScientificTableOutput[] = [];

  if (tbl.summarySpec) {
    const s = tbl.summarySpec;
    const labels = rows.map((r) => String(r[s.xCol] ?? ''));
    const means = rows.map((r) => Number(r[s.meanCol]));
    const sds = rows.map((r) => Number(r[s.sdCol]));
    const valid = means.every(Number.isFinite) && sds.every(Number.isFinite);
    if (valid && labels.length >= 2) {
      const an = oneWayAnovaFromSummary(labels, means, sds, labels.map(() => s.n));
      out.push({
        id: `gen_anova_${tbl.id}`,
        title: `Summary One-Way ANOVA & Tukey HSD — ${tbl.name}`,
        isOriginalReproduction: false,
        provenance: 'calculated',
        equationNote: `F(${an.dfBetween}, ${an.dfWithin}) = ${fmt(an.F, 3)}, p = ${formatP(an.p, 4)}, η² = ${fmt(an.eta2, 3)}`,
        headers: [s.xLabel, 'n', 'Mean', 'SD', 'SEM', 'RSD (%)', '95% CI', 'Tukey CLD'],
        numericColIndices: [1, 2, 3, 4, 5, 6],
        rows: an.groups.map((g) => [
          g.label, g.n, fmt(g.mean, 2), fmt(g.sd, 2), fmt(g.sem, 2), fmt(g.rsd, 1),
          `[${fmt(g.ci95Low, 2)}, ${fmt(g.ci95High, 2)}]`, g.cld,
        ]),
        footnote: `Calculated from summary statistics (n = ${s.n} per level). Levels sharing a letter do not differ significantly (α = 0.05).`,
      });
    }
    return out;
  }

  const contCols = tbl.profiles
    .filter((p) => p.kind === 'continuous' && !isExcludedCol(p.name))
    .map((p) => p.name);
  if (contCols.length > 0) {
    out.push({
      id: `gen_desc_${tbl.id}`,
      title: `Descriptive Statistics & Normality Audit — ${tbl.name}`,
      isOriginalReproduction: false,
      provenance: 'calculated',
      headers: ['Variable', 'n (miss)', 'Mean ± SD', 'Median (IQR)', 'Min – Max', 'Skew', 'Shapiro–Wilk W (p)'],
      numericColIndices: [1, 2, 3, 4, 5, 6],
      rows: contCols.map((c) => {
        const vals = numArr(rows, c);
        const d = describe(vals, sens.alpha);
        return [
          getColumnDisplayLabel(tbl, c),
          `${d.n} (${rows.length - d.n})`,
          `${fmt(d.mean)} ± ${fmt(d.sd)}`,
          `${fmt(d.median)} (${fmt(d.q1)}–${fmt(d.q3)})`,
          `${fmt(d.min)} – ${fmt(d.max)}`,
          fmt(d.skewness),
          `${fmt(d.shapiroW, 3)} (${formatP(d.shapiroP)})`,
        ];
      }),
      footnote: 'Quartiles computed using Type 7 linear interpolation; normality via Royston AS R94 Shapiro–Wilk approximation.',
    });
  }

  // Group comparison table (auto 2-group or 3+-group ANOVA/KW, honouring mapped group column or row annotations)
  const hasRowGroups =
    mapping &&
    Object.values(mapping.rowAnnotations).some((a) => !a.excluded && a.group && a.group.trim() !== '');
  const mappedCols = mapping ? Object.values(mapping.columns).filter((c) => c.role !== 'excluded') : [];
  const mappedGroupCol =
    mappedCols.find((c) => c.role === 'grouping' && c.roleSource === 'user_confirmed')?.columnKey ??
    mappedCols.find((c) => c.role === 'grouping' || c.role === 'control')?.columnKey;
  const resolvedGroup =
    (mappedGroupCol && tbl.columns.includes(mappedGroupCol) ? mappedGroupCol : undefined) ??
    (groupCol && tbl.columns.includes(groupCol) && !isExcludedCol(groupCol)
      ? groupCol
      : tbl.profiles.find(
          (p) =>
            !isExcludedCol(p.name) &&
            (p.kind === 'binary' || p.kind === 'categorical' || p.kind === 'ordinal') &&
            p.uniqueCount >= 2 &&
            p.uniqueCount <= 8
        )?.name) ??
    (hasRowGroups ? ROW_ANNOTATION_GROUP_KEY : undefined);

  if (resolvedGroup && contCols.length > 0) {
    const readGroup = (r: DatasetRow) =>
      mapping
        ? getRowGroupValue(r, resolvedGroup, mapping.rowAnnotations)
        : r[resolvedGroup] !== null && r[resolvedGroup] !== undefined && r[resolvedGroup] !== ''
        ? String(r[resolvedGroup])
        : null;
    const rawKeys = Array.from(
      new Set(rows.map(readGroup).filter((v): v is string => v !== null && v.trim() !== ''))
    );
    const gVals = rawKeys.sort((a, b) => {
      const oa = groupIdMap[a]?.order ?? 999;
      const ob = groupIdMap[b]?.order ?? 999;
      return oa !== ob ? oa - ob : a.localeCompare(b);
    });
    const resolvedGroupTitle =
      resolvedGroup === ROW_ANNOTATION_GROUP_KEY
        ? 'Row Annotation Groups'
        : getColumnDisplayLabel(tbl, resolvedGroup);
    if (gVals.length === 2) {
      const r1 = rows.filter((r) => readGroup(r) === gVals[0]);
      const r2 = rows.filter((r) => readGroup(r) === gVals[1]);
      const comps = contCols.map((c) => compareTwoGroups(numArr(r1, c), numArr(r2, c), sens.alpha));
      const adj = adjustPValues(comps.map((c) => c.primaryP), sens.multiplicityMethod);
      const gl0 = gLabel(gVals[0]);
      const gl1 = gLabel(gVals[1]);
      out.push({
        id: `gen_cmp2_${tbl.id}`,
        title: `Two-Group Comparison by ${resolvedGroupTitle} (${gl0} vs ${gl1})`,
        isOriginalReproduction: false,
        provenance: 'calculated',
        headers: ['Variable', `${gl0} (mean±SD)`, `${gl1} (mean±SD)`, 'Diff (95% CI)', "Hedges' g", 'Auto Test; p', 'Adj. p'],
        numericColIndices: [3, 4, 5, 6],
        rows: contCols.map((c, i) => {
          const cp = comps[i];
          return [
            getColumnDisplayLabel(tbl, c),
            `${fmt(cp.desc1.mean)} ± ${fmt(cp.desc1.sd)} (n=${cp.n1})`,
            `${fmt(cp.desc2.mean)} ± ${fmt(cp.desc2.sd)} (n=${cp.n2})`,
            `${fmt(cp.meanDiff)} (${fmt(cp.ciLow)}, ${fmt(cp.ciHigh)})`,
            fmt(cp.hedgesG),
            `${cp.recommendedTest}; ${formatP(cp.primaryP)}`,
            formatP(adj[i]),
          ];
        }),
        footnote: `Automatic assumption gating: Welch's t when both groups pass Shapiro–Wilk (p > 0.05), Mann–Whitney U otherwise. Multiplicity: ${sens.multiplicityMethod.toUpperCase()}.`,
      });
    } else if (gVals.length >= 3 && gVals.length <= 8) {
      out.push({
        id: `gen_cmpk_${tbl.id}`,
        title: `Multi-Group Comparison by ${resolvedGroupTitle} (${gVals.length} groups)`,
        isOriginalReproduction: false,
        provenance: 'calculated',
        headers: ['Variable', ...gVals.map((g) => gLabel(g)), 'ANOVA F (p)', 'η²', 'KW p'],
        numericColIndices: [gVals.length + 1, gVals.length + 2, gVals.length + 3],
        rows: contCols.map((c) => {
          const grps = gVals.map((g) => ({
            label: gLabel(g),
            values: numArr(rows.filter((r) => readGroup(r) === g), c),
          }));
          const validAn = grps.filter((g) => g.values.length >= 2);
          const an = validAn.length >= 2 ? oneWayAnovaRaw(validAn) : null;
          const kw = kruskalWallis(grps.map((g) => g.values));
          return [
            getColumnDisplayLabel(tbl, c),
            ...grps.map((g) => (g.values.length > 0 ? `${fmt(mean(g.values))}±${fmt(sd(g.values))}` : '—')),
            an ? `${fmt(an.F, 2)} (${formatP(an.p)})` : '—',
            an ? fmt(an.eta2, 2) : '—',
            formatP(kw.p),
          ];
        }),
        footnote: 'Displays mean ± SD per group with parametric one-way ANOVA (η²) and non-parametric Kruskal–Wallis H p-value.',
      });
    }
  }

  return out;
}
