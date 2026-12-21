import React from 'react';
import type { ChartStyleConfig, RecommendedChartSpec, SensitivityOptions, StudyProject } from '../../core/types';
import { applySensitivityToRows } from '../../core/benchmarks/benchmarkData';
import { GenericChartSvg } from './GenericCharts';
import { AdvancedChartSvg } from './AdvancedCharts';
import { DoeChartSvg } from './DoeCharts';
import { MappedChartSvg } from './MappedChartSvg';
import type { IntelligentChartConfig, MappedChartKind } from '../../core/mapping/types';
import { getGroupIdentityMap } from '../../core/mapping/dataMappingEngine';

interface DispatcherProps {
  spec: RecommendedChartSpec;
  study: StudyProject;
  sens: SensitivityOptions;
  style: ChartStyleConfig;
  paramsOverride?: Record<string, string | string[] | number | boolean | undefined>;
  svgRef?: React.Ref<SVGSVGElement>;
}

export const ChartDispatcher: React.FC<DispatcherProps> = ({
  spec,
  study,
  sens,
  style,
  paramsOverride,
  svgRef,
}) => {
  const targetTable =
    study.tables.find((t) => t.id === spec.tableId) ??
    study.tables.find((t) => t.id === study.activeTableId) ??
    study.tables[0];

  const baseRows = targetTable
    ? applySensitivityToRows(targetTable.rows, sens, {
        groupCol: study.roleConfig.groupCol,
        ageCol: study.roleConfig.ageCol,
      })
    : [];

  const rowAnnotations = targetTable?.mapping?.rowAnnotations;
  const rows = rowAnnotations
    ? baseRows.filter((r) => !rowAnnotations[r.__rowIndex]?.excluded)
    : baseRows;

  const mergedParams = { ...(spec.defaultParams ?? {}), ...(paramsOverride ?? {}) };

  if (spec.renderer.startsWith('mapped_') && targetTable) {
    const chartOverride: Partial<IntelligentChartConfig> = {
      chartType: spec.renderer as MappedChartKind,
      title: style.title,
      subtitle: style.subtitle,
      palette: style.palette,
      ...(typeof mergedParams.xCol === 'string' ? { xCol: mergedParams.xCol } : {}),
      ...(typeof mergedParams.yCol === 'string' ? { yCol: mergedParams.yCol } : {}),
      ...(typeof mergedParams.groupCol === 'string' ? { groupCol: mergedParams.groupCol } : {}),
      ...(typeof mergedParams.xUnit === 'string' ? { xUnit: mergedParams.xUnit } : {}),
      ...(typeof mergedParams.yUnit === 'string' ? { yUnit: mergedParams.yUnit } : {}),
      ...(mergedParams.xScale === 'linear' || mergedParams.xScale === 'log10'
        ? { xScale: mergedParams.xScale }
        : {}),
      ...(mergedParams.yScale === 'linear' || mergedParams.yScale === 'log10'
        ? { yScale: mergedParams.yScale }
        : {}),
      ...(mergedParams.errorBarType === 'sd' ||
      mergedParams.errorBarType === 'sem' ||
      mergedParams.errorBarType === 'ci95' ||
      mergedParams.errorBarType === 'none'
        ? { errorBarType: mergedParams.errorBarType }
        : {}),
      ...(typeof mergedParams.showPoints === 'boolean' ? { showPoints: mergedParams.showPoints } : {}),
      ...(typeof mergedParams.showMean === 'boolean' ? { showMean: mergedParams.showMean } : {}),
      ...(typeof mergedParams.showMedian === 'boolean' ? { showMedian: mergedParams.showMedian } : {}),
      ...(typeof mergedParams.showFittedCurve === 'boolean'
        ? { showFittedCurve: mergedParams.showFittedCurve }
        : {}),
      ...(() => {
        if (typeof mergedParams.seriesLabelsJson !== 'string' || !mergedParams.seriesLabelsJson) return {};
        try {
          const parsed = JSON.parse(mergedParams.seriesLabelsJson);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const clean: Record<string, string> = {};
            for (const [k, v] of Object.entries(parsed)) {
              if (typeof v === 'string') clean[k] = v;
            }
            return Object.keys(clean).length > 0 ? { seriesLabels: clean } : {};
          }
        } catch {
          // Ignore malformed JSON
        }
        return {};
      })(),
    };
    return (
      <MappedChartSvg
        renderer={spec.renderer as MappedChartKind}
        study={study}
        table={targetTable}
        rows={rows}
        chartOverride={chartOverride}
        style={style}
        svgRef={svgRef}
      />
    );
  }

  if (spec.renderer.startsWith('diagram_') || spec.renderer.startsWith('adv_')) {
    return (
      <AdvancedChartSvg
        renderer={spec.renderer}
        study={study}
        table={targetTable}
        rows={rows}
        params={mergedParams}
        style={style}
        svgRef={svgRef}
      />
    );
  }

  if (
    spec.renderer.startsWith('doe_') ||
    spec.renderer.startsWith('chem_') ||
    spec.renderer.startsWith('eme_')
  ) {
    return (
      <DoeChartSvg
        renderer={spec.renderer}
        table={targetTable}
        rows={rows}
        params={mergedParams}
        style={style}
        svgRef={svgRef}
      />
    );
  }

  if (!targetTable) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        No dataset loaded for this figure yet.
      </div>
    );
  }

  const groupIdentityMap = getGroupIdentityMap(study, targetTable);

  return (
    <GenericChartSvg
      renderer={spec.renderer}
      table={targetTable}
      rows={rows}
      params={mergedParams}
      style={style}
      groupIdentityMap={groupIdentityMap}
      svgRef={svgRef}
    />
  );
};
