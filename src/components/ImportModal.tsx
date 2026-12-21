import React, { useState } from 'react';
import { X, Upload, FileSpreadsheet, FileText, Loader2, FlaskConical } from 'lucide-react';
import type { DataTableAsset, Discipline, StudyProject } from '../core/types';
import { parseCsvBytesToTables } from '../core/ingest/csvParser';
import { parseExcelBytesToTables } from '../core/ingest/excelParser';
import { detectDiscipline, parseScientificPdf } from '../core/ingest/pdfParser';
import { useI18n } from '../core/i18n/I18nContext';

interface ImportModalProps {
  open: boolean;
  activeStudy: StudyProject | null;
  targetSlotId?: string | null;
  onClose: () => void;
  onCreateStudy: (study: StudyProject, openAiAnalysis?: boolean) => void;
  onAddTablesToActiveStudy: (tables: DataTableAsset[], slotId?: string | null) => void;
}

const DISCIPLINES: ('AUTO' | Discipline)[] = [
  'AUTO',
  'Chemistry & Analytical Chemistry',
  'Chemical Engineering',
  'Mechanical Engineering',
  'Electrical & Computer Engineering',
  'Materials Science & Nanotechnology',
  'Biomedical Engineering',
  'Medicine & Clinical Research',
  'Dermatology & Pharmaceutical Sciences',
  'Biology & Biotechnology',
  'Environmental Science',
  'Physics',
  'Agriculture & Food Science',
  'Social, Survey & Quantitative Sciences',
  'General Experimental',
];

const SAMPLE_CALIBRATION_CSV = `Batch,Concentration_mg_L,Response_mAU,Internal_Std_Ratio,Recovery_pct
Cal,2.0,11.4,0.104,98.2
Cal,5.0,26.1,0.252,100.4
Cal,10.0,49.8,0.489,99.1
Cal,25.0,121.6,1.212,97.9
Cal,50.0,242.9,2.418,101.2
Cal,100.0,481.5,4.806,99.8
Cal,200.0,964.2,9.631,100.1
QC_Low,8.0,40.2,0.398,96.8
QC_Low,8.0,41.5,0.409,99.5
QC_Low,8.0,39.4,0.391,95.2
QC_Mid,40.0,193.8,1.930,98.7
QC_Mid,40.0,198.1,1.976,101.0
QC_Mid,40.0,195.0,1.945,99.4
QC_High,160.0,774.0,7.721,100.3
QC_High,160.0,762.5,7.610,98.8
QC_High,160.0,781.2,7.798,101.5`;

const SAMPLE_SURVIVAL_CSV = `Treatment_Arm,Stage,Months_FollowUp,Event_Status,Biomarker_Score,Age_Years
Targeted_Combo,II,4.2,1,2.1,64
Targeted_Combo,III,8.5,1,2.8,59
Targeted_Combo,II,14.0,0,1.3,52
Targeted_Combo,II,18.2,1,1.9,61
Targeted_Combo,III,21.5,0,1.4,57
Targeted_Combo,II,24.8,0,1.1,49
Targeted_Combo,III,27.1,1,2.3,68
Targeted_Combo,II,30.4,0,0.9,54
Targeted_Combo,II,33.2,0,1.0,48
Targeted_Combo,III,35.0,0,1.2,60
Targeted_Combo,II,36.0,0,0.8,51
Targeted_Combo,III,16.4,1,2.4,66
Targeted_Combo,II,29.0,0,1.1,53
Targeted_Combo,III,22.8,1,2.0,62
Standard_Chemo,II,2.5,1,3.1,63
Standard_Chemo,III,3.9,1,3.6,69
Standard_Chemo,II,5.4,1,2.9,58
Standard_Chemo,III,6.8,1,3.4,67
Standard_Chemo,II,8.1,1,2.6,55
Standard_Chemo,III,9.6,1,3.2,61
Standard_Chemo,II,11.2,0,1.8,50
Standard_Chemo,III,12.4,1,2.7,64
Standard_Chemo,II,14.9,1,2.5,57
Standard_Chemo,III,16.0,1,3.0,65
Standard_Chemo,II,19.3,1,2.2,59
Standard_Chemo,II,22.0,0,1.6,53
Standard_Chemo,III,10.5,1,3.3,68
Standard_Chemo,II,25.5,0,1.5,52`;

const SAMPLE_RSM_CSV = `Coolant_Mode,Cutting_Speed_m_min,Feed_Rate_mm_rev,Depth_Cut_mm,Yield_Efficiency_pct,Surface_Roughness_um
MQL,80,0.08,0.5,72.4,1.92
MQL,120,0.08,0.5,84.1,1.45
MQL,160,0.08,0.5,81.3,1.58
MQL,80,0.14,0.5,81.6,1.64
MQL,120,0.14,0.5,94.8,0.96
MQL,160,0.14,0.5,88.2,1.22
MQL,80,0.20,0.5,74.0,2.18
MQL,120,0.20,0.5,86.5,1.52
MQL,160,0.20,0.5,77.9,1.89
Dry,80,0.08,1.0,68.2,2.24
Dry,120,0.08,1.0,79.8,1.72
Dry,160,0.08,1.0,75.1,1.86
Dry,80,0.14,1.0,78.4,1.88
Dry,120,0.14,1.0,91.2,1.14
Dry,160,0.14,1.0,84.0,1.44
Dry,80,0.20,1.0,69.5,2.48
Dry,120,0.20,1.0,82.1,1.76
Dry,160,0.20,1.0,73.4,2.16`;

const SAMPLE_FTIR_CSV = [
  'Wavenumber_cm1,Absorbance_AU',
  ...Array.from({ length: 65 }, (_, i) => {
    const wn = 600 + i * 50;
    const g = (c: number, w: number, h: number) => h * Math.exp(-0.5 * ((wn - c) / w) ** 2);
    const abs =
      0.04 +
      g(1045, 55, 0.78) +
      g(1420, 48, 0.34) +
      g(1655, 52, 0.92) +
      g(2920, 65, 0.56) +
      g(3380, 120, 0.68);
    return `${wn},${abs.toFixed(4)}`;
  }),
].join('\n');

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  activeStudy,
  targetSlotId,
  onClose,
  onCreateStudy,
  onAddTablesToActiveStudy,
}) => {
  const { t, disciplineLabel } = useI18n();
  const [mode, setMode] = useState<'new' | 'append'>(targetSlotId ? 'append' : 'new');
  const [studyTitle, setStudyTitle] = useState('');
  const [discipline, setDiscipline] = useState<'AUTO' | Discipline>('AUTO');
  const [openAiAfter, setOpenAiAfter] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState<string>(targetSlotId ?? '');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [dataFiles, setDataFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setMode(targetSlotId ? 'append' : 'new');
      setSelectedSlotId(targetSlotId ?? '');
      setDiscipline('AUTO');
      setOpenAiAfter(false);
      setError(null);
      setPdfFile(null);
      setDataFiles([]);
    }
  }, [open, targetSlotId]);

  if (!open) return null;

  const parseSpreadsheetFile = async (file: File, prefix: string): Promise<DataTableAsset[]> => {
    const buf = await file.arrayBuffer();
    if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
      return await parseExcelBytesToTables(buf, file.name, prefix);
    }
    return parseCsvBytesToTables(new Uint8Array(buf), file.name, prefix);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'append') {
      if (dataFiles.length === 0) {
        setError(t('import.err.noAppendFile'));
        return;
      }
      setBusy(true);
      try {
        const parsedAll: DataTableAsset[] = [];
        for (let i = 0; i < dataFiles.length; i++) {
          const tbls = await parseSpreadsheetFile(dataFiles[i], `user_t_${Date.now()}_${i}`);
          parsedAll.push(...tbls);
        }
        if (parsedAll.length === 0) {
          setError(t('import.err.noRows'));
          setBusy(false);
          return;
        }
        onAddTablesToActiveStudy(parsedAll, selectedSlotId || null);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : t('import.err.parseFailed'));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!pdfFile && dataFiles.length === 0) {
      setError(t('import.err.noNewFile'));
      return;
    }
    setBusy(true);
    try {
      const parsedTables: DataTableAsset[] = [];
      for (let i = 0; i < dataFiles.length; i++) {
        const tbls = await parseSpreadsheetFile(dataFiles[i], `user_s_${Date.now()}_${i}`);
        parsedTables.push(...tbls);
      }

      const fallbackName =
        studyTitle.trim() ||
        pdfFile?.name.replace(/\.pdf$/i, '') ||
        dataFiles[0]?.name.replace(/\.[^.]+$/, '') ||
        'New Research Study';

      const colHintText = `${fallbackName} ${parsedTables.flatMap((t) => t.columns).join(' ')}`;

      let metadata: StudyProject['metadata'];
      if (pdfFile) {
        const pdfBuf = await pdfFile.arrayBuffer();
        const pdfRes = await parseScientificPdf(pdfBuf, fallbackName);
        metadata = {
          ...pdfRes.metadata,
          title: studyTitle.trim() || pdfRes.metadata.title,
          discipline: discipline === 'AUTO' ? pdfRes.metadata.discipline : discipline,
          sections: pdfRes.sections,
          detectedTableCaptions: pdfRes.detectedTables,
          detectedFigureCaptions: pdfRes.detectedFigures,
        };
      } else {
        const autoDisc = discipline === 'AUTO' ? detectDiscipline(colHintText) : discipline;
        metadata = {
          title: fallbackName,
          authors: 'User-imported dataset',
          affiliation: '',
          discipline: autoDisc,
          studyDesign: 'General experimental / observational dataset',
          abstract: `Imported ${parsedTables.length} table(s) containing ${parsedTables.reduce((a, t) => a + t.rows.length, 0)} rows. Scientific discipline was ${discipline === 'AUTO' ? `auto-detected as ${autoDisc}` : `set to ${autoDisc}`}. All calculations, recommendations, and exports are computed locally in the browser.`,
          keywords: [],
          objectives: [],
          instruments: [],
          independentVars: [],
          dependentVars: [],
          controlledVars: [],
          groups: [],
          statisticalMethods: [],
          equations: [],
          placeholdersFound: [],
          source: 'manual',
        };
      }

      const firstTbl = parsedTables[0];
      const guessGroup = firstTbl?.profiles.find((p) => p.kind === 'binary' || p.kind === 'categorical')?.name;
      const guessAge = firstTbl?.profiles.find(
        (p) => p.kind === 'continuous' && /^age(\b|_)/i.test(p.name.trim())
      )?.name;
      const guessOutcomes = firstTbl?.profiles.filter((p) => p.kind === 'continuous').map((p) => p.name) ?? [];

      const newStudy: StudyProject = {
        id: `user_study_${Date.now()}`,
        shortTitle: (studyTitle.trim() || fallbackName).slice(0, 34),
        isBenchmark: false,
        createdAt: new Date().toISOString().slice(0, 10),
        metadata,
        tables: parsedTables,
        activeTableId: firstTbl?.id ?? '',
        missingSlots:
          parsedTables.length === 0
            ? [
                {
                  id: `slot_${Date.now()}`,
                  title: 'Raw Experimental Dataset (CSV / Excel)',
                  targetRefs: ['Tables & Figures'],
                  expectedType: 'excel_csv',
                  expectedColumns: ['Group / Factor', 'Measured outcomes'],
                  reason: 'PDF was parsed, awaiting associated spreadsheet to execute independent statistical reproduction.',
                },
              ]
            : [],
        referenceFigures: [],
        discrepancies: [],
        roleConfig: {
          groupCol: guessGroup,
          ageCol: guessAge,
          covariateCols: [],
          outcomeCols: guessOutcomes.slice(0, 8),
        },
      };

      onCreateStudy(newStudy, openAiAfter || Boolean(pdfFile));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('import.err.importFailed'));
    } finally {
      setBusy(false);
    }
  };

  const loadCrossDisciplineDemo = (kind: 'hplc' | 'survival' | 'rsm' | 'ftir') => {
    const ts = Date.now();
    const cfg = {
      hplc: {
        csv: SAMPLE_CALIBRATION_CSV,
        file: 'hplc_ibuprofen_validation.csv',
        tblName: 'HPLC Calibration & QC (n = 16)',
        short: 'Demo: HPLC Validation',
        title: 'Pharmaceutical HPLC-UV Calibration & QC Validation Dataset',
        disc: 'Dermatology & Pharmaceutical Sciences' as Discipline,
        design: '7-point calibration curve (2–200 mg L⁻¹) + 3 QC levels (n = 3 each)',
        abstract: 'Demonstration CSV illustrating automatic OLS/WLS calibration curve fitting, residual % error diagnostics, ICH LOD/LOQ, and ANOVA across QC batches.',
        groupCol: 'Batch',
        outcomes: ['Response_mAU', 'Internal_Std_Ratio', 'Recovery_pct', 'Concentration_mg_L'],
        instruments: ['HPLC-UV'],
      },
      survival: {
        csv: SAMPLE_SURVIVAL_CSV,
        file: 'oncology_survival_cohort.csv',
        tblName: 'Oncology Survival Cohort (n = 28)',
        short: 'Demo: Clinical Survival (KM)',
        title: 'Phase II Oncology Cohort: Progression-Free Survival & Biomarker Discrimination',
        disc: 'Medicine & Clinical Research' as Discipline,
        design: 'Two-arm prospective time-to-event cohort (Targeted Combo vs Standard Chemo, right-censored)',
        abstract: 'Demonstration clinical survival cohort comparing Targeted_Combo (n = 14) versus Standard_Chemo (n = 14) over 36 months of follow-up. Unlocks Kaplan–Meier curves, Greenwood 95% CIs, Mantel–Cox log-rank testing, at-risk tables, ROC + Precision–Recall discrimination, and multivariable forest plots.',
        groupCol: 'Treatment_Arm',
        outcomes: ['Months_FollowUp', 'Biomarker_Score', 'Age_Years'],
        instruments: ['Prospective Clinical Registry', 'ELISA Biomarker Assay'],
      },
      rsm: {
        csv: SAMPLE_RSM_CSV,
        file: 'cnc_turning_rsm_doe.csv',
        tblName: 'CNC Turning RSM Matrix (n = 18)',
        short: 'Demo: Mechanical Eng RSM',
        title: 'CNC Turning Process Optimisation: Response Surface Analysis of Yield & Roughness',
        disc: 'Mechanical Engineering' as Discipline,
        design: '3×3×2 full-factorial DOE (Cutting Speed × Feed Rate × Coolant Mode)',
        abstract: 'Demonstration mechanical engineering optimisation dataset investigating cutting speed (80–160 m/min), feed rate (0.08–0.20 mm/rev), and coolant mode (MQL vs Dry) on machining efficiency (%) and surface roughness Ra (µm). Automatically recommends 2D quadratic RSM contour plots, two-factor grouped bars, and PCA/K-means clustering.',
        groupCol: 'Coolant_Mode',
        outcomes: ['Yield_Efficiency_pct', 'Surface_Roughness_um', 'Cutting_Speed_m_min', 'Feed_Rate_mm_rev'],
        instruments: ['CNC Lathe', 'Stylus Profilometer'],
      },
      ftir: {
        csv: SAMPLE_FTIR_CSV,
        file: 'hydrogel_ftir_spectrum.csv',
        tblName: 'Hydrogel FTIR Spectrum (65 pts)',
        short: 'Demo: FTIR Spectrum',
        title: 'FTIR Vibrational Spectroscopy Characterisation of Crosslinked Polymer Hydrogel',
        disc: 'Materials Science & Nanotechnology' as Discipline,
        design: 'Continuous mid-IR absorbance scan (600–3800 cm⁻¹)',
        abstract: 'Demonstration materials science FTIR spectrum showing characteristic O–H (3380 cm⁻¹), C–H (2920 cm⁻¹), amide I C=O (1655 cm⁻¹), CH₂ (1420 cm⁻¹), and C–O–C (1045 cm⁻¹) bands. Automatically triggers reversed wavenumber axis and prominence-gated peak detection.',
        groupCol: undefined,
        outcomes: ['Absorbance_AU', 'Wavenumber_cm1'],
        instruments: ['ATR-FTIR Spectrometer'],
      },
    }[kind];

    const bytes = new TextEncoder().encode(cfg.csv);
    const tbls = parseCsvBytesToTables(bytes, cfg.file, `user_${kind}_${ts}`, 'raw');
    if (tbls[0]) tbls[0].name = cfg.tblName;

    const sampleStudy: StudyProject = {
      id: `user_study_${kind}_${ts}`,
      shortTitle: cfg.short,
      isBenchmark: false,
      createdAt: new Date().toISOString().slice(0, 10),
      metadata: {
        title: cfg.title,
        authors: 'Synthetic demonstration sample (Cross-Discipline Engine Test)',
        affiliation: 'VeriStat Lab Sample Library',
        discipline: cfg.disc,
        studyDesign: cfg.design,
        abstract: cfg.abstract,
        keywords: [kind.toUpperCase(), cfg.disc, 'universal engine'],
        objectives: [`Demonstrate automatic ${cfg.disc.toLowerCase()} signal detection, statistical calculation, and visualisation.`],
        instruments: cfg.instruments,
        independentVars: cfg.groupCol ? [cfg.groupCol] : ['Wavenumber_cm1'],
        dependentVars: cfg.outcomes.slice(0, 3),
        controlledVars: [],
        groups: [],
        statisticalMethods: [],
        equations: [],
        placeholdersFound: [],
        source: 'manual',
      },
      tables: tbls,
      activeTableId: tbls[0]?.id ?? '',
      missingSlots: [],
      referenceFigures: [],
      discrepancies: [],
      roleConfig: {
        groupCol: cfg.groupCol,
        ageCol: tbls[0]?.profiles.find((p) => p.kind === 'continuous' && /^age(\b|_)/i.test(p.name.trim()))?.name,
        covariateCols: [],
        outcomeCols: cfg.outcomes,
      },
    };
    onCreateStudy(sampleStudy, false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="import-modal-title" className="text-base font-semibold text-slate-900">
              {t('import.title')}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('import.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('import.close')}
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {activeStudy && (
            <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 p-0.5 rounded-md">
              <button
                type="button"
                onClick={() => setMode('new')}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                  mode === 'new' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('import.mode.new')}
              </button>
              <button
                type="button"
                onClick={() => setMode('append')}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors ${
                  mode === 'append' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t('import.mode.append')}
              </button>
            </div>
          )}

          {mode === 'new' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">{t('import.studyTitle')}</span>
                  <input
                    type="text"
                    value={studyTitle}
                    onChange={(e) => setStudyTitle(e.target.value)}
                    placeholder={t('import.studyTitlePlaceholder')}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-slate-700">{t('import.discipline')}</span>
                  <select
                    value={discipline}
                    onChange={(e) => setDiscipline(e.target.value as 'AUTO' | Discipline)}
                    className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-xs bg-white"
                  >
                    {DISCIPLINES.map((d) => (
                      <option key={d} value={d}>
                        {d === 'AUTO' ? t('import.disciplineAuto') : disciplineLabel(d)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block border border-dashed border-slate-300 hover:border-blue-500 rounded-md p-3.5 cursor-pointer bg-slate-50/60">
                <div className="flex items-center gap-2.5 text-xs text-slate-700">
                  <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium">
                      {pdfFile ? pdfFile.name : t('import.pdf.title')}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {t('import.pdf.desc')}
                    </div>
                  </div>
                </div>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setPdfFile(f);
                    if (f) setOpenAiAfter(true);
                  }}
                  className="hidden"
                />
              </label>
            </>
          ) : (
            activeStudy &&
            activeStudy.missingSlots.length > 0 && (
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-slate-700">{t('import.slot.label')}</span>
                <select
                  value={selectedSlotId}
                  onChange={(e) => setSelectedSlotId(e.target.value)}
                  className="w-full border border-slate-300 rounded-md px-2.5 py-1.5 text-xs bg-white"
                >
                  <option value="">{t('import.slot.standalone')}</option>
                  {activeStudy.missingSlots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fulfilledByTableId ? t('import.slot.fulfilled') : t('import.slot.open')}
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
            )
          )}

          <label className="block border border-dashed border-slate-300 hover:border-blue-500 rounded-md p-3.5 cursor-pointer bg-slate-50/60">
            <div className="flex items-center gap-2.5 text-xs text-slate-700">
              <FileSpreadsheet className="w-4 h-4 text-blue-700 shrink-0" />
              <div className="min-w-0">
                <div className="font-medium">
                  {dataFiles.length > 0
                    ? dataFiles.map((f) => f.name).join(', ')
                    : t('import.data.title')}
                </div>
                <div className="text-[11px] text-slate-500">
                  {t('import.data.desc')}
                </div>
              </div>
            </div>
            <input
              type="file"
              multiple
              accept=".csv,.tsv,.txt,.xlsx,.xls,.ods"
              onChange={(e) => setDataFiles(Array.from(e.target.files ?? []))}
              className="hidden"
            />
          </label>

          {mode === 'new' && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={openAiAfter}
                onChange={(e) => setOpenAiAfter(e.target.checked)}
                className="accent-blue-700"
              />
              <span>{t('import.openAiAfter')}</span>
            </label>
          )}

          {error && (
            <p className="text-xs text-red-700" role="alert">
              {error}
            </p>
          )}

          {mode === 'new' && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider text-slate-500">
                <FlaskConical className="w-3 h-3" />
                {t('import.samples.heading')}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => loadCrossDisciplineDemo('survival')}
                  className="text-start px-2.5 py-1.5 text-[11px] border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded text-slate-700"
                >
                  <div className="font-medium text-slate-900">{t('import.samples.survival.title')}</div>
                  <div className="text-[10px] text-slate-500">{t('import.samples.survival.meta')}</div>
                </button>
                <button
                  type="button"
                  onClick={() => loadCrossDisciplineDemo('rsm')}
                  className="text-start px-2.5 py-1.5 text-[11px] border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded text-slate-700"
                >
                  <div className="font-medium text-slate-900">{t('import.samples.rsm.title')}</div>
                  <div className="text-[10px] text-slate-500">{t('import.samples.rsm.meta')}</div>
                </button>
                <button
                  type="button"
                  onClick={() => loadCrossDisciplineDemo('ftir')}
                  className="text-start px-2.5 py-1.5 text-[11px] border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded text-slate-700"
                >
                  <div className="font-medium text-slate-900">{t('import.samples.ftir.title')}</div>
                  <div className="text-[10px] text-slate-500">{t('import.samples.ftir.meta')}</div>
                </button>
                <button
                  type="button"
                  onClick={() => loadCrossDisciplineDemo('hplc')}
                  className="text-start px-2.5 py-1.5 text-[11px] border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 rounded text-slate-700"
                >
                  <div className="font-medium text-slate-900">{t('import.samples.hplc.title')}</div>
                  <div className="text-[10px] text-slate-500">{t('import.samples.hplc.meta')}</div>
                </button>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium px-3 py-1.5 rounded-md"
            >
              {t('import.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium px-4 py-1.5 rounded-md"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {mode === 'new' ? t('import.submit.new') : t('import.submit.append')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
