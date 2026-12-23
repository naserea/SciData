/**
 * Persistent Scientific Figure Style Preset Manager (Part 15).
 *
 * Factory Preset: "Reference Publication Style" (immutable, cannot be overwritten or deleted).
 * Persists user-created presets and global default preset ID in localStorage.
 * Supports two-level styling:
 *   Level 1: Global Default Preset (applied to every newly generated chart)
 *   Level 2: Individual Figure Customisation (never mutates global presets or sibling figures)
 */

import type { SciPlotSettings, SciStylePreset, SciStyleStore } from './types';

export const REF_PUBLICATION_PRESET_ID = 'ref_publication_style';
export const STYLE_STORE_STORAGE_KEY = 'veristat_sci_style_presets_v1';

/** Visual properties persisted inside a reusable style preset (excludes chart-specific titles/ranges). */
export const STYLE_VISUAL_KEYS = [
  'fontFamily',
  'titleFontSize',
  'axisTitleFontSize',
  'tickFontSize',
  'legendFontSize',
  'panelLabelFontSize',
  'dataLabelFontSize',
  'annotationFontSize',
  'boldTickLabels',
  'lineWidth',
  'lineStyle',
  'axisLineWidth',
  'tickLineWidth',
  'tickLength',
  'markerSize',
  'markerShape',
  'markerFillColor',
  'markerBorderColor',
  'markerBorderWidth',
  'barWidthRatio',
  'barBorderWidth',
  'colorScheme',
  'barFillColor',
  'categoricalBarFillColor',
  'barBorderColor',
  'seriesColors',
  'errorBarMode',
  'errorBarWidth',
  'errorBarCapSize',
  'showErrorBars',
  'showGrid',
  'showBorder',
  'fullBoxFrame',
  'backgroundColor',
  'legendPosition',
  'showDataLabels',
  'showIndividualPoints',
  'showScientificNotation',
  'multilineCategoryLabels',
] as const;

export const REFERENCE_PUBLICATION_STYLE_SETTINGS: Partial<SciPlotSettings> = {
  fontFamily: 'times_new_roman',
  titleFontSize: 16,
  axisTitleFontSize: 16,
  tickFontSize: 12,
  legendFontSize: 12,
  panelLabelFontSize: 18,
  dataLabelFontSize: 11,
  annotationFontSize: 11,
  boldTickLabels: true,
  lineWidth: 2.0,
  lineStyle: 'solid',
  axisLineWidth: 1.5,
  tickLineWidth: 1.5,
  tickLength: 5,
  markerSize: 8,
  markerShape: 'square',
  markerFillColor: '#E87575',
  markerBorderColor: '#000000',
  markerBorderWidth: 1.2,
  barWidthRatio: 0.55,
  barBorderWidth: 1.8,
  colorScheme: 'grayscale',
  barFillColor: '#A6A6A6',
  categoricalBarFillColor: '#E87575',
  barBorderColor: '#000000',
  seriesColors: ['#A6A6A6', '#E87575', '#4C78A8', '#7FA88A', '#595959', '#B85249', '#D9D9D9'],
  errorBarMode: 'sd',
  errorBarWidth: 1.8,
  errorBarCapSize: 6,
  showErrorBars: true,
  showGrid: false,
  showBorder: true,
  fullBoxFrame: true,
  backgroundColor: '#FFFFFF',
  legendPosition: 'top_right',
  showDataLabels: false,
  showIndividualPoints: false,
  showScientificNotation: false,
  multilineCategoryLabels: true,
  stylePresetId: REF_PUBLICATION_PRESET_ID,
};

export function createReferencePublicationPreset(): SciStylePreset {
  return {
    id: REF_PUBLICATION_PRESET_ID,
    name: 'Reference Publication Style',
    description:
      'Factory default reproducing both reference figures: Times New Roman Bold typography, pure white background, no gridlines, black axes (1.5 pt), grey single-series bars (#A6A6A6, 1.8 pt border), coral categorical bars (#E87575), black solid lines (2 pt) with coral square markers (8 pt).',
    isFactory: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    settings: {
      ...REFERENCE_PUBLICATION_STYLE_SETTINGS,
      seriesColors: [...(REFERENCE_PUBLICATION_STYLE_SETTINGS.seriesColors ?? [])],
    },
  };
}

export function extractVisualStyle(settings: SciPlotSettings): Partial<SciPlotSettings> {
  const out: Record<string, unknown> = {};
  for (const key of STYLE_VISUAL_KEYS) {
    const val = settings[key];
    out[key] = Array.isArray(val) ? [...val] : val;
  }
  return out as Partial<SciPlotSettings>;
}

/** Merge a preset's visual properties onto chart settings without wiping axis titles, units, or ranges. */
export function applyPresetToChartSettings(
  current: SciPlotSettings,
  preset: SciStylePreset
): SciPlotSettings {
  const visual = preset.settings;
  return {
    ...current,
    ...visual,
    seriesColors: visual.seriesColors ? [...visual.seriesColors] : [...current.seriesColors],
    // Preserve chart-specific titles, units, bounds, and labels
    width: current.width,
    height: current.height,
    title: current.title,
    caption: current.caption,
    panelLabel: current.panelLabel,
    xAxis: { ...current.xAxis },
    yAxis: { ...current.yAxis },
    stylePresetId: preset.id,
  };
}

function getSafeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadStyleStore(storage: Storage | null = getSafeStorage()): SciStyleStore {
  const factory = createReferencePublicationPreset();
  if (!storage) return { presets: [factory], defaultPresetId: factory.id };
  try {
    const raw = storage.getItem(STYLE_STORE_STORAGE_KEY);
    if (!raw) return { presets: [factory], defaultPresetId: factory.id };
    const parsed = JSON.parse(raw) as Partial<SciStyleStore>;
    const userPresets = Array.isArray(parsed.presets)
      ? parsed.presets.filter((p): p is SciStylePreset => Boolean(p && p.id && p.id !== REF_PUBLICATION_PRESET_ID && !p.isFactory))
      : [];
    const presets = [factory, ...userPresets];
    const hasDefault = presets.some((p) => p.id === parsed.defaultPresetId);
    return {
      presets,
      defaultPresetId: hasDefault ? parsed.defaultPresetId! : REF_PUBLICATION_PRESET_ID,
    };
  } catch {
    return { presets: [factory], defaultPresetId: factory.id };
  }
}

export function saveStyleStore(store: SciStyleStore, storage: Storage | null = getSafeStorage()): SciStyleStore {
  const factory = createReferencePublicationPreset();
  const userPresets = store.presets.filter((p) => p.id !== REF_PUBLICATION_PRESET_ID && !p.isFactory);
  const normalized: SciStyleStore = {
    presets: [factory, ...userPresets],
    defaultPresetId: [factory, ...userPresets].some((p) => p.id === store.defaultPresetId)
      ? store.defaultPresetId
      : REF_PUBLICATION_PRESET_ID,
  };
  try {
    storage?.setItem(STYLE_STORE_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function getActiveDefaultPreset(store: SciStyleStore): SciStylePreset {
  return store.presets.find((p) => p.id === store.defaultPresetId) ?? createReferencePublicationPreset();
}

export function saveNewStylePreset(
  store: SciStyleStore,
  name: string,
  settings: SciPlotSettings,
  description = '',
  storage: Storage | null = getSafeStorage()
): { store: SciStyleStore; preset: SciStylePreset } {
  const cleanName = name.trim() || 'Custom Style Preset';
  const now = new Date().toISOString();
  const preset: SciStylePreset = {
    id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    description: description.trim() || `Saved custom scientific figure style (${cleanName}).`,
    isFactory: false,
    createdAt: now,
    updatedAt: now,
    settings: extractVisualStyle(settings),
  };
  const next = saveStyleStore({ ...store, presets: [...store.presets, preset] }, storage);
  return { store: next, preset };
}

export function setGlobalDefaultPreset(
  store: SciStyleStore,
  presetId: string,
  storage: Storage | null = getSafeStorage()
): SciStyleStore {
  const exists = store.presets.some((p) => p.id === presetId);
  return saveStyleStore({ ...store, defaultPresetId: exists ? presetId : REF_PUBLICATION_PRESET_ID }, storage);
}

export function duplicateStylePreset(
  store: SciStyleStore,
  presetId: string,
  storage: Storage | null = getSafeStorage()
): { store: SciStyleStore; preset: SciStylePreset | null } {
  const source = store.presets.find((p) => p.id === presetId);
  if (!source) return { store, preset: null };
  const now = new Date().toISOString();
  const copy: SciStylePreset = {
    ...source,
    id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${source.name} (Copy)`,
    isFactory: false,
    createdAt: now,
    updatedAt: now,
    settings: {
      ...source.settings,
      seriesColors: source.settings.seriesColors ? [...source.settings.seriesColors] : undefined,
      stylePresetId: undefined,
    },
  };
  const next = saveStyleStore({ ...store, presets: [...store.presets, copy] }, storage);
  return { store: next, preset: copy };
}

export function renameStylePreset(
  store: SciStyleStore,
  presetId: string,
  newName: string,
  storage: Storage | null = getSafeStorage()
): SciStyleStore {
  const clean = newName.trim();
  if (!clean) return store;
  const presets = store.presets.map((p) =>
    p.id === presetId && !p.isFactory
      ? { ...p, name: clean, updatedAt: new Date().toISOString() }
      : p
  );
  return saveStyleStore({ ...store, presets }, storage);
}

export function deleteStylePreset(
  store: SciStyleStore,
  presetId: string,
  storage: Storage | null = getSafeStorage()
): SciStyleStore {
  // Factory Reference Publication Style can NEVER be deleted
  const presets = store.presets.filter((p) => p.isFactory || p.id !== presetId);
  const defaultPresetId = store.defaultPresetId === presetId ? REF_PUBLICATION_PRESET_ID : store.defaultPresetId;
  return saveStyleStore({ presets, defaultPresetId }, storage);
}

export function restoreFactoryDefaultStyle(
  store: SciStyleStore,
  storage: Storage | null = getSafeStorage()
): SciStyleStore {
  return saveStyleStore({ ...store, defaultPresetId: REF_PUBLICATION_PRESET_ID }, storage);
}
