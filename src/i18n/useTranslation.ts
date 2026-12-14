import { useCallback } from 'react';
import type { AppLanguage } from '../model/types';
import { useAppStore } from '../store/useAppStore';
import enJson from './en.json';
import hiJson from './hi.json';

export type TranslationKey = keyof typeof enJson;
export type TranslationVars = Record<string, string | number>;

// Compile-time check that Hindi translations include every English key
const hiTranslations: Record<TranslationKey, string> = hiJson;
const enTranslations: Record<TranslationKey, string> = enJson;

export function translate(
  lang: AppLanguage,
  key: TranslationKey,
  vars?: TranslationVars
): string {
  const dict = lang === 'hi' ? hiTranslations : enTranslations;
  let template: string = dict[key] ?? enTranslations[key] ?? key;

  if (vars) {
    template = template.replace(/\{\{(\w+)\}\}/g, (_match, varName: string) => {
      const value = vars[varName];
      return value !== undefined ? String(value) : `{{${varName}}}`;
    });
  }

  return template;
}

export function useTranslation(): {
  t: (key: TranslationKey, vars?: TranslationVars) => string;
  lang: AppLanguage;
} {
  const lang = useAppStore((state) => state.settings.appLanguage);
  const t = useCallback(
    (key: TranslationKey, vars?: TranslationVars) => translate(lang, key, vars),
    [lang]
  );

  return { t, lang };
}
