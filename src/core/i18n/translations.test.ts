import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISCIPLINE_FA,
  EN_DICT,
  FA_DICT,
  LOCALE_STORAGE_KEY,
  PAPER_SECTION_FA,
  getLocaleDir,
  isRtlLocale,
  isValidLocale,
  loadSavedLocale,
  saveLocale,
  translateDiscipline,
  translateKey,
  translatePaperSection,
  type TranslationKey,
} from './translations';
import { ALL_PAPER_SECTIONS } from '../ai/constants';

test('EN_DICT and FA_DICT have identical keys and non-empty Persian values', () => {
  const enKeys = Object.keys(EN_DICT).sort();
  const faKeys = Object.keys(FA_DICT).sort();
  assert.deepEqual(faKeys, enKeys);

  for (const key of enKeys as TranslationKey[]) {
    const val = FA_DICT[key];
    assert.equal(typeof val, 'string', `FA_DICT[${key}] must be a string`);
    assert.ok(val.trim().length > 0, `FA_DICT[${key}] must not be empty`);
  }
});

test('translateKey preserves placeholder interpolation across English and Persian', () => {
  assert.equal(translateKey('en', 'sidebar.history', { count: 4 }), 'Project History (4)');
  assert.equal(translateKey('fa', 'sidebar.history', { count: 4 }), 'تاریخچه پروژه‌ها (4)');
  assert.equal(
    translateKey('fa', 'toast.createdProject', { title: 'EME Study' }),
    'پروژه جدید «EME Study» ایجاد شد.'
  );

  // Every placeholder in EN_DICT must also appear in FA_DICT
  for (const key of Object.keys(EN_DICT) as TranslationKey[]) {
    const enPlaceholders = (EN_DICT[key].match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort();
    const faPlaceholders = (FA_DICT[key].match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort();
    assert.deepEqual(
      faPlaceholders,
      enPlaceholders,
      `Placeholder mismatch for key "${key}": en=${enPlaceholders.join(',')} fa=${faPlaceholders.join(',')}`
    );
  }
});

test('RTL and direction helpers work accurately for en and fa', () => {
  assert.equal(isRtlLocale('en'), false);
  assert.equal(isRtlLocale('fa'), true);
  assert.equal(getLocaleDir('en'), 'ltr');
  assert.equal(getLocaleDir('fa'), 'rtl');
  assert.equal(isValidLocale('en'), true);
  assert.equal(isValidLocale('fa'), true);
  assert.equal(isValidLocale('fr'), false);
  assert.equal(isValidLocale(null), false);
});

test('loadSavedLocale and saveLocale handle persistence and invalid values safely', () => {
  const map = new Map<string, string>();
  const mockStore = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };

  assert.equal(loadSavedLocale(mockStore), 'en');
  saveLocale('fa', mockStore);
  assert.equal(map.get(LOCALE_STORAGE_KEY), 'fa');
  assert.equal(loadSavedLocale(mockStore), 'fa');

  map.set(LOCALE_STORAGE_KEY, 'invalid-locale');
  assert.equal(loadSavedLocale(mockStore), 'en');

  saveLocale('en', mockStore);
  assert.equal(loadSavedLocale(mockStore), 'en');
});

test('all paper sections and core disciplines have Persian translations', () => {
  for (const sec of ALL_PAPER_SECTIONS) {
    assert.ok(PAPER_SECTION_FA[sec], `Missing Persian translation for paper section: ${sec}`);
    assert.equal(translatePaperSection(sec, 'en'), sec);
    assert.equal(translatePaperSection(sec, 'fa'), PAPER_SECTION_FA[sec]);
  }
  assert.ok(Object.keys(DISCIPLINE_FA).length >= 14);
  assert.equal(translateDiscipline('Analytical Chemistry', 'fa'), 'شیمی تجزیه');
  assert.equal(translateDiscipline('Analytical Chemistry', 'en'), 'Analytical Chemistry');
  assert.equal(translateDiscipline('Custom Field', 'fa'), 'Custom Field');
});
