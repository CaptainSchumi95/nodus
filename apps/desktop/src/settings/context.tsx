import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { setCanvasFontScale, setThemeAccent, setThemeUiFont } from '../canvas/theme';
import {
  ACCENT_PRESETS,
  DEFAULT_SETTINGS,
  loadAppSettings,
  sanitizeSettings,
  saveAppSettings,
  UI_FONT_PRESETS,
  type AppSettings,
} from './types';

interface SettingsContextValue {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  replaceSettings: (next: AppSettings) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function applySettingsToDocument(settings: AppSettings): void {
  const root = document.documentElement;
  const accent = ACCENT_PRESETS[settings.accent] ?? ACCENT_PRESETS.cobalt;
  const uiFont = UI_FONT_PRESETS[settings.uiFont] ?? UI_FONT_PRESETS.condensed;

  root.style.setProperty('--ui-scale', String(settings.uiScale));
  root.style.setProperty('--accent-cobalt', accent.hex);
  root.style.setProperty('--accent-cobalt-hover', accent.hover);
  root.style.setProperty('--accent-rgb', accent.rgb);
  root.style.setProperty('--font-ui', uiFont);

  root.dataset.density = settings.density;
  root.dataset.reducedMotion = String(settings.reducedMotion);
  root.dataset.archimateStyle = settings.archimateColorStyle;
  root.lang = settings.locale;

  setThemeAccent(accent.hex, accent.rgb);
  setThemeUiFont(uiFont);
  setCanvasFontScale(settings.canvasTextScale);
}

// Apply synchronously on module load before first paint
applySettingsToDocument(loadAppSettings());

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());

  useEffect(() => {
    applySettingsToDocument(settings);
    saveAppSettings(settings);
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => sanitizeSettings({ ...prev, ...patch }));
  }, []);

  const replaceSettings = useCallback((next: AppSettings) => {
    setSettings(sanitizeSettings(next));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  return (
    <SettingsContext.Provider value={{ settings, updateSettings, replaceSettings, resetSettings }}>
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used within SettingsProvider');
  }
  return ctx;
}
