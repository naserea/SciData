import React from 'react';
import {
  createDefaultSciPlotSettings,
  SCI_COLOR_SCHEMES,
  SCI_FONT_STACKS,
} from '../../core/plotting/parameterEngine';
import type { MultiPanelFigureConfig, SciPlotSettings } from '../../core/plotting/types';
import type { DataTableAsset } from '../../core/types';
import { ScientificPlotSvg } from './ScientificPlotSvg';

export interface MultiPanelComposerSvgProps {
  config: MultiPanelFigureConfig;
  tables: DataTableAsset[];
  svgRef?: React.Ref<SVGSVGElement>;
  className?: string;
}

export function formatPanelTag(index: number, style: MultiPanelFigureConfig['labelStyle']): string {
  const upper = String.fromCharCode(65 + (index % 26));
  const lower = upper.toLowerCase();
  if (style === 'A)') return `${upper})`;
  if (style === '(a)') return `(${lower})`;
  if (style === 'a)') return `${lower})`;
  return upper;
}

export const MultiPanelComposerSvg: React.FC<MultiPanelComposerSvgProps> = ({
  config,
  tables,
  svgRef,
  className,
}) => {
  const fontStack = SCI_FONT_STACKS[config.fontFamily] ?? SCI_FONT_STACKS.times_new_roman;
  const scheme = SCI_COLOR_SCHEMES[config.colorScheme] ?? SCI_COLOR_SCHEMES.grayscale;

  const cols = Math.max(1, config.cols || 2);
  const rows = Math.max(1, config.rows || Math.ceil(config.panels.length / cols));
  const pw = Math.max(240, config.panelWidth || 460);
  const ph = Math.max(190, config.panelHeight || 320);
  const gx = Math.max(0, config.gapX ?? 18);
  const gy = Math.max(0, config.gapY ?? 18);

  const padLeft = config.sharedYTitle ? 46 : 16;
  const padTop = config.title ? 46 : 16;
  const padRight = 16;
  const padBottom = (config.sharedXTitle ? 36 : 14) + (config.caption ? 34 : 0) + (config.unifiedLegend ? 26 : 0);

  const totalW = padLeft + cols * pw + (cols - 1) * gx + padRight;
  const totalH = padTop + rows * ph + (rows - 1) * gy + padBottom;

  return (
    <svg
      ref={svgRef}
      width={totalW}
      height={totalH}
      viewBox={`0 0 ${totalW} ${totalH}`}
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      data-multipanel-count={config.panels.length}
      style={{ backgroundColor: '#FFFFFF', maxWidth: '100%', height: 'auto', display: 'block' }}
    >
      <rect x={0} y={0} width={totalW} height={totalH} fill="#FFFFFF" />

      {/* Figure Title */}
      {config.title && (
        <text
          x={totalW / 2}
          y={28}
          textAnchor="middle"
          fontFamily={fontStack}
          fontSize={18}
          fontWeight="bold"
          fill="#000000"
        >
          {config.title}
        </text>
      )}

      {/* Shared Y-Axis Title */}
      {config.sharedYTitle && (
        <text
          x={22}
          y={padTop + (rows * ph + (rows - 1) * gy) / 2}
          textAnchor="middle"
          transform={`rotate(-90, 22, ${padTop + (rows * ph + (rows - 1) * gy) / 2})`}
          fontFamily={fontStack}
          fontSize={15}
          fontWeight="bold"
          fill="#000000"
        >
          {config.sharedYTitle}
        </text>
      )}

      {/* Sub-Panels (nested <svg> keeps crisp vector export for SVG, PNG 300/600 DPI, PDF) */}
      {config.panels.map((panel, idx) => {
        const colIdx = idx % cols;
        const rowIdx = Math.floor(idx / cols);
        const span = Math.max(1, Math.min(cols - colIdx, panel.colSpan ?? 1));
        const px = padLeft + colIdx * (pw + gx);
        const py = padTop + rowIdx * (ph + gy);
        const actualW = span * pw + (span - 1) * gx;

        const tbl = tables.find((t) => t.id === panel.tableId);
        if (!tbl) {
          return (
            <g key={panel.id}>
              <rect x={px} y={py} width={actualW} height={ph} fill="#F8FAFC" stroke="#94A3B8" strokeDasharray="4,3" />
              <text x={px + actualW / 2} y={py + ph / 2} textAnchor="middle" fontFamily={fontStack} fontSize={12} fill="#64748B">
                Panel {formatPanelTag(idx, config.labelStyle)} — Source sheet missing
              </text>
            </g>
          );
        }

        const mergedSettings: SciPlotSettings = createDefaultSciPlotSettings({
          ...panel.settings,
          width: actualW,
          height: ph,
          fontFamily: config.fontFamily,
          panelLabelFontSize: panel.settings.panelLabelFontSize ?? 18,
          colorScheme: panel.settings.colorScheme ?? config.colorScheme,
          barFillColor: panel.settings.barFillColor ?? scheme.fill,
          seriesColors: panel.settings.seriesColors ?? [...scheme.series],
          panelLabel: panel.label || formatPanelTag(idx, config.labelStyle),
          legendPosition: config.unifiedLegend ? 'none' : panel.settings.legendPosition ?? 'top_right',
          yAxis: {
            ...createDefaultSciPlotSettings().yAxis,
            ...(panel.settings.yAxis ?? {}),
            title: config.sharedYTitle ? '' : panel.settings.yAxis?.title ?? '',
          },
          xAxis: {
            ...createDefaultSciPlotSettings().xAxis,
            ...(panel.settings.xAxis ?? {}),
            title: config.sharedXTitle ? '' : panel.settings.xAxis?.title ?? '',
          },
        });

        return (
          <ScientificPlotSvg
            key={panel.id}
            table={tbl}
            plotKind={panel.plotKind}
            xCol={panel.xCol}
            yCol={panel.yCol}
            zCol={panel.zCol}
            groupCol={panel.groupCol}
            errorCol={panel.errorCol}
            settings={mergedSettings}
            embedded={{ x: px, y: py, width: actualW, height: ph }}
          />
        );
      })}

      {/* Shared X-Axis Title */}
      {config.sharedXTitle && (
        <text
          x={padLeft + (cols * pw + (cols - 1) * gx) / 2}
          y={padTop + rows * ph + (rows - 1) * gy + 26}
          textAnchor="middle"
          fontFamily={fontStack}
          fontSize={15}
          fontWeight="bold"
          fill="#000000"
        >
          {config.sharedXTitle}
        </text>
      )}

      {/* Optional Unified Legend */}
      {config.unifiedLegend && (
        <g fontFamily={fontStack} fontSize={11} fill="#000000">
          {config.panels.slice(0, 6).map((p, i) => {
            const lx = padLeft + i * Math.min(180, (cols * pw) / Math.max(1, Math.min(6, config.panels.length)));
            const ly = padTop + rows * ph + (rows - 1) * gy + (config.sharedXTitle ? 48 : 20);
            const col = scheme.series[i % scheme.series.length];
            return (
              <g key={p.id}>
                <rect x={lx} y={ly - 9} width={11} height={9} fill={col} stroke="#000000" strokeWidth={0.8} />
                <text x={lx + 16} y={ly - 1}>
                  {formatPanelTag(i, config.labelStyle)} {p.yCol} vs {p.xCol}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* Caption */}
      {config.caption && (
        <text
          x={padLeft}
          y={totalH - 12}
          textAnchor="start"
          fontFamily={fontStack}
          fontSize={11}
          fontStyle="italic"
          fill="#1E293B"
        >
          {config.caption.slice(0, 160)}
        </text>
      )}
    </svg>
  );
};
