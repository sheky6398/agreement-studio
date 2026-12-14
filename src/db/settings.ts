import { toNfc } from '../lib/normalize';
import type { Lang, PageMarginsMm, PageSettings, Settings } from '../model/types';
import { db, type SettingsRecord } from './dexie';

export const DEFAULT_PAGE_SETTINGS: PageSettings = {
  size: 'A4',
  marginMm: { top: 20, right: 18, bottom: 20, left: 18 },
  fontSizePt: 12,
  numbering: 'latin',
  footer: 'Page {n} of {total}',
  stampPaperTopGapMm: 0,
};

export const DEFAULT_SETTINGS: Settings = {
  appLanguage: 'en',
  defaultDocLang: 'en',
  numbering: 'latin',
  typingMode: 'roman_to_hindi',
  userWords: {},
};

function cloneMargins(margins: PageMarginsMm): PageMarginsMm {
  return {
    top: margins.top,
    right: margins.right,
    bottom: margins.bottom,
    left: margins.left,
  };
}

function toCleanSettings(record: SettingsRecord): Settings {
  return {
    appLanguage: record.appLanguage,
    defaultDocLang: record.defaultDocLang,
    numbering: record.numbering,
    typingMode: record.typingMode,
    ...(record.lastBackupAt !== undefined ? { lastBackupAt: record.lastBackupAt } : {}),
    ...(record.defaultPageMarginsMm !== undefined
      ? { defaultPageMarginsMm: cloneMargins(record.defaultPageMarginsMm) }
      : {}),
    ...(record.defaultFontSizePt !== undefined
      ? { defaultFontSizePt: record.defaultFontSizePt }
      : {}),
    ...(record.defaultStampPaperTopGapMm !== undefined
      ? { defaultStampPaperTopGapMm: record.defaultStampPaperTopGapMm }
      : {}),
    userWords: { ...record.userWords },
  };
}

/**
 * Resolves effective A4 default page settings from user `Settings`, falling back
 * to `DEFAULT_PAGE_SETTINGS` (`20/18/20/18` mm, `12` pt, `0` mm stamp gap).
 */
export function resolveDefaultPageSettings(settings: Settings, docLang?: Lang): PageSettings {
  const lang = docLang ?? settings.defaultDocLang;
  const footer = lang === 'en' ? 'Page {n} of {total}' : 'पृष्ठ {n} / {total}';
  const margins = settings.defaultPageMarginsMm;
  return {
    size: 'A4',
    marginMm: {
      top: margins?.top ?? DEFAULT_PAGE_SETTINGS.marginMm.top,
      right: margins?.right ?? DEFAULT_PAGE_SETTINGS.marginMm.right,
      bottom: margins?.bottom ?? DEFAULT_PAGE_SETTINGS.marginMm.bottom,
      left: margins?.left ?? DEFAULT_PAGE_SETTINGS.marginMm.left,
    },
    fontSizePt: settings.defaultFontSizePt ?? DEFAULT_PAGE_SETTINGS.fontSizePt,
    numbering: settings.numbering,
    footer,
    stampPaperTopGapMm:
      settings.defaultStampPaperTopGapMm ?? DEFAULT_PAGE_SETTINGS.stampPaperTopGapMm ?? 0,
  };
}

/**
 * Loads app settings from IndexedDB, creating defaults on first run.
 */
export async function getSettings(): Promise<Settings> {
  const existing = await db.settings.get('app');
  if (existing) {
    return toCleanSettings(existing);
  }
  const initial: SettingsRecord = {
    id: 'app',
    ...DEFAULT_SETTINGS,
    userWords: { ...DEFAULT_SETTINGS.userWords },
  };
  await db.settings.put(initial);
  return toCleanSettings(initial);
}

/**
 * Updates persisted app settings with a partial patch.
 */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings();
  const nextMargins =
    patch.defaultPageMarginsMm !== undefined
      ? cloneMargins(patch.defaultPageMarginsMm)
      : current.defaultPageMarginsMm !== undefined
        ? cloneMargins(current.defaultPageMarginsMm)
        : undefined;
  const nextFontSizePt =
    patch.defaultFontSizePt !== undefined ? patch.defaultFontSizePt : current.defaultFontSizePt;
  const nextStampGapMm =
    patch.defaultStampPaperTopGapMm !== undefined
      ? patch.defaultStampPaperTopGapMm
      : current.defaultStampPaperTopGapMm;

  const next: SettingsRecord = {
    id: 'app',
    appLanguage: patch.appLanguage ?? current.appLanguage,
    defaultDocLang: patch.defaultDocLang ?? current.defaultDocLang,
    numbering: patch.numbering ?? current.numbering,
    typingMode: patch.typingMode ?? current.typingMode,
    lastBackupAt: patch.lastBackupAt !== undefined ? patch.lastBackupAt : current.lastBackupAt,
    ...(nextMargins !== undefined ? { defaultPageMarginsMm: nextMargins } : {}),
    ...(nextFontSizePt !== undefined ? { defaultFontSizePt: nextFontSizePt } : {}),
    ...(nextStampGapMm !== undefined ? { defaultStampPaperTopGapMm: nextStampGapMm } : {}),
    userWords: patch.userWords ? { ...patch.userWords } : { ...current.userWords },
  };
  await db.settings.put(next);
  return toCleanSettings(next);
}

/**
 * Learns a single Roman -> Devanagari word choice into `Settings.userWords` (NFC-normalized).
 */
export async function saveUserWord(roman: string, devanagari: string): Promise<Settings> {
  const key = roman.trim().toLowerCase();
  const value = toNfc(devanagari).trim();
  if (!key || !value) {
    return getSettings();
  }
  const current = await getSettings();
  if (current.userWords[key] === value) {
    return current;
  }
  return updateSettings({
    userWords: {
      ...current.userWords,
      [key]: value,
    },
  });
}
