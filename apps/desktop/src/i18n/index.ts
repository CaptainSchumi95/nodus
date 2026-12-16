import { useCallback } from 'react';
import { useSettings } from '../settings/context';
import type { Locale } from '../settings/types';
import { en, type TranslationKey } from './en';
import { sk } from './sk';

export type { TranslationKey };

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = locale === 'sk' ? sk : en;
  let out = dict[key] ?? en[key] ?? String(key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      out = out.split(`{${k}}`).join(String(v));
    }
  }
  return out;
}

export function useI18n() {
  const { settings, updateSettings } = useSettings();
  const locale = settings.locale;

  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  );

  const setLocale = useCallback(
    (next: Locale) => {
      updateSettings({ locale: next });
    },
    [updateSettings],
  );

  return { locale, setLocale, t };
}
