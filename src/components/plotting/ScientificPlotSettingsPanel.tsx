import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, RotateCcw, Save, Star, Trash2 } from 'lucide-react';
import { SCI_COLOR_SCHEMES } from '../../core/plotting/parameterEngine';
import type {
  SciAxisScale,
  SciAxisSettings,
  SciColorScheme,
  SciErrorMode,
  SciFontFamily,
  SciLegendPos,
  SciLineStyle,
  SciMarkerShape,
  SciPlotSettings,
  SciStylePreset,
  SciStyleStore,
  SciTickFormat,
} from '../../core/plotting/types';
import { useI18n } from '../../core/i18n/I18nContext';

interface ScientificPlotSettingsPanelProps {
  settings: SciPlotSettings;
  onChange: (next: SciPlotSettings) => void;
  hasErrorColumn: boolean;
  styleStore: SciStyleStore;
  hasIndividualOverrides?: boolean;
  onSaveNewPreset: (name: string) => void;
  onSetDefaultPreset: (presetId: string) => void;
  onApplyPresetCurrent: (preset: SciStylePreset) => void;
  onApplyPresetWorksheet: (preset: SciStylePreset) => void;
  onApplyPresetWorkbook: (preset: SciStylePreset) => void;
  onApplyPresetAllNew: (preset: SciStylePreset) => void;
  onDuplicatePreset: (presetId: string) => void;
  onRenamePreset: (presetId: string, newName: string) => void;
  onDeletePreset: (presetId: string) => void;
  onRestoreFactoryDefaults: () => void;
  onResetCurrentChart?: () => void;
}

const SCHEME_KEYS: SciColorScheme[] = ['grayscale', 'muted_red', 'monochrome', 'scientific_blue', 'custom'];

export const ScientificPlotSettingsPanel: React.FC<ScientificPlotSettingsPanelProps> = ({
  settings,
  onChange,
  hasErrorColumn,
  styleStore,
  hasIndividualOverrides,
  onSaveNewPreset,
  onSetDefaultPreset,
  onApplyPresetCurrent,
  onApplyPresetWorksheet,
  onApplyPresetWorkbook,
  onApplyPresetAllNew,
  onDuplicatePreset,
  onRenamePreset,
  onDeletePreset,
  onRestoreFactoryDefaults,
  onResetCurrentChart,
}) => {
  const { tx } = useI18n();
  const [section, setSection] = useState<'presets' | 'axes' | 'style' | 'errors' | 'overlays'>('presets');
  const [newPresetName, setNewPresetName] = useState('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(styleStore.defaultPresetId);
  const [renameText, setRenameText] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const prevPresetIdsRef = useRef<string[]>(styleStore.presets.map((p) => p.id));

  useEffect(() => {
    const prevIds = new Set(prevPresetIdsRef.current);
    const added = styleStore.presets.find((p) => !prevIds.has(p.id));
    if (added) {
      setSelectedPresetId(added.id);
    } else if (!styleStore.presets.some((p) => p.id === selectedPresetId)) {
      setSelectedPresetId(styleStore.defaultPresetId);
    }
    prevPresetIdsRef.current = styleStore.presets.map((p) => p.id);
  }, [styleStore.presets, styleStore.defaultPresetId, selectedPresetId]);

  const selectedPreset =
    styleStore.presets.find((p) => p.id === selectedPresetId) ??
    styleStore.presets.find((p) => p.id === styleStore.defaultPresetId) ??
    styleStore.presets[0];

  const patch = (partial: Partial<SciPlotSettings>) => onChange({ ...settings, ...partial });
  const patchAxis = (which: 'xAxis' | 'yAxis', partial: Partial<SciAxisSettings>) =>
    onChange({ ...settings, [which]: { ...settings[which], ...partial } });

  const parseOptNum = (raw: string): number | null => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };

  const applyScheme = (key: SciColorScheme) => {
    const s = SCI_COLOR_SCHEMES[key];
    patch({
      colorScheme: key,
      barFillColor: s.fill,
      categoricalBarFillColor: s.series[1] ?? s.fill,
      markerFillColor: s.series[1] ?? s.fill,
      barBorderColor: s.border,
      seriesColors: [...s.series],
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-md flex flex-col overflow-hidden text-xs">
      {/* Sub-tabs */}
      <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-50">
        {(
          [
            ['presets', tx('Presets', 'قالب‌ها')],
            ['axes', tx('Axes', 'محورها')],
            ['style', tx('Style', 'ظاهر')],
            ['errors', tx('Errors', 'خطاها')],
            ['overlays', tx('Overlays', 'لایه‌ها')],
          ] as const
        ).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`px-1 py-2 font-medium transition-colors border-b-2 text-[11px] truncate ${
              section === id
                ? 'border-slate-900 text-slate-900 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="p-3 space-y-3 max-h-[560px] overflow-y-auto">
        {/* ================= PRESETS TAB (PART 15.2) ================= */}
        {section === 'presets' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                  {tx('Saved Style Presets', 'قالب‌های سبک ذخیره‌شده')}
                </span>
                {hasIndividualOverrides && onResetCurrentChart && (
                  <button
                    type="button"
                    onClick={onResetCurrentChart}
                    className="text-[10px] text-blue-700 hover:underline"
                  >
                    {tx('Reset Chart Override', 'حذف تغییر این نمودار')}
                  </button>
                )}
              </div>

              <div className="space-y-1">
                {styleStore.presets.map((p) => {
                  const isDefault = p.id === styleStore.defaultPresetId;
                  const isSelected = p.id === selectedPreset.id;
                  return (
                    <div
                      key={p.id}
                      data-preset-name={p.name}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedPresetId(p.id)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedPresetId(p.id); } }}
                      className={`p-2 rounded border cursor-pointer transition-colors ${
                        isSelected
                          ? 'border-slate-900 bg-slate-100'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-slate-900 truncate flex items-center gap-1">
                          {p.name}
                          {p.isFactory && (
                            <span className="text-[9px] uppercase px-1 py-0.5 rounded bg-slate-200 text-slate-700 font-medium">
                              Factory
                            </span>
                          )}
                        </div>
                        {isDefault && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-900 text-white font-semibold shrink-0">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            Default
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1">
                        <span className="w-3 h-3 border border-slate-800 inline-block" style={{ backgroundColor: p.settings.barFillColor || '#A6A6A6' }} title="Single-series bar" />
                        <span className="w-3 h-3 border border-slate-800 inline-block" style={{ backgroundColor: p.settings.categoricalBarFillColor || '#E87575' }} title="Categorical / marker fill" />
                        <span className="text-[10px] text-slate-500 ml-1">
                          Times New Roman · {p.settings.axisTitleFontSize ?? 16}pt / {p.settings.tickFontSize ?? 12}pt
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Preset Actions (All 10 required actions) */}
            {selectedPreset && (
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                  {tx('Apply Preset', 'اعمال قالب')} — <span className="normal-case">{selectedPreset.name}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onApplyPresetCurrent(selectedPreset)}
                    className="px-2 py-1.5 rounded bg-slate-900 text-white text-[11px] font-medium hover:bg-slate-800"
                  >
                    {tx('Apply to Current', 'اعمال روی فعلی')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetDefaultPreset(selectedPreset.id)}
                    className="px-2 py-1.5 rounded border border-slate-900 text-slate-900 bg-white text-[11px] font-medium hover:bg-slate-50"
                  >
                    {tx('Set as Default', 'تنظیم به پیش‌فرض')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPresetWorksheet(selectedPreset)}
                    className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 text-[10.5px] hover:bg-slate-50"
                  >
                    {tx('All in Worksheet', 'همه در این برگه')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPresetWorkbook(selectedPreset)}
                    className="px-2 py-1 rounded border border-slate-300 bg-white text-slate-700 text-[10.5px] hover:bg-slate-50"
                  >
                    {tx('All in Workbook', 'همه در کل کتاب')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPresetAllNew(selectedPreset)}
                    className="col-span-2 px-2 py-1 rounded border border-slate-300 bg-slate-50 text-slate-800 text-[10.5px] font-medium hover:bg-slate-100"
                  >
                    {tx('Apply to All New Charts (Persist Default)', 'اعمال روی همه نمودارهای جدید')}
                  </button>
                </div>

                {/* Manage selected preset */}
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  <button
                    type="button"
                    onClick={() => onDuplicatePreset(selectedPreset.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 bg-white text-[10.5px] hover:bg-slate-50"
                  >
                    <Copy className="w-3 h-3" />
                    {tx('Duplicate', 'کپی')}
                  </button>
                  {!selectedPreset.isFactory && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(selectedPreset.id);
                          setRenameText(selectedPreset.name);
                        }}
                        className="px-2 py-1 rounded border border-slate-300 bg-white text-[10.5px] hover:bg-slate-50"
                      >
                        {tx('Rename', 'تغییر نام')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeletePreset(selectedPreset.id);
                          setSelectedPresetId(styleStore.presets[0]?.id || 'ref_publication_style');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 text-red-700 bg-white text-[10.5px] hover:bg-red-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        {tx('Delete', 'حذف')}
                      </button>
                    </>
                  )}
                </div>

                {renamingId === selectedPreset.id && !selectedPreset.isFactory && (
                  <div className="flex gap-1 pt-1">
                    <input
                      type="text"
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      className="flex-1 border border-slate-300 rounded px-2 py-1 text-xs"
                      placeholder="New preset name"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (renameText.trim()) onRenamePreset(selectedPreset.id, renameText);
                        setRenamingId(null);
                      }}
                      className="px-2 py-1 bg-slate-900 text-white rounded"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Save Current Customised Appearance as New Preset */}
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                {tx('Save Current Style as New Preset', 'ذخیره ظاهر فعلی به عنوان قالب جدید')}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  placeholder={tx('e.g., My Journal Blue', 'مثلاً: قالب آبی ژورنال')}
                  className="flex-1 border border-slate-300 rounded px-2 py-1 text-xs"
                  aria-label="New style preset name"
                />
                <button
                  type="button"
                  onClick={() => {
                    const nm = newPresetName.trim();
                    if (!nm) return;
                    onSaveNewPreset(nm);
                    setNewPresetName('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 shrink-0"
                >
                  <Save className="w-3 h-3" />
                  {tx('Save', 'ذخیره')}
                </button>
              </div>
            </div>

            {/* Restore Factory Defaults */}
            <button
              type="button"
              onClick={() => {
                onRestoreFactoryDefaults();
                setSelectedPresetId('ref_publication_style');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 text-slate-800 text-[11px] font-medium hover:bg-slate-100"
            >
              <RotateCcw className="w-3 h-3" />
              {tx('Restore Factory Defaults (Reference Publication Style)', 'بازنشانی به پیش‌فرض کارخانه')}
            </button>
          </div>
        )}

        {/* ================= AXES TAB ================= */}
        {section === 'axes' && (
          <>
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                {tx('Figure Title & Panel Label', 'عنوان نمودار و برچسب پنل')}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={settings.title}
                  onChange={(e) => patch({ title: e.target.value })}
                  placeholder={tx('Optional title', 'عنوان اختیاری')}
                  className="col-span-2 border border-slate-300 rounded px-2 py-1 text-xs"
                />
                <input
                  type="text"
                  value={settings.panelLabel}
                  onChange={(e) => patch({ panelLabel: e.target.value })}
                  placeholder="A"
                  className="border border-slate-300 rounded px-2 py-1 text-xs font-serif"
                />
              </div>
            </div>

            {(['yAxis', 'xAxis'] as const).map((which) => {
              const ax = settings[which];
              const isY = which === 'yAxis';
              return (
                <div key={which} className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                    {isY ? tx('Y-Axis Scale & Label', 'مقیاس و برچسب محور Y') : tx('X-Axis Scale & Label', 'مقیاس و برچسب محور X')}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="col-span-2 block">
                      <span className="text-[10px] text-slate-500">{tx('Title', 'عنوان')}</span>
                      <input
                        type="text"
                        value={ax.title}
                        onChange={(e) => patchAxis(which, { title: e.target.value })}
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Unit', 'واحد')}</span>
                      <input
                        type="text"
                        value={ax.unit}
                        onChange={(e) => patchAxis(which, { unit: e.target.value })}
                        placeholder="%"
                        className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Min', 'کمینه')}</span>
                      <input
                        type="number"
                        step="any"
                        value={ax.min ?? ''}
                        onChange={(e) => patchAxis(which, { min: parseOptNum(e.target.value) })}
                        placeholder="auto"
                        className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums"
                        aria-label={`${isY ? 'Y' : 'X'} axis min`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Max', 'بیشینه')}</span>
                      <input
                        type="number"
                        step="any"
                        value={ax.max ?? ''}
                        onChange={(e) => patchAxis(which, { max: parseOptNum(e.target.value) })}
                        placeholder="auto"
                        className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums"
                        aria-label={`${isY ? 'Y' : 'X'} axis max`}
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Step', 'گام تیک')}</span>
                      <input
                        type="number"
                        step="any"
                        value={ax.tickInterval ?? ''}
                        onChange={(e) => patchAxis(which, { tickInterval: parseOptNum(e.target.value) })}
                        placeholder="auto"
                        className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Scale', 'مقیاس')}</span>
                      <select
                        value={ax.scale}
                        onChange={(e) => patchAxis(which, { scale: e.target.value as SciAxisScale })}
                        className="w-full border border-slate-300 rounded px-1 py-1 text-xs bg-white"
                      >
                        <option value="linear">Linear</option>
                        <option value="log10">Log10</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Format', 'قالب عدد')}</span>
                      <select
                        value={ax.format}
                        onChange={(e) => patchAxis(which, { format: e.target.value as SciTickFormat })}
                        className="w-full border border-slate-300 rounded px-1 py-1 text-xs bg-white"
                      >
                        <option value="auto">Auto</option>
                        <option value="fixed">Fixed</option>
                        <option value="scientific">Sci (1e)</option>
                        <option value="percent">Percent</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-slate-500">{tx('Decimals', 'اعشار')}</span>
                      <input
                        type="number"
                        min={0}
                        max={5}
                        value={ax.precision}
                        onChange={(e) => patchAxis(which, { precision: Math.max(0, Math.min(5, Number(e.target.value) || 0)) })}
                        className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums"
                      />
                    </label>
                  </div>
                  {!isY ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="block">
                        <span className="text-[10px] text-slate-500">{tx('X Mode', 'حالت X')}</span>
                        <select
                          value={ax.mode}
                          onChange={(e) => patchAxis(which, { mode: e.target.value as SciAxisSettings['mode'] })}
                          className="w-full border border-slate-300 rounded px-1 py-1 text-xs bg-white"
                        >
                          <option value="auto">Auto</option>
                          <option value="numeric">Numeric</option>
                          <option value="categorical">Categorical</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-slate-500">{tx('Label Rotation °', 'چرخش برچسب')}</span>
                        <input
                          type="number"
                          min={-90}
                          max={90}
                          step={5}
                          value={ax.rotationDeg}
                          onChange={(e) => patchAxis(which, { rotationDeg: Number(e.target.value) || 0 })}
                          className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums"
                        />
                      </label>
                    </div>
                  ) : (
                    <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ax.useRecoveryDefaultRange}
                        onChange={(e) => patchAxis('yAxis', { useRecoveryDefaultRange: e.target.checked })}
                      />
                      <span>{tx('Optional: Force 0–100% range (off by default — auto data limits)', 'اختیاری: بازه ۰–۱۰۰٪ (پیش‌فرض خاموش — حدود خودکار)')}</span>
                    </label>
                  )}
                </div>
              );
            })}
          </>
        )}

        {/* ================= STYLE TAB ================= */}
        {section === 'style' && (
          <>
            <div className="space-y-1.5">
              <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                {tx('Scientific Colour Scheme', 'طرح رنگ علمی')}
              </div>
              <div className="grid grid-cols-1 gap-1">
                {SCHEME_KEYS.map((key) => {
                  const s = SCI_COLOR_SCHEMES[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyScheme(key)}
                      className={`flex items-center justify-between px-2 py-1.5 rounded border text-left transition-colors ${
                        settings.colorScheme === key
                          ? 'border-slate-900 bg-slate-100 font-semibold'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span>{s.label}</span>
                      <span className="flex items-center gap-0.5">
                        {s.series.slice(0, 4).map((hex, i) => (
                          <span
                            key={i}
                            className="w-3 h-3 border border-slate-700 inline-block"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200">
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Bar Fill (Single)', 'پرکردن ستون')}</span>
                <input
                  type="color"
                  value={settings.barFillColor}
                  onChange={(e) => patch({ barFillColor: e.target.value, colorScheme: 'custom' })}
                  className="w-full h-7 border border-slate-300 rounded cursor-pointer"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Border / Outline', 'حاشیه')}</span>
                <input
                  type="color"
                  value={settings.barBorderColor}
                  onChange={(e) => patch({ barBorderColor: e.target.value })}
                  className="w-full h-7 border border-slate-300 rounded cursor-pointer"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Marker Fill (Line)', 'رنگ نشانگر')}</span>
                <input
                  type="color"
                  value={settings.markerFillColor}
                  onChange={(e) => patch({ markerFillColor: e.target.value })}
                  className="w-full h-7 border border-slate-300 rounded cursor-pointer"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Marker Border', 'حاشیه نشانگر')}</span>
                <input
                  type="color"
                  value={settings.markerBorderColor}
                  onChange={(e) => patch({ markerBorderColor: e.target.value })}
                  className="w-full h-7 border border-slate-300 rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-200">
              <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                {tx('Typography (Reference: Times New Roman)', 'تایپوگرافی (پیش‌فرض: Times New Roman)')}
              </div>
              <select
                value={settings.fontFamily}
                onChange={(e) => patch({ fontFamily: e.target.value as SciFontFamily })}
                className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
              >
                <option value="times_new_roman">Times New Roman (Reference Default)</option>
                <option value="georgia">Georgia Serif</option>
                <option value="arial">Arial / Helvetica</option>
                <option value="ibm_plex_sans">IBM Plex Sans</option>
                <option value="ibm_plex_mono">IBM Plex Mono</option>
              </select>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Title pt', 'عنوان')}</span>
                  <input type="number" min={10} max={24} value={settings.titleFontSize} onChange={(e) => patch({ titleFontSize: Number(e.target.value) || 16 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Axis pt', 'محور')}</span>
                  <input type="number" min={10} max={24} value={settings.axisTitleFontSize} onChange={(e) => patch({ axisTitleFontSize: Number(e.target.value) || 16 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Tick pt', 'تیک')}</span>
                  <input type="number" min={8} max={18} value={settings.tickFontSize} onChange={(e) => patch({ tickFontSize: Number(e.target.value) || 12 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Legend pt', 'راهنما')}</span>
                  <input type="number" min={8} max={18} value={settings.legendFontSize} onChange={(e) => patch({ legendFontSize: Number(e.target.value) || 12 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Panel pt', 'پنل')}</span>
                  <input type="number" min={10} max={26} value={settings.panelLabelFontSize} onChange={(e) => patch({ panelLabelFontSize: Number(e.target.value) || 18 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Data pt', 'داده')}</span>
                  <input type="number" min={8} max={16} value={settings.dataLabelFontSize} onChange={(e) => patch({ dataLabelFontSize: Number(e.target.value) || 11 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                <input type="checkbox" checked={settings.boldTickLabels} onChange={(e) => patch({ boldTickLabels: e.target.checked })} />
                <span>{tx('Bold Tick Labels', 'برچسب تیک‌ها ضخیم (Bold)')}</span>
              </label>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-200">
              <div className="font-semibold text-slate-800 uppercase tracking-wide text-[10px]">
                {tx('Dimensions & Geometry', 'ابعاد و هندسه')}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Width (px)', 'عرض')}</span>
                  <input type="number" min={360} max={1400} step={20} value={settings.width} onChange={(e) => patch({ width: Number(e.target.value) || 680 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Height (px)', 'ارتفاع')}</span>
                  <input type="number" min={240} max={1000} step={20} value={settings.height} onChange={(e) => patch({ height: Number(e.target.value) || 440 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Line pt', 'خط')}</span>
                  <input type="number" min={0.5} max={5} step={0.25} value={settings.lineWidth} onChange={(e) => patch({ lineWidth: Number(e.target.value) || 2 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Axis pt', 'محور')}</span>
                  <input type="number" min={0.5} max={4} step={0.1} value={settings.axisLineWidth} onChange={(e) => patch({ axisLineWidth: Number(e.target.value) || 1.5 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Tick pt', 'تیک')}</span>
                  <input type="number" min={0.5} max={4} step={0.1} value={settings.tickLineWidth} onChange={(e) => patch({ tickLineWidth: Number(e.target.value) || 1.5 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Bar W', 'عرض ستون')}</span>
                  <input type="number" min={0.25} max={0.9} step={0.05} value={settings.barWidthRatio} onChange={(e) => patch({ barWidthRatio: Number(e.target.value) || 0.55 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Bar Bdr', 'حاشیه ستون')}</span>
                  <input type="number" min={0.5} max={4} step={0.1} value={settings.barBorderWidth} onChange={(e) => patch({ barBorderWidth: Number(e.target.value) || 1.8 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Marker pt', 'نشانگر')}</span>
                  <input type="number" min={3} max={16} step={0.5} value={settings.markerSize} onChange={(e) => patch({ markerSize: Number(e.target.value) || 8 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Marker Shape', 'شکل نشانگر')}</span>
                  <select value={settings.markerShape} onChange={(e) => patch({ markerShape: e.target.value as SciMarkerShape })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white">
                    <option value="square">Square ■ (Default)</option>
                    <option value="circle">Circle ●</option>
                    <option value="triangle">Triangle ▲</option>
                    <option value="diamond">Diamond ◆</option>
                    <option value="cross">Cross ×</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-500">{tx('Line Style', 'سبک خط')}</span>
                  <select value={settings.lineStyle} onChange={(e) => patch({ lineStyle: e.target.value as SciLineStyle })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white">
                    <option value="solid">Solid ───</option>
                    <option value="dashed">Dashed ─ ─ ─</option>
                    <option value="dotted">Dotted · · ·</option>
                  </select>
                </label>
              </div>
            </div>
          </>
        )}

        {/* ================= ERRORS TAB ================= */}
        {section === 'errors' && (
          <div className="space-y-2.5">
            <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
              <input type="checkbox" checked={settings.showErrorBars} onChange={(e) => patch({ showErrorBars: e.target.checked })} />
              <span>{tx('Display Scientific Error Bars', 'نمایش میله‌های خطای علمی')}</span>
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-500">{tx('Error Bar Metric', 'معیار میله خطا')}</span>
              <select value={settings.errorBarMode} onChange={(e) => patch({ errorBarMode: e.target.value as SciErrorMode })} className="w-full border border-slate-300 rounded px-2 py-1.5 text-xs bg-white">
                <option value="sd">Standard Deviation (SD)</option>
                <option value="sem">Standard Error of Mean (SEM)</option>
                <option value="ci95">95% Confidence Interval (t-based)</option>
                <option value="column" disabled={!hasErrorColumn}>
                  User-Provided Error Column {!hasErrorColumn ? '(none detected)' : ''}
                </option>
                <option value="none">None</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Line Width (pt)', 'ضخامت خط')}</span>
                <input type="number" min={0.6} max={4} step={0.1} value={settings.errorBarWidth} onChange={(e) => patch({ errorBarWidth: Number(e.target.value) || 1.8 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Cap Half-Width (px)', 'اندازه کلاهک')}</span>
                <input type="number" min={2} max={14} step={1} value={settings.errorBarCapSize} onChange={(e) => patch({ errorBarCapSize: Number(e.target.value) || 6 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs tabular-nums" />
              </label>
            </div>
            <div className="p-2 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
              {tx(
                'Integrity policy: SD, SEM, and 95% CI are only calculated when true replicate measurements (n ≥ 2) exist. Single measurements (n = 1) never display fabricated error bars.',
                'سیاست صحت علمی: SD، SEM و فاصله اطمینان ۹۵٪ تنها زمانی محاسبه می‌شوند که تکرار واقعی (n ≥ 2) وجود داشته باشد.'
              )}
            </div>
          </div>
        )}

        {/* ================= OVERLAYS TAB ================= */}
        {section === 'overlays' && (
          <div className="space-y-2">
            {(
              [
                ['fullBoxFrame', tx('4-Sided Black Frame', 'قاب چهارطرفه مشکی')],
                ['showGrid', tx('Subtle Gridlines', 'خطوط شبکه ظریف')],
                ['showDataLabels', tx('Numeric Data Labels', 'برچسب عددی داده‌ها')],
                ['showIndividualPoints', tx('Overlay Raw Replicate Points', 'نمایش نقاط تکرار خام')],
                ['multilineCategoryLabels', tx('Multiline Category Labels (split /)', 'برچسب چندخطی دسته‌ها')],
                ['sortNumericX', tx('Sort X in Numeric Order', 'مرتب‌سازی عددی محور X')],
                ['showScientificNotation', tx('Scientific Notation for Large/Small', 'نماد علمی برای اعداد')],
                ['showTrendLine', tx('Regression Trendline', 'خط روند رگرسیون')],
                ['showTrendEquation', tx('Display Equation & R²', 'نمایش معادله و R²')],
              ] as const
            ).map(([key, lbl]) => (
              <label key={key} className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                <input type="checkbox" checked={Boolean(settings[key])} onChange={(e) => patch({ [key]: e.target.checked })} />
                <span>{lbl}</span>
              </label>
            ))}

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200">
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Trend Order', 'مرتبه روند')}</span>
                <select value={settings.trendOrder} onChange={(e) => patch({ trendOrder: Number(e.target.value) as 1 | 2 })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white">
                  <option value={1}>Linear (1st)</option>
                  <option value={2}>Quadratic (2nd)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500">{tx('Legend Position', 'جایگاه راهنما')}</span>
                <select value={settings.legendPosition} onChange={(e) => patch({ legendPosition: e.target.value as SciLegendPos })} className="w-full border border-slate-300 rounded px-1.5 py-1 text-xs bg-white">
                  <option value="top_right">Top Right</option>
                  <option value="top_left">Top Left</option>
                  <option value="bottom_right">Bottom Right</option>
                  <option value="bottom_left">Bottom Left</option>
                  <option value="bottom">Bottom</option>
                  <option value="outside_right">Outside Right</option>
                  <option value="none">Hidden</option>
                </select>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
