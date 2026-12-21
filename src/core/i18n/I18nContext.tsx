import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  type AppLocale,
  type TranslationKey,
  getLocaleDir,
  isRtlLocale,
  loadSavedLocale,
  saveLocale,
  translateDiscipline,
  translateKey,
  translatePaperSection,
} from './translations';

interface I18nContextValue {
  locale: AppLocale;
  isRtl: boolean;
  dir: 'ltr' | 'rtl';
  setLocale: (next: AppLocale) => void;
  toggleLocale: () => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  tx: (en: string, fa: string) => string;
  disciplineLabel: (discipline: string) => string;
  sectionLabel: (section: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<AppLocale>(() => loadSavedLocale());

  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
    saveLocale(next);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: AppLocale = prev === 'en' ? 'fa' : 'en';
      saveLocale(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const dir = getLocaleDir(locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    document.title = translateKey(locale, 'app.title');
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      isRtl: isRtlLocale(locale),
      dir: getLocaleDir(locale),
      setLocale,
      toggleLocale,
      t: (key, vars) => translateKey(locale, key, vars),
      tx: (en, fa) => (locale === 'fa' ? fa : en),
      disciplineLabel: (d) => translateDiscipline(d, locale),
      sectionLabel: (s) => translatePaperSection(s, locale),
    }),
    [locale, setLocale, toggleLocale]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      locale: 'en',
      isRtl: false,
      dir: 'ltr',
      setLocale: () => {},
      toggleLocale: () => {},
      t: (key, vars) => translateKey('en', key, vars),
      tx: (en) => en,
      disciplineLabel: (d) => d,
      sectionLabel: (s) => s,
    };
  }
  return ctx;
}
