export const APP_VERSION = '0.6.0';
export const APP_STAGE = 'BETA';
export const SETTINGS_STORAGE_KEY = 'nodus.app.settings.v1';
const EMPTY_STARTUP_MIGRATION_KEY = 'nodus.migrated.emptyStartup.v1';

export type Locale = 'en' | 'sk';
export type AccentPreset = 'cobalt' | 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose';
export type UiFontPreset = 'condensed' | 'system' | 'mono';
export type UiDensity = 'compact' | 'comfortable' | 'spacious';
export type GridStyle = 'dots' | 'lines' | 'cross' | 'none';
export type MinimapMode = 'xray' | 'always' | 'off';
export type StartupBehavior = 'dashboard' | 'empty' | 'last_project' | 'showcase' | 'new_project_modal';
export type ExportThemePref = 'dark' | 'light';
export type ArchimateColorStyle = 'nodus_dark' | 'archi_classic';
export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'canvas'
  | 'editor'
  | 'project'
  | 'ai'
  | 'integrations'
  | 'about';

export const ACCENT_PRESETS: Record<
  AccentPreset,
  { hex: string; hover: string; rgb: string; label: string }
> = {
  cobalt: { hex: '#4F8CFF', hover: '#6198FF', rgb: '79, 140, 255', label: 'Cobalt' },
  cyan: { hex: '#38BDF8', hover: '#56C8FA', rgb: '56, 189, 248', label: 'Cyan' },
  violet: { hex: '#A78BFA', hover: '#B9A3FB', rgb: '167, 139, 250', label: 'Violet' },
  emerald: { hex: '#34D399', hover: '#52DCA8', rgb: '52, 211, 153', label: 'Emerald' },
  amber: { hex: '#F59E0B', hover: '#F7AE33', rgb: '245, 158, 11', label: 'Amber' },
  rose: { hex: '#FB7185', hover: '#FC8D9D', rgb: '251, 113, 133', label: 'Rose' },
};

export const UI_FONT_PRESETS: Record<UiFontPreset, string> = {
  condensed: "'Roboto Condensed', sans-serif",
  system: "'Segoe UI', system-ui, -apple-system, sans-serif",
  mono: "'JetBrains Mono', 'Iosevka', monospace",
};

export interface AppSettings {
  // General
  locale: Locale;
  startupBehavior: StartupBehavior;
  confirmBeforeDelete: boolean;
  autoCheckUpdates: boolean;
  defaultExportTheme: ExportThemePref;
  pngExportScale: 1 | 2 | 3;

  // Appearance
  uiScale: number;
  canvasTextScale: number;
  accent: AccentPreset;
  uiFont: UiFontPreset;
  density: UiDensity;
  reducedMotion: boolean;
  showAttributionBadges: boolean;
  archimateColorStyle: ArchimateColorStyle;

  // Canvas & Interaction
  gridStyle: GridStyle;
  gridSize: 10 | 16 | 20 | 24;
  snapToGrid: boolean;
  snapStep: 5 | 10 | 20;
  zoomSensitivity: number;
  autoRenameOnCreate: boolean;
  showDockLabels: boolean;
  showToolHints: boolean;
  minimapMode: MinimapMode;
  defaultEdgeRouting: 'orthogonal' | 'straight';
  zenLaserDefault: boolean;

  // Editor & Live DSL
  dslFontSize: number;
  dslWordWrap: boolean;
  dslAutoSync: boolean;
  dslSyncDelayMs: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  locale: 'en',
  startupBehavior: 'dashboard',
  confirmBeforeDelete: true,
  autoCheckUpdates: true,
  defaultExportTheme: 'dark',
  pngExportScale: 2,

  uiScale: 1.0,
  canvasTextScale: 1.0,
  accent: 'cobalt',
  uiFont: 'condensed',
  density: 'comfortable',
  reducedMotion: false,
  showAttributionBadges: true,
  archimateColorStyle: 'nodus_dark',

  gridStyle: 'dots',
  gridSize: 20,
  snapToGrid: true,
  snapStep: 5,
  zoomSensitivity: 0.09,
  autoRenameOnCreate: true,
  showDockLabels: true,
  showToolHints: true,
  minimapMode: 'xray',
  defaultEdgeRouting: 'orthogonal',
  zenLaserDefault: true,

  dslFontSize: 12.5,
  dslWordWrap: false,
  dslAutoSync: true,
  dslSyncDelayMs: 280,
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function pickOne<T extends string | number>(val: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(val as T) ? (val as T) : fallback;
}

export function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const num = (k: string, min: number, max: number, fb: number): number => {
    const v = obj[k];
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fb;
  };
  const bool = (k: string, fb: boolean): boolean =>
    typeof obj[k] === 'boolean' ? (obj[k] as boolean) : fb;

  return {
    locale: pickOne(obj.locale, ['en', 'sk'] as const, DEFAULT_SETTINGS.locale),
    startupBehavior: pickOne(
      obj.startupBehavior,
      ['dashboard', 'empty', 'last_project', 'showcase', 'new_project_modal'] as const,
      DEFAULT_SETTINGS.startupBehavior,
    ),
    confirmBeforeDelete: bool('confirmBeforeDelete', DEFAULT_SETTINGS.confirmBeforeDelete),
    autoCheckUpdates: bool('autoCheckUpdates', DEFAULT_SETTINGS.autoCheckUpdates),
    defaultExportTheme: pickOne(
      obj.defaultExportTheme,
      ['dark', 'light'] as const,
      DEFAULT_SETTINGS.defaultExportTheme,
    ),
    pngExportScale: pickOne(obj.pngExportScale, [1, 2, 3] as const, DEFAULT_SETTINGS.pngExportScale),

    uiScale: Math.round(num('uiScale', 0.85, 1.3, DEFAULT_SETTINGS.uiScale) * 20) / 20,
    canvasTextScale:
      Math.round(num('canvasTextScale', 0.8, 1.35, DEFAULT_SETTINGS.canvasTextScale) * 20) / 20,
    accent: pickOne(
      obj.accent,
      ['cobalt', 'cyan', 'violet', 'emerald', 'amber', 'rose'] as const,
      DEFAULT_SETTINGS.accent,
    ),
    uiFont: pickOne(obj.uiFont, ['condensed', 'system', 'mono'] as const, DEFAULT_SETTINGS.uiFont),
    density: pickOne(
      obj.density,
      ['compact', 'comfortable', 'spacious'] as const,
      DEFAULT_SETTINGS.density,
    ),
    reducedMotion: bool('reducedMotion', DEFAULT_SETTINGS.reducedMotion),
    showAttributionBadges: bool('showAttributionBadges', DEFAULT_SETTINGS.showAttributionBadges),
    archimateColorStyle: pickOne(
      obj.archimateColorStyle,
      ['nodus_dark', 'archi_classic'] as const,
      DEFAULT_SETTINGS.archimateColorStyle,
    ),

    gridStyle: pickOne(
      obj.gridStyle,
      ['dots', 'lines', 'cross', 'none'] as const,
      DEFAULT_SETTINGS.gridStyle,
    ),
    gridSize: pickOne(obj.gridSize, [10, 16, 20, 24] as const, DEFAULT_SETTINGS.gridSize),
    snapToGrid: bool('snapToGrid', DEFAULT_SETTINGS.snapToGrid),
    snapStep: pickOne(obj.snapStep, [5, 10, 20] as const, DEFAULT_SETTINGS.snapStep),
    zoomSensitivity:
      Math.round(num('zoomSensitivity', 0.04, 0.18, DEFAULT_SETTINGS.zoomSensitivity) * 100) / 100,
    autoRenameOnCreate: bool('autoRenameOnCreate', DEFAULT_SETTINGS.autoRenameOnCreate),
    showDockLabels: bool('showDockLabels', DEFAULT_SETTINGS.showDockLabels),
    showToolHints: bool('showToolHints', DEFAULT_SETTINGS.showToolHints),
    minimapMode: pickOne(
      obj.minimapMode,
      ['xray', 'always', 'off'] as const,
      DEFAULT_SETTINGS.minimapMode,
    ),
    defaultEdgeRouting: pickOne(
      obj.defaultEdgeRouting,
      ['orthogonal', 'straight'] as const,
      DEFAULT_SETTINGS.defaultEdgeRouting,
    ),
    zenLaserDefault: bool('zenLaserDefault', DEFAULT_SETTINGS.zenLaserDefault),

    dslFontSize: Math.round(num('dslFontSize', 11, 18, DEFAULT_SETTINGS.dslFontSize) * 2) / 2,
    dslWordWrap: bool('dslWordWrap', DEFAULT_SETTINGS.dslWordWrap),
    dslAutoSync: bool('dslAutoSync', DEFAULT_SETTINGS.dslAutoSync),
    dslSyncDelayMs: Math.round(
      num('dslSyncDelayMs', 150, 800, DEFAULT_SETTINGS.dslSyncDelayMs) / 10,
    ) * 10,
  };
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(EMPTY_STARTUP_MIGRATION_KEY, '1');
      return { ...DEFAULT_SETTINGS };
    }
    const parsed = sanitizeSettings(JSON.parse(raw));
    if (!localStorage.getItem(EMPTY_STARTUP_MIGRATION_KEY)) {
      localStorage.setItem(EMPTY_STARTUP_MIGRATION_KEY, '1');
      if (parsed.startupBehavior === 'showcase') {
        const migrated = { ...parsed, startupBehavior: 'empty' as const };
        saveAppSettings(migrated);
        return migrated;
      }
    }
    return parsed;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}
