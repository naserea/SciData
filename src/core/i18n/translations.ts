export type AppLocale = 'en' | 'fa';

export const LOCALE_STORAGE_KEY = 'veristat_locale_v1';

export function isValidLocale(value: unknown): value is AppLocale {
  return value === 'en' || value === 'fa';
}

export function isRtlLocale(locale: AppLocale): boolean {
  return locale === 'fa';
}

export function getLocaleDir(locale: AppLocale): 'ltr' | 'rtl' {
  return locale === 'fa' ? 'rtl' : 'ltr';
}

export function loadSavedLocale(storage?: Pick<Storage, 'getItem'> | null): AppLocale {
  try {
    const store = storage !== undefined ? storage : typeof window !== 'undefined' ? window.localStorage : null;
    if (!store) return 'en';
    const raw = store.getItem(LOCALE_STORAGE_KEY);
    return isValidLocale(raw) ? raw : 'en';
  } catch {
    return 'en';
  }
}

export function saveLocale(locale: AppLocale, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const store = storage !== undefined ? storage : typeof window !== 'undefined' ? window.localStorage : null;
    if (!store) return;
    store.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export const EN_DICT = {
  // Document & Brand
  'app.name': 'VeriStat Lab',
  'app.title': 'VeriStat Lab — Scientific Data Analysis & Statistical Reproduction',
  'app.language.label': 'Language',
  'app.language.en': 'EN',
  'app.language.fa': 'فارسی',
  'app.language.switchToEn': 'Switch language to English',
  'app.language.switchToFa': 'تغییر زبان به فارسی',

  // Top Bar
  'nav.toggleSidebar': 'Toggle workspace navigation',
  'nav.closeSidebar': 'Close navigation',
  'nav.dismissSidebar': 'Dismiss sidebar overlay',
  'nav.quickNav': 'Quick navigation',
  'nav.sidebarLabel': 'Scientific workspace sidebar',
  'nav.top.new_project': 'New Project',
  'nav.top.advanced': 'Advanced',
  'nav.top.doe_rsm': 'DOE & RSM',
  'nav.top.eme_opt': 'EME',
  'nav.top.figures': 'Figures',
  'nav.top.export': 'Export',
  'nav.top.developer': 'Developer',
  'nav.importFiles': 'Import Files',

  // Sidebar Groups
  'nav.group.workspace': 'Workspace',
  'nav.group.analytical': 'Analytical & DOE Modules',
  'nav.group.outputs': 'Outputs & Publishing',
  'nav.group.about': 'Information',

  // Sidebar Items
  'nav.item.new_project': 'New Project',
  'nav.item.overview': 'Project Overview',
  'nav.item.import_paper': 'Import Scientific Paper',
  'nav.item.ai_analysis': 'AI Paper Analysis',
  'nav.item.import_data': 'Import Experimental Data',
  'nav.item.advanced': 'Advanced Mapping',
  'nav.item.analytical_chem': 'Analytical Chemistry',
  'nav.item.eme_opt': 'EME Optimisation',
  'nav.item.doe_rsm': 'DOE and RSM',
  'nav.item.statistics': 'Statistical Analysis',
  'nav.item.figures': 'Figures',
  'nav.item.tables': 'Tables',
  'nav.item.report': 'Scientific Report',
  'nav.item.export': 'Export',
  'nav.item.developer': 'About the Developer',

  // Sidebar Sections
  'sidebar.history': 'Project History ({count})',
  'sidebar.clear': 'Clear',
  'sidebar.noProjects': 'No saved projects yet.',
  'sidebar.sheetCountOne': '{count} sheet',
  'sidebar.sheetCountMany': '{count} sheets',
  'sidebar.deleteProject': 'Delete {title}',
  'sidebar.worksheets': 'Worksheets ({count})',
  'sidebar.addSheet': '+ Add',
  'sidebar.noSheets': 'No sheets yet.',
  'sidebar.testOptions': 'Test Options',
  'sidebar.reset': 'Reset',
  'sidebar.multiplicity': 'Multiplicity',
  'sidebar.mult.holm': 'Holm–Bonferroni',
  'sidebar.mult.bh': 'Benjamini–Hochberg',
  'sidebar.mult.none': 'Unadjusted',
  'sidebar.yates': 'Yates 2×2 correction',
  'sidebar.maxAge': 'Max age filter (optional)',
  'sidebar.noLimit': 'No limit',
  'sidebar.meanImpute': 'Simulate mean impute [SIM]',
  'sidebar.rowsExcludedOne': '{count} row excluded',
  'sidebar.rowsExcludedMany': '{count} rows excluded',

  // Empty Import Data View
  'emptyData.title': 'Import Experimental Data',
  'emptyData.desc': 'Upload raw Excel (.xlsx / .ods) workbooks or CSV files to create a new scientific project automatically.',
  'emptyData.cta': 'Choose CSV or Excel File',

  // App Toasts & Defaults
  'default.untitledStudy': 'Untitled Analytical Study',
  'toast.migratedOne': 'Migrated {count} saved project from previous browser storage.',
  'toast.migratedMany': 'Migrated {count} saved projects from previous browser storage.',
  'toast.createdProject': 'Created new project "{title}".',
  'toast.loadedValidation': 'Loaded optional validation dataset "{title}" (tagged [SIM]).',
  'toast.removedProject': 'Removed project from local history.',
  'toast.clearedHistory': 'Cleared project history.',
  'toast.importedStudyOne': 'Imported "{title}" ({count} worksheet).',
  'toast.importedStudyMany': 'Imported "{title}" ({count} worksheets).',
  'toast.createdWithSheets': 'Created project with {count} worksheet(s).',
  'toast.addedSheets': 'Added {count} worksheet(s) to "{title}".',
  'toast.restoredRows': 'Restored {label}.',
  'toast.excludedRows': 'Excluded {label} non-destructively.',
  'toast.noFiguresZip': 'No available figures to package yet — import or generate an experimental dataset first.',
  'toast.savedDigitised': 'Saved "{name}" ({count} points, tagged [DIG]).',
  'toast.exportError': 'Export error: {message}',

  // New Project View
  'newProj.eyebrow': 'Scientific Analysis & DOE Workbench',
  'newProj.title': 'Start a New Scientific Project',
  'newProj.subtitle':
    'Analyse published PDF papers, import raw Excel or CSV datasets, design and model DOE / Response Surface experiments, optimise EME extractions, and export publication-ready figures and tables.',
  'newProj.returnActive': 'Return to Active Project',
  'newProj.card.paper.title': 'Import Scientific Paper',
  'newProj.card.paper.desc':
    'Upload a PDF article or paste published results to extract editable tables, equations, ANOVA summaries, and provenance-tagged figure reconstructions.',
  'newProj.card.paper.cta': 'Open Paper Importer',
  'newProj.card.data.title': 'Import Experimental Data',
  'newProj.card.data.desc':
    'Load raw Excel (.xlsx / .ods) or CSV spreadsheets for independent statistical analysis, EME optimisation, calibration validation, and sequential figure generation.',
  'newProj.card.data.cta': 'Upload CSV / Excel',
  'newProj.card.doe.title': 'Create DOE / RSM Design',
  'newProj.card.doe.desc':
    'Generate Full/Fractional Factorial, CCD, Box–Behnken, Plackett–Burman, Taguchi, or Mixture matrices with randomisation, blocks, and blank response cells.',
  'newProj.card.doe.cta': 'Launch DOE Generator',
  'newProj.blank.title': 'Create Blank Workspace',
  'newProj.blank.emptyNote':
    'Your workspace starts completely clean with no preloaded manuscripts or sample history.',
  'newProj.blank.countOne':
    '{count} saved project in your local history (select from the sidebar at any time).',
  'newProj.blank.countMany':
    '{count} saved projects in your local history (select from the sidebar at any time).',
  'newProj.blank.titleLabel': 'Project Title',
  'newProj.blank.titlePlaceholder': 'e.g., DES-Agarose EME of Pharmaceutical Analytes',
  'newProj.blank.disciplineLabel': 'Primary Discipline',
  'newProj.blank.createBtn': 'Create Project',
  'newProj.policy.title': 'Scientific Integrity Policy:',
  'newProj.policy.body':
    'VeriStat Lab never fabricates experimental measurements, standard deviations, or replicate rows. Generated DOE designs leave response columns blank until measured; published paper reconstructions tag every table cell with explicit provenance (EXTRACTED, RECALCULATED, DIGITISED, ESTIMATED, or MISSING); and predicted optima are flagged as requiring experimental confirmation.',
  'newProj.val.heading': 'Optional Synthetic Validation Datasets (Load on Demand Only)',
  'newProj.val.tag': 'Tagged [SIM]',
  'newProj.val.desc':
    'Nothing is preloaded by default. Use any compact dataset below only if you wish to evaluate the DOE/RSM, EME, or calibration engines before uploading your own experimental files.',
  'newProj.val.ccd.label': '3-Factor CCD (20 runs)',
  'newProj.val.ccd.meta': 'Voltage, Time, pH → 4 responses',
  'newProj.val.bbd.label': '3-Factor BBD (15 runs)',
  'newProj.val.bbd.meta': 'DES-Agarose multi-analyte EME',
  'newProj.val.factorial.label': '2³ Factorial (11 runs)',
  'newProj.val.factorial.meta': 'Screening + 3 centre points',
  'newProj.val.membrane.label': 'Membranes (12 runs)',
  'newProj.val.membrane.meta': 'Plain vs Polymer vs DES',
  'newProj.val.calibration.label': 'Calibration (14 pts)',
  'newProj.val.calibration.meta': 'Neat vs spiked matrix HPLC',

  // Import Modal
  'import.title': 'Import Scientific Paper & Datasets',
  'import.subtitle': 'Supports any scientific discipline · PDF, Excel (.xlsx/.ods), CSV/TSV parsed locally.',
  'import.close': 'Close import modal',
  'import.mode.new': 'Create New Study',
  'import.mode.append': 'Add Sheet to Active Study',
  'import.studyTitle': 'Study Title (optional)',
  'import.studyTitlePlaceholder': 'Auto-detected from PDF / file',
  'import.discipline': 'Scientific Discipline',
  'import.disciplineAuto': 'Auto-detect from paper & dataset',
  'import.pdf.title': 'Upload Research Paper (PDF, optional)',
  'import.pdf.desc': 'Auto-segments IMRaD sections, detects discipline, extracts equations, captions & prepares AI Analysis',
  'import.slot.label': 'Link to Missing Data Slot (optional)',
  'import.slot.standalone': 'Standalone supplementary sheet',
  'import.slot.fulfilled': '[Fulfilled] ',
  'import.slot.open': '[Open] ',
  'import.data.title': 'Upload Excel (.xlsx, .ods) or CSV / TSV files',
  'import.data.desc': 'Auto-detects survival, RSM, spectral, longitudinal, clinical, and multi-panel experimental sheets',
  'import.openAiAfter': 'Open AI-Powered Scientific Paper Analysis right after import',
  'import.samples.heading': 'Quick Cross-Discipline Sample Datasets',
  'import.samples.survival.title': 'Oncology KM',
  'import.samples.survival.meta': 'Survival + ROC',
  'import.samples.rsm.title': 'CNC RSM DOE',
  'import.samples.rsm.meta': 'Mech Eng 2D contour',
  'import.samples.ftir.title': 'FTIR Spectrum',
  'import.samples.ftir.meta': 'Materials + peaks',
  'import.samples.hplc.title': 'HPLC Validation',
  'import.samples.hplc.meta': 'Pharma OLS/WLS',
  'import.cancel': 'Cancel',
  'import.submit.new': 'Import & Analyse',
  'import.submit.append': 'Add to Study',
  'import.err.noAppendFile': 'Please select at least one CSV, TSV, or Excel (.xlsx/.ods) file to add.',
  'import.err.noRows': 'No readable tabular rows were found in the uploaded file(s).',
  'import.err.parseFailed': 'Failed to parse file.',
  'import.err.noNewFile': 'Upload a PDF research paper, an Excel/CSV dataset, or both.',
  'import.err.importFailed': 'Failed to import files.',

  // Export Hub
  'export.eyebrow': 'Publication Export Centre',
  'export.title': 'Bulk ZIP Exports & Complete Scientific Report',
  'export.subtitle': 'Project: {title} · {figures} sequential figures · {tables} publication & reconstructed tables ready for archive packaging.',
  'export.figures.count': '{count} figures',
  'export.figures.title': 'Download All Figures (.zip)',
  'export.figures.desc': 'Packages every sequentially numbered figure with consistent filenames, FIGURE_INDEX.md/.csv, captions_and_metadata.json, and manifest.json.',
  'export.figures.svg': 'Editable Vector SVG (always included)',
  'export.figures.png300': 'High-resolution PNG (300 DPI)',
  'export.figures.png600': 'Ultra-high PNG (600 DPI — slower)',
  'export.figures.pdf': 'Individual Figure PDFs (with captions)',
  'export.tables.count': '{count} tables',
  'export.tables.title': 'Download All Tables (.zip)',
  'export.tables.desc': 'Includes both independently computed statistical/DOE tables and provenance-tagged reconstructed paper tables in every major publication format.',
  'export.tables.item1': 'Combined multi-sheet Excel workbook (.xlsx)',
  'export.tables.item2': 'Individual CSV files (formula-safe escaping)',
  'export.tables.item3': 'Individual formatted PDF tables',
  'export.tables.item4': 'Individual + combined LaTeX (booktabs) & Markdown',
  'export.tables.item5': 'TABLE_INDEX.md/.csv + manifest.json',
  'export.report.title': 'Complete Scientific Report (.pdf)',
  'export.report.desc': 'Generates a single paginated manuscript-style PDF containing cover metadata, abstract, statistical methods, embedded high-res figures with captions, formatted tables, and missing-data limitations.',
  'export.report.xlsx': 'Standalone Excel (.xlsx)',
  'export.report.json': 'Provenance Audit Bundle (.json)',
  'export.report.cta': 'Export Complete Report (.pdf)',

  // Developer Profile & Contact Page
  'dev.eyebrow': 'Developer Profile',
  'dev.returnWorkspace': 'Return to Workspace',
  'dev.returnProject': 'Return to Active Project',
  'dev.roleTitle': 'Developer & Creator of VeriStat Lab',
  'dev.appDesc': 'Scientific Data Analysis Platform',
  'dev.about.heading': 'About the Developer',
  'dev.about.body':
    'VeriStat Lab is a scientific software platform created and developed by Naser Ebrahimabadi to support researchers in scientific data analysis, statistical processing, analytical chemistry, experimental design (DOE and response surface methodology), and reproducible scientific figure and table generation.',
  'dev.about.scopeNote':
    'Designed around data transparency and provenance discipline, the platform keeps raw experimental measurements intact, flags missing values explicitly without fabrication, and provides structured export workflows for research documentation.',
  'dev.contact.heading': 'Contact Information',
  'dev.contact.subtitle': 'Direct channels for inquiries, feedback, and correspondence regarding VeriStat Lab.',
  'dev.contact.telegram': 'Telegram',
  'dev.contact.telegramOpen': 'Open Telegram',
  'dev.contact.telegramAria': 'Open Telegram profile {handle}',
  'dev.contact.telegramCopyAria': 'Copy Telegram handle {handle}',
  'dev.contact.email': 'Email',
  'dev.contact.emailOpen': 'Send Email',
  'dev.contact.emailAria': 'Send email to {address}',
  'dev.contact.emailCopyAria': 'Copy email address {address}',
  'dev.contact.copy': 'Copy',
  'dev.contact.copied': 'Copied',
  'dev.contact.toastCopied': 'Copied {value} to clipboard.',
  'dev.contact.toastCopyFailed': 'Unable to copy automatically. Please select and copy {value} manually.',
  'dev.ownership.heading': 'Software Ownership & Copyright',
  'dev.ownership.statement': 'Created and developed by Naser Ebrahimabadi.',
  'dev.ownership.copyright': '© 2026 Naser Ebrahimabadi. All rights reserved.',
  'dev.appInfo.heading': 'Application Information',
  'dev.appInfo.nameLabel': 'Application',
  'dev.appInfo.descLabel': 'Description',
  'dev.appInfo.versionLabel': 'Version',
  'dev.appInfo.versionSource': 'package.json metadata',
  'dev.appInfo.runtimeLabel': 'Runtime',
  'dev.appInfo.runtimeWeb': 'Web Application',
  'dev.appInfo.runtimeElectron': 'Desktop Application (Electron)',

  // Common labels
  'common.rows': 'rows',
  'common.cols': 'cols',
  'common.uploadMissing': 'Upload Missing Sheet',
  'common.view': 'View',
  'common.formula': 'Formula:',
} as const;

export type TranslationKey = keyof typeof EN_DICT;

export const FA_DICT: Record<TranslationKey, string> = {
  // Document & Brand
  'app.name': 'وری‌استت لب (VeriStat Lab)',
  'app.title': 'وری‌استت لب — تحلیل داده‌های علمی و بازتولید آماری',
  'app.language.label': 'انتخاب زبان',
  'app.language.en': 'EN',
  'app.language.fa': 'فارسی',
  'app.language.switchToEn': 'Switch language to English',
  'app.language.switchToFa': 'تغییر زبان به فارسی',

  // Top Bar
  'nav.toggleSidebar': 'باز و بسته کردن منوی فضای کاری',
  'nav.closeSidebar': 'بستن منو',
  'nav.dismissSidebar': 'بستن پس‌زمینه منو',
  'nav.quickNav': 'دسترسی سریع',
  'nav.sidebarLabel': 'نوار کناری فضای کاری علمی',
  'nav.top.new_project': 'پروژه جدید',
  'nav.top.advanced': 'پیشرفته',
  'nav.top.doe_rsm': 'DOE و RSM',
  'nav.top.eme_opt': 'EME',
  'nav.top.figures': 'نمودارها',
  'nav.top.export': 'خروجی',
  'nav.top.developer': 'توسعه‌دهنده',
  'nav.importFiles': 'بارگذاری فایل‌ها',

  // Sidebar Groups
  'nav.group.workspace': 'فضای کاری',
  'nav.group.analytical': 'ماژول‌های شیمی تجزیه و DOE',
  'nav.group.outputs': 'خروجی‌ها و انتشار',
  'nav.group.about': 'اطلاعات',

  // Sidebar Items
  'nav.item.new_project': 'پروژه جدید',
  'nav.item.overview': 'نمای کلی پروژه',
  'nav.item.import_paper': 'ورود مقاله علمی',
  'nav.item.ai_analysis': 'تحلیل هوشمند مقاله',
  'nav.item.import_data': 'ورود داده‌های آزمایشگاهی',
  'nav.item.advanced': 'نگاشت پیشرفته داده',
  'nav.item.analytical_chem': 'شیمی تجزیه',
  'nav.item.eme_opt': 'بهینه‌سازی EME',
  'nav.item.doe_rsm': 'طراحی آزمایش (DOE / RSM)',
  'nav.item.statistics': 'تحلیل آماری',
  'nav.item.figures': 'نمودارها و شکل‌ها',
  'nav.item.tables': 'جدول‌ها',
  'nav.item.report': 'گزارش علمی',
  'nav.item.export': 'خروجی و دانلود',
  'nav.item.developer': 'درباره توسعه‌دهنده',

  // Sidebar Sections
  'sidebar.history': 'تاریخچه پروژه‌ها ({count})',
  'sidebar.clear': 'پاک‌سازی',
  'sidebar.noProjects': 'هنوز پروژه‌ای ذخیره نشده است.',
  'sidebar.sheetCountOne': '{count} کاربرگ',
  'sidebar.sheetCountMany': '{count} کاربرگ',
  'sidebar.deleteProject': 'حذف {title}',
  'sidebar.worksheets': 'کاربرگ‌ها ({count})',
  'sidebar.addSheet': '+ افزودن',
  'sidebar.noSheets': 'هنوز کاربرگی وجود ندارد.',
  'sidebar.testOptions': 'تنظیمات آزمون آماری',
  'sidebar.reset': 'بازنشانی',
  'sidebar.multiplicity': 'تصحیح آزمون‌های چندگانه',
  'sidebar.mult.holm': 'هولم–بونفرونی (Holm–Bonferroni)',
  'sidebar.mult.bh': 'بنجامینی–هاچبرگ (BH)',
  'sidebar.mult.none': 'بدون تصحیح',
  'sidebar.yates': 'تصحیح یتس ۲×۲ (Yates)',
  'sidebar.maxAge': 'فیلتر حداکثر سن (اختیاری)',
  'sidebar.noLimit': 'بدون محدودیت',
  'sidebar.meanImpute': 'شبیه‌سازی جایگذاری میانگین [SIM]',
  'sidebar.rowsExcludedOne': '{count} ردیف حذف موقت شده',
  'sidebar.rowsExcludedMany': '{count} ردیف حذف موقت شده',

  // Empty Import Data View
  'emptyData.title': 'ورود داده‌های آزمایشگاهی',
  'emptyData.desc': 'فایل‌های اکسل (.xlsx / .ods) یا CSV خام را بارگذاری کنید تا یک پروژه علمی جدید به‌صورت خودکار ایجاد شود.',
  'emptyData.cta': 'انتخاب فایل CSV یا اکسل',

  // App Toasts & Defaults
  'default.untitledStudy': 'مطالعه تحلیلی بدون عنوان',
  'toast.migratedOne': '{count} پروژه ذخیره‌شده از حافظه قبلی مرورگر با موفقیت منتقل شد.',
  'toast.migratedMany': '{count} پروژه ذخیره‌شده از حافظه قبلی مرورگر با موفقیت منتقل شد.',
  'toast.createdProject': 'پروژه جدید «{title}» ایجاد شد.',
  'toast.loadedValidation': 'مجموعه‌داده اعتبارسنجی اختیاری «{title}» بارگذاری شد (برچسب [SIM]).',
  'toast.removedProject': 'پروژه از تاریخچه محلی حذف شد.',
  'toast.clearedHistory': 'تاریخچه پروژه‌ها پاک شد.',
  'toast.importedStudyOne': 'پروژه «{title}» وارد شد ({count} کاربرگ).',
  'toast.importedStudyMany': 'پروژه «{title}» وارد شد ({count} کاربرگ).',
  'toast.createdWithSheets': 'پروژه جدید با {count} کاربرگ ایجاد شد.',
  'toast.addedSheets': '{count} کاربرگ به «{title}» افزوده شد.',
  'toast.restoredRows': '{label} بازگردانی شد.',
  'toast.excludedRows': '{label} به‌صورت غیرمخرب کنار گذاشته شد.',
  'toast.noFiguresZip': 'هنوز نموداری برای بسته‌بندی آماده نیست — ابتدا یک مجموعه‌داده آزمایشگاهی وارد یا تولید کنید.',
  'toast.savedDigitised': '«{name}» ذخیره شد ({count} نقطه، برچسب [DIG]).',
  'toast.exportError': 'خطا در خروجی: {message}',

  // New Project View
  'newProj.eyebrow': 'میزکار تحلیل علمی و طراحی آزمایش (DOE)',
  'newProj.title': 'شروع یک پروژه علمی جدید',
  'newProj.subtitle':
    'مقالات علمی PDF را تحلیل کنید، داده‌های خام اکسل یا CSV را وارد نمایید، آزمایش‌های DOE و رویه پاسخ (RSM) را طراحی و مدل‌سازی کنید، استخراج‌های EME را بهینه سازید و نمودارها و جدول‌های آماده چاپ دریافت کنید.',
  'newProj.returnActive': 'بازگشت به پروژه فعال',
  'newProj.card.paper.title': 'ورود مقاله علمی',
  'newProj.card.paper.desc':
    'فایل PDF مقاله را بارگذاری یا متن نتایج را جای‌گذاری کنید تا جدول‌های قابل ویرایش، معادلات، خلاصه ANOVA و بازسازی نمودارها با برچسب منشأ استخراج شوند.',
  'newProj.card.paper.cta': 'باز کردن ورود مقاله',
  'newProj.card.data.title': 'ورود داده‌های آزمایشگاهی',
  'newProj.card.data.desc':
    'صفحه‌گسترده‌های خام اکسل (.xlsx / .ods) یا CSV را برای تحلیل آماری مستقل، بهینه‌سازی EME، اعتبارسنجی کالیبراسیون و تولید ترتیبی نمودارها بارگذاری کنید.',
  'newProj.card.data.cta': 'بارگذاری CSV / اکسل',
  'newProj.card.doe.title': 'ایجاد طرح DOE / RSM',
  'newProj.card.doe.desc':
    'ماتریس‌های فاکتوریل کامل و کسری، CCD، باکس–بنکن، پلاکت–برمن، تاگوچی یا طرح مخلوط را با تصادفی‌سازی، بلوک‌بندی و ستون‌های پاسخ خالی بسازید.',
  'newProj.card.doe.cta': 'اجرای مولد DOE',
  'newProj.blank.title': 'ایجاد فضای کاری خالی',
  'newProj.blank.emptyNote':
    'فضای کاری شما کاملاً تمیز و بدون هیچ مقاله از پیش بارگذاری‌شده یا تاریخچه نمونه آغاز می‌شود.',
  'newProj.blank.countOne':
    '{count} پروژه ذخیره‌شده در تاریخچه محلی شما وجود دارد (هر زمان از نوار کناری قابل انتخاب است).',
  'newProj.blank.countMany':
    '{count} پروژه ذخیره‌شده در تاریخچه محلی شما وجود دارد (هر زمان از نوار کناری قابل انتخاب است).',
  'newProj.blank.titleLabel': 'عنوان پروژه',
  'newProj.blank.titlePlaceholder': 'مثال: استخراج الکتروممبران DES-آگارز آنالیت‌های دارویی',
  'newProj.blank.disciplineLabel': 'رشته علمی اصلی',
  'newProj.blank.createBtn': 'ایجاد پروژه',
  'newProj.policy.title': 'سیاست صحت و امانت علمی:',
  'newProj.policy.body':
    'وری‌استت لب هرگز داده‌های آزمایشگاهی، انحراف معیار یا تکرارها را جعل یا تخمین مصنوعی نمی‌کند. طرح‌های DOE تولیدشده ستون پاسخ را تا زمان اندازه‌گیری خالی نگه می‌دارند؛ بازسازی مقالات هر سلول را با برچسب منشأ مشخص (EXTRACTED، RECALCULATED، DIGITISED، ESTIMATED یا MISSING) نشانه‌گذاری می‌کند؛ و نقاط بهینه پیش‌بینی‌شده نیازمند تأیید آزمایشگاهی علامت‌گذاری می‌شوند.',
  'newProj.val.heading': 'مجموعه‌داده‌های اعتبارسنجی مصنوعی اختیاری (بارگذاری فقط به درخواست کاربر)',
  'newProj.val.tag': 'برچسب [SIM]',
  'newProj.val.desc':
    'هیچ داده‌ای به‌صورت پیش‌فرض بارگذاری نشده است. تنها در صورتی از این مجموعه‌داده‌های فشرده استفاده کنید که بخواهید پیش از بارگذاری فایل‌های خود، موتورهای DOE/RSM، EME یا کالیبراسیون را بیازمایید.',
  'newProj.val.ccd.label': 'طرح CCD سه‌عاملی (۲۰ اجرا)',
  'newProj.val.ccd.meta': 'ولتاژ، زمان، pH ← ۴ پاسخ',
  'newProj.val.bbd.label': 'طرح BBD سه‌عاملی (۱۵ اجرا)',
  'newProj.val.bbd.meta': 'EME چندآنالیتی DES-آگارز',
  'newProj.val.factorial.label': 'فاکتوریل 2³ (۱۱ اجرا)',
  'newProj.val.factorial.meta': 'غربالگری + ۳ نقطه مرکزی',
  'newProj.val.membrane.label': 'مقایسه غشاها (۱۲ اجرا)',
  'newProj.val.membrane.meta': 'ساده در برابر پلیمری و DES',
  'newProj.val.calibration.label': 'کالیبراسیون (۱۴ نقطه)',
  'newProj.val.calibration.meta': 'HPLC استاندارد خالص و ماتریس اسپایک‌شده',

  // Import Modal
  'import.title': 'ورود مقاله علمی و مجموعه‌داده‌ها',
  'import.subtitle': 'پشتیبانی از تمامی رشته‌های علمی · پردازش محلی PDF، اکسل (.xlsx/.ods) و CSV/TSV.',
  'import.close': 'بستن پنجره ورود فایل',
  'import.mode.new': 'ایجاد مطالعه جدید',
  'import.mode.append': 'افزودن کاربرگ به مطالعه فعال',
  'import.studyTitle': 'عنوان مطالعه (اختیاری)',
  'import.studyTitlePlaceholder': 'تشخیص خودکار از PDF یا نام فایل',
  'import.discipline': 'رشته علمی',
  'import.disciplineAuto': 'تشخیص خودکار از مقاله و داده',
  'import.pdf.title': 'بارگذاری مقاله پژوهشی (PDF، اختیاری)',
  'import.pdf.desc': 'بخش‌بندی خودکار IMRaD، تشخیص رشته، استخراج معادلات و عنوان‌ها و آماده‌سازی تحلیل هوشمند',
  'import.slot.label': 'اتصال به جایگاه داده مفقود (اختیاری)',
  'import.slot.standalone': 'کاربرگ تکمیلی مستقل',
  'import.slot.fulfilled': '[تکمیل‌شده] ',
  'import.slot.open': '[باز] ',
  'import.data.title': 'بارگذاری فایل‌های اکسل (.xlsx، .ods) یا CSV / TSV',
  'import.data.desc': 'تشخیص خودکار داده‌های بقا، RSM، طیفی، طولی، بالینی و جدول‌های چندبخشی آزمایشگاهی',
  'import.openAiAfter': 'باز کردن تحلیل هوشمند مقاله بلافاصله پس از ورود',
  'import.samples.heading': 'مجموعه‌داده‌های نمونه میان‌رشته‌ای سریع',
  'import.samples.survival.title': 'بقای انکولوژی KM',
  'import.samples.survival.meta': 'بقا + منحنی ROC',
  'import.samples.rsm.title': 'طرح CNC RSM',
  'import.samples.rsm.meta': 'کانتور دوبعدی مکانیک',
  'import.samples.ftir.title': 'طیف FTIR',
  'import.samples.ftir.meta': 'مواد + تشخیص پیک‌ها',
  'import.samples.hplc.title': 'اعتبارسنجی HPLC',
  'import.samples.hplc.meta': 'داروسازی OLS/WLS',
  'import.cancel': 'انصراف',
  'import.submit.new': 'ورود و تحلیل',
  'import.submit.append': 'افزودن به مطالعه',
  'import.err.noAppendFile': 'لطفاً حداقل یک فایل CSV، TSV یا اکسل (.xlsx/.ods) انتخاب کنید.',
  'import.err.noRows': 'هیچ ردیف جدولی قابل خواندنی در فایل(های) بارگذاری‌شده یافت نشد.',
  'import.err.parseFailed': 'پردازش فایل ناموفق بود.',
  'import.err.noNewFile': 'یک مقاله PDF، یک فایل داده اکسل/CSV یا هر دو را بارگذاری کنید.',
  'import.err.importFailed': 'ورود فایل‌ها ناموفق بود.',

  // Export Hub
  'export.eyebrow': 'مرکز خروجی آماده انتشار',
  'export.title': 'خروجی‌های گروهی ZIP و گزارش علمی کامل',
  'export.subtitle': 'پروژه: {title} · {figures} نمودار ترتیبی · {tables} جدول آماده انتشار و بازسازی‌شده برای بسته‌بندی.',
  'export.figures.count': '{count} نمودار',
  'export.figures.title': 'دانلود همه نمودارها (.zip)',
  'export.figures.desc': 'تمام نمودارهای شماره‌گذاری‌شده را با نام‌گذاری منظم به‌همراه FIGURE_INDEX.md/.csv، captions_and_metadata.json و manifest.json بسته‌بندی می‌کند.',
  'export.figures.svg': 'فایل برداری قابل ویرایش SVG (همیشه شامل می‌شود)',
  'export.figures.png300': 'تصویر PNG با وضوح بالا (300 DPI)',
  'export.figures.png600': 'تصویر PNG فوق‌باکیفیت (600 DPI — کندتر)',
  'export.figures.pdf': 'فایل‌های PDF مجزای هر نمودار (با زیرنویس)',
  'export.tables.count': '{count} جدول',
  'export.tables.title': 'دانلود همه جدول‌ها (.zip)',
  'export.tables.desc': 'شامل جدول‌های آماری و DOE محاسبه‌شده مستقل و جدول‌های بازسازی‌شده مقاله با برچسب منشأ در تمامی قالب‌های معتبر علمی.',
  'export.tables.item1': 'فایل اکسل چندکاربرگه یکپارچه (.xlsx)',
  'export.tables.item2': 'فایل‌های مجزای CSV (ایمن در برابر تزریق فرمول)',
  'export.tables.item3': 'جدول‌های PDF قالب‌بندی‌شده مجزا',
  'export.tables.item4': 'خروجی مجزا و یکپارچه LaTeX (booktabs) و Markdown',
  'export.tables.item5': 'فهرست TABLE_INDEX.md/.csv + manifest.json',
  'export.report.title': 'گزارش علمی کامل (.pdf)',
  'export.report.desc': 'یک فایل PDF صفحه‌بندی‌شده به سبک مقاله شامل اطلاعات جلد، چکیده، روش‌های آماری، نمودارهای باکیفیت با زیرنویس، جدول‌ها و محدودیت‌های داده مفقود تولید می‌کند.',
  'export.report.xlsx': 'اکسل مستقل (.xlsx)',
  'export.report.json': 'بسته ممیزی و منشأ داده (.json)',
  'export.report.cta': 'تولید گزارش کامل (.pdf)',

  // Developer Profile & Contact Page
  'dev.eyebrow': 'معرفی توسعه‌دهنده',
  'dev.returnWorkspace': 'بازگشت به فضای کاری',
  'dev.returnProject': 'بازگشت به پروژه فعال',
  'dev.roleTitle': 'توسعه‌دهنده و سازنده VeriStat Lab',
  'dev.appDesc': 'پلتفرم تحلیل داده‌های علمی',
  'dev.about.heading': 'درباره توسعه‌دهنده و نرم‌افزار',
  'dev.about.body':
    'نرم‌افزار VeriStat Lab یک پلتفرم علمی است که توسط ناصر ابراهیم‌آبادی (Naser Ebrahimabadi) برای پشتیبانی از پژوهشگران در تحلیل داده‌های علمی، پردازش آماری، شیمی تجزیه، طراحی آزمایش (DOE و روش سطح پاسخ) و تولید تکرارپذیر نمودارها و جدول‌های علمی طراحی و توسعه یافته است.',
  'dev.about.scopeNote':
    'این پلتفرم بر پایه شفافیت داده و ثبت دقیق منشأ محاسبات ساخته شده است؛ داده‌های خام آزمایشگاهی را دست‌نخورده نگه می‌دارد، مقادیر مفقود را بدون جعل به‌طور صریح مشخص می‌کند و ابزارهای خروجی استاندارد برای مستندسازی پژوهش ارائه می‌دهد.',
  'dev.contact.heading': 'اطلاعات تماس',
  'dev.contact.subtitle': 'راه‌های ارتباطی مستقیم برای پرسش، بازخورد و مکاتبه درباره VeriStat Lab.',
  'dev.contact.telegram': 'تلگرام',
  'dev.contact.telegramOpen': 'باز کردن تلگرام',
  'dev.contact.telegramAria': 'باز کردن صفحه تلگرام {handle}',
  'dev.contact.telegramCopyAria': 'کپی شناسه تلگرام {handle}',
  'dev.contact.email': 'ایمیل',
  'dev.contact.emailOpen': 'ارسال ایمیل',
  'dev.contact.emailAria': 'ارسال ایمیل به {address}',
  'dev.contact.emailCopyAria': 'کپی نشانی ایمیل {address}',
  'dev.contact.copy': 'کپی',
  'dev.contact.copied': 'کپی شد',
  'dev.contact.toastCopied': 'مقدار {value} در حافظه کپی شد.',
  'dev.contact.toastCopyFailed': 'کپی خودکار ممکن نشد. لطفاً {value} را به‌صورت دستی کپی کنید.',
  'dev.ownership.heading': 'مالکیت نرم‌افزار و حق نشر',
  'dev.ownership.statement': 'طراحی و توسعه یافته توسط ناصر ابراهیم‌آبادی (Naser Ebrahimabadi).',
  'dev.ownership.copyright': '© 2026 Naser Ebrahimabadi. All rights reserved.',
  'dev.appInfo.heading': 'اطلاعات نرم‌افزار',
  'dev.appInfo.nameLabel': 'نام نرم‌افزار',
  'dev.appInfo.descLabel': 'توضیح',
  'dev.appInfo.versionLabel': 'نسخه',
  'dev.appInfo.versionSource': 'متادیتای package.json',
  'dev.appInfo.runtimeLabel': 'محیط اجرا',
  'dev.appInfo.runtimeWeb': 'نسخه وب',
  'dev.appInfo.runtimeElectron': 'نسخه دسکتاپ (Electron)',

  // Common labels
  'common.rows': 'ردیف',
  'common.cols': 'ستون',
  'common.uploadMissing': 'بارگذاری کاربرگ مفقود',
  'common.view': 'نمایش کد',
  'common.formula': 'فرمول:',
};

export const DISCIPLINE_FA: Record<string, string> = {
  'Analytical Chemistry': 'شیمی تجزیه',
  'Chemistry & Analytical Chemistry': 'شیمی و شیمی تجزیه',
  'Chemical Engineering': 'مهندسی شیمی',
  'Pharmaceutical Sciences': 'علوم دارویی',
  'Dermatology & Pharmaceutical Sciences': 'پوست و علوم دارویی',
  'Materials Science & Nanotechnology': 'علم مواد و فناوری نانو',
  'Biomedical Engineering': 'مهندسی پزشکی',
  'Medicine & Clinical Research': 'پزشکی و پژوهش‌های بالینی',
  'Environmental Science': 'علوم محیط زیست',
  'Biology & Biotechnology': 'زیست‌شناسی و زیست‌فناوری',
  'Agriculture & Food Science': 'کشاورزی و علوم غذایی',
  'Mechanical Engineering': 'مهندسی مکانیک',
  'Electrical & Computer Engineering': 'مهندسی برق و کامپیوتر',
  Physics: 'فیزیک',
  'Social, Survey & Quantitative Sciences': 'علوم اجتماعی، پیمایشی و کمی',
  'General Experimental': 'آزمایشگاهی عمومی',
};

export const PAPER_SECTION_FA: Record<string, string> = {
  Abstract: 'چکیده',
  Introduction: 'مقدمه',
  'Materials and Methods': 'مواد و روش‌ها',
  'Experimental Design': 'طراحی آزمایش',
  Results: 'نتایج',
  'Statistical Analysis': 'تحلیل آماری',
  Discussion: 'بحث',
  Conclusion: 'نتیجه‌گیری',
  Supplementary: 'اطلاعات تکمیلی',
  'Supplementary Materials': 'مواد تکمیلی',
  'Tables and Figure Captions': 'عناوین جدول‌ها و نمودارها',
};

export function translateKey(
  locale: AppLocale,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = locale === 'fa' ? FA_DICT : EN_DICT;
  let text: string = dict[key] ?? EN_DICT[key];
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function translateDiscipline(discipline: string, locale: AppLocale): string {
  if (locale !== 'fa') return discipline;
  return DISCIPLINE_FA[discipline] ?? discipline;
}

export function translatePaperSection(section: string, locale: AppLocale): string {
  if (locale !== 'fa') return section;
  return PAPER_SECTION_FA[section] ?? section;
}
