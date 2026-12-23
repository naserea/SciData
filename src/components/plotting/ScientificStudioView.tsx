import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Download,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Layers,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildOptimisationSummary,
  cleanAxisBaseTitle,
  createDefaultSciPlotSettings,
  detectColumnsParameters,
  loadCustomParameters,
  recommendScientificPlots,
  saveCustomParameters,
} from '../../core/plotting/parameterEngine';
import {
  analyseWorksheetIndependently,
  compareWorkbookSheets,
  formatWorksheetReportMarkdown,
} from '../../core/plotting/workbookAnalysis';
import type {
  MultiPanelFigureConfig,
  MultiPanelItem,
  MultiPanelLayoutPreset,
  ParameterCategory,
  ParameterDefinition,
  SciChartRecommendation,
  SciColorScheme,
  SciErrorMode,
  SciFontFamily,
  SciPlotKind,
  SciPlotSettings,
  SciStylePreset,
  SciStyleStore,
} from '../../core/plotting/types';
import {
  applyPresetToChartSettings,
  createReferencePublicationPreset,
  deleteStylePreset,
  duplicateStylePreset,
  getActiveDefaultPreset,
  loadStyleStore,
  REF_PUBLICATION_PRESET_ID,
  renameStylePreset,
  restoreFactoryDefaultStyle,
  saveNewStylePreset,
  setGlobalDefaultPreset,
} from '../../core/plotting/stylePresets';
import {
  exportChartPdfFile,
  exportPngFile,
  exportSvgFile,
  sanitizeFilename,
  serializeSvgElement,
  svgToPngDataUrl,
} from '../../core/export/exporters';
import { escapeCsvCell, safeZipEntryName } from '../../core/export/bulkExporter';
import { buildXlsxWorkbookBytes } from '../../core/ingest/ooxmlXlsx';
import type { DataTableAsset, StudyProject } from '../../core/types';
import { useI18n } from '../../core/i18n/I18nContext';
import { ScientificPlotSvg } from '../charts/ScientificPlotSvg';
import { formatPanelTag, MultiPanelComposerSvg } from '../charts/MultiPanelComposerSvg';
import { ScientificPlotSettingsPanel } from './ScientificPlotSettingsPanel';

export type ScientificStudioTab = 'analysis' | 'plots' | 'comparison' | 'multipanel';

interface ScientificStudioViewProps {
  study: StudyProject;
  initialTab?: ScientificStudioTab;
  onOpenImport: () => void;
  onNotify?: (msg: string) => void;
}

const ALL_PLOT_KINDS: { id: SciPlotKind; label: string }[] = [
  { id: 'bar', label: 'Bar Chart' },
  { id: 'horizontal_bar', label: 'Horizontal Bar' },
  { id: 'grouped_bar', label: 'Grouped Bar' },
  { id: 'stacked_bar', label: 'Stacked Bar' },
  { id: 'line_markers', label: 'Line + Square Markers' },
  { id: 'scatter', label: 'Scatter + Trendline' },
  { id: 'error_bar', label: 'Error Bar Plot' },
  { id: 'dot', label: 'Dot Plot' },
  { id: 'box', label: 'Box Plot' },
  { id: 'violin', label: 'Violin Plot' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'heatmap_2d', label: '2D Measured Heatmap' },
  { id: 'interaction', label: 'Interaction Plot' },
  { id: 'contour_2d', label: '2D Contour Surface' },
  { id: 'surface_3d', label: '3D Response Surface' },
  { id: 'corr_heatmap', label: 'Correlation Heatmap' },
  { id: 'calibration', label: 'Calibration Curve' },
  { id: 'residuals', label: 'Residuals Plot' },
  { id: 'bland_altman', label: 'Bland–Altman Plot' },
];

const LAYOUT_PRESETS: { id: MultiPanelLayoutPreset; label: string; cols: number; rows: number }[] = [
  { id: '1x2', label: '1×2', cols: 2, rows: 1 },
  { id: '1x3', label: '1×3', cols: 3, rows: 1 },
  { id: '1x4', label: '1×4', cols: 4, rows: 1 },
  { id: '2x1', label: '2×1', cols: 1, rows: 2 },
  { id: '2x2', label: '2×2', cols: 2, rows: 2 },
  { id: '2x3', label: '2×3', cols: 3, rows: 2 },
  { id: '3x2', label: '3×2', cols: 2, rows: 3 },
  { id: 'custom', label: 'Custom', cols: 2, rows: 2 },
];

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export const ScientificStudioView: React.FC<ScientificStudioViewProps> = ({
  study,
  initialTab = 'plots',
  onOpenImport,
  onNotify,
}) => {
  const { tx } = useI18n();
  const notify = (msg: string) => onNotify?.(msg);

  const [tab, setTab] = useState<ScientificStudioTab>(initialTab);
  const [selectedTableId, setSelectedTableId] = useState<string>(study.activeTableId || study.tables[0]?.id || '');
  const [customParams, setCustomParams] = useState<ParameterDefinition[]>(() => loadCustomParameters());
  const [showCustomParamForm, setShowCustomParamForm] = useState(false);
  const [newParamName, setNewParamName] = useState('');
  const [newParamUnit, setNewParamUnit] = useState('');
  const [newParamCategory, setNewParamCategory] = useState<ParameterCategory>('custom');
  const [newParamIsResponse, setNewParamIsResponse] = useState(false);
  const [newParamPattern, setNewParamPattern] = useState('');

  // Keep active table in sync when new workbook is imported
  useEffect(() => {
    if (!study.tables.some((t) => t.id === selectedTableId)) {
      setSelectedTableId(study.activeTableId || study.tables[0]?.id || '');
    }
  }, [study.tables, study.activeTableId, selectedTableId]);

  const activeTable: DataTableAsset | null = useMemo(
    () => study.tables.find((t) => t.id === selectedTableId) ?? study.tables[0] ?? null,
    [study.tables, selectedTableId]
  );

  // Independent analysis for active worksheet
  const sheetReport = useMemo(
    () => (activeTable ? analyseWorksheetIndependently(activeTable, customParams) : null),
    [activeTable, customParams]
  );

  // Correlation matrix toggle (Pearson vs Spearman)
  const [corrMethod, setCorrMethod] = useState<'pearson' | 'spearman'>('pearson');

  // Recommendations for active worksheet
  const recommendations: SciChartRecommendation[] = useMemo(
    () => (activeTable ? recommendScientificPlots(activeTable, customParams) : []),
    [activeTable, customParams]
  );

  // Persistent Style Preset Store (Part 15) & Two-Level Per-Chart Overrides
  const [styleStore, setStyleStore] = useState<SciStyleStore>(() => loadStyleStore());
  const [perChartOverrides, setPerChartOverrides] = useState<Record<string, SciPlotSettings>>({});
  const activeDefaultPreset = useMemo(() => getActiveDefaultPreset(styleStore), [styleStore]);

  // Active chart editor state
  const [selectedRecId, setSelectedRecId] = useState<string>('');
  const [plotKind, setPlotKind] = useState<SciPlotKind>('bar');
  const [xCol, setXCol] = useState<string>('');
  const [yCol, setYCol] = useState<string>('');
  const [zCol, setZCol] = useState<string>('');
  const [groupCol, setGroupCol] = useState<string>('');
  const [errorCol, setErrorCol] = useState<string>('');
  const [settings, setSettings] = useState<SciPlotSettings>(() =>
    applyPresetToChartSettings(createDefaultSciPlotSettings(), getActiveDefaultPreset(loadStyleStore()))
  );
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(true);
  const [confirmedOptText, setConfirmedOptText] = useState('');

  const makeChartKey = (tableId: string, kind: SciPlotKind, xc: string, yc: string) =>
    `${tableId}::${kind}::${xc}::${yc}`;

  const currentChartKey = activeTable && xCol && yCol ? makeChartKey(activeTable.id, plotKind, xCol, yCol) : '';
  const hasIndividualOverrides = Boolean(currentChartKey && perChartOverrides[currentChartKey]);

  const buildSettingsWithPreset = (
    baseRecSettings: Partial<SciPlotSettings> | undefined,
    preset: SciStylePreset,
    xTitle: string,
    xUnit: string,
    yTitle: string,
    yUnit: string
  ): SciPlotSettings => {
    const def = createDefaultSciPlotSettings();
    const base = createDefaultSciPlotSettings({
      ...(baseRecSettings ?? {}),
      xAxis: {
        ...def.xAxis,
        ...(baseRecSettings?.xAxis ?? {}),
        title: baseRecSettings?.xAxis?.title ?? xTitle,
        unit: baseRecSettings?.xAxis?.unit ?? xUnit,
        useRecoveryDefaultRange: false,
      },
      yAxis: {
        ...def.yAxis,
        ...(baseRecSettings?.yAxis ?? {}),
        title: baseRecSettings?.yAxis?.title ?? yTitle,
        unit: baseRecSettings?.yAxis?.unit ?? yUnit,
        useRecoveryDefaultRange: false,
      },
    });
    const styled = applyPresetToChartSettings(base, preset);
    // Preserve factory distinction between single-series continuous bar (#A6A6A6) and categorical bar (#E87575)
    if (preset.id === REF_PUBLICATION_PRESET_ID && baseRecSettings?.barFillColor) {
      styled.barFillColor = baseRecSettings.barFillColor;
    }
    return styled;
  };

  // Auto-select first recommendation when table changes
  useEffect(() => {
    if (!activeTable) return;
    if (recommendations.length > 0) {
      applyRecommendation(recommendations[0]);
    } else {
      const det = detectColumnsParameters(activeTable, customParams);
      const numCols = det.filter((d) => d.dataKind === 'numeric').map((d) => d.column);
      const fallbackX = activeTable.columns[0] || '';
      const fallbackY = numCols[numCols.length - 1] || activeTable.columns[1] || activeTable.columns[0] || '';
      const xDet = det.find((d) => d.column === fallbackX);
      const yDet = det.find((d) => d.column === fallbackY);
      const isRec = /recov|er\b|%/i.test(fallbackY + ' ' + (yDet?.unit ?? ''));
      const key = makeChartKey(activeTable.id, 'bar', fallbackX, fallbackY);
      setXCol(fallbackX);
      setYCol(fallbackY);
      setZCol('');
      setGroupCol('');
      setErrorCol(det.find((d) => d.role === 'error')?.column || '');
      setSelectedRecId('');
      setPlotKind('bar');
      const existingOverride = perChartOverrides[key];
      if (existingOverride) {
        setSettings(existingOverride);
      } else {
        setSettings(
          buildSettingsWithPreset(
            undefined,
            activeDefaultPreset,
            cleanAxisBaseTitle(fallbackX),
            xDet?.unit ?? '',
            cleanAxisBaseTitle(fallbackY),
            yDet?.unit ?? (isRec ? '%' : '')
          )
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTable?.id]);

  const applyRecommendation = (rec: SciChartRecommendation, presetOverride?: SciStylePreset) => {
    setSelectedRecId(rec.id);
    setPlotKind(rec.plotKind);
    setXCol(rec.xCol);
    setYCol(rec.yCol);
    setZCol(rec.zCol || '');
    setGroupCol(rec.groupCol || '');
    setErrorCol(rec.errorCol || '');
    const key = activeTable ? makeChartKey(activeTable.id, rec.plotKind, rec.xCol, rec.yCol) : '';
    const existingOverride = !presetOverride && key ? perChartOverrides[key] : undefined;
    if (existingOverride) {
      setSettings(existingOverride);
      return;
    }
    setSettings(
      buildSettingsWithPreset(
        rec.defaultSettings,
        presetOverride ?? activeDefaultPreset,
        cleanAxisBaseTitle(rec.xCol),
        rec.xUnit,
        cleanAxisBaseTitle(rec.yCol),
        rec.yUnit
      )
    );
  };

  // Level 2: individual chart edit (stored strictly under currentChartKey; never alters global preset)
  const handleChartSettingsChange = (next: SciPlotSettings) => {
    setSettings(next);
    if (currentChartKey) {
      setPerChartOverrides((prev) => ({ ...prev, [currentChartKey]: next }));
    }
  };

  // Preset Manager Actions (all 10 Part 15 actions)
  const handleSaveNewPreset = (name: string) => {
    const { store, preset } = saveNewStylePreset(styleStore, name, settings);
    setStyleStore(store);
    notify(tx(`Saved style preset "${preset.name}".`, `قالب سبک «${preset.name}» ذخیره شد.`));
  };

  const handleSetDefaultPreset = (presetId: string) => {
    const nextStore = setGlobalDefaultPreset(styleStore, presetId);
    setStyleStore(nextStore);
    const chosen = getActiveDefaultPreset(nextStore);
    notify(tx(`"${chosen.name}" set as persistent default for all new charts.`, `«${chosen.name}» به عنوان پیش‌فرض دائمی تنظیم شد.`));
  };

  const handleApplyPresetCurrent = (preset: SciStylePreset) => {
    const activeRec = recommendations.find((r) => r.id === selectedRecId);
    const updated = applyPresetToChartSettings(settings, preset);
    if (preset.id === REF_PUBLICATION_PRESET_ID && activeRec?.defaultSettings?.barFillColor) {
      updated.barFillColor = activeRec.defaultSettings.barFillColor;
    }
    setSettings(updated);
    if (currentChartKey) {
      setPerChartOverrides((prev) => ({ ...prev, [currentChartKey]: updated }));
    }
    notify(tx(`Applied "${preset.name}" to current chart.`, `قالب «${preset.name}» روی نمودار فعلی اعمال شد.`));
  };

  const handleApplyPresetWorksheet = (preset: SciStylePreset) => {
    if (!activeTable) return;
    const activeRec = recommendations.find((r) => r.id === selectedRecId);
    const updatedCurrent = applyPresetToChartSettings(settings, preset);
    if (preset.id === REF_PUBLICATION_PRESET_ID && activeRec?.defaultSettings?.barFillColor) {
      updatedCurrent.barFillColor = activeRec.defaultSettings.barFillColor;
    }
    setSettings(updatedCurrent);
    setPerChartOverrides((prev) => {
      const next = { ...prev };
      if (currentChartKey) next[currentChartKey] = updatedCurrent;
      for (const rec of recommendations) {
        const key = makeChartKey(activeTable.id, rec.plotKind, rec.xCol, rec.yCol);
        next[key] = buildSettingsWithPreset(
          rec.defaultSettings,
          preset,
          cleanAxisBaseTitle(rec.xCol),
          rec.xUnit,
          cleanAxisBaseTitle(rec.yCol),
          rec.yUnit
        );
      }
      return next;
    });
    notify(tx(`Applied "${preset.name}" to all charts in "${activeTable.name}".`, `قالب «${preset.name}» روی همه نمودارهای این برگه اعمال شد.`));
  };

  const handleApplyPresetWorkbook = (preset: SciStylePreset) => {
    const activeRec = recommendations.find((r) => r.id === selectedRecId);
    const updatedCurrent = applyPresetToChartSettings(settings, preset);
    if (preset.id === REF_PUBLICATION_PRESET_ID && activeRec?.defaultSettings?.barFillColor) {
      updatedCurrent.barFillColor = activeRec.defaultSettings.barFillColor;
    }
    setSettings(updatedCurrent);
    const nextOverrides: Record<string, SciPlotSettings> = {};
    for (const tbl of study.tables) {
      const recs = recommendScientificPlots(tbl, customParams);
      for (const rec of recs) {
        const key = makeChartKey(tbl.id, rec.plotKind, rec.xCol, rec.yCol);
        nextOverrides[key] = buildSettingsWithPreset(
          rec.defaultSettings,
          preset,
          cleanAxisBaseTitle(rec.xCol),
          rec.xUnit,
          cleanAxisBaseTitle(rec.yCol),
          rec.yUnit
        );
      }
    }
    if (currentChartKey) nextOverrides[currentChartKey] = updatedCurrent;
    setPerChartOverrides(nextOverrides);
    setMpConfig((prev) => ({
      ...prev,
      fontFamily: preset.settings.fontFamily ?? prev.fontFamily,
      colorScheme: preset.settings.colorScheme ?? prev.colorScheme,
      panels: prev.panels.map((p) => {
        const merged = applyPresetToChartSettings(createDefaultSciPlotSettings(p.settings), preset);
        return { ...p, settings: { ...merged, title: '' } };
      }),
    }));
    notify(tx(`Applied "${preset.name}" to all worksheets and multi-panel figures in this workbook.`, `قالب «${preset.name}» روی کل کتاب کار اعمال شد.`));
  };

  const handleApplyPresetAllNew = (preset: SciStylePreset) => {
    const nextStore = setGlobalDefaultPreset(styleStore, preset.id);
    setStyleStore(nextStore);
    notify(tx(`"${preset.name}" will be applied automatically to all newly generated charts.`, `قالب «${preset.name}» برای همه نمودارهای جدید ذخیره شد.`));
  };

  const handleDuplicatePreset = (presetId: string) => {
    const { store, preset } = duplicateStylePreset(styleStore, presetId);
    setStyleStore(store);
    if (preset) notify(tx(`Duplicated preset as "${preset.name}".`, `کپی قالب با نام «${preset.name}» ساخته شد.`));
  };

  const handleRenamePreset = (presetId: string, newName: string) => {
    const nextStore = renameStylePreset(styleStore, presetId, newName);
    setStyleStore(nextStore);
    notify(tx(`Renamed preset to "${newName.trim()}".`, `نام قالب به «${newName.trim()}» تغییر یافت.`));
  };

  const handleDeletePreset = (presetId: string) => {
    const target = styleStore.presets.find((p) => p.id === presetId);
    if (!target || target.isFactory) return;
    const nextStore = deleteStylePreset(styleStore, presetId);
    setStyleStore(nextStore);
    notify(tx(`Deleted preset "${target.name}".`, `قالب «${target.name}» حذف شد.`));
  };

  const handleRestoreFactoryDefaults = () => {
    const nextStore = restoreFactoryDefaultStyle(styleStore);
    setStyleStore(nextStore);
    const factory = createReferencePublicationPreset();
    const activeRec = recommendations.find((r) => r.id === selectedRecId);
    const reset = applyPresetToChartSettings(settings, factory);
    if (activeRec?.defaultSettings?.barFillColor) {
      reset.barFillColor = activeRec.defaultSettings.barFillColor;
    }
    setSettings(reset);
    if (currentChartKey) {
      setPerChartOverrides((prev) => {
        const copy = { ...prev };
        delete copy[currentChartKey];
        return copy;
      });
    }
    notify(tx('Restored factory default: Reference Publication Style.', 'پیش‌فرض کارخانه (Reference Publication Style) بازنشانی شد.'));
  };

  const handleResetCurrentChart = () => {
    if (!currentChartKey) return;
    setPerChartOverrides((prev) => {
      const copy = { ...prev };
      delete copy[currentChartKey];
      return copy;
    });
    const activeRec = recommendations.find((r) => r.id === selectedRecId);
    const restored = applyPresetToChartSettings(settings, activeDefaultPreset);
    if (activeDefaultPreset.id === REF_PUBLICATION_PRESET_ID && activeRec?.defaultSettings?.barFillColor) {
      restored.barFillColor = activeRec.defaultSettings.barFillColor;
    }
    setSettings(restored);
    notify(tx(`Reset current chart to "${activeDefaultPreset.name}".`, `نمودار فعلی به «${activeDefaultPreset.name}» بازگشت.`));
  };

  // Synchronize manual X/Y changes with axis titles when switching columns manually
  const handleManualXChange = (nextX: string) => {
    setXCol(nextX);
    setSelectedRecId('');
    const det = sheetReport?.detectedParameters.find((d) => d.column === nextX);
    setSettings((prev) => ({
      ...prev,
      xAxis: { ...prev.xAxis, title: cleanAxisBaseTitle(nextX), unit: det?.unit ?? '' },
    }));
  };
  const handleManualYChange = (nextY: string) => {
    setYCol(nextY);
    setSelectedRecId('');
    const det = sheetReport?.detectedParameters.find((d) => d.column === nextY);
    const isRec = /recov|er\b|%/i.test(nextY + ' ' + (det?.unit ?? ''));
    setSettings((prev) => ({
      ...prev,
      yAxis: {
        ...prev.yAxis,
        title: cleanAxisBaseTitle(nextY),
        unit: det?.unit ?? (isRec ? '%' : ''),
        useRecoveryDefaultRange: false,
        max: null,
      },
    }));
  };

  const optSummary = useMemo(() => {
    if (!activeTable || !xCol || !yCol) return null;
    return buildOptimisationSummary({
      table: activeTable,
      xCol,
      yCol,
      errorCol: errorCol || undefined,
      errorMode: settings.errorBarMode,
      xUnit: settings.xAxis.unit,
      yUnit: settings.yAxis.unit,
      confirmedOptimumText: confirmedOptText.trim() || null,
    });
  }, [activeTable, xCol, yCol, errorCol, settings.errorBarMode, settings.xAxis.unit, settings.yAxis.unit, confirmedOptText]);

  // Manual cross-sheet column mapping override (tableId -> colName -> canonicalName)
  const [manualMapping, setManualMapping] = useState<Record<string, Record<string, string>>>({});
  const [mapSheetId, setMapSheetId] = useState('');
  const [mapColName, setMapColName] = useState('');
  const [mapCanonical, setMapCanonical] = useState('');

  const comparison = useMemo(
    () => compareWorkbookSheets(study.tables, customParams, manualMapping),
    [study.tables, customParams, manualMapping]
  );

  // Derived compatible-unit table for cross-sheet Recovery comparison bar chart
  const { comparisonChartTable, comparisonChartUnit, excludedIncompatibleSheets } = useMemo(() => {
    if (comparison.recoveryComparison.length < 2) {
      return { comparisonChartTable: null as DataTableAsset | null, comparisonChartUnit: '', excludedIncompatibleSheets: [] as string[] };
    }
    const unitCounts = new Map<string, number>();
    for (const rc of comparison.recoveryComparison) {
      const u = (rc.unit || '').trim();
      unitCounts.set(u, (unitCounts.get(u) ?? 0) + 1);
    }
    const dominantUnit = Array.from(unitCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    const compatible = comparison.recoveryComparison.filter((rc) => (rc.unit || '').trim() === dominantUnit);
    const excluded = comparison.recoveryComparison
      .filter((rc) => (rc.unit || '').trim() !== dominantUnit)
      .map((rc) => `${rc.sheetName} (${rc.unit || 'no unit'})`);
    if (compatible.length < 2) {
      return { comparisonChartTable: null as DataTableAsset | null, comparisonChartUnit: dominantUnit, excludedIncompatibleSheets: excluded };
    }
    const rows = compatible.map((rc, idx) => ({
      __rowIndex: idx + 1,
      Worksheet: rc.sheetName,
      Mean_Response: rc.mean ?? 0,
      SD: rc.sd ?? 0,
      Unit: rc.unit || '—',
    }));
    const tbl: DataTableAsset = {
      id: '__cmp_recovery__',
      name: 'Cross-Sheet Recovery Comparison',
      fileName: 'workbook',
      description: 'Derived summary comparing mean responses across worksheets sharing compatible units.',
      mappedTargets: [],
      columns: ['Worksheet', 'Mean_Response', 'SD', 'Unit'],
      rows,
      profiles: [
        { name: 'Worksheet', kind: 'categorical', missing: 0, missingPct: 0, nonMissing: rows.length, uniqueCount: rows.length, sampleValues: rows.map((r) => String(r.Worksheet)) },
        { name: 'Mean_Response', kind: 'continuous', missing: 0, missingPct: 0, nonMissing: rows.length, uniqueCount: rows.length, sampleValues: rows.map((r) => String(r.Mean_Response)) },
        { name: 'SD', kind: 'continuous', missing: 0, missingPct: 0, nonMissing: rows.length, uniqueCount: rows.length, sampleValues: rows.map((r) => String(r.SD)) },
      ],
      provenance: 'calculated',
    };
    return { comparisonChartTable: tbl, comparisonChartUnit: dominantUnit, excludedIncompatibleSheets: excluded };
  }, [comparison.recoveryComparison]);

  // Multi-panel composer state
  const [mpConfig, setMpConfig] = useState<MultiPanelFigureConfig>({
    id: 'mp_1',
    title: '',
    caption: '',
    layout: '2x2',
    cols: 2,
    rows: 2,
    panelWidth: 460,
    panelHeight: 310,
    gapX: 16,
    gapY: 16,
    sharedYTitle: '',
    sharedXTitle: '',
    unifiedLegend: false,
    labelStyle: 'A',
    fontFamily: 'times_new_roman',
    colorScheme: 'grayscale',
    panels: [],
  });

  const buildPresetFromRealSheets = (preset: '1x3' | '2x2') => {
    const targetCount = preset === '1x3' ? 3 : 4;
    const candidates: MultiPanelItem[] = [];
    for (const tbl of study.tables) {
      const recs = recommendScientificPlots(tbl, customParams);
      const primary = recs.find((r) => r.priority === 'primary' && (r.plotKind === 'bar' || r.plotKind === 'line_markers')) ?? recs[0];
      if (!primary) continue;
      const panelSettings = buildSettingsWithPreset(
        primary.defaultSettings,
        activeDefaultPreset,
        cleanAxisBaseTitle(primary.xCol),
        primary.xUnit,
        cleanAxisBaseTitle(primary.yCol),
        primary.yUnit
      );
      candidates.push({
        id: `p_${tbl.id}_${candidates.length}`,
        label: formatPanelTag(candidates.length, mpConfig.labelStyle),
        tableId: tbl.id,
        plotKind: primary.plotKind,
        xCol: primary.xCol,
        yCol: primary.yCol,
        zCol: primary.zCol,
        groupCol: primary.groupCol,
        errorCol: primary.errorCol,
        settings: { ...panelSettings, title: '' },
      });
      if (candidates.length >= targetCount) break;
    }
    // If single-sheet workbook has multiple recommendations, fill remaining panels from those real recs
    if (candidates.length < targetCount && activeTable) {
      const recs = recommendScientificPlots(activeTable, customParams);
      for (const r of recs) {
        if (candidates.length >= targetCount) break;
        if (candidates.some((c) => c.tableId === activeTable.id && c.plotKind === r.plotKind && c.xCol === r.xCol)) continue;
        const panelSettings = buildSettingsWithPreset(
          r.defaultSettings,
          activeDefaultPreset,
          cleanAxisBaseTitle(r.xCol),
          r.xUnit,
          cleanAxisBaseTitle(r.yCol),
          r.yUnit
        );
        candidates.push({
          id: `p_rec_${candidates.length}`,
          label: formatPanelTag(candidates.length, mpConfig.labelStyle),
          tableId: activeTable.id,
          plotKind: r.plotKind,
          xCol: r.xCol,
          yCol: r.yCol,
          zCol: r.zCol,
          groupCol: r.groupCol,
          errorCol: r.errorCol,
          settings: { ...panelSettings, title: '' },
        });
      }
    }
    if (candidates.length === 0) {
      notify(tx('Import experimental data first to populate multi-panel figures.', 'ابتدا داده‌های آزمایشگاهی را وارد کنید.'));
      return;
    }
    const lay = LAYOUT_PRESETS.find((l) => l.id === preset)!;
    setMpConfig((prev) => ({
      ...prev,
      layout: preset,
      cols: lay.cols,
      rows: lay.rows,
      panels: candidates,
    }));
    notify(tx(`Built ${preset} multi-panel figure from ${candidates.length} real dataset view(s).`, `شکل چندپنله ${preset} از ${candidates.length} نمای واقعی ساخته شد.`));
  };

  const addPanelFromCurrent = () => {
    if (!activeTable || !xCol || !yCol) return;
    setMpConfig((prev) => {
      const nextPanels = [
        ...prev.panels,
        {
          id: `p_${Date.now()}`,
          label: formatPanelTag(prev.panels.length, prev.labelStyle),
          tableId: activeTable.id,
          plotKind,
          xCol,
          yCol,
          zCol: zCol || undefined,
          groupCol: groupCol || undefined,
          errorCol: errorCol || undefined,
          settings: { ...settings, title: '' },
        },
      ];
      return { ...prev, panels: nextPanels };
    });
    setTab('multipanel');
    notify(tx('Added current plot to Multi-Panel Composer.', 'نمودار فعلی به سازنده شکل چندپنله اضافه شد.'));
  };

  const singleSvgRef = useRef<SVGSVGElement | null>(null);
  const mpSvgRef = useRef<SVGSVGElement | null>(null);
  const batchContainerRef = useRef<HTMLDivElement | null>(null);
  const [batchJob, setBatchJob] = useState<{ label: string; items: { name: string; table: DataTableAsset; rec: SciChartRecommendation }[]; reportsMd: { name: string; content: string }[] } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const exportSingle = async (fmt: 'svg' | 'png300' | 'png600' | 'pdf') => {
    const el = singleSvgRef.current;
    if (!el || !activeTable) return;
    setExportBusy(true);
    try {
      const base = sanitizeFilename(`${activeTable.name}_${yCol}_vs_${xCol}_${plotKind}`);
      if (fmt === 'svg') exportSvgFile(el, base);
      else if (fmt === 'png300') await exportPngFile(el, base, 300);
      else if (fmt === 'png600') await exportPngFile(el, base, 600);
      else await exportChartPdfFile(el, base, settings.title || `${yCol} vs ${xCol}`, settings.caption);
      notify(tx(`Exported ${fmt.toUpperCase()} successfully.`, `خروجی ${fmt.toUpperCase()} با موفقیت ذخیره شد.`));
    } catch (e) {
      notify(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExportBusy(false);
    }
  };

  const exportMultiPanel = async (fmt: 'svg' | 'png300' | 'png600' | 'pdf') => {
    const el = mpSvgRef.current;
    if (!el) return;
    setExportBusy(true);
    try {
      const base = sanitizeFilename(mpConfig.title || `MultiPanel_${mpConfig.layout}`);
      if (fmt === 'svg') exportSvgFile(el, base);
      else if (fmt === 'png300') await exportPngFile(el, base, 300);
      else if (fmt === 'png600') await exportPngFile(el, base, 600);
      else await exportChartPdfFile(el, base, mpConfig.title || 'Composite Scientific Figure', mpConfig.caption);
      notify(tx(`Composite figure exported as ${fmt.toUpperCase()}.`, `شکل ترکیبی به صورت ${fmt.toUpperCase()} ذخیره شد.`));
    } catch (e) {
      notify(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExportBusy(false);
    }
  };

  const startBatchZip = (scope: 'sheet' | 'workbook') => {
    if (!activeTable && scope === 'sheet') return;
    const targetTables = scope === 'sheet' && activeTable ? [activeTable] : study.tables;
    const items: { name: string; table: DataTableAsset; rec: SciChartRecommendation }[] = [];
    const reportsMd: { name: string; content: string }[] = [];
    for (const t of targetTables) {
      const rep = analyseWorksheetIndependently(t, customParams);
      reportsMd.push({ name: `reports/${safeZipEntryName(t.name)}_report.md`, content: formatWorksheetReportMarkdown(rep) });
      for (const r of rep.recommendations.filter((x) => x.priority !== 'optional').slice(0, 6)) {
        items.push({
          name: `${safeZipEntryName(t.name)}/${safeZipEntryName(r.plotKind + '_' + r.xCol + '_vs_' + r.yCol)}`,
          table: t,
          rec: r,
        });
      }
    }
    if (scope === 'workbook') {
      reportsMd.push({ name: 'reports/00_workbook_comparison.md', content: comparison.integratedMarkdown });
    }
    if (items.length === 0) {
      notify(tx('No chartable variables available for batch export.', 'متغیر قابل ترسیم برای خروجی دسته‌ای یافت نشد.'));
      return;
    }
    setExportBusy(true);
    setBatchJob({ label: scope === 'sheet' ? `${activeTable!.name}_charts` : 'workbook_all_charts', items, reportsMd });
  };

  // Render hidden batch SVG charts, serialize to SVG + 300 DPI PNG, pack into ZIP
  useEffect(() => {
    if (!batchJob) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const container = batchContainerRef.current;
        if (!container) return;
        const svgs = Array.from(container.querySelectorAll('svg'));
        const zip = new JSZip();
        for (let i = 0; i < batchJob.items.length && i < svgs.length; i++) {
          if (cancelled) return;
          const it = batchJob.items[i];
          const svgEl = svgs[i] as SVGSVGElement;
          zip.file(`${it.name}.svg`, serializeSvgElement(svgEl));
          try {
            const png = await svgToPngDataUrl(svgEl, 300);
            zip.file(`${it.name}_300dpi.png`, dataUrlToBytes(png.dataUrl));
          } catch {
            // Keep SVG if rasterisation fails on any chart
          }
        }
        for (const rm of batchJob.reportsMd) zip.file(rm.name, rm.content);
        const blob = await zip.generateAsync({ type: 'blob' });
        triggerBlobDownload(blob, `${sanitizeFilename(batchJob.label)}.zip`);
        notify(tx(`ZIP exported (${batchJob.items.length} charts + scientific reports).`, `فایل ZIP شامل ${batchJob.items.length} نمودار و گزارش علمی ذخیره شد.`));
      } catch (e) {
        notify(`Batch ZIP failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (!cancelled) {
          setBatchJob(null);
          setExportBusy(false);
        }
      }
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchJob]);

  const exportWorksheetExcel = async () => {
    if (!sheetReport || !activeTable) return;
    const descRows: (string | number | boolean | null)[][] = [
      ['Variable', 'Type', 'Unit', 'n_Valid', 'n_Missing', 'Mean', 'Median', 'SD', 'Variance', 'Min', 'Max', 'CV%'],
      ...sheetReport.columns.map((c) => [
        c.name,
        c.inferredType,
        c.unit,
        c.nValid,
        c.nMissing,
        c.mean,
        c.median,
        c.sd,
        c.variance,
        c.min,
        c.max,
        c.cvPct,
      ]),
    ];
    const anomRows: (string | number | boolean | null)[][] = [
      ['Severity', 'Column', 'Kind', 'Message'],
      ...sheetReport.anomalies.map((a) => [a.severity, a.column, a.kind, a.message]),
    ];
    const rawRows: (string | number | boolean | null)[][] = [
      activeTable.columns,
      ...activeTable.rows.map((r) => activeTable.columns.map((c) => (r[c] === undefined ? null : (r[c] as string | number | boolean | null)))),
    ];
    const bytes = await buildXlsxWorkbookBytes([
      { name: 'Descriptive_Stats', rows: descRows },
      { name: 'Anomalies', rows: anomRows },
      { name: 'Raw_Data_Preserved', rows: rawRows },
    ]);
    triggerBlobDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${sanitizeFilename(activeTable.name)}_analysis.xlsx`);
  };

  const exportOptSummaryCsv = () => {
    if (!optSummary) return;
    const lines = [
      ['Condition', 'NumericX', 'n', 'MeanResponse', `Error(${optSummary.rows[0]?.errorLabel || 'None'})`, 'CV%', 'ObservedMax', 'Exceeds100'].map(escapeCsvCell).join(','),
      ...optSummary.rows.map((r) =>
        [r.conditionLabel, r.numericValue ?? '', r.n, r.meanResponse, r.errorValue ?? '', r.cvPct ?? '', r.isObservedMax ? 'YES' : 'NO', r.isAbove100 ? 'YES' : 'NO']
          .map((v) => escapeCsvCell(v))
          .join(',')
      ),
    ];
    triggerBlobDownload(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }), `${sanitizeFilename(optSummary.parameterName)}_optimisation_summary.csv`);
  };

  const exportComparisonExcel = async () => {
    const recRows: (string | number | boolean | null)[][] = [
      ['Worksheet', 'Response Variable', 'Unit', 'n', 'Mean', 'Median', 'SD', 'Min', 'Max', 'CV%'],
      ...comparison.recoveryComparison.map((r) => [r.sheetName, r.responseCol, r.unit, r.n, r.mean, r.median, r.sd, r.min, r.max, r.cvPct]),
    ];
    const cmpRows: (string | number | boolean | null)[][] = [
      ['Sheet A', 'Sheet B', 'Compatible', 'Score %', 'Unit Mismatches', 'Warnings'],
      ...comparison.compatibilityChecks.map((c) => [c.sheetAName, c.sheetBName, c.compatible ? 'YES' : 'CHECK', c.score, c.unitMismatches.join('; '), c.warnings.join('; ')]),
    ];
    const bytes = await buildXlsxWorkbookBytes([
      { name: 'Recovery_Comparison', rows: recRows },
      { name: 'Compatibility_Audit', rows: cmpRows },
    ]);
    triggerBlobDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'workbook_comparison.xlsx');
  };

  const addCustomParameter = () => {
    const lbl = newParamName.trim();
    if (!lbl) return;
    const pat = newParamPattern.trim() || lbl.toLowerCase().replace(/[^a-z0-9]+/g, '.*');
    const def: ParameterDefinition = {
      id: `custom_${Date.now()}`,
      label: lbl,
      category: newParamCategory,
      defaultUnit: newParamUnit.trim(),
      patterns: [pat],
      isResponse: newParamIsResponse,
      preferredPlot: newParamIsResponse ? 'bar' : 'line_markers',
      isCustom: true,
    };
    const next = [...customParams, def];
    setCustomParams(next);
    saveCustomParameters(next);
    setNewParamName('');
    setNewParamUnit('');
    setNewParamPattern('');
    setShowCustomParamForm(false);
    notify(tx(`Registered custom parameter "${lbl}".`, `پارامتر سفارشی «${lbl}» ثبت شد.`));
  };

  if (study.tables.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-md p-10 text-center space-y-4">
        <BarChart3 className="w-10 h-10 text-slate-400 mx-auto" />
        <h3 className="text-base font-semibold text-slate-900">
          {tx('Scientific Plot Studio & Multi-Sheet Analysis', 'استودیوی رسم علمی و تحلیل چندبرگه‌ای')}
        </h3>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          {tx(
            'Upload a single-sheet or multi-sheet Excel/CSV workbook to generate OriginPro-style publication figures, independent worksheet diagnostics, cross-sheet comparisons, and multi-panel scientific compositions.',
            'یک فایل اکسل یا CSV تک‌برگه‌ای یا چندبرگه‌ای بارگذاری کنید تا نمودارهای علمی سبک OriginPro، تحلیل مستقل هر برگه، مقایسه میان‌برگه‌ای و اشکال چندپنله ساخته شوند.'
          )}
        </p>
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded hover:bg-slate-800"
        >
          <Upload className="w-4 h-4" />
          {tx('Import Excel / CSV Workbook', 'ورود فایل اکسل / CSV')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['analysis', FileSpreadsheet, tx('Sheet Analysis', 'تحلیل برگه')],
              ['plots', BarChart3, tx('EME & Auto Plots', 'نمودارهای علمی و EME')],
              ['comparison', GitCompare, tx('Workbook Comparison', 'مقایسه برگه‌ها')],
              ['multipanel', Layers, tx('Multi-Panel Composer', 'سازنده شکل چندپنله')],
            ] as const
          ).map(([id, Icon, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium transition-colors border ${
                tab === id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="text-[10.5px] px-2 py-1 rounded border border-slate-200 bg-slate-50 text-slate-600 max-w-[300px] truncate"
            title={`Active default preset: ${activeDefaultPreset.name}`}
          >
            {tx('Default:', 'پیش‌فرض:')} <strong className="text-slate-900">{activeDefaultPreset.name}</strong>
          </span>
          <label className="text-xs text-slate-500">{tx('Worksheet:', 'برگه:')}</label>
          <select
            value={selectedTableId}
            onChange={(e) => setSelectedTableId(e.target.value)}
            aria-label="Active worksheet selector"
            className="border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white font-medium text-slate-800 max-w-[230px]"
          >
            {study.tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.rows.length} rows)
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={exportBusy}
            onClick={() => startBatchZip('workbook')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-300 rounded text-xs text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <Archive className="w-3.5 h-3.5" />
            {tx('Workbook ZIP', 'ZIP کل کتاب')}
          </button>
        </div>
      </div>

      {/* ================= TAB 1: INDEPENDENT SHEET ANALYSIS ================= */}
      {tab === 'analysis' && sheetReport && activeTable && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { lbl: tx('Observations', 'مشاهدات'), val: sheetReport.nRows },
              { lbl: tx('Variables', 'متغیرها'), val: `${sheetReport.nCols} (${sheetReport.numericColumns.length} num)` },
              { lbl: tx('Missing Cells', 'سلول گمشده'), val: sheetReport.totalMissingCells },
              { lbl: tx('Duplicate Pairs', 'ردیف تکراری'), val: sheetReport.duplicateRowCount },
              { lbl: tx('Replicates', 'تکرارها'), val: sheetReport.hasReplicates ? tx('Yes', 'دارد') : 'n = 1' },
              { lbl: tx('Anomaly Flags', 'هشدارها'), val: sheetReport.anomalies.length },
            ].map((k) => (
              <div key={k.lbl} className="bg-white border border-slate-200 rounded-md p-3">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">{k.lbl}</div>
                <div className="text-lg font-semibold text-slate-900 tabular-nums mt-0.5">{k.val}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => triggerBlobDownload(new Blob([formatWorksheetReportMarkdown(sheetReport)], { type: 'text/markdown;charset=utf-8' }), `${sanitizeFilename(activeTable.name)}_report.md`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded text-xs font-medium hover:bg-slate-800"
            >
              <FileText className="w-3.5 h-3.5" />
              {tx('Export Markdown Report', 'خروجی گزارش Markdown')}
            </button>
            <button
              type="button"
              onClick={exportWorksheetExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 rounded text-xs font-medium hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              {tx('Export Analysis Excel', 'خروجی اکسل تحلیل')}
            </button>
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => startBatchZip('sheet')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-slate-800 rounded text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" />
              {tx('Export Sheet Charts (ZIP)', 'خروجی ZIP نمودارهای برگه')}
            </button>
          </div>

          {/* Descriptive Statistics Table */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 font-semibold text-xs text-slate-800">
              {tx('Descriptive Statistics (All Observations Preserved)', 'آمار توصیفی (تمامی مشاهدات بدون حذف حفظ شده‌اند)')}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Variable</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Unit</th>
                    <th className="px-3 py-2 text-right">n</th>
                    <th className="px-3 py-2 text-right">Missing</th>
                    <th className="px-3 py-2 text-right">Mean</th>
                    <th className="px-3 py-2 text-right">Median</th>
                    <th className="px-3 py-2 text-right">SD</th>
                    <th className="px-3 py-2 text-right">Min</th>
                    <th className="px-3 py-2 text-right">Max</th>
                    <th className="px-3 py-2 text-right">CV%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {sheetReport.columns.map((c) => {
                    const fmt = (v: number | null, d = 3) => (v !== null && Number.isFinite(v) ? v.toFixed(d) : '—');
                    return (
                      <tr key={c.name} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium text-slate-900">{c.name}</td>
                        <td className="px-3 py-2 text-slate-600">{c.inferredType}</td>
                        <td className="px-3 py-2 text-slate-600">{c.unit || '—'}</td>
                        <td className="px-3 py-2 text-right">{c.nValid}</td>
                        <td className="px-3 py-2 text-right">{c.nMissing}</td>
                        <td className="px-3 py-2 text-right">{fmt(c.mean)}</td>
                        <td className="px-3 py-2 text-right">{fmt(c.median)}</td>
                        <td className="px-3 py-2 text-right">{fmt(c.sd)}</td>
                        <td className="px-3 py-2 text-right">{fmt(c.min)}</td>
                        <td className="px-3 py-2 text-right">{fmt(c.max)}</td>
                        <td className="px-3 py-2 text-right">{fmt(c.cvPct, 2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Anomaly & Data Quality Panel */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 font-semibold text-xs text-slate-800 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                {tx('Data Quality & Anomaly Flags (Zero Auto-Removal)', 'پرچم‌های کیفیت داده و ناهنجاری (بدون حذف خودکار)')}
              </div>
              <div className="p-3 space-y-2 max-h-[320px] overflow-y-auto text-xs">
                {sheetReport.anomalies.length === 0 ? (
                  <p className="text-slate-500">{tx('No anomalies, outliers, missing values, or duplicates detected.', 'هیچ ناهنجاری، مقدار پرت یا داده گمشده‌ای یافت نشد.')}</p>
                ) : (
                  sheetReport.anomalies.map((a, i) => (
                    <div
                      key={i}
                      className={`p-2 rounded border ${
                        a.severity === 'critical'
                          ? 'bg-red-50 border-red-200 text-red-900'
                          : a.severity === 'warning'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="font-semibold">{a.column}</span> · <span className="uppercase text-[10px]">{a.kind.replace(/_/g, ' ')}</span>
                      <div className="mt-0.5 text-[11px]">{a.message}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Pearson / Spearman Correlation Matrix */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <span className="font-semibold text-xs text-slate-800">
                  {tx('Correlation Matrix', 'ماتریس همبستگی')}
                </span>
                <div className="flex border border-slate-300 rounded overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCorrMethod('pearson')}
                    className={`px-2 py-0.5 ${corrMethod === 'pearson' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}
                  >
                    Pearson r
                  </button>
                  <button
                    type="button"
                    onClick={() => setCorrMethod('spearman')}
                    className={`px-2 py-0.5 ${corrMethod === 'spearman' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}
                  >
                    Spearman ρ
                  </button>
                </div>
              </div>
              <div className="p-3 overflow-x-auto">
                {(() => {
                  const mat = corrMethod === 'pearson' ? sheetReport.pearsonMatrix : sheetReport.spearmanMatrix;
                  if (!mat) return <p className="text-xs text-slate-500">{tx('Need at least 2 numeric columns.', 'حداقل ۲ ستون عددی نیاز است.')}</p>;
                  return (
                    <table className="w-full text-[11px] tabular-nums border-collapse">
                      <thead>
                        <tr>
                          <th className="p-1 text-left text-slate-500"></th>
                          {mat.cols.map((c) => (
                            <th key={c} className="p-1 text-center font-medium text-slate-700 max-w-[70px] truncate" title={c}>
                              {cleanAxisBaseTitle(c).slice(0, 8)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {mat.cols.map((rowCol, i) => (
                          <tr key={rowCol}>
                            <td className="p-1 font-medium text-slate-700 whitespace-nowrap" title={rowCol}>
                              {cleanAxisBaseTitle(rowCol).slice(0, 12)}
                            </td>
                            {mat.values[i].map((v, j) => {
                              const bg = Number.isFinite(v)
                                ? v >= 0
                                  ? `rgba(184,82,73,${Math.min(0.8, Math.abs(v) * 0.72)})`
                                  : `rgba(43,76,115,${Math.min(0.8, Math.abs(v) * 0.72)})`
                                : '#F8FAFC';
                              return (
                                <td
                                  key={j}
                                  className="p-1.5 text-center border border-white"
                                  style={{ backgroundColor: bg, color: Number.isFinite(v) && Math.abs(v) > 0.65 ? '#FFF' : '#0F172A' }}
                                >
                                  {Number.isFinite(v) ? v.toFixed(2) : '—'}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: EME & AUTO SCIENTIFIC PLOTS ================= */}
      {tab === 'plots' && activeTable && (
        <div className="space-y-4">
          {/* Manual Variable Assignment Bar */}
          <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
              <label className="block">
                <span className="text-[10px] font-semibold uppercase text-slate-500">{tx('Plot Type', 'نوع نمودار')}</span>
                <select value={plotKind} onChange={(e) => setPlotKind(e.target.value as SciPlotKind)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white">
                  {ALL_PLOT_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>{k.label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase text-slate-500">{tx('X Variable', 'متغیر X')}</span>
                <select value={xCol} onChange={(e) => handleManualXChange(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white">
                  {activeTable.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase text-slate-500">{tx('Y Response', 'پاسخ Y')}</span>
                <select value={yCol} onChange={(e) => handleManualYChange(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white">
                  {activeTable.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase text-slate-500">{tx('Z Factor (2-Factor)', 'عامل Z')}</span>
                <select value={zCol} onChange={(e) => setZCol(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white">
                  <option value="">{tx('(none)', '(ندارد)')}</option>
                  {activeTable.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase text-slate-500">{tx('Group / Series', 'گروه / سری')}</span>
                <select value={groupCol} onChange={(e) => setGroupCol(e.target.value)} className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white">
                  <option value="">{tx('(none)', '(ندارد)')}</option>
                  {activeTable.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] font-semibold uppercase text-slate-500">{tx('Error Bar Mode', 'معیار خطا')}</span>
                <select
                  value={settings.errorBarMode}
                  onChange={(e) => setSettings((p) => ({ ...p, errorBarMode: e.target.value as SciErrorMode, showErrorBars: e.target.value !== 'none' }))}
                  className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white"
                >
                  <option value="sd">SD</option>
                  <option value="sem">SEM</option>
                  <option value="ci95">95% CI</option>
                  <option value="column" disabled={!errorCol}>User Column</option>
                  <option value="none">None</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCustomParamForm((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="w-3 h-3" />
                  {tx('Register Custom Parameter', 'ثبت پارامتر سفارشی')}
                </button>
                <button
                  type="button"
                  onClick={addPanelFromCurrent}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  <Layers className="w-3 h-3" />
                  {tx('Add to Multi-Panel', 'افزودن به چندپنله')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettingsDrawer((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  {showSettingsDrawer ? tx('Hide Controls', 'بستن تنظیمات') : tx('Show Controls', 'نمایش تنظیمات')}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['svg', 'png300', 'png600', 'pdf'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={exportBusy}
                    onClick={() => exportSingle(fmt)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 text-white rounded text-[11px] font-medium hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Download className="w-3 h-3" />
                    {fmt === 'png300' ? 'PNG 300' : fmt === 'png600' ? 'PNG 600' : fmt.toUpperCase()}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={exportBusy}
                  onClick={() => startBatchZip('sheet')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded text-[11px] text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Archive className="w-3 h-3" />
                  {tx('Sheet ZIP', 'ZIP برگه')}
                </button>
              </div>
            </div>

            {showCustomParamForm && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
                <input value={newParamName} onChange={(e) => setNewParamName(e.target.value)} placeholder="Parameter name (e.g. Electrode Distance)" className="border border-slate-300 rounded px-2 py-1 bg-white" />
                <input value={newParamUnit} onChange={(e) => setNewParamUnit(e.target.value)} placeholder="Unit (e.g. mm)" className="border border-slate-300 rounded px-2 py-1 bg-white" />
                <input value={newParamPattern} onChange={(e) => setNewParamPattern(e.target.value)} placeholder="Header regex (optional)" className="border border-slate-300 rounded px-2 py-1 bg-white" />
                <select value={newParamCategory} onChange={(e) => setNewParamCategory(e.target.value as ParameterCategory)} className="border border-slate-300 rounded px-2 py-1 bg-white">
                  <option value="custom">Custom</option>
                  <option value="ph">pH</option>
                  <option value="electrical">Electrical</option>
                  <option value="membrane">Membrane</option>
                  <option value="sample_acceptor">Sample/Acceptor</option>
                  <option value="conditions">Conditions</option>
                  <option value="response">Response</option>
                </select>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px]">
                    <input type="checkbox" checked={newParamIsResponse} onChange={(e) => setNewParamIsResponse(e.target.checked)} />
                    Y?
                  </label>
                  <button type="button" onClick={addCustomParameter} className="flex-1 bg-slate-900 text-white rounded px-2 py-1 font-medium">
                    Save
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Recommended Plots Strip */}
          {recommendations.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {recommendations.map((rec) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => applyRecommendation(rec)}
                  className={`shrink-0 text-left px-3 py-2 rounded border text-xs transition-colors max-w-[260px] ${
                    selectedRecId === rec.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] uppercase opacity-75">
                    <span>{rec.priority}</span>
                    <span>{rec.plotKind.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="font-medium truncate mt-0.5">{rec.title}</div>
                </button>
              ))}
            </div>
          )}

          {/* Main Live Canvas + Customisation Panel */}
          <div className={`grid grid-cols-1 ${showSettingsDrawer ? 'xl:grid-cols-12' : ''} gap-4 items-start`}>
            <div className={`${showSettingsDrawer ? 'xl:col-span-8' : ''} bg-white border border-slate-200 rounded-md p-4 flex flex-col items-center overflow-x-auto`}>
              <ScientificPlotSvg
                table={activeTable}
                plotKind={plotKind}
                xCol={xCol}
                yCol={yCol}
                zCol={zCol || undefined}
                groupCol={groupCol || undefined}
                errorCol={errorCol || undefined}
                settings={settings}
                svgRef={singleSvgRef}
              />
              {recommendations.find((r) => r.id === selectedRecId)?.caveat && (
                <div className="mt-3 w-full text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded px-3 py-2">
                  {recommendations.find((r) => r.id === selectedRecId)?.caveat}
                </div>
              )}
            </div>

            {showSettingsDrawer && (
              <div className="xl:col-span-4">
                <ScientificPlotSettingsPanel
                  settings={settings}
                  onChange={handleChartSettingsChange}
                  hasErrorColumn={Boolean(errorCol)}
                  styleStore={styleStore}
                  hasIndividualOverrides={hasIndividualOverrides}
                  onSaveNewPreset={handleSaveNewPreset}
                  onSetDefaultPreset={handleSetDefaultPreset}
                  onApplyPresetCurrent={handleApplyPresetCurrent}
                  onApplyPresetWorksheet={handleApplyPresetWorksheet}
                  onApplyPresetWorkbook={handleApplyPresetWorkbook}
                  onApplyPresetAllNew={handleApplyPresetAllNew}
                  onDuplicatePreset={handleDuplicatePreset}
                  onRenamePreset={handleRenamePreset}
                  onDeletePreset={handleDeletePreset}
                  onRestoreFactoryDefaults={handleRestoreFactoryDefaults}
                  onResetCurrentChart={handleResetCurrentChart}
                />
              </div>
            )}
          </div>

          {/* 4-Tier Optimisation Summary & Data-Driven Interpretation */}
          {optSummary && (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-xs text-slate-800">
                  {tx('Optimisation Summary & Data-Driven Interpretation', 'خلاصه بهینه‌سازی و تفسیر مبتنی بر داده')}
                </span>
                <button
                  type="button"
                  onClick={exportOptSummaryCsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 bg-white rounded text-[11px] text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3 h-3" />
                  CSV
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                  <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                    <div className="text-[10px] uppercase font-semibold text-slate-500">1. Observed Max (Tested)</div>
                    <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {optSummary.observedMax ? `${optSummary.observedMax.label}${optSummary.parameterUnit ? ' ' + optSummary.parameterUnit : ''} → ${optSummary.observedMax.value.toFixed(2)} ${optSummary.responseUnit}` : '—'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                    <div className="text-[10px] uppercase font-semibold text-slate-500">2. Statistically Estimated Band</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {optSummary.statisticallyEstimatedBand ? optSummary.statisticallyEstimatedBand.label : '—'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-amber-200 bg-amber-50">
                    <div className="text-[10px] uppercase font-semibold text-amber-800">3. Model-Predicted (Unconfirmed)</div>
                    <div className="font-semibold text-amber-950 mt-0.5 tabular-nums">
                      {optSummary.modelPredictedOptimum
                        ? `${optSummary.modelPredictedOptimum.x.toFixed(2)} → ${optSummary.modelPredictedOptimum.yPred.toFixed(2)} (R²=${optSummary.modelPredictedOptimum.r2.toFixed(2)})`
                        : tx('Insufficient curvature / data', 'داده ناکافی')}
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-emerald-200 bg-emerald-50">
                    <div className="text-[10px] uppercase font-semibold text-emerald-800">4. Experimentally Validated</div>
                    <input
                      value={confirmedOptText}
                      onChange={(e) => setConfirmedOptText(e.target.value)}
                      placeholder={tx('Enter confirmed run...', 'ثبت نتیجه تأیید آزمایشگاهی...')}
                      className="w-full mt-0.5 border border-emerald-300 rounded px-1.5 py-0.5 text-xs bg-white"
                    />
                  </div>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed border-l-2 border-slate-900 pl-3">
                  {optSummary.interpretation}
                </p>

                {optSummary.warnings.length > 0 && (
                  <ul className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-3 py-2 list-disc list-inside space-y-0.5">
                    {optSummary.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead className="bg-slate-50 border-y border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-1.5 text-left">{optSummary.parameterName}</th>
                        <th className="px-3 py-1.5 text-right">n</th>
                        <th className="px-3 py-1.5 text-right">Mean {optSummary.responseUnit}</th>
                        <th className="px-3 py-1.5 text-right">{optSummary.rows[0]?.errorLabel || 'Error'}</th>
                        <th className="px-3 py-1.5 text-right">CV%</th>
                        <th className="px-3 py-1.5 text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {optSummary.rows.map((r) => (
                        <tr key={r.conditionLabel} className={r.isObservedMax ? 'bg-slate-50 font-semibold' : ''}>
                          <td className="px-3 py-1.5">{r.conditionLabel}</td>
                          <td className="px-3 py-1.5 text-right">{r.n}</td>
                          <td className="px-3 py-1.5 text-right">{r.meanResponse.toFixed(2)}</td>
                          <td className="px-3 py-1.5 text-right">{r.errorValue !== null ? r.errorValue.toFixed(2) : '—'}</td>
                          <td className="px-3 py-1.5 text-right">{r.cvPct !== null ? r.cvPct.toFixed(2) : '—'}</td>
                          <td className="px-3 py-1.5 text-[11px]">
                            {r.isObservedMax ? 'Observed max' : ''}
                            {r.isAbove100 ? ' (>100% preserved)' : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 3: WORKBOOK COMPARISON ================= */}
      {tab === 'comparison' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-md p-3">
            <div className="text-xs text-slate-700">
              <strong>{comparison.sheetCount}</strong> {tx('worksheet(s) analysed', 'برگه تحلیل شده')} ·{' '}
              {tx('Common parameters:', 'پارامترهای مشترک:')}{' '}
              <span className="font-medium">{comparison.commonParameterNames.join(', ') || tx('None automatically matched', 'تطبیق خودکاری یافت نشد')}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => triggerBlobDownload(new Blob([comparison.integratedMarkdown], { type: 'text/markdown;charset=utf-8' }), 'workbook_comparison_report.md')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded text-xs font-medium"
              >
                <FileText className="w-3.5 h-3.5" />
                {tx('Export Integrated Report', 'خروجی گزارش یکپارچه')}
              </button>
              <button
                type="button"
                onClick={exportComparisonExcel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white rounded text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Excel
              </button>
            </div>
          </div>

          {comparison.warnings.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
              {comparison.warnings.join(' ')}
            </div>
          )}

          {/* Cross-Sheet Recovery Comparison Chart (Compatible Units Only) */}
          {comparisonChartTable && (
            <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col items-center gap-2 overflow-x-auto">
              <ScientificPlotSvg
                table={comparisonChartTable}
                plotKind="bar"
                xCol="Worksheet"
                yCol="Mean_Response"
                errorCol="SD"
                settings={applyPresetToChartSettings(
                  createDefaultSciPlotSettings({
                    width: 720,
                    height: 340,
                    title: tx('Mean Response Comparison Across Compatible Worksheets', 'مقایسه میانگین پاسخ در میان برگه‌های هم‌واحد'),
                    errorBarMode: 'column',
                    showErrorBars: true,
                    xAxis: { ...createDefaultSciPlotSettings().xAxis, title: 'Worksheet', mode: 'categorical', rotationDeg: comparisonChartTable.rows.length >= 5 ? -25 : 0 },
                    yAxis: { ...createDefaultSciPlotSettings().yAxis, title: 'Mean Response', unit: comparisonChartUnit, useRecoveryDefaultRange: false },
                  }),
                  activeDefaultPreset.id === REF_PUBLICATION_PRESET_ID
                    ? { ...activeDefaultPreset, settings: { ...activeDefaultPreset.settings, barFillColor: activeDefaultPreset.settings.categoricalBarFillColor || '#E87575' } }
                    : activeDefaultPreset
                )}
              />
              {excludedIncompatibleSheets.length > 0 && (
                <div className="w-full text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded px-3 py-1.5">
                  {tx('Excluded from shared-unit chart to prevent mixing incompatible units: ', 'برای جلوگیری از ترکیب واحدهای ناسازگار از نمودار مشترک حذف شد: ')}
                  <strong>{excludedIncompatibleSheets.join(', ')}</strong>
                </div>
              )}
            </div>
          )}

          {/* Recovery Comparison Table */}
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 font-semibold text-xs text-slate-800">
              {tx('Response / Recovery Comparison Across Worksheets', 'مقایسه پاسخ / بازیابی در میان برگه‌ها')}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Worksheet</th>
                    <th className="px-3 py-2 text-left">Response Column</th>
                    <th className="px-3 py-2 text-left">Unit</th>
                    <th className="px-3 py-2 text-right">n</th>
                    <th className="px-3 py-2 text-right">Mean</th>
                    <th className="px-3 py-2 text-right">Median</th>
                    <th className="px-3 py-2 text-right">SD</th>
                    <th className="px-3 py-2 text-right">Min</th>
                    <th className="px-3 py-2 text-right">Max</th>
                    <th className="px-3 py-2 text-right">CV%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparison.recoveryComparison.map((r) => {
                    const f = (v: number | null) => (v !== null && Number.isFinite(v) ? v.toFixed(2) : '—');
                    return (
                      <tr key={r.sheetId}>
                        <td className="px-3 py-2 font-medium text-slate-900">{r.sheetName}</td>
                        <td className="px-3 py-2">{r.responseCol}</td>
                        <td className="px-3 py-2">{r.unit || '—'}</td>
                        <td className="px-3 py-2 text-right">{r.n}</td>
                        <td className="px-3 py-2 text-right">{f(r.mean)}</td>
                        <td className="px-3 py-2 text-right">{f(r.median)}</td>
                        <td className="px-3 py-2 text-right">{f(r.sd)}</td>
                        <td className="px-3 py-2 text-right">{f(r.min)}</td>
                        <td className="px-3 py-2 text-right">{f(r.max)}</td>
                        <td className="px-3 py-2 text-right">{f(r.cvPct)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Compatibility Audit & Manual Column Mapping Override */}
          {comparison.compatibilityChecks.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 font-semibold text-xs text-slate-800">
                {tx('Pairwise Compatibility Audit (Unit & Type Guard)', 'بررسی سازگاری جفتی برگه‌ها (واحد و نوع داده)')}
              </div>
              <div className="overflow-x-auto max-h-[300px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left">Sheet A</th>
                      <th className="px-3 py-2 text-left">Sheet B</th>
                      <th className="px-3 py-2 text-left">Status</th>
                      <th className="px-3 py-2 text-right">Score</th>
                      <th className="px-3 py-2 text-left">Notes & Unit Checks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparison.compatibilityChecks.map((cc, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-medium">{cc.sheetAName}</td>
                        <td className="px-3 py-2 font-medium">{cc.sheetBName}</td>
                        <td className="px-3 py-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${cc.compatible ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
                            {cc.compatible ? 'COMPATIBLE' : 'REVIEW'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{cc.score}%</td>
                        <td className="px-3 py-2 text-[11px] text-slate-600">
                          {cc.unitMismatches.length > 0 ? (
                            <span className="text-red-700 font-medium">{cc.unitMismatches.join(' | ')}</span>
                          ) : (
                            cc.experimentalContextNote
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Manual Mapping Override */}
              <div className="p-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700">{tx('Manual Column Alias:', 'هم‌نام‌سازی دستی ستون:')}</span>
                <select value={mapSheetId} onChange={(e) => setMapSheetId(e.target.value)} className="border border-slate-300 rounded px-2 py-1 bg-white">
                  <option value="">Select sheet</option>
                  {study.tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <select value={mapColName} onChange={(e) => setMapColName(e.target.value)} className="border border-slate-300 rounded px-2 py-1 bg-white">
                  <option value="">Select column</option>
                  {(study.tables.find((t) => t.id === mapSheetId)?.columns ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <input value={mapCanonical} onChange={(e) => setMapCanonical(e.target.value)} placeholder="Canonical name (e.g. Recovery (%))" className="border border-slate-300 rounded px-2 py-1 bg-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!mapSheetId || !mapColName || !mapCanonical.trim()) return;
                    setManualMapping((prev) => ({
                      ...prev,
                      [mapSheetId]: { ...(prev[mapSheetId] ?? {}), [mapColName]: mapCanonical.trim() },
                    }));
                    setMapCanonical('');
                    notify(tx('Applied manual column alias for cross-sheet comparison.', 'هم‌نام‌سازی دستی اعمال شد.'));
                  }}
                  className="px-2.5 py-1 bg-slate-900 text-white rounded font-medium"
                >
                  Apply
                </button>
              </div>
            </div>
          )}

          {/* Membrane Formulation Comparison Matrix */}
          {comparison.membraneComparison.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 font-semibold text-xs text-slate-800">
                {tx('Membrane Formulation Comparison Matrix', 'ماتریس مقایسه فرمولاسیون غشاها')}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-left">Formulation</th>
                      <th className="px-3 py-2 text-left">Worksheets Present</th>
                      <th className="px-3 py-2 text-left">Mean ± SD (n) per Worksheet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparison.membraneComparison.map((m) => (
                      <tr key={m.formulation}>
                        <td className="px-3 py-2 font-medium">{m.formulation}</td>
                        <td className="px-3 py-2 text-slate-600">{m.sheetsPresent.join(', ')}</td>
                        <td className="px-3 py-2">
                          {m.sheetsPresent.map((s) => `${s}: ${m.perSheetMean[s].toFixed(2)}${m.perSheetSd[s] !== null ? ` ± ${m.perSheetSd[s]!.toFixed(2)}` : ''} (n=${m.perSheetN[s]})`).join(' · ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 4: MULTI-PANEL FIGURE COMPOSER ================= */}
      {tab === 'multipanel' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-md p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {LAYOUT_PRESETS.map((lp) => (
                  <button
                    key={lp.id}
                    type="button"
                    onClick={() => setMpConfig((prev) => ({ ...prev, layout: lp.id, cols: lp.cols, rows: lp.rows }))}
                    className={`px-2.5 py-1 rounded text-xs border font-medium ${
                      mpConfig.layout === lp.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {lp.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => buildPresetFromRealSheets('1x3')}
                  className="px-2.5 py-1 rounded text-xs border border-blue-300 bg-blue-50 text-blue-900 font-medium hover:bg-blue-100"
                >
                  {tx('Auto 1×3 Figure', 'ساخت خودکار ۱×۳')}
                </button>
                <button
                  type="button"
                  onClick={() => buildPresetFromRealSheets('2x2')}
                  className="px-2.5 py-1 rounded text-xs border border-blue-300 bg-blue-50 text-blue-900 font-medium hover:bg-blue-100"
                >
                  {tx('Auto 2×2 Figure', 'ساخت خودکار ۲×۲')}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(['svg', 'png300', 'png600', 'pdf'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={exportBusy || mpConfig.panels.length === 0}
                    onClick={() => exportMultiPanel(fmt)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 text-white rounded text-[11px] font-medium hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Download className="w-3 h-3" />
                    {fmt === 'png300' ? 'PNG 300' : fmt === 'png600' ? 'PNG 600' : fmt.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
              <input value={mpConfig.title} onChange={(e) => setMpConfig((p) => ({ ...p, title: e.target.value }))} placeholder="Figure title (optional)" className="col-span-2 border border-slate-300 rounded px-2 py-1" />
              <input value={mpConfig.sharedYTitle} onChange={(e) => setMpConfig((p) => ({ ...p, sharedYTitle: e.target.value }))} placeholder="Shared Y title (optional)" className="border border-slate-300 rounded px-2 py-1" />
              <input value={mpConfig.sharedXTitle} onChange={(e) => setMpConfig((p) => ({ ...p, sharedXTitle: e.target.value }))} placeholder="Shared X title (optional)" className="border border-slate-300 rounded px-2 py-1" />
              <select value={mpConfig.labelStyle} onChange={(e) => setMpConfig((p) => ({ ...p, labelStyle: e.target.value as MultiPanelFigureConfig['labelStyle'] }))} className="border border-slate-300 rounded px-2 py-1 bg-white">
                <option value="A)">Labels: A) B) C)</option>
                <option value="(a)">Labels: (a) (b) (c)</option>
                <option value="A">Labels: A B C</option>
                <option value="a)">Labels: a) b) c)</option>
              </select>
              <select value={mpConfig.colorScheme} onChange={(e) => setMpConfig((p) => ({ ...p, colorScheme: e.target.value as SciColorScheme }))} className="border border-slate-300 rounded px-2 py-1 bg-white">
                <option value="grayscale">Grayscale</option>
                <option value="muted_red">Muted Red</option>
                <option value="monochrome">Monochrome</option>
                <option value="scientific_blue">Scientific Blue</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1">
                <span className="text-slate-500">Font:</span>
                <select value={mpConfig.fontFamily} onChange={(e) => setMpConfig((p) => ({ ...p, fontFamily: e.target.value as SciFontFamily }))} className="border border-slate-300 rounded px-1.5 py-0.5 bg-white">
                  <option value="times_new_roman">Times New Roman</option>
                  <option value="georgia">Georgia</option>
                  <option value="arial">Arial</option>
                  <option value="ibm_plex_sans">IBM Plex Sans</option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                <span className="text-slate-500">Panel W×H:</span>
                <input type="number" min={260} max={700} step={20} value={mpConfig.panelWidth} onChange={(e) => setMpConfig((p) => ({ ...p, panelWidth: Number(e.target.value) || 460 }))} className="w-16 border border-slate-300 rounded px-1.5 py-0.5 tabular-nums" />
                <span>×</span>
                <input type="number" min={200} max={550} step={20} value={mpConfig.panelHeight} onChange={(e) => setMpConfig((p) => ({ ...p, panelHeight: Number(e.target.value) || 310 }))} className="w-16 border border-slate-300 rounded px-1.5 py-0.5 tabular-nums" />
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={mpConfig.unifiedLegend} onChange={(e) => setMpConfig((p) => ({ ...p, unifiedLegend: e.target.checked }))} />
                <span>{tx('Unified Legend', 'راهنمای یکپارچه')}</span>
              </label>
              <input value={mpConfig.caption} onChange={(e) => setMpConfig((p) => ({ ...p, caption: e.target.value }))} placeholder="Figure caption..." className="flex-1 min-w-[200px] border border-slate-300 rounded px-2 py-0.5" />
            </div>
          </div>

          {mpConfig.panels.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-md p-10 text-center space-y-3">
              <Layers className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-600">
                {tx(
                  'Click "Auto 1×3 Figure" or "Auto 2×2 Figure" to compose panels from your loaded worksheets, or add plots from the EME & Auto Plots tab.',
                  'برای ترکیب پنل‌ها از برگه‌های بارگذاری‌شده، روی «ساخت خودکار ۱×۳» یا «ساخت خودکار ۲×۲» کلیک کنید.'
                )}
              </p>
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-md p-4 overflow-x-auto flex justify-center">
                <MultiPanelComposerSvg config={mpConfig} tables={study.tables} svgRef={mpSvgRef} />
              </div>

              <div className="bg-white border border-slate-200 rounded-md p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-800">{tx('Panels Order & Overrides', 'ترتیب و تنظیمات پنل‌ها')}</div>
                {mpConfig.panels.map((p, idx) => (
                  <div key={p.id} className="flex flex-wrap items-center gap-2 text-xs border border-slate-200 rounded p-2 bg-slate-50">
                    <span className="font-bold font-serif w-7">{formatPanelTag(idx, mpConfig.labelStyle)}</span>
                    <select
                      value={p.tableId}
                      onChange={(e) => {
                        const t = study.tables.find((x) => x.id === e.target.value);
                        setMpConfig((prev) => ({
                          ...prev,
                          panels: prev.panels.map((item, i) =>
                            i === idx ? { ...item, tableId: e.target.value, xCol: t?.columns[0] || item.xCol, yCol: t?.columns[1] || item.yCol } : item
                          ),
                        }));
                      }}
                      className="border border-slate-300 rounded px-1.5 py-1 bg-white max-w-[160px]"
                    >
                      {study.tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                    <select
                      value={p.plotKind}
                      onChange={(e) => setMpConfig((prev) => ({ ...prev, panels: prev.panels.map((item, i) => (i === idx ? { ...item, plotKind: e.target.value as SciPlotKind } : item)) }))}
                      className="border border-slate-300 rounded px-1.5 py-1 bg-white"
                    >
                      {ALL_PLOT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                    </select>
                    <span className="text-slate-500">{p.yCol} vs {p.xCol}</span>
                    <div className="ml-auto flex items-center gap-1">
                      <button type="button" disabled={idx === 0} onClick={() => setMpConfig((prev) => {
                        const arr = [...prev.panels];
                        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                        return { ...prev, panels: arr };
                      })} className="p-1 border border-slate-300 rounded bg-white disabled:opacity-30"><ArrowUp className="w-3 h-3" /></button>
                      <button type="button" disabled={idx === mpConfig.panels.length - 1} onClick={() => setMpConfig((prev) => {
                        const arr = [...prev.panels];
                        [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
                        return { ...prev, panels: arr };
                      })} className="p-1 border border-slate-300 rounded bg-white disabled:opacity-30"><ArrowDown className="w-3 h-3" /></button>
                      <button type="button" onClick={() => setMpConfig((prev) => ({ ...prev, panels: prev.panels.filter((_, i) => i !== idx) }))} className="p-1 border border-red-200 text-red-700 rounded bg-white"><Trash2 className="w-3 h-3" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Hidden offscreen batch renderer for lossless multi-chart ZIP export */}
      {batchJob && (
        <div
          ref={batchContainerRef}
          aria-hidden="true"
          style={{ position: 'fixed', left: '-9999px', top: 0, pointerEvents: 'none', opacity: 0 }}
        >
          {batchJob.items.map((it, i) => (
            <ScientificPlotSvg
              key={i}
              table={it.table}
              plotKind={it.rec.plotKind}
              xCol={it.rec.xCol}
              yCol={it.rec.yCol}
              zCol={it.rec.zCol}
              groupCol={it.rec.groupCol}
              errorCol={it.rec.errorCol}
              settings={{
                ...(perChartOverrides[makeChartKey(it.table.id, it.rec.plotKind, it.rec.xCol, it.rec.yCol)] ??
                  buildSettingsWithPreset(
                    it.rec.defaultSettings,
                    activeDefaultPreset,
                    cleanAxisBaseTitle(it.rec.xCol),
                    it.rec.xUnit,
                    cleanAxisBaseTitle(it.rec.yCol),
                    it.rec.yUnit
                  )),
                title: it.rec.title,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};
