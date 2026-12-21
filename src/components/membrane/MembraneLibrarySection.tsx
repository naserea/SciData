import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  GitCompare,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DataTableAsset } from '../../core/types';
import type {
  CustomMembraneFamily,
  DesConstituentEntry,
  MembraneConstituent,
  MembraneFormulation,
  MembraneLibraryStore,
} from '../../core/membrane/types';
import {
  checkFormulationConstraint,
  duplicateFormulation,
  formatDesMolarRatio,
  isDesMolarRatioComplete,
  parseMembraneMetadataRows,
  resetPredefinedMembranes,
  serializeMembranesToCsv,
} from '../../core/membrane/membraneLibrary';
import { parseCsvBytesToTables } from '../../core/ingest/csvParser';
import { parseExcelBytesToTables } from '../../core/ingest/excelParser';
import { useI18n } from '../../core/i18n/I18nContext';

interface MembraneLibrarySectionProps {
  library: MembraneLibraryStore;
  onUpdateLibrary: (next: MembraneLibraryStore) => void;
  selectedMembraneId?: string;
  onSelectMembrane: (id: string) => void;
  tables: DataTableAsset[];
  onNotify: (msg: string) => void;
}

function downloadTextBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function createBlankFormulation(existing: MembraneFormulation[], isDes: boolean): MembraneFormulation {
  const now = new Date().toISOString();
  const prefix = isDes ? 'DES' : 'M';
  let idx = existing.filter((e) => e.isDesSystem === isDes).length + (isDes ? 4 : 1);
  let id = isDes ? `${prefix}${idx}` : `${prefix}${String(idx).padStart(2, '0')}`;
  const used = new Set(existing.map((e) => e.id.toLowerCase()));
  while (used.has(id.toLowerCase())) {
    idx++;
    id = isDes ? `${prefix}${idx}` : `${prefix}${String(idx).padStart(2, '0')}`;
  }
  return {
    id,
    name: isDes ? id : `${id}_Custom`,
    family: isDes ? 'des_modified' : 'polymer_modified',
    isPredefined: false,
    isDesSystem: isDes,
    baseMatrix: '',
    baseMatrixPercentage: null,
    baseMatrixUnit: '% w/v',
    constituents: isDes
      ? [
          { id: `${id}_c1`, name: 'Choline Chloride (ChCl)', role: 'hba', concentration: null, concentrationUnit: '% w/v', percentage: null, percentageBasis: '% w/w' },
          { id: `${id}_c2`, name: '', role: 'hbd', concentration: null, concentrationUnit: '% w/v', percentage: null, percentageBasis: '% w/w' },
        ]
      : [
          { id: `${id}_c1`, name: 'AG', role: 'base_matrix', concentration: null, concentrationUnit: '% w/v', percentage: null, percentageBasis: '% w/w' },
        ],
    desSpec: isDes
      ? {
          desCode: id,
          constituents: [
            { id: `${id}_d1`, name: 'Choline Chloride (ChCl)', role: 'HBA', molarPart: null },
            { id: `${id}_d2`, name: '', role: 'HBD', molarPart: null },
          ],
          molarRatioConfigured: false,
          molarRatioNote: 'Enter exact experimental molar ratio (not assumed).',
          preparationConditions: '',
          desConcentration: null,
          desConcentrationUnit: '% w/v',
          desPercentageInMembrane: null,
        }
      : undefined,
    totalMembraneConcentration: null,
    totalMembraneUnit: '% w/v',
    preparationMethod: '',
    preparationDate: '',
    notes: '',
    associatedAnalyte: '',
    color: isDes ? '#2d8b8b' : '#c98a4b',
    createdAt: now,
    updatedAt: now,
  };
}

export const MembraneLibrarySection: React.FC<MembraneLibrarySectionProps> = ({
  library,
  onUpdateLibrary,
  selectedMembraneId,
  onSelectMembrane,
  tables,
  onNotify,
}) => {
  const { tx } = useI18n();
  const [familyFilter, setFamilyFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<MembraneFormulation | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [showNewFamily, setShowNewFamily] = useState(false);
  const [newFamName, setNewFamName] = useState('');
  const [newFamColor, setNewFamColor] = useState('#5a7d9a');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const familyMap = useMemo(() => {
    const m = new Map<string, CustomMembraneFamily>();
    for (const f of library.families) m.set(f.id, f);
    return m;
  }, [library.families]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return library.formulations.filter((f) => {
      if (familyFilter === 'gel_all' && !['gel_ag', 'gel_ag_st', 'gel_ag_pa'].includes(f.family)) return false;
      else if (familyFilter === 'des_only' && !f.isDesSystem) return false;
      else if (familyFilter !== 'all' && familyFilter !== 'gel_all' && familyFilter !== 'des_only' && f.family !== familyFilter) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q) ||
        f.baseMatrix.toLowerCase().includes(q) ||
        f.associatedAnalyte.toLowerCase().includes(q) ||
        f.constituents.some((c) => c.name.toLowerCase().includes(q))
      );
    });
  }, [library.formulations, familyFilter, search]);

  const gelCount = library.formulations.filter((f) => ['gel_ag', 'gel_ag_st', 'gel_ag_pa'].includes(f.family)).length;
  const desCount = library.formulations.filter((f) => f.isDesSystem).length;
  const customCount = library.formulations.filter((f) => !f.isPredefined).length;

  const openEditor = (item: MembraneFormulation, fresh: boolean) => {
    setEditing(JSON.parse(JSON.stringify(item)) as MembraneFormulation);
    setIsNew(fresh);
  };

  const saveEditing = () => {
    if (!editing) return;
    const cleanId = editing.id.trim();
    const cleanName = editing.name.trim();
    if (!cleanId || !cleanName) {
      onNotify(tx('Membrane ID and Name are required.', 'شناسه و نام غشا الزامی است.'));
      return;
    }
    const now = new Date().toISOString();
    const synced: MembraneFormulation = {
      ...editing,
      id: cleanId,
      name: cleanName,
      updatedAt: now,
      desSpec: editing.isDesSystem && editing.desSpec
        ? {
            ...editing.desSpec,
            molarRatioConfigured: editing.desSpec.constituents.length > 0 &&
              editing.desSpec.constituents.every((d) => d.molarPart !== null && Number.isFinite(d.molarPart) && d.molarPart > 0),
          }
        : undefined,
    };

    const exists = library.formulations.some((f) => f.id === synced.id);
    if (isNew && exists) {
      onNotify(tx(`Membrane ID "${synced.id}" already exists. Use a unique ID.`, `شناسه "${synced.id}" تکراری است.`));
      return;
    }
    const nextList = isNew
      ? [...library.formulations, synced]
      : library.formulations.map((f) => (f.id === synced.id ? synced : f));
    onUpdateLibrary({ ...library, formulations: nextList });
    setEditing(null);
    onNotify(tx(`Saved membrane formulation "${synced.name}".`, `فرمولاسیون غشا «${synced.name}» ذخیره شد.`));
  };

  const handleDuplicate = (src: MembraneFormulation) => {
    const copy = duplicateFormulation(src, library.formulations);
    onUpdateLibrary({ ...library, formulations: [...library.formulations, copy] });
    onNotify(tx(`Duplicated "${src.name}" as "${copy.name}".`, `فرمولاسیون «${src.name}» کپی شد.`));
  };

  const handleDelete = (item: MembraneFormulation) => {
    if (item.isPredefined) return;
    onUpdateLibrary({
      ...library,
      formulations: library.formulations.filter((f) => f.id !== item.id),
    });
    setCompareIds((prev) => prev.filter((id) => id !== item.id));
    onNotify(tx(`Removed custom formulation "${item.name}".`, `فرمولاسیون «${item.name}» حذف شد.`));
  };

  const handleCreateFamily = () => {
    const label = newFamName.trim();
    if (!label) return;
    const id = `fam_${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36).slice(-3)}`;
    onUpdateLibrary({
      ...library,
      families: [...library.families, { id, label, color: newFamColor, isPredefined: false }],
    });
    setNewFamName('');
    setShowNewFamily(false);
    onNotify(tx(`Added custom membrane family "${label}".`, `خانواده غشای «${label}» افزوده شد.`));
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let rawRows: Record<string, string | number | null | undefined>[] = [];
      if (/\.json$/i.test(file.name)) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.formulations) ? parsed.formulations : [];
        if (list.length > 0 && list[0].id && list[0].name && Array.isArray(list[0].constituents)) {
          const used = new Set(library.formulations.map((f) => f.id.toLowerCase()));
          const added = list.filter((x: MembraneFormulation) => !used.has(String(x.id).toLowerCase()));
          onUpdateLibrary({ ...library, formulations: [...library.formulations, ...added] });
          onNotify(tx(`Imported ${added.length} formulation(s) from JSON.`, `${added.length} فرمولاسیون از JSON وارد شد.`));
          return;
        }
        rawRows = list;
      } else if (/\.csv$|\.tsv$|\.txt$/i.test(file.name)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const tablesOut = parseCsvBytesToTables(bytes, file.name, 'mem_csv');
        rawRows = tablesOut[0]?.rows ?? [];
      } else {
        const buf = await file.arrayBuffer();
        const sheets = await parseExcelBytesToTables(buf, file.name, 'mem_imp');
        rawRows = sheets[0]?.rows ?? [];
      }
      const { imported, warnings } = parseMembraneMetadataRows(rawRows, library.formulations);
      if (imported.length > 0) {
        onUpdateLibrary({ ...library, formulations: [...library.formulations, ...imported] });
        onNotify(
          tx(
            `Imported ${imported.length} formulation(s)${warnings.length ? ` (${warnings.length} note)` : ''}.`,
            `${imported.length} فرمولاسیون وارد شد.`
          )
        );
      } else {
        onNotify(warnings[0] ?? tx('No valid membrane rows detected.', 'ردیف معتبری یافت نشد.'));
      }
    } catch (err) {
      onNotify(tx(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'خطا در ورود فایل.'));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  };

  const comparedItems = library.formulations.filter((f) => compareIds.includes(f.id));

  return (
    <div className="space-y-5">
      {/* Unboxed Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-md p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            {tx('Predefined & User-Defined Membrane Library', 'کتابخانه غشاهای از پیش تعریف‌شده و سفارشی')}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
            {tx(
              `${library.formulations.length} total formulations · ${gelCount} gel-based (M01–M12 verbatim) · ${desCount} DES systems (DES1 1:1:1, DES3 user-configurable) · ${customCount} custom`,
              `${library.formulations.length} فرمولاسیون کل · ${gelCount} ژلی (M01–M12 بدون تغییر) · ${desCount} سامانه DES · ${customCount} سفارشی`
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openEditor(createBlankFormulation(library.formulations, false), true)}
            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {tx('Add Membrane', 'افزودن غشا')}
          </button>
          <button
            type="button"
            onClick={() => openEditor(createBlankFormulation(library.formulations, true), true)}
            className="inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium px-3 py-1.5 rounded-md whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {tx('Add DES System', 'افزودن DES جدید')}
          </button>
          <button
            type="button"
            onClick={() => setShowNewFamily((v) => !v)}
            className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium px-2.5 py-1.5 rounded-md whitespace-nowrap"
          >
            {tx('+ Family', '+ خانواده')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.xlsx,.ods,.json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2.5 py-1.5 rounded-md whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {tx('Import', 'ورود')}
          </button>
          <button
            type="button"
            onClick={() => downloadTextBlob(serializeMembranesToCsv(library.formulations), 'veristat_membrane_library.csv', 'text/csv;charset=utf-8')}
            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2.5 py-1.5 rounded-md whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => downloadTextBlob(JSON.stringify(library, null, 2), 'veristat_membrane_library.json', 'application/json')}
            className="inline-flex items-center gap-1 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-2.5 py-1.5 rounded-md whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> JSON
          </button>
          <button
            type="button"
            onClick={() => {
              onUpdateLibrary(resetPredefinedMembranes(library));
              onNotify(tx('Restored predefined M01–M12, DES1, and DES3 defaults (custom entries kept).', 'مقادیر پیش‌فرض M01–M12 و DES1/DES3 بازیابی شد.'));
            }}
            title={tx('Reset predefined defaults while keeping custom entries', 'بازنشانی موارد پیش‌فرض با حفظ موارد سفارشی')}
            className="inline-flex items-center gap-1 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs px-2 py-1.5 rounded-md whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Add Custom Family Inline Bar */}
      {showNewFamily && (
        <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-medium text-slate-700">{tx('New Membrane Family:', 'خانواده غشای جدید:')}</span>
          <input
            type="text"
            value={newFamName}
            onChange={(e) => setNewFamName(e.target.value)}
            placeholder={tx('e.g., Hybrid Ionic Liquid Membranes', 'مثلاً غشاهای مایع یونی هیبریدی')}
            className="border border-slate-300 rounded px-2.5 py-1 bg-white text-xs w-64"
          />
          <label className="flex items-center gap-1.5">
            <span className="text-slate-600">{tx('Colour:', 'رنگ:')}</span>
            <input type="color" value={newFamColor} onChange={(e) => setNewFamColor(e.target.value)} className="w-7 h-6 border border-slate-300 rounded cursor-pointer" />
          </label>
          <button type="button" onClick={handleCreateFamily} className="bg-blue-700 text-white px-3 py-1 rounded text-xs font-medium">
            {tx('Create', 'ایجاد')}
          </button>
          <button type="button" onClick={() => setShowNewFamily(false)} className="text-slate-500 hover:text-slate-800 px-2 py-1">
            {tx('Cancel', 'انصراف')}
          </button>
        </div>
      )}

      {/* Quiet scientific reminder: 5 distinct composition parameters */}
      <div className="bg-slate-50 border border-slate-200 rounded-md px-4 py-2.5 text-[11.5px] text-slate-700 leading-relaxed">
        <strong>{tx('Scientific Nomenclature & Parameter Separation:', 'جداسازی علمی پارامترهای ترکیب:')}</strong>{' '}
        {tx(
          'Predefined abbreviations (AG, AA, CTAB, urea, ST, PA) are preserved verbatim without assumed expansion. DES molar ratio, DES concentration in the membrane, base gel/polymer matrix percentage, total membrane concentration, and individual additive concentrations are stored as strictly separate fields. No experimental performance data is fabricated.',
          'مخفف‌های از پیش تعریف‌شده (AG، AA، CTAB، urea، ST، PA) بدون بسط فرضی حفظ شده‌اند. نسبت مولی DES، غلظت DES در غشا، درصد ماتریس پایه، غلظت کل غشا و غلظت افزودنی‌ها به صورت کاملاً مجزا ثبت می‌شوند.'
        )}
      </div>

      {/* Filter Segmented Bar + Search + Compare */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-md text-xs">
          {[
            { id: 'all', label: tx(`All (${library.formulations.length})`, `همه (${library.formulations.length})`) },
            { id: 'gel_all', label: tx(`12 Gel Base (${gelCount})`, `غشاهای ژلی (${gelCount})`) },
            { id: 'des_only', label: tx(`DES Systems (${desCount})`, `سامانه‌های DES (${desCount})`) },
            ...library.families
              .filter((f) => !['des_modified'].includes(f.id))
              .map((f) => ({ id: f.id, label: f.label.replace(' Gel Membranes', '') })),
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setFamilyFilter(btn.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                familyFilter === btn.id
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx('Filter by ID, name, constituent…', 'جستجو با شناسه، نام یا جزء…')}
            className="border border-slate-300 rounded-md px-2.5 py-1.5 text-xs bg-white w-56"
          />
          {compareIds.length >= 2 && (
            <button
              type="button"
              onClick={() => setShowCompare((v) => !v)}
              className="inline-flex items-center gap-1.5 border border-blue-300 bg-blue-50 text-blue-800 text-xs font-medium px-2.5 py-1.5 rounded-md whitespace-nowrap"
            >
              <GitCompare className="w-3.5 h-3.5" />
              {tx(`Compare (${compareIds.length})`, `مقایسه (${compareIds.length})`)}
            </button>
          )}
        </div>
      </div>

      {/* Highlighted DES1 & DES3 Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {library.formulations
          .filter((f) => f.id === 'DES1' || f.id === 'DES3')
          .map((des) => {
            const complete = isDesMolarRatioComplete(des);
            return (
              <div key={des.id} className="bg-white border border-slate-200 rounded-md p-3.5 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="w-2.5 h-2.5 rounded-xs shrink-0 border border-slate-800" style={{ backgroundColor: des.color }} />
                    <span className="font-mono font-semibold text-slate-900">{des.name}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{tx('Predefined DES System', 'سامانه DES از پیش تعریف‌شده')}</span>
                  </div>
                  <div className="text-[11.5px] text-slate-700">
                    {des.desSpec?.constituents.map((c) => `${c.name} (${c.role})`).join(' + ')}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-600">
                    {tx('Molar ratio:', 'نسبت مولی:')}{' '}
                    <span className={complete ? 'font-semibold text-slate-900' : 'text-amber-700 font-medium'}>
                      {formatDesMolarRatio(des) === 'User-configurable (unspecified)'
                        ? tx('User-configurable (unspecified)', 'قابل تنظیم توسط کاربر (تعیین‌نشده)')
                        : formatDesMolarRatio(des)}
                    </span>
                    {des.desSpec?.desConcentration !== null && des.desSpec?.desConcentration !== undefined && (
                      <span> · {tx('DES conc.:', 'غلظت DES:')} {des.desSpec.desConcentration} {des.desSpec.desConcentrationUnit}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditor(des, false)}
                  className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-medium px-2.5 py-1 rounded shrink-0 whitespace-nowrap"
                >
                  {complete ? tx('Edit', 'ویرایش') : tx('Set Molar Ratio', 'تنظیم نسبت مولی')}
                </button>
              </div>
            );
          })}
      </div>

      {/* Main Formulation Table */}
      <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse tabular-nums">
            <thead className="bg-slate-50 border-b border-slate-200 font-mono text-[10.5px] text-slate-500">
              <tr>
                <th className="px-2.5 py-2 text-center w-8" title={tx('Select up to 4 to compare', 'انتخاب برای مقایسه')}>⇄</th>
                <th className="px-3 py-2 text-start">{tx('ID', 'شناسه')}</th>
                <th className="px-3 py-2 text-start">{tx('Membrane Formulation', 'فرمولاسیون غشا')}</th>
                <th className="px-3 py-2 text-start">{tx('Family', 'خانواده')}</th>
                <th className="px-3 py-2 text-start">{tx('Base Matrix (%)', 'ماتریس پایه (٪)')}</th>
                <th className="px-3 py-2 text-start">{tx('Total Conc.', 'غلظت کل')}</th>
                <th className="px-3 py-2 text-start">{tx('DES Molar Ratio / Conc.', 'نسبت مولی / غلظت DES')}</th>
                <th className="px-3 py-2 text-start">{tx('Constituents', 'اجزای شیمیایی')}</th>
                <th className="px-3 py-2 text-end">{tx('Actions', 'عملیات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((m) => {
                const isSelected = m.id === selectedMembraneId;
                const fam = familyMap.get(m.family);
                const constraint = checkFormulationConstraint(m);
                return (
                  <tr key={m.id} className={isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}>
                    <td className="px-2.5 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={compareIds.includes(m.id)}
                        onChange={() => toggleCompare(m.id)}
                        aria-label={`Compare ${m.name}`}
                        className="accent-blue-700 cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] font-semibold text-slate-900 whitespace-nowrap" data-ltr="true">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-xs me-1.5 align-middle border border-slate-800/80"
                        style={{ backgroundColor: m.color }}
                      />
                      {m.id}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap" data-ltr="true">
                      {m.name}
                      {isSelected && (
                        <span className="ms-1.5 text-[10px] font-mono text-blue-700 font-semibold">
                          · {tx('ACTIVE', 'فعال')}
                        </span>
                      )}
                      {constraint.status === 'violation' && (
                        <div className="text-[10px] text-rose-700 font-normal">Σ constraint mismatch</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-slate-600 whitespace-nowrap">
                      {fam ? fam.label.replace(' Gel Membranes', '').replace(' Membranes', '') : m.family}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap" data-ltr="true">
                      {m.baseMatrix || '—'}
                      {m.baseMatrixPercentage !== null && m.baseMatrixPercentage !== undefined
                        ? ` (${m.baseMatrixPercentage} ${m.baseMatrixUnit ?? ''})`
                        : ''}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap" data-ltr="true">
                      {m.totalMembraneConcentration !== null && m.totalMembraneConcentration !== undefined
                        ? `${m.totalMembraneConcentration} ${m.totalMembraneUnit ?? ''}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                      {m.isDesSystem && m.desSpec ? (
                        <div>
                          <span className={isDesMolarRatioComplete(m) ? 'text-slate-900 font-medium' : 'text-amber-700'}>
                            {formatDesMolarRatio(m) === 'User-configurable (unspecified)'
                              ? tx('User-configurable (unspecified)', 'قابل تنظیم توسط کاربر (تعیین‌نشده)')
                              : formatDesMolarRatio(m)}
                          </span>
                          {m.desSpec.desConcentration !== null && m.desSpec.desConcentration !== undefined && (
                            <span className="text-slate-500"> · {m.desSpec.desConcentration} {m.desSpec.desConcentrationUnit}</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-slate-600 max-w-[240px] truncate" title={m.constituents.map((c) => c.name).join(', ')}>
                      {m.constituents.map((c) => c.name).filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="px-3 py-2 text-end whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectMembrane(m.id)}
                          className={`px-2 py-1 rounded text-[10.5px] font-medium border transition-colors ${
                            isSelected
                              ? 'border-blue-700 bg-blue-700 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isSelected ? (
                            <span className="inline-flex items-center gap-0.5"><Check className="w-3 h-3" /> {tx('Selected', 'انتخاب‌شده')}</span>
                          ) : (
                            tx('Select', 'انتخاب')
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditor(m, false)}
                          aria-label={`Edit ${m.name}`}
                          className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(m)}
                          aria-label={`Duplicate ${m.name}`}
                          className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {!m.isPredefined && (
                          <button
                            type="button"
                            onClick={() => handleDelete(m)}
                            aria-label={`Delete ${m.name}`}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Side-by-side Formulation Metadata Comparison */}
      {showCompare && comparedItems.length >= 2 && (
        <section className="bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-900">
            <span>{tx('Side-by-Side Formulation Metadata Comparison', 'مقایسه کنار هم مشخصات فرمولاسیون')}</span>
            <button type="button" onClick={() => setShowCompare(false)} className="text-slate-500 hover:text-slate-800">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse tabular-nums">
              <thead className="border-b border-slate-200 text-[11px] bg-slate-50/50">
                <tr>
                  <th className="px-3 py-2 text-start text-slate-500 w-44">{tx('Parameter', 'پارامتر')}</th>
                  {comparedItems.map((m) => (
                    <th key={m.id} className="px-3 py-2 text-start font-semibold text-slate-900">
                      <span className="inline-block w-2.5 h-2.5 me-1.5 border border-slate-800" style={{ backgroundColor: m.color }} />
                      {m.id} — {m.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {[
                  { label: tx('Family', 'خانواده'), fn: (m: MembraneFormulation) => familyMap.get(m.family)?.label ?? m.family },
                  { label: tx('Base Gel / Polymer Matrix', 'ماتریس پایه'), fn: (m: MembraneFormulation) => m.baseMatrix || '—' },
                  { label: tx('Base Matrix %', 'درصد ماتریس پایه'), fn: (m: MembraneFormulation) => (m.baseMatrixPercentage ?? null) !== null ? `${m.baseMatrixPercentage} ${m.baseMatrixUnit ?? ''}` : '—' },
                  { label: tx('Total Membrane Conc.', 'غلظت کل غشا'), fn: (m: MembraneFormulation) => (m.totalMembraneConcentration ?? null) !== null ? `${m.totalMembraneConcentration} ${m.totalMembraneUnit ?? ''}` : '—' },
                  { label: tx('DES Molar Ratio (stoich.)', 'نسبت مولی DES'), fn: (m: MembraneFormulation) => m.isDesSystem ? formatDesMolarRatio(m) : 'Not a DES' },
                  { label: tx('DES Conc. in Membrane', 'غلظت DES در غشا'), fn: (m: MembraneFormulation) => m.desSpec?.desConcentration !== null && m.desSpec?.desConcentration !== undefined ? `${m.desSpec.desConcentration} ${m.desSpec.desConcentrationUnit ?? ''}` : '—' },
                  { label: tx('DES % in Final Membrane', 'درصد DES در غشای نهایی'), fn: (m: MembraneFormulation) => m.desSpec?.desPercentageInMembrane !== null && m.desSpec?.desPercentageInMembrane !== undefined ? `${m.desSpec.desPercentageInMembrane}%` : '—' },
                  { label: tx('Constituents', 'اجزا'), fn: (m: MembraneFormulation) => m.constituents.map((c) => c.name).join(', ') || '—' },
                  { label: tx('Preparation Method', 'روش آماده‌سازی'), fn: (m: MembraneFormulation) => m.preparationMethod || '—' },
                  { label: tx('Preparation Date', 'تاریخ آماده‌سازی'), fn: (m: MembraneFormulation) => m.preparationDate || '—' },
                  { label: tx('Associated Analyte', 'آنالیت مرتبط'), fn: (m: MembraneFormulation) => m.associatedAnalyte || '—' },
                  { label: tx('Notes', 'یادداشت‌ها'), fn: (m: MembraneFormulation) => m.notes || '—' },
                ].map((row) => (
                  <tr key={row.label}>
                    <td className="px-3 py-1.5 font-medium text-slate-600">{row.label}</td>
                    {comparedItems.map((m) => (
                      <td key={m.id} className="px-3 py-1.5 text-slate-800">{row.fn(m)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Structured Formulation Editor Dialog */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isNew ? 'Add Membrane Formulation' : `Edit ${editing.name}`}
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-md shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {isNew
                    ? tx('Register New Membrane Formulation', 'ثبت فرمولاسیون غشای جدید')
                    : tx(`Edit Formulation: ${editing.id} (${editing.name})`, `ویرایش فرمولاسیون: ${editing.id} (${editing.name})`)}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {tx(
                    'All five composition parameter types are stored independently — never treated as interchangeable.',
                    'هر پنج نوع پارامتر ترکیب به‌صورت مستقل ذخیره می‌شوند.'
                  )}
                </p>
              </div>
              <button type="button" onClick={() => setEditing(null)} aria-label="Close editor" className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* Identity */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">{tx('Membrane ID *', 'شناسه *')}</span>
                  <input
                    type="text"
                    value={editing.id}
                    disabled={!isNew && editing.isPredefined}
                    onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px] disabled:bg-slate-100"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-slate-700">{tx('Membrane Name *', 'نام غشا *')}</span>
                  <input
                    type="text"
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">{tx('Plot Colour', 'رنگ نمودار')}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={editing.color}
                      onChange={(e) => setEditing({ ...editing, color: e.target.value })}
                      className="w-9 h-8 border border-slate-300 rounded cursor-pointer"
                    />
                    <span className="font-mono text-[10.5px] text-slate-500">{editing.color}</span>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">{tx('Membrane Family', 'خانواده غشا')}</span>
                  <select
                    value={editing.family}
                    onChange={(e) => setEditing({ ...editing, family: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white text-xs"
                  >
                    {library.families.map((f) => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">{tx('Base Gel / Polymer Matrix', 'ماتریس ژل/پلیمر پایه')}</span>
                  <input
                    type="text"
                    value={editing.baseMatrix}
                    onChange={(e) => setEditing({ ...editing, baseMatrix: e.target.value })}
                    placeholder="e.g., AG, AG/PA"
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.isDesSystem}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEditing({
                        ...editing,
                        isDesSystem: checked,
                        desSpec: checked
                          ? editing.desSpec ?? {
                              desCode: editing.id,
                              constituents: [
                                { id: `${editing.id}_d1`, name: 'Choline Chloride (ChCl)', role: 'HBA', molarPart: null },
                                { id: `${editing.id}_d2`, name: '', role: 'HBD', molarPart: null },
                              ],
                              molarRatioConfigured: false,
                              preparationConditions: '',
                              desConcentration: null,
                              desConcentrationUnit: '% w/v',
                              desPercentageInMembrane: null,
                            }
                          : undefined,
                      });
                    }}
                    className="accent-blue-700"
                  />
                  <span className="font-medium text-slate-800">{tx('Contains / Is a DES System', 'دارای سامانه DES')}</span>
                </label>
              </div>

              {/* Strictly separated concentration fields */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="font-semibold text-slate-900">
                  {tx('Matrix vs. Total Membrane Concentrations (Separate Fields)', 'غلظت ماتریس پایه و غلظت کل غشا (جداگانه)')}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-600">{tx('Base Matrix %', 'درصد ماتریس پایه')}</span>
                    <input
                      type="number"
                      step="any"
                      value={editing.baseMatrixPercentage ?? ''}
                      onChange={(e) => setEditing({ ...editing, baseMatrixPercentage: e.target.value === '' ? null : Number(e.target.value) })}
                      placeholder="optional"
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600">{tx('Base Unit', 'واحد پایه')}</span>
                    <select
                      value={editing.baseMatrixUnit ?? '% w/v'}
                      onChange={(e) => setEditing({ ...editing, baseMatrixUnit: e.target.value })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]"
                    >
                      <option value="% w/v">% w/v</option>
                      <option value="% w/w">% w/w</option>
                      <option value="mg/mL">mg/mL</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600">{tx('Total Membrane Conc.', 'غلظت کل غشا')}</span>
                    <input
                      type="number"
                      step="any"
                      value={editing.totalMembraneConcentration ?? ''}
                      onChange={(e) => setEditing({ ...editing, totalMembraneConcentration: e.target.value === '' ? null : Number(e.target.value) })}
                      placeholder="optional"
                      className="w-full border border-slate-300 rounded px-2 py-1.5 font-mono text-[11px]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-600">{tx('Total Unit', 'واحد کل')}</span>
                    <select
                      value={editing.totalMembraneUnit ?? '% w/v'}
                      onChange={(e) => setEditing({ ...editing, totalMembraneUnit: e.target.value })}
                      className="w-full border border-slate-300 rounded px-2 py-1.5 bg-white font-mono text-[11px]"
                    >
                      <option value="% w/v">% w/v</option>
                      <option value="% w/w">% w/w</option>
                      <option value="% v/v">% v/v</option>
                      <option value="mg/mL">mg/mL</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* DES Stoichiometric Molar Ratio & Concentration in Membrane */}
              {editing.isDesSystem && editing.desSpec && (
                <div className="border-t border-slate-200 pt-4 space-y-3 bg-slate-50/70 p-3.5 rounded-md border">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {tx('DES Stoichiometric Molar Ratio & Membrane Loading', 'نسبت مولی استوکیومتری DES و بارگذاری در غشا')}
                      </div>
                      <p className="text-[10.5px] text-slate-600">
                        {tx(
                          'Stoichiometric molar ratio (dimensionless) is strictly distinct from DES concentration added to the membrane.',
                          'نسبت مولی DES کاملاً مجزا از غلظت DES در غشا است.'
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next: DesConstituentEntry = {
                          id: `${editing.id}_d${Date.now()}`,
                          name: '',
                          role: 'Additional',
                          molarPart: null,
                        };
                        setEditing({
                          ...editing,
                          desSpec: { ...editing.desSpec!, constituents: [...editing.desSpec!.constituents, next] },
                        });
                      }}
                      className="text-[11px] font-medium text-blue-700 hover:underline"
                    >
                      + {tx('Add DES constituent', 'افزودن جزء DES')}
                    </button>
                  </div>

                  <div className="space-y-2">
                    {editing.desSpec.constituents.map((dc, idx) => (
                      <div key={dc.id} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={dc.name}
                          onChange={(e) => {
                            const arr = [...editing.desSpec!.constituents];
                            arr[idx] = { ...dc, name: e.target.value };
                            setEditing({ ...editing, desSpec: { ...editing.desSpec!, constituents: arr } });
                          }}
                          placeholder="Constituent name"
                          className="col-span-6 border border-slate-300 rounded px-2 py-1 bg-white text-[11px]"
                        />
                        <select
                          value={dc.role}
                          onChange={(e) => {
                            const arr = [...editing.desSpec!.constituents];
                            arr[idx] = { ...dc, role: e.target.value as DesConstituentEntry['role'] };
                            setEditing({ ...editing, desSpec: { ...editing.desSpec!, constituents: arr } });
                          }}
                          className="col-span-3 border border-slate-300 rounded px-2 py-1 bg-white text-[11px]"
                        >
                          <option value="HBA">HBA</option>
                          <option value="HBD">HBD</option>
                          <option value="Additional">Additional</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label={`Molar ratio part for ${dc.name || `constituent ${idx + 1}`}`}
                          value={dc.molarPart ?? ''}
                          onChange={(e) => {
                            const arr = [...editing.desSpec!.constituents];
                            arr[idx] = { ...dc, molarPart: e.target.value === '' ? null : Number(e.target.value) };
                            setEditing({ ...editing, desSpec: { ...editing.desSpec!, constituents: arr } });
                          }}
                          placeholder="molar part"
                          className="col-span-2 border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const arr = editing.desSpec!.constituents.filter((_, i) => i !== idx);
                            setEditing({ ...editing, desSpec: { ...editing.desSpec!, constituents: arr } });
                          }}
                          aria-label="Remove DES constituent"
                          className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
                    <label className="space-y-1">
                      <span className="text-[10.5px] text-slate-600">{tx('DES Conc. in Membrane', 'غلظت DES در غشا')}</span>
                      <input
                        type="number"
                        step="any"
                        value={editing.desSpec.desConcentration ?? ''}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            desSpec: { ...editing.desSpec!, desConcentration: e.target.value === '' ? null : Number(e.target.value) },
                          })
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10.5px] text-slate-600">{tx('DES Conc. Unit', 'واحد غلظت')}</span>
                      <select
                        value={editing.desSpec.desConcentrationUnit ?? '% w/v'}
                        onChange={(e) =>
                          setEditing({ ...editing, desSpec: { ...editing.desSpec!, desConcentrationUnit: e.target.value } })
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                      >
                        <option value="% w/v">% w/v</option>
                        <option value="% w/w">% w/w</option>
                        <option value="% v/v">% v/v</option>
                        <option value="mg/mL">mg/mL</option>
                        <option value="mM">mM</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10.5px] text-slate-600">{tx('DES % in Final Membrane', 'درصد DES نهایی')}</span>
                      <input
                        type="number"
                        step="any"
                        value={editing.desSpec.desPercentageInMembrane ?? ''}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            desSpec: { ...editing.desSpec!, desPercentageInMembrane: e.target.value === '' ? null : Number(e.target.value) },
                          })
                        }
                        className="w-full border border-slate-300 rounded px-2 py-1 bg-white font-mono text-[11px]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10.5px] text-slate-600">{tx('DES Prep. Conditions', 'شرایط تهیه DES')}</span>
                      <input
                        type="text"
                        value={editing.desSpec.preparationConditions ?? ''}
                        onChange={(e) =>
                          setEditing({ ...editing, desSpec: { ...editing.desSpec!, preparationConditions: e.target.value } })
                        }
                        placeholder="e.g., 80 °C, 2 h"
                        className="w-full border border-slate-300 rounded px-2 py-1 bg-white text-[11px]"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Individual Chemical Constituents & Additive Concentrations */}
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    {tx('Individual Chemical Constituents, Concentrations & Percentages', 'اجزای شیمیایی، غلظت و درصد هر جزء')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next: MembraneConstituent = {
                        id: `${editing.id}_c${Date.now()}`,
                        name: '',
                        role: 'additive',
                        concentration: null,
                        concentrationUnit: '% w/v',
                        percentage: null,
                        percentageBasis: '% w/w',
                      };
                      setEditing({ ...editing, constituents: [...editing.constituents, next] });
                    }}
                    className="text-[11px] font-medium text-blue-700 hover:underline"
                  >
                    + {tx('Add constituent', 'افزودن جزء')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {editing.constituents.map((c, idx) => (
                    <div key={c.id} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={c.name}
                        onChange={(e) => {
                          const arr = [...editing.constituents];
                          arr[idx] = { ...c, name: e.target.value };
                          setEditing({ ...editing, constituents: arr });
                        }}
                        placeholder="Symbol / name"
                        className="col-span-3 border border-slate-300 rounded px-2 py-1 font-mono text-[11px]"
                      />
                      <select
                        value={c.role}
                        onChange={(e) => {
                          const arr = [...editing.constituents];
                          arr[idx] = { ...c, role: e.target.value as MembraneConstituent['role'] };
                          setEditing({ ...editing, constituents: arr });
                        }}
                        className="col-span-2 border border-slate-300 rounded px-1.5 py-1 bg-white text-[10.5px]"
                      >
                        <option value="base_matrix">base_matrix</option>
                        <option value="co_polymer">co_polymer</option>
                        <option value="additive">additive</option>
                        <option value="surfactant">surfactant</option>
                        <option value="hba">hba</option>
                        <option value="hbd">hbd</option>
                        <option value="des_component">des_component</option>
                        <option value="other">other</option>
                      </select>
                      <input
                        type="number"
                        step="any"
                        value={c.concentration ?? ''}
                        onChange={(e) => {
                          const arr = [...editing.constituents];
                          arr[idx] = { ...c, concentration: e.target.value === '' ? null : Number(e.target.value) };
                          setEditing({ ...editing, constituents: arr });
                        }}
                        placeholder="conc."
                        className="col-span-2 border border-slate-300 rounded px-2 py-1 font-mono text-[11px]"
                      />
                      <input
                        type="text"
                        value={c.concentrationUnit ?? ''}
                        onChange={(e) => {
                          const arr = [...editing.constituents];
                          arr[idx] = { ...c, concentrationUnit: e.target.value };
                          setEditing({ ...editing, constituents: arr });
                        }}
                        placeholder="unit"
                        className="col-span-2 border border-slate-300 rounded px-1.5 py-1 font-mono text-[10.5px]"
                      />
                      <input
                        type="number"
                        step="any"
                        value={c.percentage ?? ''}
                        onChange={(e) => {
                          const arr = [...editing.constituents];
                          arr[idx] = { ...c, percentage: e.target.value === '' ? null : Number(e.target.value) };
                          setEditing({ ...editing, constituents: arr });
                        }}
                        placeholder="% wt"
                        className="col-span-2 border border-slate-300 rounded px-2 py-1 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => setEditing({ ...editing, constituents: editing.constituents.filter((_, i) => i !== idx) })}
                        aria-label="Remove constituent"
                        className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Optional user-defined composition constraint */}
                <div className="pt-2 flex flex-wrap items-center gap-3 text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editing.compositionConstraint?.enabled)}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          compositionConstraint: {
                            enabled: e.target.checked,
                            targetTotal: editing.compositionConstraint?.targetTotal ?? 100,
                            unit: editing.compositionConstraint?.unit ?? '% w/w',
                            tolerance: editing.compositionConstraint?.tolerance ?? 0.5,
                          },
                        })
                      }
                      className="accent-blue-700"
                    />
                    <span className="text-slate-700">{tx('Enforce component % sum constraint', 'اعمال قید مجموع درصد اجزا')}</span>
                  </label>
                  {editing.compositionConstraint?.enabled && (
                    <>
                      <span>Σ =</span>
                      <input
                        type="number"
                        step="any"
                        value={editing.compositionConstraint.targetTotal}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            compositionConstraint: { ...editing.compositionConstraint!, targetTotal: Number(e.target.value) || 100 },
                          })
                        }
                        className="w-16 border border-slate-300 rounded px-1.5 py-0.5 font-mono"
                      />
                      <span>±</span>
                      <input
                        type="number"
                        step="any"
                        value={editing.compositionConstraint.tolerance}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            compositionConstraint: { ...editing.compositionConstraint!, tolerance: Number(e.target.value) || 0.5 },
                          })
                        }
                        className="w-14 border border-slate-300 rounded px-1.5 py-0.5 font-mono"
                      />
                      <span className={checkFormulationConstraint(editing).status === 'violation' ? 'text-rose-700' : 'text-emerald-700'}>
                        {checkFormulationConstraint(editing).message}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Preparation & Association Metadata */}
              <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Preparation Method', 'روش آماده‌سازی')}</span>
                  <input
                    type="text"
                    value={editing.preparationMethod}
                    onChange={(e) => setEditing({ ...editing, preparationMethod: e.target.value })}
                    placeholder="e.g., Thermal dissolution & casting"
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Preparation Date', 'تاریخ آماده‌سازی')}</span>
                  <input
                    type="date"
                    value={editing.preparationDate}
                    onChange={(e) => setEditing({ ...editing, preparationDate: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Associated Analyte(s)', 'آنالیت(های) مرتبط')}</span>
                  <input
                    type="text"
                    value={editing.associatedAnalyte}
                    onChange={(e) => setEditing({ ...editing, associatedAnalyte: e.target.value })}
                    placeholder="e.g., Target drug / analyte"
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-600">{tx('Associated Experimental Dataset', 'مجموعه‌داده آزمایشگاهی مرتبط')}</span>
                  <select
                    value={editing.associatedDatasetId ?? ''}
                    onChange={(e) => {
                      const t = tables.find((tb) => tb.id === e.target.value);
                      setEditing({ ...editing, associatedDatasetId: t?.id, associatedDatasetName: t?.name ?? '' });
                    }}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                  >
                    <option value="">{tx('— None linked —', '— بدون اتصال —')}</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-slate-600">{tx('Experimental Notes', 'یادداشت‌های آزمایشگاهی')}</span>
                  <textarea
                    rows={2}
                    value={editing.notes}
                    onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                    className="w-full border border-slate-300 rounded px-2.5 py-1.5"
                  />
                </label>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs px-3.5 py-1.5 rounded-md"
              >
                {tx('Cancel', 'انصراف')}
              </button>
              <button
                type="button"
                onClick={saveEditing}
                className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-4 py-1.5 rounded-md"
              >
                {tx('Save Formulation', 'ذخیره فرمولاسیون')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
