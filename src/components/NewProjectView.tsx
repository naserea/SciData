import React, { useState } from 'react';
import {
  FileText,
  FileSpreadsheet,
  Sliders,
  Plus,
  FlaskConical,
  ArrowRight,
  Database,
  ShieldCheck,
} from 'lucide-react';
import type { ActiveNavSection, Discipline, StudyProject } from '../core/types';
import { loadValidationDataset } from '../core/doe/doeSampleDatasets';
import { useI18n } from '../core/i18n/I18nContext';

interface NewProjectViewProps {
  projectCount: number;
  onCreateBlankProject: (title: string, discipline: Discipline, goTo?: ActiveNavSection) => void;
  onOpenImportModal: (mode: 'paper' | 'data') => void;
  onLoadValidationProject: (
    key: 'factorial' | 'ccd' | 'bbd' | 'membrane' | 'calibration',
    goTo: ActiveNavSection
  ) => void;
  onNavigate: (sec: ActiveNavSection) => void;
  hasActiveProject: boolean;
}

const DISCIPLINE_OPTIONS: Discipline[] = [
  'Analytical Chemistry',
  'Chemistry & Analytical Chemistry',
  'Chemical Engineering',
  'Pharmaceutical Sciences',
  'Materials Science & Nanotechnology',
  'Biomedical Engineering',
  'Medicine & Clinical Research',
  'Environmental Science',
  'Biology & Biotechnology',
  'Agriculture & Food Science',
  'Mechanical Engineering',
  'Electrical & Computer Engineering',
  'Physics',
  'General Experimental',
];

export function buildValidationStudyProject(
  key: 'factorial' | 'ccd' | 'bbd' | 'membrane' | 'calibration'
): StudyProject {
  const table = loadValidationDataset(key);
  const titles: Record<typeof key, { short: string; full: string; design: string }> = {
    factorial: {
      short: 'EME 2³ Factorial Screening [SIM]',
      full: 'Validation Study: 2³ Full Factorial EME Screening with Centre Points',
      design: '2³ Full Factorial Design + 3 Centre Points (11 runs, synthetic validation data)',
    },
    ccd: {
      short: 'EME 3-Factor CCD Multi-Response [SIM]',
      full: 'Validation Study: 3-Factor Central Composite Design for Multi-Response EME',
      design: 'Rotatable Central Composite Design, 6 centre points (20 runs, synthetic validation data)',
    },
    bbd: {
      short: 'DES-Agarose EME BBD Multi-Analyte [SIM]',
      full: 'Validation Study: Box–Behnken Design for Multi-Analyte DES-Agarose EME',
      design: '3-Factor Box–Behnken Design, 3 centre points (15 runs, synthetic validation data)',
    },
    membrane: {
      short: 'EME Membrane Formulation Compare [SIM]',
      full: 'Validation Study: Agarose vs Polymer vs DES Membrane Comparison in EME',
      design: 'Comparative Membrane Study across Voltage & Donor pH (12 runs, synthetic validation data)',
    },
    calibration: {
      short: 'HPLC Calibration & Matrix Effect [SIM]',
      full: 'Validation Study: 7-Level Analytical Calibration & Spiked Matrix Comparison',
      design: 'Duplicate Calibration Curve (0.5–100 mg/L, 14 points, synthetic validation data)',
    },
  };
  const info = titles[key];
  return {
    id: `proj_val_${key}_${Date.now()}`,
    shortTitle: info.short,
    isBenchmark: false,
    createdAt: new Date().toISOString(),
    metadata: {
      title: info.full,
      authors: 'Optional Validation Dataset (User-Initiated)',
      affiliation: 'Tagged [SIM] — synthetic test values for workflow verification only',
      discipline: 'Analytical Chemistry',
      studyDesign: info.design,
      abstract: table.description,
      keywords: ['Analytical Chemistry', 'EME', 'DOE', 'Validation Test'],
      objectives: [
        'Verify DOE/RSM regression, Type-III ANOVA, lack-of-fit, desirability optimisation, and calibration diagnostics.',
      ],
      instruments: [],
      independentVars: [],
      dependentVars: [],
      controlledVars: [],
      groups: [],
      statisticalMethods: ['OLS/WLS regression', 'Type-III ANOVA', 'Derringer–Suich desirability'],
      equations: [],
      placeholdersFound: [],
      source: 'manual',
    },
    tables: [table],
    activeTableId: table.id,
    missingSlots: [],
    referenceFigures: [],
    discrepancies: [],
    roleConfig: {
      covariateCols: [],
      outcomeCols: [],
    },
  };
}

export const NewProjectView: React.FC<NewProjectViewProps> = ({
  projectCount,
  onCreateBlankProject,
  onOpenImportModal,
  onLoadValidationProject,
  onNavigate,
  hasActiveProject,
}) => {
  const { t, disciplineLabel } = useI18n();
  const [title, setTitle] = useState('');
  const [discipline, setDiscipline] = useState<Discipline>('Analytical Chemistry');

  const handleCreate = (goTo: ActiveNavSection) => {
    const clean = title.trim() || t('default.untitledStudy');
    onCreateBlankProject(clean, discipline, goTo);
    setTitle('');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 py-2">
      {/* Clean Header — Zero preloaded projects */}
      <div className="border-b border-slate-200 pb-6 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="font-mono text-[11px] uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5" />
            <span>{t('newProj.eyebrow')}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {t('newProj.title')}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {t('newProj.subtitle')}
          </p>
        </div>
        {hasActiveProject && (
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 border border-blue-200 bg-blue-50/50 px-3 py-2 rounded-md whitespace-nowrap shrink-0"
          >
            {t('newProj.returnActive')}
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
          </button>
        )}
      </div>

      {/* Primary Workflow Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onOpenImportModal('paper')}
          className="text-start bg-white border border-slate-200 hover:border-blue-400 rounded-md p-5 transition-colors flex flex-col justify-between gap-4 group"
        >
          <div className="space-y-2.5">
            <div className="w-9 h-9 rounded-md bg-slate-100 group-hover:bg-blue-50 text-slate-700 group-hover:text-blue-700 flex items-center justify-center transition-colors">
              <FileText className="w-4 h-4" />
            </div>
            <div className="text-sm font-semibold text-slate-900">{t('newProj.card.paper.title')}</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('newProj.card.paper.desc')}
            </p>
          </div>
          <div className="text-xs font-medium text-blue-700 inline-flex items-center gap-1">
            {t('newProj.card.paper.cta')} <ArrowRight className="w-3 h-3 rtl:rotate-180" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenImportModal('data')}
          className="text-start bg-white border border-slate-200 hover:border-blue-400 rounded-md p-5 transition-colors flex flex-col justify-between gap-4 group"
        >
          <div className="space-y-2.5">
            <div className="w-9 h-9 rounded-md bg-slate-100 group-hover:bg-blue-50 text-slate-700 group-hover:text-blue-700 flex items-center justify-center transition-colors">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="text-sm font-semibold text-slate-900">{t('newProj.card.data.title')}</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('newProj.card.data.desc')}
            </p>
          </div>
          <div className="text-xs font-medium text-blue-700 inline-flex items-center gap-1">
            {t('newProj.card.data.cta')} <ArrowRight className="w-3 h-3 rtl:rotate-180" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleCreate('doe_rsm')}
          className="text-start bg-white border border-slate-200 hover:border-blue-400 rounded-md p-5 transition-colors flex flex-col justify-between gap-4 group"
        >
          <div className="space-y-2.5">
            <div className="w-9 h-9 rounded-md bg-slate-100 group-hover:bg-blue-50 text-slate-700 group-hover:text-blue-700 flex items-center justify-center transition-colors">
              <Sliders className="w-4 h-4" />
            </div>
            <div className="text-sm font-semibold text-slate-900">{t('newProj.card.doe.title')}</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {t('newProj.card.doe.desc')}
            </p>
          </div>
          <div className="text-xs font-medium text-blue-700 inline-flex items-center gap-1">
            {t('newProj.card.doe.cta')} <ArrowRight className="w-3 h-3 rtl:rotate-180" />
          </div>
        </button>
      </div>

      {/* Create Blank Named Project */}
      <section className="bg-white border border-slate-200 rounded-md p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{t('newProj.blank.title')}</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {projectCount === 0
              ? t('newProj.blank.emptyNote')
              : t(projectCount === 1 ? 'newProj.blank.countOne' : 'newProj.blank.countMany', {
                  count: projectCount,
                })}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <label className="md:col-span-5 block space-y-1">
            <span className="text-xs font-medium text-slate-700">{t('newProj.blank.titleLabel')}</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('newProj.blank.titlePlaceholder')}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-600"
            />
          </label>
          <label className="md:col-span-4 block space-y-1">
            <span className="text-xs font-medium text-slate-700">{t('newProj.blank.disciplineLabel')}</span>
            <select
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value as Discipline)}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-600"
            >
              {DISCIPLINE_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {disciplineLabel(d)}
                </option>
              ))}
            </select>
          </label>
          <div className="md:col-span-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCreate('import_paper')}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium px-3.5 py-2 rounded-md whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('newProj.blank.createBtn')}
            </button>
          </div>
        </div>
      </section>

      {/* Scientific Integrity Safeguards strip */}
      <div className="bg-slate-100/80 border border-slate-200 rounded-md px-4 py-3 flex items-start gap-2.5 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-800">{t('newProj.policy.title')}</strong>{' '}
          {t('newProj.policy.body')}
        </p>
      </div>

      {/* Optional Validation Test Datasets (Explicit User Click Only) */}
      <section className="border-t border-slate-200 pt-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-3.5 h-3.5 text-slate-500" />
            <h2 className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
              {t('newProj.val.heading')}
            </h2>
          </div>
          <span className="font-mono text-[10.5px] text-slate-400">{t('newProj.val.tag')}</span>
        </div>
        <p className="text-xs text-slate-500">
          {t('newProj.val.desc')}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {[
            { key: 'ccd' as const, label: t('newProj.val.ccd.label'), meta: t('newProj.val.ccd.meta'), go: 'doe_rsm' as ActiveNavSection },
            { key: 'bbd' as const, label: t('newProj.val.bbd.label'), meta: t('newProj.val.bbd.meta'), go: 'eme_opt' as ActiveNavSection },
            { key: 'factorial' as const, label: t('newProj.val.factorial.label'), meta: t('newProj.val.factorial.meta'), go: 'doe_rsm' as ActiveNavSection },
            { key: 'membrane' as const, label: t('newProj.val.membrane.label'), meta: t('newProj.val.membrane.meta'), go: 'eme_opt' as ActiveNavSection },
            { key: 'calibration' as const, label: t('newProj.val.calibration.label'), meta: t('newProj.val.calibration.meta'), go: 'analytical_chem' as ActiveNavSection },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onLoadValidationProject(item.key, item.go)}
              className="text-start bg-white border border-slate-200 hover:border-slate-400 rounded-md px-3 py-2.5 transition-colors"
            >
              <div className="text-xs font-medium text-slate-800">{item.label}</div>
              <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{item.meta}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
