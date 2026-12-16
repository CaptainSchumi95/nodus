import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Code2,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Grid,
  Info,
  KeyRound,
  LogIn,
  LogOut,
  Palette,
  Plug,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import nodusLogoLockupUrl from '../assets/nodus-logo-lockup.svg';
import { useI18n } from '../i18n';
import { useSettings } from '../settings/context';
import {
  ACCENT_PRESETS,
  APP_STAGE,
  APP_VERSION,
  sanitizeSettings,
  type AccentPreset,
  type GridStyle,
  type Locale,
  type MinimapMode,
  type SettingsTab,
  type StartupBehavior,
  type UiDensity,
  type UiFontPreset,
} from '../settings/types';
import type {
  AuthStatus,
  CopilotConfig,
  CopilotProvider,
  McpClientStatus,
  McpCommandInfo,
  ModelOption,
  Project,
  UpdateStatus,
} from '../types/nodus';
import { FALLBACK_MODELS } from '../utils/models';

interface ProjectMetadataPayload {
  name: string;
  description: string;
  version: string;
  default_diagram_id: string | null;
  clear_default_diagram: boolean;
}

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  project: Project;
  workspaceDir: string | null;
  mcpPort: number;
  copilotConfig: CopilotConfig;
  authStatus: AuthStatus | null;
  authBusy: string | null;
  liveModels: Partial<Record<CopilotProvider, ModelOption[]>>;
  mcpClients: McpClientStatus[];
  mcpBusy: string | null;
  mcpCommandInfo: McpCommandInfo | null;
  updateStatus: UpdateStatus;
  onCheckUpdates: () => void;
  onOpenUpdateModal: () => void;
  onInstallUpdate: () => void;
  onUpdateCopilotConfig: (next: CopilotConfig) => void;
  onStartChatgptOauth: (opts?: { customClientId?: string; forceReregister?: boolean }) => Promise<void> | void;
  onSignOutChatgpt: (clearRegistration?: boolean) => Promise<void> | void;
  onStartOpenrouterOauth: () => Promise<void> | void;
  onSignOutOpenrouter: () => Promise<void> | void;
  onSaveApiKey: (provider: string, apiKey: string) => Promise<void> | void;
  onDeleteApiKey: (provider: string) => Promise<void> | void;
  onConnectMcpClient: (clientId: string) => Promise<void> | void;
  onDisconnectMcpClient: (clientId: string) => Promise<void> | void;
  onUpdateProjectMetadata: (payload: ProjectMetadataPayload) => Promise<void> | void;
  onOpenNewProject: () => void;
  onOpenWorkspace: () => void;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'general',
  project,
  workspaceDir,
  mcpPort,
  copilotConfig,
  authStatus,
  authBusy,
  liveModels,
  mcpClients,
  mcpBusy,
  mcpCommandInfo,
  updateStatus,
  onCheckUpdates,
  onOpenUpdateModal,
  onInstallUpdate,
  onUpdateCopilotConfig,
  onStartChatgptOauth,
  onSignOutChatgpt,
  onStartOpenrouterOauth,
  onSignOutOpenrouter,
  onSaveApiKey,
  onDeleteApiKey,
  onConnectMcpClient,
  onDisconnectMcpClient,
  onUpdateProjectMetadata,
  onOpenNewProject,
  onOpenWorkspace,
  onNotify,
  onClose,
}) => {
  const { settings, updateSettings, replaceSettings, resetSettings } = useSettings();
  const { t } = useI18n();

  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [projName, setProjName] = useState(project.name);
  const [projVersion, setProjVersion] = useState(project.version);
  const [projDesc, setProjDesc] = useState(project.description);
  const [projDefaultDiag, setProjDefaultDiag] = useState<string>(project.default_diagram_id ?? '');
  const [savingProj, setSavingProj] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [customClientId, setCustomClientId] = useState('');

  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setProjName(project.name);
      setProjVersion(project.version);
      setProjDesc(project.description);
      setProjDefaultDiag(project.default_diagram_id ?? '');
    }
  }, [open, initialTab, project]);

  const sortedDiagrams = useMemo(
    () => Object.values(project.diagrams).sort((a, b) => a.name.localeCompare(b.name)),
    [project.diagrams],
  );

  if (!open) return null;

  const pkgCount = Object.keys(project.packages).length;
  const elCount = Object.keys(project.elements).length;
  const relCount = Object.keys(project.relations).length;
  const diagCount = Object.keys(project.diagrams).length;

  const navItems: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: t('settings.tab.general'), icon: <Sliders size={14} /> },
    { id: 'appearance', label: t('settings.tab.appearance'), icon: <Palette size={14} /> },
    { id: 'canvas', label: t('settings.tab.canvas'), icon: <Grid size={14} /> },
    { id: 'editor', label: t('settings.tab.editor'), icon: <Code2 size={14} /> },
    { id: 'project_ai', label: t('settings.tab.projectAi'), icon: <Bot size={14} /> },
    { id: 'about', label: t('settings.tab.about'), icon: <Info size={14} /> },
  ];

  const handleExportProfile = () => {
    const json = JSON.stringify(settings, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nodus-settings-v${APP_VERSION}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(t('settings.general.exported'), 'success');
  };

  const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('invalid');
      }
      replaceSettings(sanitizeSettings(parsed));
      onNotify(t('settings.general.imported'), 'success');
    } catch {
      onNotify(t('settings.general.importInvalid'), 'error');
    }
  };

  const handleSaveProject = async () => {
    setSavingProj(true);
    try {
      await onUpdateProjectMetadata({
        name: projName.trim() || project.name,
        version: projVersion.trim() || project.version,
        description: projDesc,
        default_diagram_id: projDefaultDiag ? projDefaultDiag : null,
        clear_default_diagram: !projDefaultDiag,
      });
      onNotify(t('settings.project.saved'), 'success');
    } finally {
      setSavingProj(false);
    }
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        nodus: mcpCommandInfo
          ? { command: mcpCommandInfo.command, args: mcpCommandInfo.args }
          : {
              command: 'nodus',
              args: ['mcp', '--rpc-url', `http://127.0.0.1:${mcpPort}`],
            },
      },
    },
    null,
    2,
  );

  const modelPlaceholderByProvider: Record<CopilotProvider, string> = {
    chatgpt: `${t('copilot.modelAuto')} (gpt-5.3-codex)`,
    openrouter: 'google/gemini-2.5-flash',
    gemini: 'gemini-2.5-flash',
    claude: 'claude-sonnet-4-20250514',
    openai: 'gpt-4.1',
    ollama: 'llama3.2-vision',
  };

  const suggestedModels =
    liveModels[copilotConfig.provider]?.length
      ? liveModels[copilotConfig.provider]!
      : FALLBACK_MODELS[copilotConfig.provider];

  const uiPresets = [0.85, 1.0, 1.1, 1.2, 1.3];
  const shortcuts: Array<{ keys: string[]; label: string }> = [
    { keys: ['CTRL', ','], label: t('settings.about.sc.settings') },
    { keys: ['CMD/CTRL', 'K'], label: t('settings.about.sc.palette') },
    { keys: ['CMD/CTRL', 'J'], label: t('settings.about.sc.copilot') },
    { keys: ['CMD/CTRL', 'Z / SHIFT+Z'], label: t('settings.about.sc.undo') },
    { keys: ['F'], label: t('settings.about.sc.zen') },
    { keys: ['ALT', 'HOVER'], label: t('settings.about.sc.xray') },
    { keys: ['V', 'H', '0'], label: t('settings.about.sc.tools') },
    { keys: ['DEL'], label: t('settings.about.sc.delete') },
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header" style={{ height: 42 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={15} color="var(--accent-cobalt)" />
            <span>{t('settings.title')}</span>
            <span className="brand-beta">{APP_STAGE}</span>
            <span className="badge-chip" style={{ background: '#0D1017', border: '1px solid var(--border-card)', color: '#94A3B8' }}>
              v{APP_VERSION}
            </span>
          </span>
          <button type="button" className="dock-btn" onClick={onClose} title={t('common.close')}>
            <X size={15} />
          </button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-btn ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="settings-content">
            {activeTab === 'general' && (
              <>
                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.language')}</div>
                      <div className="settings-row-desc">{t('settings.general.languageDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {(['en', 'sk'] as Locale[]).map((loc) => (
                        <button
                          key={loc}
                          type="button"
                          className={`seg-choice ${settings.locale === loc ? 'active' : ''}`}
                          onClick={() => updateSettings({ locale: loc })}
                        >
                          {loc === 'en' ? t('settings.general.langEn') : t('settings.general.langSk')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.startup')}</div>
                      <div className="settings-row-desc">{t('settings.general.startupDesc')}</div>
                    </div>
                    <select
                      className="input-dark"
                      style={{ width: 220 }}
                      value={settings.startupBehavior}
                      onChange={(e) =>
                        updateSettings({ startupBehavior: e.target.value as StartupBehavior })
                      }
                    >
                      <option value="empty">{t('settings.general.startupEmpty')}</option>
                      <option value="last_project">{t('settings.general.startupLast')}</option>
                      <option value="showcase">{t('settings.general.startupShowcase')}</option>
                      <option value="new_project_modal">{t('settings.general.startupNew')}</option>
                    </select>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.confirmDelete')}</div>
                      <div className="settings-row-desc">{t('settings.general.confirmDeleteDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.confirmBeforeDelete ? 'on' : ''}`}
                      onClick={() =>
                        updateSettings({ confirmBeforeDelete: !settings.confirmBeforeDelete })
                      }
                      aria-pressed={settings.confirmBeforeDelete}
                    />
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.autoUpdate')}</div>
                      <div className="settings-row-desc">{t('settings.general.autoUpdateDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.autoCheckUpdates ? 'on' : ''}`}
                      onClick={() =>
                        updateSettings({ autoCheckUpdates: !settings.autoCheckUpdates })
                      }
                      aria-pressed={settings.autoCheckUpdates}
                    />
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.exportTheme')}</div>
                      <div className="settings-row-desc">{t('settings.general.exportThemeDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      <button
                        type="button"
                        className={`seg-choice ${settings.defaultExportTheme === 'dark' ? 'active' : ''}`}
                        onClick={() => updateSettings({ defaultExportTheme: 'dark' })}
                      >
                        {t('settings.general.exportDark')}
                      </button>
                      <button
                        type="button"
                        className={`seg-choice ${settings.defaultExportTheme === 'light' ? 'active' : ''}`}
                        onClick={() => updateSettings({ defaultExportTheme: 'light' })}
                      >
                        {t('settings.general.exportLight')}
                      </button>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.pngScale')}</div>
                      <div className="settings-row-desc">{t('settings.general.pngScaleDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {([1, 2, 3] as const).map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          className={`seg-choice ${settings.pngExportScale === sc ? 'active' : ''}`}
                          onClick={() => updateSettings({ pngExportScale: sc })}
                        >
                          {sc === 1
                            ? t('settings.general.png1x')
                            : sc === 2
                              ? t('settings.general.png2x')
                              : t('settings.general.png3x')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.general.backup')}</div>
                      <div className="settings-row-desc">{t('settings.general.backupDesc')}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="pill-btn" onClick={handleExportProfile}>
                        <Download size={12} />
                        <span>{t('settings.general.exportJson')}</span>
                      </button>
                      <button type="button" className="pill-btn" onClick={() => importRef.current?.click()}>
                        <Upload size={12} />
                        <span>{t('settings.general.importJson')}</span>
                      </button>
                      <button
                        type="button"
                        className="pill-btn"
                        style={{ borderColor: 'rgba(248,113,113,0.45)', color: '#F87171' }}
                        onClick={() => {
                          resetSettings();
                          onNotify(t('settings.general.resetDone'), 'info');
                        }}
                      >
                        <RotateCcw size={12} />
                        <span>{t('settings.general.resetAll')}</span>
                      </button>
                      <input
                        ref={importRef}
                        type="file"
                        accept=".json,application/json"
                        style={{ display: 'none' }}
                        onChange={handleImportProfile}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'appearance' && (
              <>
                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">
                        {t('settings.appearance.uiScale')} ·{' '}
                        <span className="mono" style={{ color: 'var(--accent-cobalt)' }}>
                          {Math.round(settings.uiScale * 100)}%
                        </span>
                      </div>
                      <div className="settings-row-desc">{t('settings.appearance.uiScaleDesc')}</div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                      <input
                        type="range"
                        className="settings-range"
                        min={0.85}
                        max={1.3}
                        step={0.05}
                        value={settings.uiScale}
                        onChange={(e) => updateSettings({ uiScale: Number(e.target.value) })}
                      />
                      <div style={{ display: 'flex', gap: 4 }}>
                        {uiPresets.map((p) => (
                          <button
                            key={p}
                            type="button"
                            className={`pill-btn mono ${Math.abs(settings.uiScale - p) < 0.01 ? 'active-cobalt' : ''}`}
                            style={{ height: 21, padding: '0 6px', fontSize: 10.5 }}
                            onClick={() => updateSettings({ uiScale: p })}
                          >
                            {Math.round(p * 100)}%
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">
                        {t('settings.appearance.canvasScale')} ·{' '}
                        <span className="mono" style={{ color: '#38BDF8' }}>
                          {Math.round(settings.canvasTextScale * 100)}%
                        </span>
                      </div>
                      <div className="settings-row-desc">{t('settings.appearance.canvasScaleDesc')}</div>
                    </div>
                    <input
                      type="range"
                      className="settings-range"
                      min={0.8}
                      max={1.35}
                      step={0.05}
                      value={settings.canvasTextScale}
                      onChange={(e) => updateSettings({ canvasTextScale: Number(e.target.value) })}
                    />
                  </div>

                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 7,
                      border: '1px solid var(--border-subtle)',
                      background: '#080A0F',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span className="section-label" style={{ marginBottom: 0 }}>
                      {t('settings.appearance.sampleTitle')}
                    </span>
                    <span
                      className="mono"
                      style={{
                        fontSize: `${(12 * settings.canvasTextScale).toFixed(1)}px`,
                        color: '#E2E8F0',
                      }}
                    >
                      {t('settings.appearance.sampleBody')}
                    </span>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.appearance.accent')}</div>
                      <div className="settings-row-desc">{t('settings.appearance.accentDesc')}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                      {(Object.keys(ACCENT_PRESETS) as AccentPreset[]).map((key) => {
                        const preset = ACCENT_PRESETS[key];
                        const isAct = settings.accent === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            className={`swatch-btn ${isAct ? 'active' : ''}`}
                            style={{ background: preset.hex }}
                            title={preset.label}
                            onClick={() => updateSettings({ accent: key })}
                          >
                            {isAct && <Check size={13} color="#0B0D12" strokeWidth={3} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.appearance.uiFont')}</div>
                      <div className="settings-row-desc">{t('settings.appearance.uiFontDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {(['condensed', 'system', 'mono'] as UiFontPreset[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          className={`seg-choice ${settings.uiFont === f ? 'active' : ''}`}
                          onClick={() => updateSettings({ uiFont: f })}
                        >
                          {f === 'condensed'
                            ? t('settings.appearance.fontCondensed')
                            : f === 'system'
                              ? t('settings.appearance.fontSystem')
                              : t('settings.appearance.fontMono')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.appearance.density')}</div>
                      <div className="settings-row-desc">{t('settings.appearance.densityDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {(['compact', 'comfortable', 'spacious'] as UiDensity[]).map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`seg-choice ${settings.density === d ? 'active' : ''}`}
                          onClick={() => updateSettings({ density: d })}
                        >
                          {d === 'compact'
                            ? t('settings.appearance.densityCompact')
                            : d === 'comfortable'
                              ? t('settings.appearance.densityComfortable')
                              : t('settings.appearance.densitySpacious')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.appearance.reducedMotion')}</div>
                      <div className="settings-row-desc">{t('settings.appearance.reducedMotionDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.reducedMotion ? 'on' : ''}`}
                      onClick={() => updateSettings({ reducedMotion: !settings.reducedMotion })}
                      aria-pressed={settings.reducedMotion}
                    />
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.appearance.badges')}</div>
                      <div className="settings-row-desc">{t('settings.appearance.badgesDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.showAttributionBadges ? 'on' : ''}`}
                      onClick={() =>
                        updateSettings({ showAttributionBadges: !settings.showAttributionBadges })
                      }
                      aria-pressed={settings.showAttributionBadges}
                    />
                  </div>
                </div>
              </>
            )}

            {activeTab === 'canvas' && (
              <>
                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.gridStyle')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.gridStyleDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {(['dots', 'lines', 'cross', 'none'] as GridStyle[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          className={`seg-choice ${settings.gridStyle === g ? 'active' : ''}`}
                          onClick={() => updateSettings({ gridStyle: g })}
                        >
                          {g === 'dots'
                            ? t('settings.canvas.gridDots')
                            : g === 'lines'
                              ? t('settings.canvas.gridLines')
                              : g === 'cross'
                                ? t('settings.canvas.gridCross')
                                : t('settings.canvas.gridNone')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.gridSize')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.gridSizeDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {([10, 16, 20, 24] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          className={`seg-choice mono ${settings.gridSize === sz ? 'active' : ''}`}
                          onClick={() => updateSettings({ gridSize: sz })}
                        >
                          {sz}px
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.snap')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.snapDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.snapToGrid ? 'on' : ''}`}
                      onClick={() => updateSettings({ snapToGrid: !settings.snapToGrid })}
                      aria-pressed={settings.snapToGrid}
                    />
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.snapStep')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.snapStepDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {([5, 10, 20] as const).map((step) => (
                        <button
                          key={step}
                          type="button"
                          disabled={!settings.snapToGrid}
                          className={`seg-choice mono ${settings.snapStep === step ? 'active' : ''}`}
                          onClick={() => updateSettings({ snapStep: step })}
                        >
                          {step}px
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.edgeRouting')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.edgeRoutingDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      <button
                        type="button"
                        className={`seg-choice ${settings.defaultEdgeRouting === 'orthogonal' ? 'active' : ''}`}
                        onClick={() => updateSettings({ defaultEdgeRouting: 'orthogonal' })}
                      >
                        {t('inspector.orthogonal')}
                      </button>
                      <button
                        type="button"
                        className={`seg-choice ${settings.defaultEdgeRouting === 'straight' ? 'active' : ''}`}
                        onClick={() => updateSettings({ defaultEdgeRouting: 'straight' })}
                      >
                        {t('inspector.straight')}
                      </button>
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">
                        {t('settings.canvas.zoomSens')} ·{' '}
                        <span className="mono" style={{ color: '#38BDF8' }}>
                          {Math.round(settings.zoomSensitivity * 100)}%
                        </span>
                      </div>
                      <div className="settings-row-desc">{t('settings.canvas.zoomSensDesc')}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 10.5, color: '#64748B' }}>{t('settings.canvas.zoomSlow')}</span>
                      <input
                        type="range"
                        className="settings-range"
                        style={{ width: 130 }}
                        min={0.04}
                        max={0.18}
                        step={0.01}
                        value={settings.zoomSensitivity}
                        onChange={(e) => updateSettings({ zoomSensitivity: Number(e.target.value) })}
                      />
                      <span style={{ fontSize: 10.5, color: '#64748B' }}>{t('settings.canvas.zoomFast')}</span>
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.autoRename')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.autoRenameDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.autoRenameOnCreate ? 'on' : ''}`}
                      onClick={() =>
                        updateSettings({ autoRenameOnCreate: !settings.autoRenameOnCreate })
                      }
                      aria-pressed={settings.autoRenameOnCreate}
                    />
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.dockLabels')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.dockLabelsDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.showDockLabels ? 'on' : ''}`}
                      onClick={() => updateSettings({ showDockLabels: !settings.showDockLabels })}
                      aria-pressed={settings.showDockLabels}
                    />
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.toolHints')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.toolHintsDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.showToolHints ? 'on' : ''}`}
                      onClick={() => updateSettings({ showToolHints: !settings.showToolHints })}
                      aria-pressed={settings.showToolHints}
                    />
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.minimap')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.minimapDesc')}</div>
                    </div>
                    <div className="seg-choice-group">
                      {(['xray', 'always', 'off'] as MinimapMode[]).map((mm) => (
                        <button
                          key={mm}
                          type="button"
                          className={`seg-choice ${settings.minimapMode === mm ? 'active' : ''}`}
                          onClick={() => updateSettings({ minimapMode: mm })}
                        >
                          {mm === 'xray'
                            ? t('settings.canvas.minimapXray')
                            : mm === 'always'
                              ? t('settings.canvas.minimapAlways')
                              : t('settings.canvas.minimapOff')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">{t('settings.canvas.zenLaser')}</div>
                      <div className="settings-row-desc">{t('settings.canvas.zenLaserDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-switch ${settings.zenLaserDefault ? 'on' : ''}`}
                      onClick={() => updateSettings({ zenLaserDefault: !settings.zenLaserDefault })}
                      aria-pressed={settings.zenLaserDefault}
                    />
                  </div>
                </div>
              </>
            )}

            {activeTab === 'editor' && (
              <div className="settings-card">
                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">
                      {t('settings.editor.fontSize')} ·{' '}
                      <span className="mono" style={{ color: '#38BDF8' }}>
                        {settings.dslFontSize}px
                      </span>
                    </div>
                    <div className="settings-row-desc">{t('settings.editor.fontSizeDesc')}</div>
                  </div>
                  <input
                    type="range"
                    className="settings-range"
                    min={11}
                    max={18}
                    step={0.5}
                    value={settings.dslFontSize}
                    onChange={(e) => updateSettings({ dslFontSize: Number(e.target.value) })}
                  />
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">{t('settings.editor.wordWrap')}</div>
                    <div className="settings-row-desc">{t('settings.editor.wordWrapDesc')}</div>
                  </div>
                  <button
                    type="button"
                    className={`toggle-switch ${settings.dslWordWrap ? 'on' : ''}`}
                    onClick={() => updateSettings({ dslWordWrap: !settings.dslWordWrap })}
                    aria-pressed={settings.dslWordWrap}
                  />
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">{t('settings.editor.autoSync')}</div>
                    <div className="settings-row-desc">{t('settings.editor.autoSyncDesc')}</div>
                  </div>
                  <button
                    type="button"
                    className={`toggle-switch ${settings.dslAutoSync ? 'on' : ''}`}
                    onClick={() => updateSettings({ dslAutoSync: !settings.dslAutoSync })}
                    aria-pressed={settings.dslAutoSync}
                  />
                </div>

                <div className="settings-row">
                  <div className="settings-row-info">
                    <div className="settings-row-title">
                      {t('settings.editor.syncDelay')} ·{' '}
                      <span className="mono" style={{ color: '#38BDF8' }}>
                        {settings.dslSyncDelayMs}ms
                      </span>
                    </div>
                    <div className="settings-row-desc">{t('settings.editor.syncDelayDesc')}</div>
                  </div>
                  <input
                    type="range"
                    className="settings-range"
                    min={150}
                    max={800}
                    step={10}
                    disabled={!settings.dslAutoSync}
                    value={settings.dslSyncDelayMs}
                    onChange={(e) => updateSettings({ dslSyncDelayMs: Number(e.target.value) })}
                  />
                </div>
              </div>
            )}

            {activeTab === 'project_ai' && (
              <>
                <div className="settings-card">
                  <div className="section-label">{t('settings.project.section')}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 10 }}>
                    <div>
                      <div className="section-label">{t('settings.project.name')}</div>
                      <input
                        className="input-dark"
                        value={projName}
                        onChange={(e) => setProjName(e.target.value)}
                      />
                    </div>
                    <div>
                      <div className="section-label">{t('settings.project.version')}</div>
                      <input
                        className="input-dark mono"
                        value={projVersion}
                        onChange={(e) => setProjVersion(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="section-label">{t('settings.project.defaultDiagram')}</div>
                    <select
                      className="input-dark"
                      value={projDefaultDiag}
                      onChange={(e) => setProjDefaultDiag(e.target.value)}
                    >
                      <option value="">{t('common.none')}</option>
                      {sortedDiagrams.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.kind === 'eriksson_penker' ? 'EP' : d.kind.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="section-label">{t('settings.project.description')}</div>
                    <textarea
                      className="input-dark"
                      rows={2}
                      value={projDesc}
                      onChange={(e) => setProjDesc(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      paddingTop: 4,
                      borderTop: '1px solid var(--border-subtle)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="mono" style={{ fontSize: 10.5, color: '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={workspaceDir ?? ''}>
                        {t('settings.project.workspacePath')}: {workspaceDir ?? t('explorer.inMemory')}
                      </div>
                      <div className="mono" style={{ fontSize: 10.5, color: '#94A3B8', marginTop: 2 }}>
                        {t('settings.project.stats', {
                          pkgs: pkgCount,
                          els: elCount,
                          rels: relCount,
                          diags: diagCount,
                        })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="pill-btn"
                        onClick={() => {
                          onClose();
                          onOpenNewProject();
                        }}
                      >
                        <FilePlus2 size={12} />
                        <span>{t('topbar.newProject')}</span>
                      </button>
                      <button
                        type="button"
                        className="pill-btn"
                        onClick={() => {
                          onClose();
                          onOpenWorkspace();
                        }}
                      >
                        <FolderOpen size={12} />
                        <span>{t('topbar.openFolder')}</span>
                      </button>
                      <button
                        type="button"
                        className="pill-btn primary"
                        disabled={savingProj}
                        onClick={() => void handleSaveProject()}
                      >
                        <span>{t('settings.project.saveBtn')}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="section-label">{t('settings.ai.section')}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <div className="section-label">{t('copilot.provider')}</div>
                      <select
                        className="input-dark"
                        value={copilotConfig.provider}
                        onChange={(e) => {
                          setKeyDraft('');
                          onUpdateCopilotConfig({
                            ...copilotConfig,
                            provider: e.target.value as CopilotConfig['provider'],
                            api_key: '',
                          });
                        }}
                      >
                        <option value="chatgpt">ChatGPT (Sign in · Plus / Pro / Team)</option>
                        <option value="openrouter">OpenRouter (1-Click Sign in · Multi-LLM)</option>
                        <option value="gemini">Google Gemini (API Key)</option>
                        <option value="claude">Anthropic Claude (API Key)</option>
                        <option value="openai">OpenAI Platform (API Key)</option>
                        <option value="ollama">Local Ollama</option>
                      </select>
                    </div>
                    <div>
                      <div className="section-label">{t('settings.ai.model')}</div>
                      <input
                        className="input-dark mono"
                        list="nodus-provider-models"
                        value={copilotConfig.model}
                        placeholder={modelPlaceholderByProvider[copilotConfig.provider]}
                        onChange={(e) =>
                          onUpdateCopilotConfig({ ...copilotConfig, model: e.target.value })
                        }
                      />
                      <datalist id="nodus-provider-models">
                        {suggestedModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </datalist>
                    </div>
                  </div>

                  {copilotConfig.provider === 'chatgpt' && (
                    <div className="auth-provider-box">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 12, color: '#94A3B8', flex: 1, minWidth: 220 }}>
                          {t('settings.ai.chatgptDesc')}
                          {authStatus?.chatgpt.connected && (
                            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="badge-chip" style={{ background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}>
                                <Check size={10} />
                                {t('copilot.chatgptSignedIn')}
                                {authStatus.chatgpt.email ? ` · ${authStatus.chatgpt.email}` : authStatus.chatgpt.name ? ` · ${authStatus.chatgpt.name}` : ''}
                              </span>
                              {authStatus.chatgpt.client_id && (
                                <span className="mono" style={{ fontSize: 10, color: '#64748B' }}>
                                  {t('settings.ai.clientIdTag', { id: authStatus.chatgpt.client_id.slice(0, 18) })}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {authStatus?.chatgpt.connected ? (
                            <button
                              type="button"
                              className="pill-btn"
                              disabled={authBusy === 'chatgpt'}
                              onClick={() => void onSignOutChatgpt(false)}
                            >
                              <LogOut size={12} />
                              <span>{t('copilot.signOut')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="pill-btn primary"
                              disabled={authBusy === 'chatgpt'}
                              onClick={() =>
                                void onStartChatgptOauth({
                                  customClientId: customClientId.trim() || undefined,
                                })
                              }
                            >
                              <LogIn size={12} />
                              <span>
                                {authBusy === 'chatgpt'
                                  ? t('copilot.chatgptSigningIn')
                                  : t('copilot.chatgptSignIn')}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      <details style={{ fontSize: 11.5, color: '#64748B' }}>
                        <summary style={{ cursor: 'pointer', userSelect: 'none' }}>
                          {t('settings.ai.chatgptAdvanced')}
                        </summary>
                        <div style={{ display: 'flex', gap: 6, marginTop: 6, alignItems: 'center' }}>
                          <input
                            className="input-dark mono"
                            placeholder={t('settings.ai.chatgptCustomClient')}
                            value={customClientId}
                            onChange={(e) => setCustomClientId(e.target.value)}
                          />
                          <button
                            type="button"
                            className="pill-btn"
                            disabled={authBusy === 'chatgpt'}
                            onClick={() =>
                              void onStartChatgptOauth({
                                customClientId: customClientId.trim() || undefined,
                                forceReregister: true,
                              })
                            }
                          >
                            <RotateCcw size={11} />
                            <span>{t('settings.ai.chatgptReregister')}</span>
                          </button>
                        </div>
                      </details>
                    </div>
                  )}

                  {copilotConfig.provider === 'openrouter' && (
                    <div className="auth-provider-box">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 12, color: '#94A3B8', flex: 1, minWidth: 220 }}>
                          {t('settings.ai.openrouterDesc')}
                          {authStatus?.openrouter_connected && (
                            <div style={{ marginTop: 4 }}>
                              <span className="badge-chip" style={{ background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}>
                                <Check size={10} />
                                {t('copilot.openrouterSignedIn')}
                              </span>
                            </div>
                          )}
                        </div>
                        {authStatus?.openrouter_connected ? (
                          <button
                            type="button"
                            className="pill-btn"
                            disabled={authBusy === 'openrouter'}
                            onClick={() => void onSignOutOpenrouter()}
                          >
                            <LogOut size={12} />
                            <span>{t('copilot.disconnect')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="pill-btn primary"
                            disabled={authBusy === 'openrouter'}
                            onClick={() => void onStartOpenrouterOauth()}
                          >
                            <LogIn size={12} />
                            <span>
                              {authBusy === 'openrouter'
                                ? t('copilot.openrouterSigningIn')
                                : t('copilot.openrouterSignIn')}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {copilotConfig.provider === 'ollama' ? (
                    <div>
                      <div className="section-label">{t('settings.ai.ollamaUrl')}</div>
                      <input
                        className="input-dark mono"
                        value={copilotConfig.base_url ?? 'http://127.0.0.1:11434'}
                        onChange={(e) =>
                          onUpdateCopilotConfig({ ...copilotConfig, base_url: e.target.value })
                        }
                      />
                    </div>
                  ) : copilotConfig.provider !== 'chatgpt' ? (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                        <span className="section-label" style={{ marginBottom: 0 }}>
                          {t('settings.ai.apiKey')}
                        </span>
                        {authStatus?.has_api_key?.[copilotConfig.provider] && (
                          <span className="badge-chip" style={{ background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}>
                            <KeyRound size={10} />
                            {t('copilot.savedInKeyring')}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="password"
                          className="input-dark mono"
                          placeholder={t('copilot.apiKeyPlaceholder')}
                          value={keyDraft}
                          onChange={(e) => setKeyDraft(e.target.value)}
                        />
                        <button
                          type="button"
                          className="pill-btn primary"
                          disabled={!keyDraft.trim() || authBusy === `key:${copilotConfig.provider}`}
                          onClick={async () => {
                            const val = keyDraft.trim();
                            if (!val) return;
                            await onSaveApiKey(copilotConfig.provider, val);
                            setKeyDraft('');
                          }}
                        >
                          <Check size={12} />
                          <span>{t('copilot.saveKey')}</span>
                        </button>
                        {authStatus?.has_api_key?.[copilotConfig.provider] && (
                          <button
                            type="button"
                            className="pill-btn"
                            disabled={authBusy === `key:${copilotConfig.provider}`}
                            onClick={() => void onDeleteApiKey(copilotConfig.provider)}
                            title={t('copilot.clearKey')}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : null}

                  <div className="auth-provider-box">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div>
                        <div className="section-label" style={{ marginBottom: 2 }}>
                          {t('mcp.autoConnectSection')}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#94A3B8' }}>{t('mcp.autoConnectHint')}</div>
                      </div>
                      <button
                        type="button"
                        className="pill-btn"
                        onClick={async () => {
                          await navigator.clipboard.writeText(mcpSnippet);
                          onNotify(t('mcp.copiedConfig'), 'success');
                        }}
                      >
                        <Copy size={11} />
                        <span>{t('mcp.copyJson')}</span>
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {mcpClients.map((client) => (
                        <div key={client.id} className="mcp-client-row">
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <Plug size={12} color={client.connected ? '#34D399' : '#64748B'} />
                              <span style={{ fontSize: 12, fontWeight: 700, color: '#F1F5F9' }}>
                                {client.name}
                              </span>
                              <span
                                className="badge-chip"
                                style={{
                                  background: client.parse_error
                                    ? 'rgba(251, 113, 133, 0.14)'
                                    : client.connected
                                      ? 'rgba(52, 211, 153, 0.14)'
                                      : 'rgba(148, 163, 184, 0.12)',
                                  color: client.parse_error
                                    ? '#FB7185'
                                    : client.connected
                                      ? '#34D399'
                                      : '#94A3B8',
                                }}
                              >
                                {client.parse_error
                                  ? 'JSON Error'
                                  : client.connected
                                    ? t('mcp.statusConnected')
                                    : t('mcp.statusNotConnected')}
                              </span>
                            </div>
                            <div
                              className="mono"
                              style={{
                                fontSize: 10,
                                color: '#64748B',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                marginTop: 2,
                              }}
                              title={client.config_path}
                            >
                              {client.config_path}
                            </div>
                          </div>
                          {client.connected ? (
                            <button
                              type="button"
                              className="pill-btn"
                              disabled={mcpBusy === client.id}
                              onClick={() => void onDisconnectMcpClient(client.id)}
                            >
                              {t('mcp.disconnectBtn')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="pill-btn primary"
                              disabled={mcpBusy === client.id}
                              onClick={() => void onConnectMcpClient(client.id)}
                            >
                              {t('mcp.connectBtn')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="mono" style={{ fontSize: 10.5, color: '#34D399', paddingTop: 2 }}>
                      {t('settings.ai.mcpEndpoint')}: POST http://127.0.0.1:{mcpPort}/mcp · GET /sse
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'about' && (
              <>
                <div className="settings-card" style={{ alignItems: 'center', textAlign: 'center', padding: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <img src={nodusLogoLockupUrl} alt="Nodus" width={136} />
                    <span className="brand-beta lg">{APP_STAGE}</span>
                    <span
                      className="badge-chip"
                      style={{
                        background: 'rgba(var(--accent-rgb), 0.16)',
                        color: 'var(--accent-cobalt)',
                        border: '1px solid rgba(var(--accent-rgb), 0.4)',
                        fontSize: 12,
                        padding: '3px 9px',
                      }}
                    >
                      v{APP_VERSION}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: '#94A3B8', maxWidth: 480, lineHeight: 1.5 }}>
                    {t('settings.about.tagline')}
                  </div>
                </div>

                <div className="settings-card">
                  <div className="section-label">{t('settings.about.updates')}</div>
                  <div className="settings-row">
                    <div className="settings-row-info">
                      <div className="settings-row-title">Nodus v{APP_VERSION}</div>
                      <div className="settings-row-desc">
                        {updateStatus.state === 'available'
                          ? t('update.readyDesc', { version: updateStatus.version })
                          : updateStatus.state === 'downloading'
                            ? t('update.downloading', { version: updateStatus.version })
                            : updateStatus.state === 'installing'
                              ? t('update.installing', { version: updateStatus.version })
                              : updateStatus.state === 'checking'
                                ? t('update.checking')
                                : updateStatus.state === 'up_to_date'
                                  ? t('update.upToDateMsg', { version: APP_VERSION })
                                  : updateStatus.state === 'error'
                                    ? updateStatus.message
                                    : t('update.idleMsg', { version: APP_VERSION })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="pill-btn"
                        disabled={
                          updateStatus.state === 'checking' ||
                          updateStatus.state === 'downloading' ||
                          updateStatus.state === 'installing'
                        }
                        onClick={onCheckUpdates}
                      >
                        <RefreshCw size={12} />
                        <span>{t('update.checkBtn')}</span>
                      </button>
                      {updateStatus.state === 'available' && (
                        <>
                          <button type="button" className="pill-btn" onClick={onOpenUpdateModal}>
                            <span>{t('update.modalTitle')}</span>
                          </button>
                          <button type="button" className="pill-btn primary" onClick={onInstallUpdate}>
                            <Sparkles size={12} />
                            <span>{t('update.installRestartBtn')}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {updateStatus.state === 'downloading' && (
                    <div className="update-progress-track">
                      <div
                        className={`update-progress-fill ${
                          !updateStatus.total || updateStatus.total <= 0 ? 'indeterminate' : ''
                        }`}
                        style={{
                          width:
                            updateStatus.total && updateStatus.total > 0
                              ? `${Math.min(100, Math.round((updateStatus.downloaded / updateStatus.total) * 100))}%`
                              : '45%',
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="settings-card">
                  <div className="section-label">{t('settings.about.shortcuts')}</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 14px' }}>
                    {shortcuts.map((sc) => (
                      <div
                        key={sc.label}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '4px 8px',
                          borderRadius: 6,
                          background: '#080A0F',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <span style={{ fontSize: 12, color: '#CBD5E1' }}>{sc.label}</span>
                        <span style={{ display: 'flex', gap: 3 }}>
                          {sc.keys.map((k) => (
                            <span key={k} className="kbd">
                              {k}
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="settings-card">
                  <div className="section-label">{t('settings.about.stack')}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      'Rust · nodus-core',
                      'Tauri v2',
                      'React 19 + TypeScript',
                      'HiDPI Canvas 2D',
                      'MCP JSON-RPC 2.0',
                      'libgit2 Diff Engine',
                    ].map((chip) => (
                      <span
                        key={chip}
                        className="badge-chip"
                        style={{
                          background: '#080A0F',
                          border: '1px solid var(--border-card)',
                          color: '#94A3B8',
                        }}
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
