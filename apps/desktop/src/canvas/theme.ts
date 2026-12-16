export const THEME = {
  bg: '#0B0D12',
  bgLight: '#FFFFFF',
  dot: '#1B202C',
  panel: 'rgba(17, 20, 28, 0.86)',
  panelBorder: '#232938',
  cardTop: '#161B26',
  cardBot: '#121620',
  cardBorder: '#2A3244',
  divider: '#232938',
  textPrimary: '#F1F5F9',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  cobalt: '#4F8CFF',
  cobaltGlow: 'rgba(79, 140, 255, 0.28)',
  cyan: '#38BDF8',
  cyanGlow: 'rgba(56, 189, 248, 0.28)',
  violet: '#A78BFA',
  emerald: '#34D399',
  emeraldGlow: 'rgba(52, 211, 153, 0.25)',
  amber: '#F59E0B',
  amberGlow: 'rgba(245, 158, 11, 0.22)',
  coral: '#F87171',
  coralGlow: 'rgba(248, 113, 113, 0.26)',
  edgeStroke: '#64748B',
  labelBg: 'rgba(11, 13, 18, 0.92)',
  fontTitle: "'Oswald', 'Barlow Condensed', sans-serif",
  fontUi: "'Roboto Condensed', sans-serif",
  fontMono: "'Iosevka', 'JetBrains Mono', monospace",
};

let _canvasFontScale = 1;

export function setThemeAccent(hex: string, rgb: string): void {
  THEME.cobalt = hex;
  THEME.cobaltGlow = `rgba(${rgb}, 0.28)`;
}

export function setThemeUiFont(font: string): void {
  THEME.fontUi = font;
}

export function setCanvasFontScale(scale: number): void {
  _canvasFontScale = Math.max(0.8, Math.min(1.35, scale));
}

export function sf(fontSpec: string): string {
  if (Math.abs(_canvasFontScale - 1) < 0.001) return fontSpec;
  return fontSpec.replace(/(\d+(?:\.\d+)?)px/g, (_, n: string) =>
    `${(Number(n) * _canvasFontScale).toFixed(1)}px`,
  );
}
