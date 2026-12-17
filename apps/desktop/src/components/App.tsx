import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Code2,
  Compass,
  FilePlus2,
  Folder,
  FolderTree,
  GitBranch,
  GitCompare,
  HelpCircle,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Maximize2,
  Pencil,
  Radar,
  Server,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import * as bridge from '../api/bridge';
import nodusLogoLockupUrl from '../assets/nodus-logo-lockup.svg';
import {
  ARCHI_CONCEPT_MAP,
  ARCHI_RELATIONS,
  getPreferredNestingRelationsLocal,
} from '../canvas/archimate';
import { NodusCanvasEngine } from '../canvas/renderer';
import type { CanvasCallbacks } from '../canvas/types';
import { useI18n } from '../i18n';
import { getLocalizedDiagramCatalog, getLocalizedDockTools } from '../i18n/palette';
import { useSettings } from '../settings/context';
import { APP_STAGE, APP_VERSION, type SettingsTab } from '../settings/types';
import type {
  ActiveTool,
  AppStateSnapshot,
  ArchiConcept,
  ArchiRelationKind,
  ArchiViewpoint,
  AuthStatus,
  CameraState,
  CopilotConfig,
  CopilotMessage,
  CopilotProvider,
  CopilotStatusEvent,
  CopilotTraceItem,
  CopilotUiAttachment,
  Diagram,
  DiagramKind,
  Diagnostic,
  Element,
  GitCommitInfo,
  McpClientStatus,
  McpCommandInfo,
  ModelOption,
  Package,
  PlanStep,
  ProjectMode,
  QuickFix,
  RelationKind,
  UpdateStatus,
  ViewMode,
  VisualDiffReport,
  WorkspaceSummary,
  XRayImpact,
} from '../types/nodus';
import { ActivityRail } from './ActivityRail';
import { AiCopilotDrawer } from './AiCopilotDrawer';
import { ArchiHintsPanel } from './ArchiHintsPanel';
import { ArchiMatrixView } from './ArchiMatrixView';
import { ArchiNavigatorPanel } from './ArchiNavigatorPanel';
import { ArchiVisualiserView } from './ArchiVisualiserView';
import { AuditPanel } from './AuditPanel';
import { buildCleanWireMessages, isProviderConnected } from '../utils/models';
import { CommandPalette, type PaletteCommand } from './CommandPalette';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { DashboardView } from './DashboardView';
import { ExportModal } from './ExportModal';
import { FloatingDock } from './FloatingDock';
import { GitModal } from './GitModal';
import { Inspector } from './Inspector';
import { LiveDslPane } from './LiveDslPane';
import { McpPopover } from './McpPopover';
import { Minimap } from './Minimap';
import { NewDiagramModal } from './NewDiagramModal';
import { NewProjectModal } from './NewProjectModal';
import { RelationGlyph } from './RelationGlyph';
import { SettingsModal } from './SettingsModal';
import { StudioPalette, type PaletteHoverHint } from './StudioPalette';
import { ToastStack, type ToastMessage } from './Toast';
import { TopBar, type RecentWorkspace } from './TopBar';
import { UpdateModal } from './UpdateModal';
import { WorkspaceExplorer, type ExplorerTab } from './WorkspaceExplorer';
import { XRayQuickFixOverlay } from './XRayQuickFixOverlay';
import { ZenOverlay } from './ZenOverlay';

const COPILOT_STORAGE_KEY = 'nodus.copilot.config';
const RECENT_WS_KEY = 'nodus.recent.workspaces';
const PANEL_WIDTHS_KEY = 'nodus.panel.widths.v1';

type PanelKey = 'left' | 'navigator' | 'dsl' | 'inspector' | 'hints' | 'audit' | 'ai';

const DEFAULT_PANEL_WIDTHS: Record<PanelKey, number> = {
  left: 248,
  navigator: 272,
  dsl: 380,
  inspector: 304,
  hints: 268,
  audit: 320,
  ai: 400,
};

const PANEL_WIDTH_LIMITS: Record<PanelKey, [number, number]> = {
  left: [195, 520],
  navigator: [200, 520],
  dsl: [240, 720],
  inspector: [250, 560],
  hints: [200, 480],
  audit: [260, 560],
  ai: [310, 720],
};

function clampPanelWidth(key: PanelKey, val: number): number {
  const [min, max] = PANEL_WIDTH_LIMITS[key];
  return Math.round(Math.max(min, Math.min(max, val)));
}

function loadPanelWidths(): Record<PanelKey, number> {
  try {
    const raw = localStorage.getItem(PANEL_WIDTHS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<PanelKey, number>>;
      return {
        ...DEFAULT_PANEL_WIDTHS,
        left: typeof parsed.left === 'number' ? clampPanelWidth('left', parsed.left) : DEFAULT_PANEL_WIDTHS.left,
        navigator:
          typeof parsed.navigator === 'number'
            ? clampPanelWidth('navigator', parsed.navigator)
            : DEFAULT_PANEL_WIDTHS.navigator,
        dsl: typeof parsed.dsl === 'number' ? clampPanelWidth('dsl', parsed.dsl) : DEFAULT_PANEL_WIDTHS.dsl,
        inspector:
          typeof parsed.inspector === 'number'
            ? clampPanelWidth('inspector', parsed.inspector)
            : DEFAULT_PANEL_WIDTHS.inspector,
        hints:
          typeof parsed.hints === 'number' ? clampPanelWidth('hints', parsed.hints) : DEFAULT_PANEL_WIDTHS.hints,
        audit:
          typeof parsed.audit === 'number' ? clampPanelWidth('audit', parsed.audit) : DEFAULT_PANEL_WIDTHS.audit,
        ai: typeof parsed.ai === 'number' ? clampPanelWidth('ai', parsed.ai) : DEFAULT_PANEL_WIDTHS.ai,
      };
    }
  } catch {
    // ignore invalid storage
  }
  return { ...DEFAULT_PANEL_WIDTHS };
}

function loadCopilotConfig(): CopilotConfig {
  try {
    const raw = localStorage.getItem(COPILOT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CopilotConfig>;
      const provider = parsed.provider ?? 'chatgpt';
      let model = typeof parsed.model === 'string' ? parsed.model : '';
      if (provider === 'chatgpt' && model === 'gpt-5.4') {
        model = '';
      }
      return {
        provider,
        api_key: '',
        model,
        base_url: typeof parsed.base_url === 'string' ? parsed.base_url : '',
      };
    }
  } catch {
    // ignore invalid storage
  }
  return { provider: 'chatgpt', api_key: '', model: '', base_url: '' };
}

function saveCopilotConfigSafe(cfg: CopilotConfig): void {
  try {
    localStorage.setItem(
      COPILOT_STORAGE_KEY,
      JSON.stringify({
        provider: cfg.provider,
        model: cfg.model,
        base_url: cfg.base_url ?? '',
      }),
    );
  } catch {
    // ignore quota
  }
}

function loadRecentWorkspaces(): RecentWorkspace[] {
  try {
    const raw = localStorage.getItem(RECENT_WS_KEY);
    if (raw) return JSON.parse(raw) as RecentWorkspace[];
  } catch {
    // ignore
  }
  return [];
}

function defaultRelationForDiagram(kind: DiagramKind): RelationKind {
  switch (kind) {
    case 'class':
      return 'dependency';
    case 'use_case':
      return 'association';
    case 'sequence':
      return 'sync_message';
    case 'activity':
      return 'control_flow';
    case 'state_machine':
      return 'transition';
    case 'component':
      return 'dependency';
    case 'bpmn':
      return 'sequence_flow';
    case 'eriksson_penker':
      return 'ep_input';
    case 'archimate_view':
      return 'archi_serving';
    case 'archimate_sketch':
      return 'archi_association';
  }
}

export const App: React.FC = () => {
  const { settings } = useSettings();
  const { locale, t } = useI18n();
  const [snapshot, setSnapshot] = useState<AppStateSnapshot | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [screen, setScreen] = useState<'dashboard' | 'studio'>(() =>
    settings.startupBehavior === 'dashboard' ? 'dashboard' : 'studio',
  );
  const [hasEnteredStudio, setHasEnteredStudio] = useState(() => settings.startupBehavior !== 'dashboard');
  const [dashboardProjects, setDashboardProjects] = useState<WorkspaceSummary[]>([]);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [activeDiagramId, setActiveDiagramId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('diagram');
  const [dslSplit, setDslSplit] = useState(false);
  const [dslText, setDslText] = useState('');
  const [dslError, setDslError] = useState<string | null>(null);

  const [explorerCollapsed, setExplorerCollapsed] = useState(false);
  const [explorerTab, setExplorerTab] = useState<ExplorerTab>('model');
  const [leftView, setLeftView] = useState<'explorer' | 'navigator'>('explorer');
  const [rightPanel, setRightPanel] = useState<'inspector' | 'hints' | 'ai' | 'audit' | null>('inspector');
  const [studioPaletteOpen, setStudioPaletteOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : true,
  );
  const [paletteHoverHint, setPaletteHoverHint] = useState<PaletteHoverHint>(null);
  const [panelWidths, setPanelWidths] = useState<Record<PanelKey, number>>(loadPanelWidths);
  const [copilotConfig, setCopilotConfig] = useState<CopilotConfig>(loadCopilotConfig);
  const [copilotMessages, setCopilotMessages] = useState<CopilotMessage[]>([]);
  const [copilotBusy, setCopilotBusy] = useState(false);
  const [copilotStatus, setCopilotStatus] = useState<CopilotStatusEvent | null>(null);
  const [liveSteps, setLiveSteps] = useState<PlanStep[]>([]);
  const [liveTrace, setLiveTrace] = useState<CopilotTraceItem[]>([]);
  const [streamingDraft, setStreamingDraft] = useState('');
  const [busyStartedAt, setBusyStartedAt] = useState<number | null>(null);
  const liveStepsRef = useRef<PlanStep[]>([]);
  const liveTraceRef = useRef<CopilotTraceItem[]>([]);
  const busyStartedAtRef = useRef<number | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authBusy, setAuthBusy] = useState<string | null>(null);
  const [mcpClients, setMcpClients] = useState<McpClientStatus[]>([]);
  const [mcpBusy, setMcpBusy] = useState<string | null>(null);
  const [mcpCommandInfo, setMcpCommandInfo] = useState<McpCommandInfo | null>(null);
  const [liveModels, setLiveModels] = useState<Partial<Record<CopilotProvider, ModelOption[]>>>({});
  const [modelsLoading, setModelsLoading] = useState(false);

  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [altHeld, setAltHeld] = useState(false);

  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [connectRelationKind, setConnectRelationKind] = useState<RelationKind>('dependency');

  const [xrayImpact, setXrayImpact] = useState<XRayImpact | null>(null);
  const [gitDiff, setGitDiff] = useState<VisualDiffReport | null>(null);
  const [gitCommits, setGitCommits] = useState<GitCommitInfo[]>([]);
  const [gitBranches, setGitBranches] = useState<string[]>([]);
  const [diffBaseRef, setDiffBaseRef] = useState('HEAD~1');
  const [diffHeadRef, setDiffHeadRef] = useState('HEAD');
  const [showGhosts, setShowGhosts] = useState(true);

  const [zenMode, setZenMode] = useState(false);
  const [zenStepIndex, setZenStepIndex] = useState(0);
  const [laserEnabled, setLaserEnabled] = useState(() => settings.zenLaserDefault);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [gitModalOpen, setGitModalOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjectDefaultMode, setNewProjectDefaultMode] = useState<ProjectMode>('modeling');
  const [newDiagramOpen, setNewDiagramOpen] = useState(false);
  const [newDiagramDefaultKind, setNewDiagramDefaultKind] = useState<DiagramKind>('class');
  const [recentWorkspaces, setRecentWorkspaces] = useState<RecentWorkspace[]>(loadRecentWorkspaces);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: ContextMenuItem[];
  } | null>(null);

  const [magicMenu, setMagicMenu] = useState<{
    x: number;
    y: number;
    diagramId: string;
    sourceElementId: string;
    targetElementId: string;
    sourceName: string;
    targetName: string;
    options: ArchiRelationKind[];
  } | null>(null);

  const [nestMenu, setNestMenu] = useState<{
    x: number;
    y: number;
    diagramId: string;
    parentElementId: string;
    childElementId: string;
    parentName: string;
    childName: string;
    options: ArchiRelationKind[];
  } | null>(null);

  const [promptModal, setPromptModal] = useState<{
    title: string;
    label: string;
    initialValue: string;
    onConfirm: (val: string) => void;
  } | null>(null);
  const [promptInputVal, setPromptInputVal] = useState('');

  const [inlineRename, setInlineRename] = useState<{
    elementId: string;
    initialName: string;
    value: string;
    x: number;
    y: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<NodusCanvasEngine | null>(null);
  const cameraMapRef = useRef<Map<string, CameraState>>(new Map());
  const [cameraVersion, setCameraVersion] = useState(0);

  const dslTimerRef = useRef<number | null>(null);
  const dslDirtyRef = useRef(false);
  const startupHandledRef = useRef(false);
  const pendingUpdateRef = useRef<import('@tauri-apps/plugin-updater').Update | null>(null);
  const updateBootCheckedRef = useRef(false);
  const updateInstallingRef = useRef(false);
  const copilotConfigRef = useRef(copilotConfig);
  copilotConfigRef.current = copilotConfig;
  const selectedNodeIdsRef = useRef(selectedNodeIds);
  selectedNodeIdsRef.current = selectedNodeIds;

  const openSettings = useCallback((tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const confirmOrRun = useCallback(
    (title: string, message: string, action: () => void) => {
      if (!settings.confirmBeforeDelete) {
        action();
        return;
      }
      setConfirmModal({ title, message, onConfirm: action });
    },
    [settings.confirmBeforeDelete],
  );

  const notify = useCallback((text: string, kind: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const handleCheckUpdates = useCallback(
    async (silent = false) => {
      if (!bridge.isTauri()) {
        if (!silent) {
          notify(t('update.desktopOnly'), 'info');
        }
        return;
      }
      if (!silent) {
        setUpdateStatus({ state: 'checking' });
      }
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (update) {
          if (pendingUpdateRef.current && pendingUpdateRef.current !== update) {
            void pendingUpdateRef.current.close().catch(() => {});
          }
          pendingUpdateRef.current = update;
          setUpdateStatus({
            state: 'available',
            version: update.version,
            currentVersion: update.currentVersion,
            date: update.date ?? null,
            body: update.body ?? null,
          });
          notify(t('update.availableToast', { version: update.version }), 'info');
        } else {
          pendingUpdateRef.current = null;
          setUpdateStatus({ state: 'up_to_date', checkedAt: Date.now() });
          if (!silent) {
            notify(t('update.upToDateToast', { version: APP_VERSION }), 'success');
          }
        }
      } catch (err) {
        if (silent) {
          setUpdateStatus({ state: 'idle' });
        } else {
          const msg = err instanceof Error ? err.message : String(err);
          setUpdateStatus({ state: 'error', message: msg });
          notify(msg, 'error');
        }
      }
    },
    [notify, t],
  );

  const handleInstallUpdate = useCallback(async () => {
    const update = pendingUpdateRef.current;
    if (!update || updateInstallingRef.current) return;
    updateInstallingRef.current = true;
    const targetVersion = update.version;
    let downloaded = 0;
    let total: number | null = null;
    setUpdateStatus({ state: 'downloading', version: targetVersion, downloaded: 0, total: null });
    try {
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? null;
          downloaded = 0;
          setUpdateStatus({ state: 'downloading', version: targetVersion, downloaded, total });
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          setUpdateStatus({ state: 'downloading', version: targetVersion, downloaded, total });
        } else if (event.event === 'Finished') {
          setUpdateStatus({ state: 'installing', version: targetVersion });
        }
      });
      setUpdateStatus({ state: 'installing', version: targetVersion });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (err) {
      updateInstallingRef.current = false;
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateStatus({ state: 'error', message: msg });
      notify(msg, 'error');
    }
  }, [notify]);

  const handleCheckUpdatesRef = useRef(handleCheckUpdates);
  handleCheckUpdatesRef.current = handleCheckUpdates;
  const updateStateRef = useRef(updateStatus.state);
  updateStateRef.current = updateStatus.state;

  useEffect(() => {
    if (updateBootCheckedRef.current) return;
    if (!bridge.isTauri() || !settings.autoCheckUpdates) return;
    let retryTimer: number | undefined;
    const timer = window.setTimeout(() => {
      updateBootCheckedRef.current = true;
      void handleCheckUpdatesRef.current(true);
      retryTimer = window.setTimeout(() => {
        if (updateStateRef.current === 'idle') {
          void handleCheckUpdatesRef.current(true);
        }
      }, 18000);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [settings.autoCheckUpdates]);

  const recordRecentWorkspace = useCallback((snap: AppStateSnapshot) => {
    if (!snap.workspace_dir) return;
    const normPath = snap.workspace_dir.replace(/\\/g, '/').toLowerCase();
    const isEmptyDraft =
      normPath.includes('/drafts/untitled-') &&
      Object.keys(snap.project.diagrams).length === 0 &&
      Object.keys(snap.project.elements).length === 0;
    if (isEmptyDraft) return;
    setRecentWorkspaces((prev) => {
      const next = [
        { name: snap.project.name, path: snap.workspace_dir! },
        ...prev.filter((w) => w.path !== snap.workspace_dir),
      ].slice(0, 6);
      try {
        localStorage.setItem(RECENT_WS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updateCopilotConfig = useCallback((next: CopilotConfig) => {
    const cleaned = { ...next, api_key: '' };
    setCopilotConfig(cleaned);
    saveCopilotConfigSafe(cleaned);
  }, []);

  const refreshLiveModels = useCallback(
    async (auth: AuthStatus | null, targetProvider?: CopilotProvider) => {
      if (!bridge.isTauri()) return;
      const candidates: CopilotProvider[] = targetProvider
        ? [targetProvider]
        : [
            ...(['chatgpt', 'openrouter', 'gemini', 'claude', 'openai'] as CopilotProvider[]).filter(
              (p) => isProviderConnected(p, auth),
            ),
            'ollama',
          ];
      if (candidates.length === 0) return;

      setModelsLoading(true);
      try {
        const curCfg = copilotConfigRef.current;
        const settled = await Promise.allSettled(
          candidates.map(async (prov) => {
            const list = await bridge.listProviderModels(
              prov,
              prov === curCfg.provider ? curCfg.base_url : undefined,
            );
            return [prov, list] as const;
          }),
        );

        const additions: Partial<Record<CopilotProvider, ModelOption[]>> = {};
        for (const res of settled) {
          if (res.status === 'fulfilled') {
            additions[res.value[0]] = res.value[1];
          }
        }
        if (Object.keys(additions).length > 0) {
          setLiveModels((prev) => ({ ...prev, ...additions }));
          const activeList = additions[curCfg.provider];
          if (activeList && activeList.length > 0) {
            const hasCur = Boolean(
              curCfg.model.trim() && activeList.some((m) => m.id === curCfg.model.trim()),
            );
            if (!curCfg.model.trim() || (curCfg.provider === 'chatgpt' && !hasCur)) {
              updateCopilotConfig({ ...curCfg, model: activeList[0]!.id });
            }
          }
        }
      } finally {
        setModelsLoading(false);
      }
    },
    [updateCopilotConfig],
  );

  const refreshAuthAndMcp = useCallback(async () => {
    if (!bridge.isTauri()) return;
    try {
      const [auth, clients, cmdInfo] = await Promise.all([
        bridge.getAuthStatus(),
        bridge.getMcpClientStatuses(),
        bridge.getMcpCommandInfo(),
      ]);
      setAuthStatus(auth);
      setMcpClients(clients);
      setMcpCommandInfo(cmdInfo);
      void refreshLiveModels(auth);
    } catch {
      // ignore if invoked before backend ready
    }
  }, [refreshLiveModels]);

  useEffect(() => {
    if (!bridge.isTauri()) return;
    const runMigrationAndLoad = async () => {
      try {
        const raw = localStorage.getItem(COPILOT_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<CopilotConfig>;
          if (parsed.api_key && parsed.api_key.trim() && parsed.provider && parsed.provider !== 'ollama') {
            await bridge.setProviderApiKey(parsed.provider, parsed.api_key.trim());
            saveCopilotConfigSafe({
              provider: parsed.provider,
              api_key: '',
              model: parsed.model ?? '',
              base_url: parsed.base_url ?? '',
            });
          }
        }
      } catch {
        // ignore storage errors
      }
      await refreshAuthAndMcp();
    };
    void runMigrationAndLoad();
  }, [refreshAuthAndMcp]);

  const handleStartChatgptOauth = useCallback(
    async (opts?: { customClientId?: string; forceReregister?: boolean }) => {
      setAuthBusy('chatgpt');
      try {
        const nextAuth = await bridge.startChatgptOauth(opts);
        setAuthStatus(nextAuth);
        updateCopilotConfig({ ...copilotConfigRef.current, provider: 'chatgpt', model: '' });
        notify(t('copilot.chatgptSignedIn'), 'success');
        await refreshLiveModels(nextAuth, 'chatgpt');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setAuthBusy(null);
      }
    },
    [notify, refreshLiveModels, t, updateCopilotConfig],
  );

  const handleSignOutChatgpt = useCallback(
    async (clearReg = false) => {
      setAuthBusy('chatgpt');
      try {
        const nextAuth = await bridge.signOutChatgpt(clearReg);
        setAuthStatus(nextAuth);
        notify(t('copilot.chatgptSignedOut'), 'info');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setAuthBusy(null);
      }
    },
    [notify, t],
  );

  const handleStartOpenrouterOauth = useCallback(async () => {
    setAuthBusy('openrouter');
    try {
      const nextAuth = await bridge.startOpenrouterOauth();
      setAuthStatus(nextAuth);
      updateCopilotConfig({
        ...copilotConfigRef.current,
        provider: 'openrouter',
        model: 'google/gemini-2.5-flash',
      });
      notify(t('copilot.openrouterSignedIn'), 'success');
      await refreshLiveModels(nextAuth, 'openrouter');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setAuthBusy(null);
    }
  }, [notify, refreshLiveModels, t, updateCopilotConfig]);

  const handleSignOutOpenrouter = useCallback(async () => {
    setAuthBusy('openrouter');
    try {
      const nextAuth = await bridge.signOutOpenrouter();
      setAuthStatus(nextAuth);
      notify(t('copilot.openrouterSignedOut'), 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setAuthBusy(null);
    }
  }, [notify, t]);

  const handleSaveApiKey = useCallback(
    async (provider: string, apiKey: string) => {
      setAuthBusy(`key:${provider}`);
      try {
        const nextAuth = await bridge.setProviderApiKey(provider, apiKey);
        setAuthStatus(nextAuth);
        notify(t('copilot.keySavedNotify'), 'success');
        if (
          provider === 'gemini' ||
          provider === 'claude' ||
          provider === 'openai' ||
          provider === 'openrouter'
        ) {
          void refreshLiveModels(nextAuth, provider);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setAuthBusy(null);
      }
    },
    [notify, refreshLiveModels, t],
  );

  const handleSelectModel = useCallback(
    (provider: CopilotProvider, modelId: string) => {
      updateCopilotConfig({ ...copilotConfigRef.current, provider, model: modelId });
      if (!isProviderConnected(provider, authStatus)) {
        if (provider === 'chatgpt') {
          void handleStartChatgptOauth();
        } else if (provider === 'openrouter') {
          void handleStartOpenrouterOauth();
        } else if (provider !== 'ollama') {
          openSettings('ai');
        }
      }
    },
    [authStatus, handleStartChatgptOauth, handleStartOpenrouterOauth, openSettings, updateCopilotConfig],
  );

  const handleDeleteApiKey = useCallback(
    async (provider: string) => {
      setAuthBusy(`key:${provider}`);
      try {
        const nextAuth = await bridge.deleteProviderApiKey(provider);
        setAuthStatus(nextAuth);
        notify(t('copilot.keyDeletedNotify'), 'info');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setAuthBusy(null);
      }
    },
    [notify, t],
  );

  const handleConnectMcpClient = useCallback(
    async (clientId: string) => {
      setMcpBusy(clientId);
      try {
        const next = await bridge.connectMcpClient(clientId);
        setMcpClients(next);
        const match = next.find((c) => c.id === clientId);
        notify(t('mcp.connectedNotify', { name: match?.name ?? clientId }), 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setMcpBusy(null);
      }
    },
    [notify, t],
  );

  const handleDisconnectMcpClient = useCallback(
    async (clientId: string) => {
      setMcpBusy(clientId);
      try {
        const next = await bridge.disconnectMcpClient(clientId);
        setMcpClients(next);
        const match = next.find((c) => c.id === clientId);
        notify(t('mcp.disconnectedNotify', { name: match?.name ?? clientId }), 'info');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setMcpBusy(null);
      }
    },
    [notify, t],
  );

  const openTextPrompt = useCallback(
    (title: string, label: string, initialValue: string, onConfirm: (val: string) => void) => {
      setPromptInputVal(initialValue);
      setPromptModal({ title, label, initialValue, onConfirm });
    },
    [],
  );

  const diagrams = useMemo(() => {
    if (!snapshot) return [];
    const order = ['ORDER_SYSTEM', 'FULFILLMENT_BPMN', 'ERIKSSON_PENKER', 'CHECKOUT_SEQ', 'USE_CASES'];
    return Object.values(snapshot.project.diagrams).sort((a, b) => {
      const ia = order.indexOf(a.name);
      const ib = order.indexOf(b.name);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [snapshot]);

  const activeDiagram: Diagram | null = useMemo(() => {
    if (!snapshot) return null;
    if (activeDiagramId && snapshot.project.diagrams[activeDiagramId]) {
      return snapshot.project.diagrams[activeDiagramId] ?? null;
    }
    if (snapshot.project.default_diagram_id && snapshot.project.diagrams[snapshot.project.default_diagram_id]) {
      return snapshot.project.diagrams[snapshot.project.default_diagram_id] ?? null;
    }
    return diagrams[0] ?? null;
  }, [snapshot, activeDiagramId, diagrams]);

  const activeCamera: CameraState = useMemo(() => {
    void cameraVersion;
    if (!activeDiagram) return { pan_x: 0, pan_y: 0, zoom: 1 };
    const cached = cameraMapRef.current.get(activeDiagram.id);
    if (cached) return cached;
    cameraMapRef.current.set(activeDiagram.id, activeDiagram.camera);
    return activeDiagram.camera;
  }, [activeDiagram, cameraVersion]);

  const refreshState = useCallback(async () => {
    try {
      const next = await bridge.getAppState();
      setSnapshot(next);
      setConnectError(null);
      recordRecentWorkspace(next);
      for (const d of Object.values(next.project.diagrams)) {
        if (!cameraMapRef.current.has(d.id)) {
          cameraMapRef.current.set(d.id, d.camera);
        }
      }
      setActiveDiagramId((prev) => {
        if (prev && next.project.diagrams[prev]) return prev;
        return next.project.default_diagram_id ?? Object.keys(next.project.diagrams)[0] ?? null;
      });
      setSelectedNodeIds((prev) => {
        const diagId =
          activeDiagramId && next.project.diagrams[activeDiagramId]
            ? activeDiagramId
            : next.project.default_diagram_id ?? Object.keys(next.project.diagrams)[0];
        const diag = diagId ? next.project.diagrams[diagId] : undefined;
        if (!diag) return [];
        const valid = new Set(diag.nodes.map((n) => n.id));
        return prev.filter((id) => valid.has(id));
      });
      const diags = await bridge.runLinter().catch(() => [] as Diagnostic[]);
      setDiagnostics(diags);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : String(err));
    }
  }, [activeDiagramId, recordRecentWorkspace]);

  useEffect(() => {
    void refreshState();
    let unsub: (() => void) | null = null;
    bridge
      .subscribeEvents(
        () => {
          void refreshState();
        },
        () => {
          void refreshState();
        },
      )
      .then((fn) => {
        unsub = fn;
      })
      .catch(() => {});
    return () => {
      unsub?.();
    };
  }, [refreshState]);

  useEffect(() => {
    let unsub: (() => void) | null = null;
    bridge
      .subscribeCopilotStatus((ev) => {
        if (ev.phase === 'done') {
          setCopilotStatus(null);
          return;
        }
        if (ev.phase === 'text_delta') {
          if (ev.detail) {
            setStreamingDraft((prev) => prev + ev.detail);
          }
          setCopilotStatus((prev) => ({
            ...ev,
            focus: ev.focus ?? prev?.focus,
          }));
          return;
        }
        if (ev.phase === 'thinking') {
          setStreamingDraft('');
          setCopilotStatus((prev) => ({
            ...ev,
            focus: ev.focus ?? prev?.focus,
          }));
          return;
        }
        if (ev.phase === 'progress') {
          if (ev.steps) {
            liveStepsRef.current = ev.steps;
            setLiveSteps(ev.steps);
          }
          if (ev.note) {
            const entry: CopilotTraceItem = {
              id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              kind: 'note',
              text: ev.note,
              turn: ev.turn,
            };
            liveTraceRef.current = [...liveTraceRef.current.slice(-24), entry];
            setLiveTrace(liveTraceRef.current);
          }
          setCopilotStatus((prev) => ({
            ...ev,
            focus: ev.focus ?? prev?.focus,
          }));
          return;
        }
        if (ev.phase === 'note' && ev.note) {
          const entry: CopilotTraceItem = {
            id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'note',
            text: ev.note,
            turn: ev.turn,
          };
          liveTraceRef.current = [...liveTraceRef.current.slice(-24), entry];
          setLiveTrace(liveTraceRef.current);
          return;
        }
        if (ev.phase === 'tool' && ev.detail) {
          const entry: CopilotTraceItem = {
            id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: 'tool',
            text: ev.detail,
            turn: ev.turn,
          };
          liveTraceRef.current = [...liveTraceRef.current.slice(-24), entry];
          setLiveTrace(liveTraceRef.current);
        }
        setCopilotStatus((prev) => ({
          ...ev,
          focus: ev.focus ?? prev?.focus,
        }));
      })
      .then((fn) => {
        unsub = fn;
      })
      .catch(() => {});
    return () => {
      unsub?.();
    };
  }, []);

  const resizePanel = useCallback((key: PanelKey, delta: number) => {
    setPanelWidths((prev) => {
      const nextWidth = clampPanelWidth(key, prev[key] + delta);
      if (nextWidth === prev[key]) return prev;
      const next = { ...prev, [key]: nextWidth };
      try {
        localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(next));
      } catch {
        // ignore quota
      }
      return next;
    });
  }, []);

  const resetPanelWidth = useCallback((key: PanelKey) => {
    setPanelWidths((prev) => {
      const def = DEFAULT_PANEL_WIDTHS[key];
      if (prev[key] === def) return prev;
      const next = { ...prev, [key]: def };
      try {
        localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(next));
      } catch {
        // ignore quota
      }
      return next;
    });
  }, []);

  const loadDslForDiagram = useCallback(async (diagramId: string) => {
    try {
      const text = await bridge.getDiagramDsl(diagramId);
      setDslText(text);
      setDslError(null);
    } catch {
      setDslText('');
    }
  }, []);

  useEffect(() => {
    if (dslSplit && activeDiagram && (activeDiagram.kind === 'sequence' || activeDiagram.kind === 'class')) {
      if (!dslDirtyRef.current) {
        void loadDslForDiagram(activeDiagram.id);
      }
    }
  }, [dslSplit, activeDiagram, snapshot, loadDslForDiagram]);

  const xrayElementId = useMemo(() => {
    if (!snapshot || !activeDiagram) return null;
    if (viewMode !== 'xray' && !altHeld) return null;
    if (altHeld && hoveredNodeId) {
      const hn = activeDiagram.nodes.find((n) => n.id === hoveredNodeId);
      if (hn) return hn.element_id;
    }
    if (selectedNodeIds[0]) {
      const sn = activeDiagram.nodes.find((n) => n.id === selectedNodeIds[0]);
      if (sn) return sn.element_id;
    }
    const orderSvc = Object.values(snapshot.project.elements).find(
      (e) => e.name === 'OrderService' && activeDiagram.nodes.some((n) => n.element_id === e.id),
    );
    return orderSvc?.id ?? activeDiagram.nodes[0]?.element_id ?? null;
  }, [snapshot, activeDiagram, viewMode, altHeld, hoveredNodeId, selectedNodeIds]);

  useEffect(() => {
    if (!xrayElementId) {
      setXrayImpact(null);
      return;
    }
    bridge
      .getXrayImpact(xrayElementId)
      .then(setXrayImpact)
      .catch(() => setXrayImpact(null));
  }, [xrayElementId, snapshot]);

  const refreshGitDiff = useCallback(
    async (base: string, head: string, diagId: string) => {
      try {
        const [commits, branches, diff] = await Promise.all([
          bridge.gitLog(15),
          bridge.gitBranches(),
          bridge.gitVisualDiff(base, head, diagId),
        ]);
        setGitCommits(commits);
        setGitBranches(branches);
        setGitDiff(diff);
      } catch (err) {
        notify(`Git diff unavailable: ${err}`, 'error');
      }
    },
    [notify],
  );

  useEffect(() => {
    if (viewMode === 'git_diff' && activeDiagram) {
      void refreshGitDiff(diffBaseRef, diffHeadRef, activeDiagram.id);
    } else if (viewMode !== 'git_diff') {
      setGitDiff(null);
    }
  }, [viewMode, activeDiagram, diffBaseRef, diffHeadRef, refreshGitDiff]);

  useEffect(() => {
    if (gitModalOpen) {
      bridge.gitBranches().then(setGitBranches).catch(() => {});
    }
  }, [gitModalOpen]);

  const refreshDashboardProjects = useCallback(async () => {
    setDashboardLoading(true);
    try {
      const list = await bridge.listKnownWorkspaces();
      setDashboardProjects(list);
    } catch {
      // keep existing list if offline/error
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    if (screen === 'dashboard') {
      void refreshDashboardProjects();
    }
  }, [screen, refreshDashboardProjects]);

  useEffect(() => {
    if (!snapshot || startupHandledRef.current) return;
    startupHandledRef.current = true;
    if (settings.startupBehavior === 'dashboard') {
      setScreen('dashboard');
      void refreshDashboardProjects();
    } else if (settings.startupBehavior === 'new_project_modal') {
      setScreen('studio');
      setNewProjectOpen(true);
    } else if (settings.startupBehavior === 'showcase') {
      setScreen('studio');
      bridge
        .resetShowcase()
        .then((next) => {
          setSnapshot(next);
          setActiveDiagramId(
            next.project.default_diagram_id ?? Object.keys(next.project.diagrams)[0] ?? null,
          );
        })
        .catch(() => {});
    } else if (settings.startupBehavior === 'last_project') {
      const recent = loadRecentWorkspaces()[0];
      if (recent && recent.path && recent.path !== snapshot.workspace_dir) {
        setScreen('studio');
        bridge
          .openWorkspace(recent.path)
          .then((next) => {
            setSnapshot(next);
            setActiveDiagramId(
              next.project.default_diagram_id ?? Object.keys(next.project.diagrams)[0] ?? null,
            );
          })
          .catch(() => {});
      }
    }
  }, [snapshot, settings.startupBehavior, refreshDashboardProjects]);

  const execCmd = useCallback(
    async (cmd: Record<string, unknown>) => {
      try {
        await bridge.executeCommand(cmd, 'human');
        await refreshState();
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [refreshState, notify],
  );

  const openInlineRenameAtWorld = useCallback(
    (elementId: string, name: string, wx: number, wy: number) => {
      const screen = engineRef.current?.worldToScreen(wx, wy) ?? {
        x: window.innerWidth * 0.5,
        y: window.innerHeight * 0.45,
      };
      setInlineRename({
        elementId,
        initialName: name,
        value: name,
        x: screen.x,
        y: screen.y,
      });
    },
    [],
  );

  const handleCreateNodeAt = useCallback(
    async (tool: ActiveTool, x: number, y: number, targetNodeId?: string | null) => {
      if (!snapshot || !activeDiagram) return;

      // Feature tools targeting an existing node (Attribute, Operation, Enum Literal)
      if (tool === 'add_attribute' || tool === 'add_operation' || tool === 'add_literal') {
        const hitNodeId = targetNodeId ?? (selectedNodeIdsRef.current.length === 1 ? selectedNodeIdsRef.current[0] : null);
        const node = hitNodeId ? activeDiagram.nodes.find((n) => n.id === hitNodeId) : null;
        const el = node ? snapshot.project.elements[node.element_id] : null;
        if (!node || !el) {
          notify(t('app.notify.clickClassForMember'), 'info');
          return;
        }
        if (tool === 'add_literal') {
          if (el.kind.type !== 'enum') {
            notify(t('app.notify.enumOnly'), 'info');
            return;
          }
          const idx = el.kind.data.literals.length + 1;
          await execCmd({
            kind: 'set_enum_literals',
            element_id: el.id,
            literals: [...el.kind.data.literals, `LITERAL_${idx}`],
          });
          setSelectedNodeIds([node.id]);
          setActiveTool('select');
          return;
        }
        if (
          el.kind.type !== 'class' &&
          el.kind.type !== 'abstract_class' &&
          el.kind.type !== 'interface'
        ) {
          notify(t('app.notify.classOnly'), 'info');
          return;
        }
        const sig =
          tool === 'add_attribute'
            ? `+ field${el.kind.data.attributes.length + 1}: String`
            : `+ operation${el.kind.data.operations.length + 1}(): void`;
        await execCmd({
          kind: tool === 'add_attribute' ? 'add_attribute_signature' : 'add_operation_signature',
          element_id: el.id,
          signature: sig,
        });
        setSelectedNodeIds([node.id]);
        setRightPanel('inspector');
        setActiveTool('select');
        return;
      }

      // BPMN Pool with 2 initial Swimlanes
      if (tool === 'create_bpmn_pool') {
        const poolElId = crypto.randomUUID();
        const l1ElId = crypto.randomUUID();
        const l2ElId = crypto.randomUUID();
        const px = Math.max(40, x - 380);
        const py = Math.max(40, y - 160);
        try {
          await bridge.executeBatch('Create BPMN Pool', [
            {
              kind: 'create_element',
              id: poolElId,
              package_id: null,
              name: 'Process Pool',
              element_kind: { type: 'pool' },
              stereotype: null,
              documentation: null,
            },
            {
              kind: 'add_node_to_diagram',
              diagram_id: activeDiagram.id,
              element_id: poolElId,
              x: px,
              y: py,
              width: 820,
              height: 320,
              parent_node_id: null,
            },
            {
              kind: 'create_element',
              id: l1ElId,
              package_id: null,
              name: 'LANE 1',
              element_kind: { type: 'swimlane' },
              stereotype: null,
              documentation: null,
            },
            {
              kind: 'add_node_to_diagram',
              diagram_id: activeDiagram.id,
              element_id: l1ElId,
              x: px,
              y: py,
              width: 820,
              height: 160,
              parent_node_id: null,
            },
            {
              kind: 'create_element',
              id: l2ElId,
              package_id: null,
              name: 'LANE 2',
              element_kind: { type: 'swimlane' },
              stereotype: null,
              documentation: null,
            },
            {
              kind: 'add_node_to_diagram',
              diagram_id: activeDiagram.id,
              element_id: l2ElId,
              x: px,
              y: py + 160,
              width: 820,
              height: 160,
              parent_node_id: null,
            },
          ]);
          setActiveTool('select');
          await refreshState();
        } catch (err) {
          notify(err instanceof Error ? err.message : String(err), 'error');
        }
        return;
      }

      // BPMN Error Boundary Event snapped onto a Task
      if (tool === 'create_bpmn_boundary_error') {
        const hitNode = targetNodeId ? activeDiagram.nodes.find((n) => n.id === targetNodeId) : null;
        const hitEl = hitNode ? snapshot.project.elements[hitNode.element_id] : null;
        const attachedToId = hitEl?.kind.type === 'bpmn_task' ? hitEl.id : null;
        const bx = hitNode && attachedToId ? hitNode.x + hitNode.width * 0.72 - 17 : x;
        const by = hitNode && attachedToId ? hitNode.y + hitNode.height - 17 : y;
        const elId = crypto.randomUUID();
        try {
          await bridge.executeBatch('Create Error Boundary Event', [
            {
              kind: 'create_element',
              id: elId,
              package_id: null,
              name: 'ERR_BOUNDARY',
              element_kind: {
                type: 'bpmn_event',
                data: {
                  event_kind: 'boundary',
                  trigger: 'error',
                  attached_to_id: attachedToId,
                  cancel_activity: true,
                },
              },
              stereotype: null,
              documentation: null,
            },
            {
              kind: 'add_node_to_diagram',
              diagram_id: activeDiagram.id,
              element_id: elId,
              x: bx,
              y: by,
              width: 34,
              height: 34,
              parent_node_id: null,
            },
          ]);
          setActiveTool('select');
          await refreshState();
        } catch (err) {
          notify(err instanceof Error ? err.message : String(err), 'error');
        }
        return;
      }

      const count = Object.keys(snapshot.project.elements).length + 1;

      const buildSpec = (): {
        name: string;
        element_kind: Record<string, unknown>;
        stereotype?: string;
        w?: number;
        h?: number;
      } | null => {
        switch (tool) {
          case 'create_class':
            return {
              name: `Class${count}`,
              element_kind: { type: 'class', data: { is_active: false, attributes: [], operations: [] } },
            };
          case 'create_abstract_class':
            return {
              name: `AbstractClass${count}`,
              stereotype: 'abstract',
              element_kind: { type: 'abstract_class', data: { attributes: [], operations: [] } },
            };
          case 'create_interface':
            return {
              name: `IContract${count}`,
              stereotype: 'interface',
              element_kind: { type: 'interface', data: { attributes: [], operations: [] } },
            };
          case 'create_enum':
            return {
              name: `Enum${count}`,
              stereotype: 'enum',
              element_kind: { type: 'enum', data: { literals: ['VALUE_A', 'VALUE_B'] } },
            };
          case 'create_package_node':
            return {
              name: `package_${count}`,
              element_kind: { type: 'package_node' },
            };
          case 'create_note':
            return {
              name: `Note ${count}`,
              element_kind: { type: 'note', data: { body: 'Document your architectural notes here.' } },
            };
          case 'create_actor':
            return { name: `Actor${count}`, element_kind: { type: 'actor' } };
          case 'create_use_case':
            return {
              name: `Use Case ${count}`,
              element_kind: { type: 'use_case', data: { extension_points: [] } },
            };
          case 'create_boundary':
            return { name: 'System Boundary', element_kind: { type: 'system_boundary' } };
          case 'create_lifeline_actor':
            return {
              name: `Actor${count}`,
              element_kind: { type: 'lifeline', data: { role: 'actor', represents_element_id: null } },
            };
          case 'create_lifeline':
            return {
              name: `Service${count}`,
              element_kind: { type: 'lifeline', data: { role: 'service', represents_element_id: null } },
            };
          case 'create_lifeline_db':
            return {
              name: `Database${count}`,
              element_kind: { type: 'lifeline', data: { role: 'database', represents_element_id: null } },
            };
          case 'create_fragment_alt':
            return {
              name: 'ALT',
              element_kind: {
                type: 'combined_fragment',
                data: { operator: 'alt', operands: [{ guard: 'ok' }, { guard: 'else' }] },
              },
            };
          case 'create_fragment_opt':
            return {
              name: 'OPT',
              element_kind: {
                type: 'combined_fragment',
                data: { operator: 'opt', operands: [{ guard: 'condition' }] },
              },
            };
          case 'create_fragment_loop':
            return {
              name: 'LOOP',
              element_kind: {
                type: 'combined_fragment',
                data: { operator: 'loop', operands: [{ guard: 'each item' }] },
              },
            };
          case 'create_bpmn_start':
            return {
              name: 'Start',
              element_kind: {
                type: 'bpmn_event',
                data: { event_kind: 'start', trigger: 'none', attached_to_id: null, cancel_activity: true },
              },
            };
          case 'create_bpmn_intermediate':
            return {
              name: 'Message',
              element_kind: {
                type: 'bpmn_event',
                data: {
                  event_kind: 'intermediate_catch',
                  trigger: 'message',
                  attached_to_id: null,
                  cancel_activity: true,
                },
              },
            };
          case 'create_bpmn_task':
            return {
              name: `Service Task ${count}`,
              element_kind: { type: 'bpmn_task', data: { task_kind: 'service', implementation: null } },
            };
          case 'create_bpmn_task_user':
            return {
              name: `User Task ${count}`,
              element_kind: { type: 'bpmn_task', data: { task_kind: 'user', implementation: null } },
            };
          case 'create_bpmn_task_send':
            return {
              name: `Send Task ${count}`,
              element_kind: { type: 'bpmn_task', data: { task_kind: 'send', implementation: null } },
            };
          case 'create_bpmn_task_script':
            return {
              name: `Script Task ${count}`,
              element_kind: { type: 'bpmn_task', data: { task_kind: 'script', implementation: null } },
            };
          case 'create_bpmn_gateway_xor':
            return {
              name: 'Exclusive',
              element_kind: { type: 'bpmn_gateway', data: { gateway_kind: 'exclusive' } },
            };
          case 'create_bpmn_gateway_and':
            return {
              name: 'Parallel',
              element_kind: { type: 'bpmn_gateway', data: { gateway_kind: 'parallel' } },
            };
          case 'create_bpmn_gateway_or':
            return {
              name: 'Inclusive',
              element_kind: { type: 'bpmn_gateway', data: { gateway_kind: 'inclusive' } },
            };
          case 'create_bpmn_end':
            return {
              name: 'End',
              element_kind: {
                type: 'bpmn_event',
                data: { event_kind: 'end', trigger: 'none', attached_to_id: null, cancel_activity: true },
              },
            };
          case 'create_bpmn_lane':
            return { name: `LANE ${count}`, element_kind: { type: 'swimlane' }, w: 820, h: 160 };
          case 'create_bpmn_datastore':
            return { name: `DataStore${count}`, element_kind: { type: 'data_store', data: { capacity: null } } };
          case 'create_ep_process':
            return {
              name: `Process ${count}`,
              stereotype: 'process',
              element_kind: { type: 'ep_process', data: { owner: null } },
            };
          case 'create_ep_goal':
            return {
              name: `Goal ${count}`,
              stereotype: 'goal',
              element_kind: { type: 'ep_goal', data: { metric: null } },
            };
          case 'create_ep_info':
            return {
              name: `Information ${count}`,
              stereotype: 'information',
              element_kind: { type: 'ep_resource', data: { resource_kind: 'information', is_rule: false } },
            };
          case 'create_ep_physical':
            return {
              name: `Physical ${count}`,
              stereotype: 'physical',
              element_kind: { type: 'ep_resource', data: { resource_kind: 'physical', is_rule: false } },
            };
          case 'create_ep_rule':
            return {
              name: `Business Rule ${count}`,
              stereotype: 'information',
              element_kind: { type: 'ep_resource', data: { resource_kind: 'information', is_rule: true } },
            };
          case 'create_ep_people':
            return {
              name: `Team ${count}`,
              stereotype: 'people',
              element_kind: { type: 'ep_resource', data: { resource_kind: 'people', is_rule: false } },
            };
          case 'create_ep_system':
            return {
              name: `IT System ${count}`,
              stereotype: 'system',
              element_kind: { type: 'ep_resource', data: { resource_kind: 'system', is_rule: false } },
            };
          case 'create_activity_initial':
            return { name: 'Initial', element_kind: { type: 'activity_initial' }, w: 28, h: 28 };
          case 'create_activity_final':
            return { name: 'Final', element_kind: { type: 'activity_final' }, w: 28, h: 28 };
          case 'create_activity_action':
            return { name: `Action${count}`, element_kind: { type: 'activity_action' } };
          case 'create_activity_decision':
            return { name: `Decision${count}`, element_kind: { type: 'activity_decision' }, w: 46, h: 46 };
          case 'create_activity_fork':
            return {
              name: 'Fork/Join',
              element_kind: { type: 'activity_fork', data: { horizontal: true } },
              w: 120,
              h: 12,
            };
          case 'create_state_initial':
            return { name: 'Initial', element_kind: { type: 'state_initial' }, w: 28, h: 28 };
          case 'create_state_final':
            return { name: 'Final', element_kind: { type: 'state_final' }, w: 28, h: 28 };
          case 'create_state_node':
            return {
              name: `State${count}`,
              element_kind: {
                type: 'state_node',
                data: { entry_action: null, do_activity: null, exit_action: null },
              },
            };
          case 'create_choice_pseudo':
            return { name: 'Choice', element_kind: { type: 'choice_pseudo' }, w: 36, h: 36 };
          case 'create_component':
            return { name: `Component${count}`, stereotype: 'component', element_kind: { type: 'component' } };
          case 'create_artifact_node':
            return { name: `Artifact${count}`, stereotype: 'artifact', element_kind: { type: 'artifact_node' } };
          case 'create_deployment_node':
            return { name: `Node${count}`, element_kind: { type: 'deployment_node' }, w: 280, h: 200 };
          case 'create_sketch_sticky':
            return {
              name: `Note ${count}`,
              element_kind: { type: 'sketch_sticky', data: { color: 'amber' } },
              w: 210,
              h: 112,
            };
          case 'create_sketch_group':
            return {
              name: `Group ${count}`,
              element_kind: { type: 'sketch_group' },
              w: 340,
              h: 220,
            };
          default:
            if (tool.startsWith('create_archi_')) {
              const concept = tool.slice('create_archi_'.length) as ArchiConcept;
              const meta = ARCHI_CONCEPT_MAP[concept];
              if (meta) {
                const label = localeRef.current === 'sk' ? meta.labelSk : meta.labelEn;
                return {
                  name:
                    concept === 'and_junction' || concept === 'or_junction'
                      ? meta.labelEn
                      : `${label.replace(/\s*\([^)]*\)/g, '')} ${count}`,
                  element_kind: { type: 'archimate', data: { concept } },
                  w: meta.defaultSize[0],
                  h: meta.defaultSize[1],
                };
              }
            }
            return null;
        }
      };

      const spec = buildSpec();
      if (!spec) return;
      const targetIsContainer = Boolean(
        targetNodeId &&
          activeDiagram.nodes.some((n) => {
            if (n.id !== targetNodeId) return false;
            const el = snapshot.project.elements[n.element_id];
            if (!el) return false;
            if (el.kind.type === 'sketch_group' || el.kind.type === 'deployment_node') return true;
            if (el.kind.type === 'archimate') {
              return Boolean(ARCHI_CONCEPT_MAP[el.kind.data.concept]?.containerLike);
            }
            return false;
          }),
      );
      try {
        const elId = crypto.randomUUID();
        const out = await bridge.executeBatch(`Create ${spec.name}`, [
          {
            kind: 'create_element',
            id: elId,
            package_id: null,
            name: spec.name,
            element_kind: spec.element_kind,
            stereotype: spec.stereotype ?? null,
            documentation: null,
          },
          {
            kind: 'add_node_to_diagram',
            diagram_id: activeDiagram.id,
            element_id: elId,
            x,
            y,
            width: spec.w ?? null,
            height: spec.h ?? null,
            parent_node_id: targetIsContainer ? targetNodeId ?? null : null,
          },
        ]);
        setActiveTool('select');
        const createdNodeId = out.created_ids[1] ?? out.created_ids[0];
        if (createdNodeId) setSelectedNodeIds([createdNodeId]);
        await refreshState();
        if (settings.autoRenameOnCreate) {
          openInlineRenameAtWorld(elId, spec.name, x + 80, y + 18);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [
      snapshot,
      activeDiagram,
      execCmd,
      refreshState,
      notify,
      openInlineRenameAtWorld,
      settings.autoRenameOnCreate,
      t,
    ],
  );

  const canvasPrefs = useMemo(
    () => ({
      gridStyle: settings.gridStyle,
      gridSize: settings.gridSize,
      snapToGrid: settings.snapToGrid,
      snapStep: settings.snapStep,
      zoomSensitivity: settings.zoomSensitivity,
      showAttributionBadges: settings.showAttributionBadges,
      reducedMotion: settings.reducedMotion,
      archimateColorStyle: settings.archimateColorStyle,
    }),
    [
      settings.gridStyle,
      settings.gridSize,
      settings.snapToGrid,
      settings.snapStep,
      settings.zoomSensitivity,
      settings.showAttributionBadges,
      settings.reducedMotion,
      settings.archimateColorStyle,
    ],
  );

  const canvasPrefsRef = useRef(canvasPrefs);
  canvasPrefsRef.current = canvasPrefs;
  const defaultEdgeRoutingRef = useRef(settings.defaultEdgeRouting);
  defaultEdgeRoutingRef.current = settings.defaultEdgeRouting;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tRef = useRef(t);
  tRef.current = t;
  const confirmOrRunRef = useRef(confirmOrRun);
  confirmOrRunRef.current = confirmOrRun;

  const canvasCallbacks = useMemo<CanvasCallbacks>(
    () => ({
      onSelect: (nodeIds, edgeId) => {
        setSelectedNodeIds(nodeIds);
        setSelectedEdgeId(edgeId);
      },
      onMoveNodes: async (updates) => {
        if (!activeDiagram) return;
        const cmds = updates.map((u) => ({
          kind: 'move_resize_node',
          diagram_id: activeDiagram.id,
          node_id: u.nodeId,
          x: u.x,
          y: u.y,
          width: u.width ?? null,
          height: u.height ?? null,
          pinned: true,
        }));
        await bridge.executeBatch('Move diagram nodes', cmds);
        await refreshState();
      },
      onUpdateEdgeWaypoints: async (edgeId, waypoints) => {
        if (!activeDiagram) return;
        await execCmd({
          kind: 'update_diagram_edge',
          diagram_id: activeDiagram.id,
          edge_id: edgeId,
          routing: null,
          source_port: null,
          target_port: null,
          waypoints,
          y_position: null,
        });
      },
      onDoubleClickNode: (nodeId, clientX, clientY) => {
        if (!activeDiagram || !snapshot) return;
        const node = activeDiagram.nodes.find((n) => n.id === nodeId);
        const el = node ? snapshot.project.elements[node.element_id] : undefined;
        if (el) {
          setInlineRename({
            elementId: el.id,
            initialName: el.name,
            value: el.name,
            x: clientX,
            y: clientY,
          });
        }
      },
      onCreateNodeAt: (tool, x, y, targetNodeId) => {
        void handleCreateNodeAt(tool, x, y, targetNodeId);
      },
      onConnectElements: async (srcElId, dstElId, relKind) => {
        if (!activeDiagram) return;
        try {
          const relId = crypto.randomUUID();
          await bridge.executeCommand({
            kind: 'create_relation',
            id: relId,
            diagram_id: activeDiagram.id,
            relation_kind: relKind,
            source_id: srcElId,
            target_id: dstElId,
            label: null,
            stereotype: null,
            source_multiplicity: null,
            target_multiplicity: null,
            guard: null,
            order: null,
            fragment_id: null,
            operand_index: null,
          });
          if (defaultEdgeRoutingRef.current === 'straight' && activeDiagram.kind !== 'sequence') {
            const after = await bridge.getAppState();
            const createdEdge = after.project.diagrams[activeDiagram.id]?.edges.find(
              (ed) => ed.relation_id === relId,
            );
            if (createdEdge) {
              await bridge.executeCommand({
                kind: 'update_diagram_edge',
                diagram_id: activeDiagram.id,
                edge_id: createdEdge.id,
                routing: 'straight',
                source_port: null,
                target_port: null,
                waypoints: null,
                y_position: null,
              });
            }
          }
          setActiveTool('select');
          await refreshState();
        } catch (err) {
          notify(err instanceof Error ? err.message : String(err), 'error');
        }
      },
      onMagicConnect: async (_srcNodeId, srcElId, _dstNodeId, dstElId, clientX, clientY) => {
        if (!activeDiagram || !snapshot) return;
        const srcEl = snapshot.project.elements[srcElId];
        const dstEl = snapshot.project.elements[dstElId];
        if (!srcEl || !dstEl) return;
        let options: ArchiRelationKind[] = ARCHI_RELATIONS.map((r) => r.kind);
        if (srcEl.kind.type === 'archimate' && dstEl.kind.type === 'archimate') {
          try {
            options = await bridge.getValidArchimateRelations(
              srcEl.kind.data.concept,
              dstEl.kind.data.concept,
            );
          } catch {
            // fallback to full list
          }
        }
        setMagicMenu({
          x: Math.min(window.innerWidth - 260, Math.max(12, clientX)),
          y: Math.min(window.innerHeight - 320, Math.max(12, clientY)),
          diagramId: activeDiagram.id,
          sourceElementId: srcElId,
          targetElementId: dstElId,
          sourceName: srcEl.name,
          targetName: dstEl.name,
          options,
        });
      },
      onArchimateNestDrop: async (childNodeId, newParentNodeId, clientX, clientY) => {
        if (!activeDiagram || !snapshot) return;
        const childNode = activeDiagram.nodes.find((n) => n.id === childNodeId);
        if (!childNode) return;
        await execCmd({
          kind: 'move_resize_node',
          diagram_id: activeDiagram.id,
          node_id: childNode.id,
          x: childNode.x,
          y: childNode.y,
          width: null,
          height: null,
          pinned: true,
          parent_node_id: newParentNodeId,
        });
        if (!newParentNodeId) return;
        const parentNode = activeDiagram.nodes.find((n) => n.id === newParentNodeId);
        const parentEl = parentNode ? snapshot.project.elements[parentNode.element_id] : null;
        const childEl = snapshot.project.elements[childNode.element_id];
        if (!parentEl || !childEl) return;
        const alreadyLinked = Object.values(snapshot.project.relations).some(
          (r) =>
            (r.source_id === parentEl.id && r.target_id === childEl.id) ||
            (r.source_id === childEl.id && r.target_id === parentEl.id),
        );
        if (!alreadyLinked && parentEl.kind.type === 'archimate' && childEl.kind.type === 'archimate') {
          const opts = getPreferredNestingRelationsLocal(
            parentEl.kind.data.concept,
            childEl.kind.data.concept,
          );
          setNestMenu({
            x: Math.min(window.innerWidth - 260, Math.max(12, clientX)),
            y: Math.min(window.innerHeight - 240, Math.max(12, clientY)),
            diagramId: activeDiagram.id,
            parentElementId: parentEl.id,
            childElementId: childEl.id,
            parentName: parentEl.name,
            childName: childEl.name,
            options: opts,
          });
        }
      },
      onReorderSequenceMessage: async (relationId, newOrder) => {
        if (!activeDiagram) return;
        await execCmd({
          kind: 'reorder_sequence_message',
          diagram_id: activeDiagram.id,
          relation_id: relationId,
          new_order: newOrder,
        });
      },
      onDropModelElement: async (elementId, x, y, targetNodeId) => {
        if (!activeDiagram) return;
        await execCmd({
          kind: 'add_node_to_diagram',
          diagram_id: activeDiagram.id,
          element_id: elementId,
          x,
          y,
          width: null,
          height: null,
          parent_node_id: targetNodeId ?? null,
        });
      },
      onCameraChange: (cam) => {
        if (activeDiagram) {
          cameraMapRef.current.set(activeDiagram.id, cam);
          setCameraVersion((v) => v + 1);
        }
      },
      onHoverNode: (hid) => setHoveredNodeId(hid),
      onContextMenu: ({ clientX, clientY, worldX, worldY, nodeId, edgeId }) => {
        if (!activeDiagram || !snapshot) return;
        if (edgeId) {
          const edge = activeDiagram.edges.find((e) => e.id === edgeId);
          const rel = edge ? snapshot.project.relations[edge.relation_id] : null;
          if (!edge || !rel) return;
          setSelectedNodeIds([]);
          setSelectedEdgeId(edge.id);
          setContextMenu({
            x: clientX,
            y: clientY,
            items: [
              {
                id: 'edge:routing',
                label: tRef.current('app.ctx.switchRouting', {
                  mode:
                    edge.routing === 'orthogonal'
                      ? tRef.current('inspector.straight')
                      : tRef.current('inspector.orthogonal'),
                }),
                onClick: () =>
                  void execCmd({
                    kind: 'update_diagram_edge',
                    diagram_id: activeDiagram.id,
                    edge_id: edge.id,
                    routing: edge.routing === 'orthogonal' ? 'straight' : 'orthogonal',
                    source_port: null,
                    target_port: null,
                    waypoints: null,
                    y_position: null,
                  }),
              },
              ...(edge.waypoints.length > 0
                ? [
                    {
                      id: 'edge:reset_route',
                      label: tRef.current('app.ctx.resetRouting'),
                      onClick: () =>
                        void execCmd({
                          kind: 'update_diagram_edge',
                          diagram_id: activeDiagram.id,
                          edge_id: edge.id,
                          routing: null,
                          source_port: null,
                          target_port: null,
                          waypoints: [],
                          y_position: null,
                        }),
                    },
                  ]
                : []),
              {
                id: 'edge:label',
                label: tRef.current('inspector.label'),
                onClick: () =>
                  openTextPrompt(
                    tRef.current('inspector.label'),
                    tRef.current('inspector.label'),
                    rel.label ?? '',
                    (val) =>
                      void execCmd({
                        kind: 'update_relation',
                        relation_id: rel.id,
                        label: val,
                      }),
                  ),
              },
              { id: 'sep1', separator: true },
              {
                id: 'edge:del',
                label: tRef.current('app.ctx.deleteRelation'),
                danger: true,
                icon: <Trash2 size={12} />,
                onClick: () =>
                  confirmOrRunRef.current(
                    tRef.current('app.confirmDeleteTitle'),
                    tRef.current('app.confirmDeleteRelation'),
                    () => void execCmd({ kind: 'delete_relation', relation_id: rel.id }),
                  ),
              },
            ],
          });
          return;
        }

        if (nodeId) {
          const node = activeDiagram.nodes.find((n) => n.id === nodeId);
          const el = node ? snapshot.project.elements[node.element_id] : null;
          if (!node || !el) return;
          if (selectedNodeIdsRef.current.length > 1 && selectedNodeIdsRef.current.includes(node.id)) {
            const ids = [...selectedNodeIdsRef.current];
            const cmds = ids.map((nid) => ({
              kind: 'remove_node_from_diagram',
              diagram_id: activeDiagram.id,
              node_id: nid,
            }));
            setContextMenu({
              x: clientX,
              y: clientY,
              items: [
                {
                  id: 'node:removeBatch',
                  label: tRef.current('app.ctx.removeSelected', { count: ids.length }),
                  danger: true,
                  icon: <Trash2 size={12} />,
                  onClick: () =>
                    confirmOrRunRef.current(
                      tRef.current('app.confirmDeleteTitle'),
                      tRef.current('app.confirmDeleteBatch', { count: ids.length }),
                      () => void bridge.executeBatch('Remove selected nodes', cmds).then(refreshState),
                    ),
                },
                { id: 'sep1', separator: true },
                {
                  id: 'node:selectOnly',
                  label: tRef.current('app.ctx.selectOnly', { name: el.name }),
                  onClick: () => {
                    setSelectedNodeIds([node.id]);
                    setSelectedEdgeId(null);
                  },
                },
                {
                  id: 'node:clearSel',
                  label: tRef.current('app.ctx.clearSelection'),
                  onClick: () => setSelectedNodeIds([]),
                },
              ],
            });
            return;
          }
          setSelectedNodeIds([node.id]);
          setSelectedEdgeId(null);
          const items: ContextMenuItem[] = [
            {
              id: 'node:rename',
              label: tRef.current('app.ctx.renameElement'),
              shortcut: 'DBLCLK',
              icon: <Pencil size={12} />,
              onClick: () =>
                setInlineRename({
                  elementId: el.id,
                  initialName: el.name,
                  value: el.name,
                  x: clientX,
                  y: clientY,
                }),
            },
          ];
          if (el.kind.type === 'class' || el.kind.type === 'abstract_class' || el.kind.type === 'interface') {
            items.push(
              {
                id: 'node:attr',
                label: tRef.current('app.ctx.addAttribute'),
                onClick: () => void handleCreateNodeAt('add_attribute', worldX, worldY, node.id),
              },
              {
                id: 'node:op',
                label: tRef.current('app.ctx.addOperation'),
                onClick: () => void handleCreateNodeAt('add_operation', worldX, worldY, node.id),
              },
            );
          }
          items.push(
            {
              id: 'node:autosize',
              label: tRef.current('app.ctx.autoSize'),
              onClick: () => engineRef.current?.autoSizeNode(node.id),
            },
            {
              id: 'node:connect',
              label: `${tRef.current('dock.links')}...`,
              onClick: () => setActiveTool('connect'),
            },
            {
              id: 'node:pin',
              label: node.pinned
                ? tRef.current('app.ctx.unpinPosition')
                : tRef.current('app.ctx.pinPosition'),
              onClick: () =>
                void execCmd({
                  kind: 'set_node_pinned',
                  diagram_id: activeDiagram.id,
                  node_id: node.id,
                  pinned: !node.pinned,
                }),
            },
            { id: 'sep1', separator: true },
            {
              id: 'node:hide',
              label: tRef.current('app.ctx.removeFromDiagram'),
              onClick: () =>
                void execCmd({
                  kind: 'remove_node_from_diagram',
                  diagram_id: activeDiagram.id,
                  node_id: node.id,
                }),
            },
            {
              id: 'node:del',
              label: tRef.current('app.ctx.deleteFromModel'),
              danger: true,
              icon: <Trash2 size={12} />,
              onClick: () =>
                confirmOrRunRef.current(
                  tRef.current('app.confirmDeleteTitle'),
                  tRef.current('app.confirmDeleteElement', { name: el.name }),
                  () => void execCmd({ kind: 'delete_element', element_id: el.id }),
                ),
            },
          );
          setContextMenu({ x: clientX, y: clientY, items });
          return;
        }

        // Empty canvas context menu
        const quickTools = getLocalizedDockTools(localeRef.current, activeDiagram.kind).slice(0, 4);
        const bgItems: ContextMenuItem[] = [
          ...quickTools.map((qt) => ({
            id: `bg:${qt.tool}`,
            label: `+ ${qt.label}`,
            onClick: () => void handleCreateNodeAt(qt.tool, worldX, worldY),
          })),
          { id: 'sep1', separator: true },
          {
            id: 'bg:layout',
            label: tRef.current('app.ctx.autoLayoutDiagram'),
            icon: <LayoutGrid size={12} />,
            onClick: () =>
              void execCmd({
                kind: 'auto_layout',
                diagram_id: activeDiagram.id,
                keep_pinned: true,
              }),
          },
          {
            id: 'bg:fit',
            label: tRef.current('app.ctx.fitToScreen'),
            shortcut: '0',
            onClick: () => engineRef.current?.fitToView(),
          },
        ];
        setContextMenu({ x: clientX, y: clientY, items: bgItems });
      },
    }),
    [activeDiagram, snapshot, refreshState, execCmd, handleCreateNodeAt, notify, openTextPrompt],
  );

  const canvasCallbacksRef = useRef(canvasCallbacks);
  canvasCallbacksRef.current = canvasCallbacks;
  const hasSnapshot = Boolean(snapshot);

  // Canvas Engine setup (mount/re-mount whenever entering studio with an active canvas)
  useEffect(() => {
    if (!hasSnapshot || screen !== 'studio') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new NodusCanvasEngine(canvas, canvasCallbacksRef.current);
    engine.setPreferences(canvasPrefsRef.current);
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [hasSnapshot, screen]);

  useEffect(() => {
    engineRef.current?.setCallbacks(canvasCallbacks);
  }, [canvasCallbacks, screen]);

  useEffect(() => {
    engineRef.current?.setPreferences(canvasPrefs);
  }, [
    canvasPrefs,
    settings.canvasTextScale,
    settings.accent,
    settings.uiFont,
    activeDiagram,
    snapshot,
    screen,
  ]);

  useEffect(() => {
    if (!engineRef.current || !snapshot || !activeDiagram) return;
    const step = activeDiagram.walkthrough[zenStepIndex] ?? null;
    engineRef.current.setData(
      snapshot.project,
      activeDiagram,
      {
        xrayActive: viewMode === 'xray' || (altHeld && Boolean(xrayImpact)),
        xrayImpact,
        diagnostics,
        gitDiff: viewMode === 'git_diff' ? gitDiff : null,
        showGhosts,
        zenMode,
        zenFocusElementIds: step?.focus_element_ids ?? [],
        laserEnabled,
        aiAttributions: snapshot.ai_attributions,
        selectedNodeIds,
        selectedEdgeId,
        hoveredNodeId,
      },
      activeTool,
      connectRelationKind,
      activeCamera,
    );
  }, [
    snapshot,
    activeDiagram,
    viewMode,
    altHeld,
    xrayImpact,
    diagnostics,
    gitDiff,
    showGhosts,
    zenMode,
    zenStepIndex,
    laserEnabled,
    selectedNodeIds,
    selectedEdgeId,
    hoveredNodeId,
    activeTool,
    connectRelationKind,
    activeCamera,
    screen,
  ]);

  const applyDslSource = useCallback(
    async (diagId: string, text: string) => {
      try {
        await bridge.applyDiagramDsl(diagId, text);
        setDslError(null);
        dslDirtyRef.current = false;
        await refreshState();
      } catch (err) {
        setDslError(err instanceof Error ? err.message : String(err));
        dslDirtyRef.current = false;
      }
    },
    [refreshState],
  );

  const handleChangeDsl = useCallback(
    (nextText: string) => {
      setDslText(nextText);
      dslDirtyRef.current = true;
      if (dslTimerRef.current !== null) window.clearTimeout(dslTimerRef.current);
      if (!activeDiagram || !settings.dslAutoSync) return;
      const diagId = activeDiagram.id;
      dslTimerRef.current = window.setTimeout(() => {
        void applyDslSource(diagId, nextText);
      }, settings.dslSyncDelayMs);
    },
    [activeDiagram, settings.dslAutoSync, settings.dslSyncDelayMs, applyDslSource],
  );

  const handleSelectDiagram = useCallback(
    (id: string) => {
      setActiveDiagramId(id);
      setSelectedNodeIds([]);
      setSelectedEdgeId(null);
      setActiveTool('select');
      setZenStepIndex(0);
      const d = snapshot?.project.diagrams[id];
      if (d) {
        setConnectRelationKind(defaultRelationForDiagram(d.kind));
        if (d.kind !== 'sequence' && d.kind !== 'class') {
          setDslSplit(false);
        }
      }
    },
    [snapshot],
  );

  const handleSelectElement = useCallback(
    (elementId: string) => {
      if (activeDiagram) {
        const node = activeDiagram.nodes.find((n) => n.element_id === elementId);
        if (node) {
          setSelectedNodeIds([node.id]);
          setSelectedEdgeId(null);
          engineRef.current?.centerOnElement(elementId);
          return;
        }
      }
      if (snapshot) {
        const foundDiag = Object.values(snapshot.project.diagrams).find((d) =>
          d.nodes.some((n) => n.element_id === elementId),
        );
        if (foundDiag) {
          const targetNode = foundDiag.nodes.find((n) => n.element_id === elementId);
          setActiveDiagramId(foundDiag.id);
          setViewMode('diagram');
          setSelectedNodeIds(targetNode ? [targetNode.id] : []);
          setSelectedEdgeId(null);
          window.setTimeout(() => engineRef.current?.centerOnElement(elementId), 60);
        }
      }
    },
    [activeDiagram, snapshot],
  );

  const handleSelectRelation = useCallback(
    (relId: string) => {
      if (!snapshot) return;
      const targetDiag =
        (activeDiagram?.edges.some((e) => e.relation_id === relId) ? activeDiagram : null) ??
        Object.values(snapshot.project.diagrams).find((d) =>
          d.edges.some((e) => e.relation_id === relId),
        );
      if (targetDiag) {
        setActiveDiagramId(targetDiag.id);
        const ed = targetDiag.edges.find((e) => e.relation_id === relId);
        setSelectedEdgeId(ed ? ed.id : null);
        setSelectedNodeIds([]);
      }
      setViewMode('diagram');
      setRightPanel('inspector');
    },
    [activeDiagram, snapshot],
  );

  const handleRunScript = useCallback(
    async (relPath: string) => {
      try {
        const out = await bridge.runPythonScript(relPath);
        notify(out.trim(), 'success');
        await refreshState();
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [notify, refreshState],
  );

  const handleApplyQuickFix = useCallback(
    async (fix: QuickFix) => {
      try {
        await bridge.applyQuickFix(fix);
        notify(t('app.notify.appliedQuickFix', { label: fix.label }), 'success');
        await refreshState();
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [notify, refreshState, t],
  );

  const runCopilotConversation = useCallback(
    async (conversation: CopilotMessage[]) => {
      const startedAt = Date.now();
      busyStartedAtRef.current = startedAt;
      liveStepsRef.current = [];
      liveTraceRef.current = [];
      setBusyStartedAt(startedAt);
      setLiveSteps([]);
      setLiveTrace([]);
      setStreamingDraft('');
      setCopilotStatus({ phase: 'thinking', turn: 1, detail: '', tool_count: 0 });
      setCopilotBusy(true);
      const prevDiagramIds = new Set(Object.keys(snapshot?.project.diagrams ?? {}));
      const wireMsgs = buildCleanWireMessages(conversation);
      const activeCfg = copilotConfigRef.current;

      try {
        const resp = await bridge.copilotChat(
          { ...activeCfg, api_key: '' },
          wireMsgs,
          activeDiagram?.name ?? null,
        );
        if (resp.used_model && resp.used_model !== copilotConfigRef.current.model) {
          updateCopilotConfig({ ...copilotConfigRef.current, model: resp.used_model });
        }
        const elapsedMs = Math.max(1000, Date.now() - (busyStartedAtRef.current ?? startedAt));
        const finalSteps =
          liveStepsRef.current.length > 0
            ? liveStepsRef.current.map((s) =>
                s.status === 'in_progress' ? { ...s, status: 'done' as const } : s,
              )
            : undefined;
        const finalTrace =
          liveTraceRef.current.length > 0 ? [...liveTraceRef.current] : undefined;
        setCopilotMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: resp.reply || 'Done.',
            usage: resp.usage ?? null,
            duration_ms: elapsedMs,
            steps: finalSteps,
            trace: finalTrace,
          },
        ]);
        const updatedSnap = await bridge.getAppState();
        setSnapshot(updatedSnap);
        recordRecentWorkspace(updatedSnap);
        const createdDiagId = Object.keys(updatedSnap.project.diagrams).find(
          (id) => !prevDiagramIds.has(id),
        );
        if (createdDiagId && !activeDiagramId) {
          setActiveDiagramId(createdDiagId);
          setViewMode('diagram');
          window.setTimeout(() => engineRef.current?.fitToView(), 80);
        }
        try {
          setDiagnostics(await bridge.runLinter());
        } catch {
          // ignore
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setCopilotMessages((prev) => [...prev, { role: 'assistant', content: msg, is_error: true }]);
        notify(msg, 'error');
      } finally {
        setCopilotBusy(false);
        setCopilotStatus(null);
        setLiveSteps([]);
        setLiveTrace([]);
        setStreamingDraft('');
        setBusyStartedAt(null);
        liveStepsRef.current = [];
        liveTraceRef.current = [];
        busyStartedAtRef.current = null;
      }
    },
    [activeDiagram, activeDiagramId, snapshot, recordRecentWorkspace, notify, updateCopilotConfig],
  );

  const handleSendCopilot = useCallback(
    async (text: string, attachments: CopilotUiAttachment[] = []) => {
      const effectiveText =
        text.trim() || (attachments.length > 0 ? t('copilot.defaultAttachmentPrompt') : '');
      if (!effectiveText && attachments.length === 0) return;

      const userMsg: CopilotMessage = {
        role: 'user',
        content: effectiveText,
        attachments: attachments.length > 0 ? attachments : undefined,
      };
      const nextMsgs: CopilotMessage[] = [...copilotMessages, userMsg];
      setCopilotMessages(nextMsgs);
      await runCopilotConversation(nextMsgs);
    },
    [copilotMessages, runCopilotConversation, t],
  );

  const handleRetryLastCopilot = useCallback(async () => {
    const cleaned = [...copilotMessages];
    while (cleaned.length > 0 && cleaned[cleaned.length - 1]?.is_error) {
      cleaned.pop();
    }
    if (cleaned.length === 0) return;
    setCopilotMessages(cleaned);
    await runCopilotConversation(cleaned);
  }, [copilotMessages, runCopilotConversation]);

  const handleClearCopilotChat = useCallback(() => {
    setCopilotMessages([]);
  }, []);

  const handleUndo = useCallback(async () => {
    try {
      await bridge.undo();
      await refreshState();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [refreshState, notify]);

  const handleRedo = useCallback(async () => {
    try {
      await bridge.redo();
      await refreshState();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [refreshState, notify]);

  const handleUndoAi = useCallback(async () => {
    try {
      await bridge.undoLastAiBatch();
      notify(t('app.notify.revertedAi'), 'info');
      await refreshState();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [refreshState, notify, t]);

  const toggleZenMode = useCallback(() => {
    if (!zenMode) {
      setZenStepIndex(0);
      setLaserEnabled(settings.zenLaserDefault);
      setZenMode(true);
      window.setTimeout(() => engineRef.current?.fitToView(), 40);
    } else {
      setZenMode(false);
    }
  }, [zenMode, settings.zenLaserDefault]);

  const openWizardForKind = useCallback(
    (kind?: DiagramKind) => {
      const fb: DiagramKind =
        snapshot?.project.mode === 'archimate' ? 'archimate_view' : 'class';
      setNewDiagramDefaultKind(kind ?? fb);
      setNewDiagramOpen(true);
    },
    [snapshot?.project.mode],
  );

  const applyLoadedWorkspace = useCallback(
    (next: AppStateSnapshot) => {
      cameraMapRef.current.clear();
      for (const d of Object.values(next.project.diagrams)) {
        cameraMapRef.current.set(d.id, d.camera);
      }
      setCameraVersion((v) => v + 1);
      const firstDiagId =
        next.project.default_diagram_id ?? Object.keys(next.project.diagrams)[0] ?? null;
      const firstDiag = firstDiagId ? next.project.diagrams[firstDiagId] ?? null : null;
      setSnapshot(next);
      setConnectError(null);
      setActiveDiagramId(firstDiagId);
      setSelectedNodeIds([]);
      setSelectedEdgeId(null);
      setHoveredNodeId(null);
      setActiveTool('select');
      setDslSplit(false);
      setConnectRelationKind(
        firstDiag
          ? defaultRelationForDiagram(firstDiag.kind)
          : next.project.mode === 'archimate'
            ? 'archi_serving'
            : 'dependency',
      );
      setViewMode('diagram');
      setLeftView('explorer');
      setExplorerTab('model');
      setRightPanel((p) =>
        next.project.mode !== 'archimate' && p === 'hints' ? 'inspector' : p,
      );
      setScreen('studio');
      setHasEnteredStudio(true);
      recordRecentWorkspace(next);
      void bridge
        .runLinter()
        .then((diags) => setDiagnostics(diags))
        .catch(() => setDiagnostics([]));
    },
    [recordRecentWorkspace],
  );

  const handleOpenWorkspacePath = useCallback(
    async (path: string) => {
      try {
        const next = await bridge.openWorkspace(path);
        applyLoadedWorkspace(next);
        notify(t('app.notify.openedWorkspace', { name: next.project.name }), 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [applyLoadedWorkspace, notify, t],
  );

  const handleOpenWorkspaceFolder = useCallback(async () => {
    try {
      const dir = await bridge.pickWorkspaceFolder();
      if (!dir) return;
      await handleOpenWorkspacePath(dir);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [handleOpenWorkspacePath, notify]);

  const handleDeleteDashboardProject = useCallback(
    (proj: WorkspaceSummary) => {
      confirmOrRun(
        t('dashboard.deleteTitle'),
        t('dashboard.deleteConfirm', { name: proj.name }),
        async () => {
          try {
            await bridge.deleteWorkspace(proj.path);
            if (
              snapshot?.workspace_dir &&
              snapshot.workspace_dir.replace(/\\/g, '/').toLowerCase() ===
                proj.path.replace(/\\/g, '/').toLowerCase()
            ) {
              setHasEnteredStudio(false);
            }
            await refreshDashboardProjects();
            notify(t('dashboard.deletedToast', { name: proj.name }), 'info');
          } catch (err) {
            notify(err instanceof Error ? err.message : String(err), 'error');
          }
        },
      );
    },
    [confirmOrRun, refreshDashboardProjects, notify, snapshot, t],
  );

  const handleResetShowcase = useCallback(async () => {
    try {
      const next = await bridge.resetShowcase();
      applyLoadedWorkspace(next);
      notify(t('app.notify.resetShowcase'), 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [applyLoadedWorkspace, notify, t]);

  const handleLoadArchimateShowcase = useCallback(async () => {
    try {
      const next = await bridge.createWorkspace({
        name: 'ArchiBank Digital Platform',
        showcase: true,
        mode: 'archimate',
      });
      applyLoadedWorkspace(next);
      notify(t('app.notify.createdProject', { name: next.project.name }), 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [applyLoadedWorkspace, notify, t]);

  const handleImportArchimate = useCallback(async () => {
    try {
      const picked = await bridge.pickOpenFile([
        { name: 'ArchiMate Model', extensions: ['archimate', 'xml'] },
      ]);
      if (!picked) return;
      const next = await bridge.importArchimateFile(picked);
      applyLoadedWorkspace(next);
      notify(t('archi.importedToast', { name: next.project.name }), 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [applyLoadedWorkspace, notify, t]);

  const handleDiagramContextMenu = useCallback(
    (diag: Diagram, clientX: number, clientY: number) => {
      setContextMenu({
        x: clientX,
        y: clientY,
        items: [
          {
            id: 'diag:open',
            label: t('app.ctx.openDiagram'),
            onClick: () => {
              handleSelectDiagram(diag.id);
              setViewMode('diagram');
            },
          },
          {
            id: 'diag:rename',
            label: t('app.ctx.renameDiagram'),
            icon: <Pencil size={12} />,
            onClick: () =>
              openTextPrompt(
                t('app.prompt.renameDiagramTitle'),
                t('app.prompt.diagramName'),
                diag.name,
                (val) => {
                  if (val.trim()) {
                    void execCmd({
                      kind: 'rename_diagram',
                      diagram_id: diag.id,
                      name: val.trim(),
                    });
                  }
                },
              ),
          },
          { id: 'sep', separator: true },
          {
            id: 'diag:del',
            label: t('app.ctx.deleteDiagram'),
            danger: true,
            icon: <Trash2 size={12} />,
            onClick: () =>
              confirmOrRun(
                t('app.confirmDeleteTitle'),
                t('app.confirmDeleteDiagram', { name: diag.name }),
                () => void execCmd({ kind: 'delete_diagram', diagram_id: diag.id }),
              ),
          },
        ],
      });
    },
    [confirmOrRun, execCmd, handleSelectDiagram, openTextPrompt, t],
  );

  const handlePackageContextMenu = useCallback(
    (pkg: Package, clientX: number, clientY: number) => {
      const pkgCount = snapshot ? Object.keys(snapshot.project.packages).length : 1;
      setContextMenu({
        x: clientX,
        y: clientY,
        items: [
          {
            id: 'pkg:add-class',
            label: t('app.ctx.newClassInPkg'),
            onClick: () =>
              openTextPrompt(pkg.name, t('app.prompt.elementName'), 'NewEntity', (val) => {
                if (val.trim()) {
                  void execCmd({
                    kind: 'create_element',
                    id: null,
                    package_id: pkg.id,
                    name: val.trim(),
                    element_kind: {
                      type: 'class',
                      data: { is_active: false, attributes: [], operations: [] },
                    },
                    stereotype: null,
                    documentation: null,
                  });
                }
              }),
          },
          {
            id: 'pkg:new-diag',
            label: t('topbar.newDiagramWizard'),
            icon: <LayoutTemplate size={12} />,
            onClick: () => openWizardForKind(),
          },
          {
            id: 'pkg:rename',
            label: t('app.ctx.renamePackage'),
            icon: <Pencil size={12} />,
            onClick: () =>
              openTextPrompt(
                t('app.prompt.renamePackageTitle'),
                t('app.prompt.packageName'),
                pkg.name,
                (val) => {
                  if (val.trim()) {
                    void execCmd({
                      kind: 'rename_package',
                      package_id: pkg.id,
                      name: val.trim(),
                    });
                  }
                },
              ),
          },
          { id: 'sep', separator: true },
          {
            id: 'pkg:del',
            label: t('app.ctx.deletePackage'),
            danger: true,
            disabled: pkgCount <= 1,
            icon: <Trash2 size={12} />,
            onClick: () =>
              confirmOrRun(
                t('app.confirmDeleteTitle'),
                t('app.confirmDeletePackage', { name: pkg.name }),
                () => void execCmd({ kind: 'delete_package', package_id: pkg.id }),
              ),
          },
        ],
      });
    },
    [snapshot, execCmd, openTextPrompt, openWizardForKind, confirmOrRun, t],
  );

  const handleElementContextMenu = useCallback(
    (el: Element, clientX: number, clientY: number) => {
      const inActive = Boolean(activeDiagram?.nodes.some((n) => n.element_id === el.id));
      setContextMenu({
        x: clientX,
        y: clientY,
        items: [
          {
            id: 'el:focus',
            label: inActive ? t('app.ctx.selectFocus') : t('app.ctx.addToDiagram'),
            disabled: !activeDiagram,
            onClick: () => {
              if (!activeDiagram) return;
              if (inActive) {
                handleSelectElement(el.id);
              } else {
                void execCmd({
                  kind: 'add_node_to_diagram',
                  diagram_id: activeDiagram.id,
                  element_id: el.id,
                  x: 160,
                  y: 140,
                  width: null,
                  height: null,
                  parent_node_id: null,
                });
              }
            },
          },
          {
            id: 'el:rename',
            label: t('app.ctx.renameElement'),
            icon: <Pencil size={12} />,
            onClick: () =>
              openTextPrompt(
                t('app.prompt.renameElementTitle'),
                t('app.prompt.elementName'),
                el.name,
                (val) => {
                  if (val.trim()) {
                    void execCmd({
                      kind: 'update_element',
                      element_id: el.id,
                      name: val.trim(),
                    });
                  }
                },
              ),
          },
          { id: 'sep', separator: true },
          {
            id: 'el:del',
            label: t('app.ctx.deleteFromModel'),
            danger: true,
            icon: <Trash2 size={12} />,
            onClick: () =>
              confirmOrRun(
                t('app.confirmDeleteTitle'),
                t('app.confirmDeleteElement', { name: el.name }),
                () => void execCmd({ kind: 'delete_element', element_id: el.id }),
              ),
          },
        ],
      });
    },
    [activeDiagram, confirmOrRun, execCmd, handleSelectElement, openTextPrompt, t],
  );

  const handleRemoveSelectedNodes = useCallback(() => {
    if (!activeDiagram || selectedNodeIds.length === 0) return;
    const cmds = selectedNodeIds.map((nid) => ({
      kind: 'remove_node_from_diagram',
      diagram_id: activeDiagram.id,
      node_id: nid,
    }));
    confirmOrRun(
      t('app.confirmDeleteTitle'),
      t('app.confirmDeleteBatch', { count: selectedNodeIds.length }),
      () => void bridge.executeBatch('Remove selected nodes', cmds).then(refreshState),
    );
  }, [activeDiagram, selectedNodeIds, confirmOrRun, refreshState, t]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(true);
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        engineRef.current?.setSpacePanning(true);
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
        return;
      }
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((p) => !p);
        return;
      }
      if (mod && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setRightPanel((p) => (p === 'ai' ? null : 'ai'));
        return;
      }

      if (isTypingTarget(e.target)) return;

      if (screen === 'dashboard') {
        if (e.key === 'Escape') {
          if (confirmModal) setConfirmModal(null);
          else if (contextMenu) setContextMenu(null);
          else if (promptModal) setPromptModal(null);
          else if (settingsOpen) setSettingsOpen(false);
          else if (newProjectOpen) setNewProjectOpen(false);
          else if (paletteOpen) setPaletteOpen(false);
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'a' && activeDiagram && snapshot) {
        e.preventDefault();
        const nonContainers = activeDiagram.nodes.filter((n) => {
          const k = snapshot.project.elements[n.element_id]?.kind.type;
          return (
            k !== 'pool' &&
            k !== 'swimlane' &&
            k !== 'system_boundary' &&
            k !== 'package_node' &&
            k !== 'combined_fragment'
          );
        });
        const targets = nonContainers.length > 0 ? nonContainers : activeDiagram.nodes;
        setSelectedNodeIds(targets.map((n) => n.id));
        setSelectedEdgeId(null);
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        void handleUndo();
        return;
      }
      if (e.key === 'Escape') {
        if (confirmModal) setConfirmModal(null);
        else if (contextMenu) setContextMenu(null);
        else if (promptModal) setPromptModal(null);
        else if (settingsOpen) setSettingsOpen(false);
        else if (newProjectOpen) setNewProjectOpen(false);
        else if (newDiagramOpen) setNewDiagramOpen(false);
        else if (paletteOpen) setPaletteOpen(false);
        else if (exportOpen) setExportOpen(false);
        else if (gitModalOpen) setGitModalOpen(false);
        else if (mcpOpen) setMcpOpen(false);
        else if (zenMode) setZenMode(false);
        else if (activeTool !== 'select') setActiveTool('select');
        else if (selectedNodeIds.length > 0 || selectedEdgeId !== null) {
          setSelectedNodeIds([]);
          setSelectedEdgeId(null);
        }
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleZenMode();
        return;
      }
      if (zenMode && e.key === 'ArrowRight' && activeDiagram) {
        const total = Math.max(1, activeDiagram.walkthrough.length);
        setZenStepIndex((i) => (i + 1) % total);
        return;
      }
      if (zenMode && e.key === 'ArrowLeft' && activeDiagram) {
        const total = Math.max(1, activeDiagram.walkthrough.length);
        setZenStepIndex((i) => (i - 1 + total) % total);
        return;
      }
      if (e.key.toLowerCase() === 'v') setActiveTool('select');
      if (e.key.toLowerCase() === 'h') setActiveTool('pan');
      if (e.key === '0') engineRef.current?.fitToView();
      if ((e.key === 'Delete' || e.key === 'Backspace') && activeDiagram) {
        if (selectedEdgeId) {
          const edge = activeDiagram.edges.find((ed) => ed.id === selectedEdgeId);
          if (edge) {
            confirmOrRun(
              t('app.confirmDeleteTitle'),
              t('app.confirmDeleteRelation'),
              () => void execCmd({ kind: 'delete_relation', relation_id: edge.relation_id }),
            );
          }
        } else if (selectedNodeIds.length > 0) {
          handleRemoveSelectedNodes();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(false);
      if (e.code === 'Space') engineRef.current?.setSpacePanning(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    screen,
    confirmModal,
    contextMenu,
    promptModal,
    settingsOpen,
    newProjectOpen,
    newDiagramOpen,
    paletteOpen,
    exportOpen,
    gitModalOpen,
    mcpOpen,
    zenMode,
    activeTool,
    toggleZenMode,
    activeDiagram,
    snapshot,
    selectedEdgeId,
    selectedNodeIds,
    handleRemoveSelectedNodes,
    execCmd,
    refreshState,
    confirmOrRun,
    t,
  ]);

  const paletteCommands: PaletteCommand[] = useMemo(() => {
    const list: PaletteCommand[] = diagrams.map((d) => ({
      id: `diag:${d.id}`,
      label: t('app.cmd.openDiagram', { name: d.name }),
      category: t('app.cat.diagram'),
      action: () => {
        handleSelectDiagram(d.id);
        setViewMode('diagram');
      },
    }));

    list.push(
      {
        id: 'app:settings',
        label: t('app.cmd.openSettings'),
        category: t('app.cat.settings'),
        shortcut: ['CTRL', ','],
        action: () => openSettings('general'),
      },
      {
        id: 'app:updates',
        label:
          updateStatus.state === 'available'
            ? t('app.cmd.installUpdate', { version: updateStatus.version })
            : t('app.cmd.checkUpdates'),
        category: t('app.cat.settings'),
        action: () => {
          setUpdateModalOpen(true);
          if (
            updateStatus.state === 'idle' ||
            updateStatus.state === 'up_to_date' ||
            updateStatus.state === 'error'
          ) {
            void handleCheckUpdates(false);
          }
        },
      },
      {
        id: 'proj:new',
        label: t('app.cmd.newEmptyProject'),
        category: t('app.cat.project'),
        action: () => {
          setNewProjectDefaultMode(snapshot?.project.mode ?? 'modeling');
          setNewProjectOpen(true);
        },
      },
      {
        id: 'proj:home',
        label: t('dashboard.goHome'),
        category: t('app.cat.project'),
        action: () => {
          setScreen('dashboard');
          void refreshDashboardProjects();
        },
      },
      {
        id: 'diag:wizard',
        label: t('app.cmd.newDiagram'),
        category: t('app.cat.diagram'),
        action: () => openWizardForKind(),
      },
      {
        id: 'pkg:new',
        label: t('app.cmd.newPackage'),
        category: t('app.cat.model'),
        action: () =>
          openTextPrompt(
            t('app.prompt.newPackageTitle'),
            t('app.prompt.packageName'),
            'services',
            (val) => {
              if (val.trim()) {
                void execCmd({ kind: 'create_package', name: val.trim(), parent_id: null });
              }
            },
          ),
      },
      {
        id: 'toggle:copilot',
        label: t('topbar.copilotTitle'),
        category: 'AI',
        shortcut: ['CMD', 'J'],
        action: () => setRightPanel((p) => (p === 'ai' ? null : 'ai')),
      },
      {
        id: 'view:zen',
        label: t('app.cmd.toggleZen'),
        category: t('app.cat.presentation'),
        shortcut: ['F'],
        action: toggleZenMode,
      },
      {
        id: 'view:xray',
        label: t('app.cmd.toggleXray'),
        category: t('app.cat.analysis'),
        shortcut: ['ALT', 'X'],
        action: () => setViewMode((m) => (m === 'xray' ? 'diagram' : 'xray')),
      },
      {
        id: 'view:gitdiff',
        label: t('app.cmd.toggleDiff'),
        category: t('app.cat.git'),
        action: () => setViewMode((m) => (m === 'git_diff' ? 'diagram' : 'git_diff')),
      },
      {
        id: 'git:modal',
        label: t('app.cmd.gitModal'),
        category: t('app.cat.git'),
        shortcut: ['SHIFT', 'CMD', 'G'],
        action: () => setGitModalOpen(true),
      },
      {
        id: 'export:modal',
        label: t('app.cmd.exportModal'),
        category: t('app.cat.export'),
        shortcut: ['SHIFT', 'CMD', 'S'],
        action: () => setExportOpen(true),
      },
    );

    if (snapshot?.workspace_files.includes('scripts/demo_add_notification.py')) {
      list.push({
        id: 'script:demo',
        label: t('app.cmd.runDemo'),
        category: t('app.cat.automation'),
        action: () => void handleRunScript('scripts/demo_add_notification.py'),
      });
    }

    if (activeDiagram) {
      list.push({
        id: 'layout:auto',
        label: t('app.cmd.autoLayout'),
        category: t('app.cat.layout'),
        action: () =>
          void execCmd({ kind: 'auto_layout', diagram_id: activeDiagram.id, keep_pinned: true }),
      });
    }

    return list;
  }, [
    diagrams,
    snapshot,
    activeDiagram,
    handleSelectDiagram,
    execCmd,
    toggleZenMode,
    handleRunScript,
    openWizardForKind,
    openTextPrompt,
    openSettings,
    updateStatus,
    handleCheckUpdates,
    refreshDashboardProjects,
    t,
  ]);

  if (!snapshot) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#0B0D12',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          padding: 24,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img src={nodusLogoLockupUrl} alt="Nodus" width={128} style={{ opacity: 0.94 }} />
          <span className="brand-beta lg">{APP_STAGE}</span>
          <span className="badge-chip" style={{ background: '#11141C', border: '1px solid #2A3244', color: '#94A3B8' }}>
            v{APP_VERSION}
          </span>
        </div>
        <div style={{ color: '#94A3B8', fontSize: 13 }}>
          {connectError
            ? t('app.waitingEngine', { err: connectError })
            : t('app.initializing')}
        </div>
        {connectError && (
          <button type="button" className="pill-btn primary" onClick={() => void refreshState()}>
            {t('app.retryConnection')}
          </button>
        )}
      </div>
    );
  }

  const packagesList = Object.values(snapshot.project.packages).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const demoScriptAvailable = snapshot.workspace_files.includes('scripts/demo_add_notification.py');
  const activeStep = activeDiagram?.walkthrough[zenStepIndex] ?? null;
  const canDslSplit = Boolean(
    activeDiagram &&
      (activeDiagram.kind === 'sequence' ||
        activeDiagram.kind === 'class' ||
        activeDiagram.kind === 'archimate_view'),
  );

  const commitInlineRename = () => {
    if (!inlineRename) return;
    const { elementId, initialName, value } = inlineRename;
    setInlineRename(null);
    const trimmed = value.trim();
    if (trimmed && trimmed !== initialName) {
      void execCmd({
        kind: 'update_element',
        element_id: elementId,
        name: trimmed,
      });
    }
  };

  const isArchiProject = (snapshot.project.mode ?? 'modeling') === 'archimate';
  const focusedElementId =
    activeDiagram && selectedNodeIds[0]
      ? activeDiagram.nodes.find((n) => n.id === selectedNodeIds[0])?.element_id ?? null
      : null;
  const selectedElementObj =
    activeDiagram && selectedNodeIds.length === 1
      ? (() => {
          const nd = activeDiagram.nodes.find((n) => n.id === selectedNodeIds[0]);
          return nd ? snapshot.project.elements[nd.element_id] ?? null : null;
        })()
      : null;
  const selectedRelationObj =
    activeDiagram && selectedEdgeId
      ? (() => {
          const ed = activeDiagram.edges.find((e) => e.id === selectedEdgeId);
          return ed ? snapshot.project.relations[ed.relation_id] ?? null : null;
        })()
      : null;

  const dirtyCount = snapshot.git_status?.dirty_count ?? 0;
  const gitBranchLabel = snapshot.git_status?.initialized
    ? snapshot.git_status.branch
    : t('topbar.gitInit');
  const aiConnected = isProviderConnected(copilotConfig.provider, authStatus);
  const hasDiagErrors = diagnostics.some((d) => d.severity === 'error');
  const modelActive =
    !explorerCollapsed && viewMode !== 'git_diff' && leftView === 'explorer' && explorerTab === 'model';
  const diagramsActive =
    !explorerCollapsed && viewMode !== 'git_diff' && leftView === 'explorer' && explorerTab === 'diagrams';
  const navigatorActive =
    !explorerCollapsed && viewMode !== 'git_diff' && isArchiProject && leftView === 'navigator';
  const filesActive =
    !explorerCollapsed && viewMode !== 'git_diff' && leftView === 'explorer' && explorerTab === 'files';
  const auditActive = rightPanel === 'audit';
  const inspectorActive = rightPanel === 'inspector';
  const hintsActive = isArchiProject && rightPanel === 'hints';
  const formatCount = (n: number) => (n > 99 ? '99+' : String(n));

  return (
    <>
      {screen === 'dashboard' ? (
        <DashboardView
          projects={dashboardProjects}
          loading={dashboardLoading}
          activeWorkspaceDir={snapshot.workspace_dir}
          activeProjectName={snapshot.project.name}
          activeProjectMode={snapshot.project.mode ?? 'modeling'}
          hasOpenWork={hasEnteredStudio && Boolean(snapshot)}
          updateStatus={updateStatus}
          onResumeStudio={() => {
            setHasEnteredStudio(true);
            setScreen('studio');
          }}
          onOpenProject={(path) => void handleOpenWorkspacePath(path)}
          onDeleteProject={handleDeleteDashboardProject}
          onCreateProject={(mode) => {
            setNewProjectDefaultMode(mode);
            setNewProjectOpen(true);
          }}
          onLoadShowcase={(mode) =>
            void (mode === 'archimate' ? handleLoadArchimateShowcase() : handleResetShowcase())
          }
          onImportArchimate={() => void handleImportArchimate()}
          onOpenFolder={() => void handleOpenWorkspaceFolder()}
          onRefresh={() => void refreshDashboardProjects()}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onOpenSettings={() => openSettings('general')}
          onOpenUpdateModal={() => setUpdateModalOpen(true)}
        />
      ) : (
        <div className="nodus-shell">
          {!zenMode && (
            <TopBar
              projectName={snapshot.project.name}
              projectMode={snapshot.project.mode ?? 'modeling'}
              diagrams={diagrams}
              activeDiagramId={activeDiagram?.id ?? null}
              viewMode={viewMode}
              zoom={activeCamera.zoom}
              canUndo={snapshot.can_undo}
              canRedo={snapshot.can_redo}
              recentWorkspaces={recentWorkspaces}
              updateStatus={updateStatus}
              onGoHome={() => {
                setScreen('dashboard');
                void refreshDashboardProjects();
              }}
              onUndo={() => void handleUndo()}
              onRedo={() => void handleRedo()}
              onSelectDiagram={handleSelectDiagram}
              onDiagramContextMenu={handleDiagramContextMenu}
              onSelectMode={setViewMode}
              onOpenNewProject={() => {
                setNewProjectDefaultMode(snapshot.project.mode ?? 'modeling');
                setNewProjectOpen(true);
              }}
              onOpenWorkspace={() => void handleOpenWorkspaceFolder()}
              onImportArchimate={() => void handleImportArchimate()}
              onOpenRecentWorkspace={(path) => void handleOpenWorkspacePath(path)}
              onOpenNewDiagram={() => openWizardForKind()}
              onZoomFit={() => engineRef.current?.fitToView()}
              onOpenCommandPalette={() => setPaletteOpen(true)}
              onOpenExport={() => setExportOpen(true)}
              onOpenSettings={(tab) => openSettings(tab ?? 'general')}
              onOpenUpdateModal={() => setUpdateModalOpen(true)}
            />
          )}

          <div className="workspace-body">
            {!zenMode && (
              <ActivityRail
                side="left"
                ariaLabel={t('rail.leftAria')}
                topItems={[
                  {
                    id: 'model',
                    icon: <Layers size={17} />,
                    label: t('rail.model'),
                    active: modelActive,
                    onClick: () => {
                      if (modelActive) {
                        setExplorerCollapsed(true);
                      } else {
                        if (viewMode === 'git_diff') setViewMode('diagram');
                        setLeftView('explorer');
                        setExplorerTab('model');
                        setExplorerCollapsed(false);
                      }
                    },
                  },
                  ...(isArchiProject
                    ? [
                        {
                          id: 'navigator',
                          icon: <Compass size={17} />,
                          label: t('archi.navigatorTab'),
                          active: navigatorActive,
                          onClick: () => {
                            if (navigatorActive) {
                              setExplorerCollapsed(true);
                            } else {
                              if (viewMode === 'git_diff') setViewMode('diagram');
                              setLeftView('navigator');
                              setExplorerCollapsed(false);
                            }
                          },
                        },
                      ]
                    : [
                        {
                          id: 'diagrams',
                          icon: <FolderTree size={17} />,
                          label: t('explorer.diagramsTab'),
                          active: diagramsActive,
                          onClick: () => {
                            if (diagramsActive) {
                              setExplorerCollapsed(true);
                            } else {
                              if (viewMode === 'git_diff') setViewMode('diagram');
                              setLeftView('explorer');
                              setExplorerTab('diagrams');
                              setExplorerCollapsed(false);
                            }
                          },
                        },
                      ]),
                  {
                    id: 'files',
                    icon: <Folder size={17} />,
                    label: t('rail.files'),
                    active: filesActive,
                    onClick: () => {
                      if (filesActive) {
                        setExplorerCollapsed(true);
                      } else {
                        if (viewMode === 'git_diff') setViewMode('diagram');
                        setLeftView('explorer');
                        setExplorerTab('files');
                        setExplorerCollapsed(false);
                      }
                    },
                  },
                  {
                    id: 'dsl',
                    icon: <Code2 size={17} />,
                    label: canDslSplit ? t('rail.dsl') : t('rail.dslUnsupported'),
                    active: dslSplit && canDslSplit,
                    disabled: !canDslSplit,
                    onClick: () => setDslSplit((s) => !s),
                  },
                  {
                    id: 'xray',
                    icon: <Radar size={17} />,
                    label: t('rail.xray'),
                    active: viewMode === 'xray',
                    accent: 'cyan',
                    dividerBefore: true,
                    onClick: () => setViewMode((m) => (m === 'xray' ? 'diagram' : 'xray')),
                  },
                  {
                    id: 'git_diff',
                    icon: <GitCompare size={17} />,
                    label: t('rail.gitDiff'),
                    active: viewMode === 'git_diff',
                    accent: 'amber',
                    onClick: () => {
                      if (viewMode === 'git_diff') {
                        setViewMode('diagram');
                      } else {
                        setViewMode('git_diff');
                        setLeftView('explorer');
                        setExplorerCollapsed(false);
                      }
                    },
                  },
                ]}
                bottomItems={[
                  {
                    id: 'git',
                    icon: <GitBranch size={16} />,
                    label: t('rail.git', { branch: gitBranchLabel }),
                    badge: dirtyCount > 0 ? formatCount(dirtyCount) : undefined,
                    badgeTone: 'amber',
                    onClick: () => setGitModalOpen(true),
                  },
                  {
                    id: 'mcp',
                    icon: <Server size={16} />,
                    label: t('rail.mcp', { port: snapshot.mcp_port }),
                    dot: 'emerald',
                    onClick: () => setMcpOpen(true),
                  },
                  {
                    id: 'settings',
                    icon: <Settings size={16} />,
                    label: t('topbar.openSettings'),
                    onClick: () => openSettings('general'),
                  },
                ]}
                footer={
                  <button
                    type="button"
                    className={`rail-version ${updateStatus.state === 'available' ? 'has-update' : ''}`}
                    onClick={() =>
                      updateStatus.state === 'available'
                        ? setUpdateModalOpen(true)
                        : openSettings('about')
                    }
                    title={
                      updateStatus.state === 'available'
                        ? t('update.pillAvailable', { version: updateStatus.version })
                        : `Nodus v${APP_VERSION}`
                    }
                  >
                    {updateStatus.state === 'available' ? `↑ ${updateStatus.version}` : `v${APP_VERSION}`}
                  </button>
                }
              />
            )}

            {!zenMode && !explorerCollapsed && isArchiProject && leftView === 'navigator' && viewMode !== 'git_diff' ? (
              <ArchiNavigatorPanel
                project={snapshot.project}
                focusElementId={focusedElementId}
                width={panelWidths.navigator}
                onResize={(d) => resizePanel('navigator', d)}
                onResetWidth={() => resetPanelWidth('navigator')}
                onClose={() => setExplorerCollapsed(true)}
                onSelectElement={handleSelectElement}
                onSelectRelation={handleSelectRelation}
              />
            ) : (
              !zenMode && (
                <WorkspaceExplorer
                  collapsed={explorerCollapsed}
                  onToggleCollapse={() => setExplorerCollapsed((c) => !c)}
                  activeTab={explorerTab}
                  onChangeTab={setExplorerTab}
                  hideCollapsedBar
                  dedicatedMode
                  width={panelWidths.left}
                  onResize={(d) => resizePanel('left', d)}
                  onResetWidth={() => resetPanelWidth('left')}
                  project={snapshot.project}
                  activeDiagram={activeDiagram}
                  workspaceDir={snapshot.workspace_dir}
                  workspaceFiles={snapshot.workspace_files}
                  gitFiles={snapshot.git_status?.files ?? []}
                  viewMode={viewMode}
                  gitDiff={gitDiff}
                  commits={gitCommits}
                  branches={gitBranches}
                  baseRef={diffBaseRef}
                  headRef={diffHeadRef}
                  onChangeDiffRefs={(b, h) => {
                    setDiffBaseRef(b);
                    setDiffHeadRef(h);
                  }}
                  onSelectDiagram={(id) => {
                    handleSelectDiagram(id);
                    if (viewMode === 'git_diff' || viewMode === 'xray') return;
                    setViewMode('diagram');
                  }}
                  onSelectElement={handleSelectElement}
                  onSelectRelation={handleSelectRelation}
                  onRunScript={(rel) => void handleRunScript(rel)}
                  onOpenWorkspace={() => void handleOpenWorkspaceFolder()}
                  onNewProject={() => {
                    setNewProjectDefaultMode(snapshot.project.mode ?? 'modeling');
                    setNewProjectOpen(true);
                  }}
                  onNewDiagram={() => openWizardForKind()}
                  onNewPackage={() =>
                    openTextPrompt(
                      t('app.prompt.newPackageTitle'),
                      t('app.prompt.packageName'),
                      'services',
                      (val) => {
                        if (val.trim()) {
                          void execCmd({ kind: 'create_package', name: val.trim(), parent_id: null });
                        }
                      },
                    )
                  }
                  onNewShowcase={() =>
                    void (isArchiProject ? handleLoadArchimateShowcase() : handleResetShowcase())
                  }
                  onPackageContextMenu={handlePackageContextMenu}
                  onElementContextMenu={handleElementContextMenu}
                  onDiagramContextMenu={handleDiagramContextMenu}
                />
              )
            )}

            <main className="center-stage">
              {!zenMode && dslSplit && canDslSplit && activeDiagram && (
                <LiveDslPane
                  diagramId={activeDiagram.id}
                  diagramKind={activeDiagram.kind}
                  dslText={dslText}
                  parseError={dslError}
                  fontSize={settings.dslFontSize}
                  wordWrap={settings.dslWordWrap}
                  autoSync={settings.dslAutoSync}
                  width={panelWidths.dsl}
                  onResize={(d) => resizePanel('dsl', d)}
                  onResetWidth={() => resetPanelWidth('dsl')}
                  onChangeDsl={handleChangeDsl}
                  onApplyDsl={() => {
                    if (activeDiagram) void applyDslSource(activeDiagram.id, dslText);
                  }}
                  onRefreshDsl={() => {
                    dslDirtyRef.current = false;
                    void loadDslForDiagram(activeDiagram.id);
                  }}
                />
              )}

              {!zenMode && !isArchiProject && activeDiagram && viewMode === 'diagram' && (
                <StudioPalette
                  side="left"
                  open={studioPaletteOpen}
                  diagramKind={activeDiagram.kind}
                  diagramViewpoint={activeDiagram.viewpoint ?? null}
                  activeTool={activeTool}
                  connectRelationKind={connectRelationKind}
                  onSelectTool={(tool, relKind) => {
                    setActiveTool(tool);
                    if (relKind) setConnectRelationKind(relKind);
                  }}
                  onToggleOpen={() => setStudioPaletteOpen((o) => !o)}
                  onHoverHint={setPaletteHoverHint}
                />
              )}

              <div className="canvas-viewport">
                <canvas ref={canvasRef} className="canvas-el" />

                {viewMode === 'archi_matrix' && (
                  <ArchiMatrixView
                    project={snapshot.project}
                    onSelectElement={(elId) => {
                      handleSelectElement(elId);
                      setViewMode('diagram');
                    }}
                    onSelectRelation={handleSelectRelation}
                    onCreateRelation={async (srcId, dstId, relKind) => {
                      await execCmd({
                        kind: 'create_relation',
                        id: crypto.randomUUID(),
                        diagram_id: activeDiagram?.id ?? null,
                        relation_kind: relKind,
                        source_id: srcId,
                        target_id: dstId,
                        label: null,
                        stereotype: null,
                        source_multiplicity: null,
                        target_multiplicity: null,
                        guard: null,
                        order: null,
                        fragment_id: null,
                        operand_index: null,
                      });
                    }}
                  />
                )}

                {viewMode === 'archi_visualiser' && (
                  <ArchiVisualiserView
                    project={snapshot.project}
                    focusElementId={focusedElementId}
                    onSelectElement={handleSelectElement}
                    onJumpToElement={(elId) => {
                      handleSelectElement(elId);
                      setViewMode('diagram');
                    }}
                  />
                )}

                {/* Empty Project Onboarding (when project has 0 diagrams) */}
                {!zenMode && diagrams.length === 0 && viewMode === 'diagram' && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'none',
                      zIndex: 12,
                    }}
                  >
                    <div
                      className="onboarding-card ui-scaled"
                      style={{
                        pointerEvents: 'auto',
                        width: 'min(590px, calc(90% / var(--ui-scale, 1)))',
                        padding: 20,
                        borderRadius: 12,
                        background: 'rgba(17, 20, 28, 0.92)',
                        border: '1px solid #2A3244',
                        backdropFilter: 'blur(16px)',
                        boxShadow: '0 20px 52px rgba(0,0,0,0.6)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
                        <div style={{ fontFamily: 'var(--font-title)', fontSize: 18, letterSpacing: '0.06em' }}>
                          {t('app.emptyProjectHeading', { name: snapshot.project.name.toUpperCase() })}
                        </div>
                        <span className={`studio-badge ${isArchiProject ? 'archi' : 'uml'}`}>
                          {isArchiProject ? t('dashboard.archiTag') : t('dashboard.umlTag')}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: '#94A3B8', marginBottom: 14 }}>
                        {t('app.emptyProjectSub')}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8, marginBottom: 12 }}>
                        {getLocalizedDiagramCatalog(locale)
                          .filter((dt) =>
                            isArchiProject
                              ? dt.group === 'ArchiMate 3.2'
                              : dt.group !== 'ArchiMate 3.2',
                          )
                          .map((dt) => (
                            <button
                              key={dt.kind}
                              type="button"
                              className="palette-item"
                              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}
                              onClick={() => openWizardForKind(dt.kind)}
                            >
                              <span style={{ fontWeight: 700, fontSize: 12, color: '#F1F5F9' }}>{dt.title}</span>
                              <span className="mono" style={{ fontSize: 10, color: 'var(--accent-cobalt)' }}>{dt.group}</span>
                            </button>
                          ))}
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                        <button type="button" className="pill-btn primary" onClick={() => openWizardForKind()}>
                          <LayoutTemplate size={12} />
                          <span>{t('app.openDiagramWizard')}</span>
                        </button>
                        <button
                          type="button"
                          className="pill-btn"
                          onClick={() => {
                            setNewProjectDefaultMode(snapshot.project.mode ?? 'modeling');
                            setNewProjectOpen(true);
                          }}
                        >
                          <FilePlus2 size={12} />
                          <span>{t('topbar.newProject')}</span>
                        </button>
                        {isArchiProject && (
                          <button type="button" className="pill-btn" onClick={() => void handleImportArchimate()}>
                            <Layers size={12} color="#34D399" />
                            <span>{t('archi.importFile')}</span>
                          </button>
                        )}
                      </div>

                      <div style={{ borderTop: '1px solid #232938', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div className="section-label" style={{ marginBottom: 2 }}>
                          {t('app.templatesLabel')}
                        </div>
                        <button
                          type="button"
                          className="palette-item"
                          style={{ width: '100%', justifyContent: 'space-between' }}
                          onClick={() =>
                            void (isArchiProject
                              ? handleLoadArchimateShowcase()
                              : handleResetShowcase())
                          }
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
                            <span style={{ fontWeight: 700, fontSize: 12, color: '#F1F5F9', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <Sparkles size={12} color="#38BDF8" />
                              {isArchiProject
                                ? t('archi.showcaseTitle')
                                : t('app.loadShowcaseTemplate')}
                            </span>
                            <span style={{ fontSize: 11, color: '#94A3B8' }}>
                              {isArchiProject
                                ? t('archi.showcaseDesc')
                                : t('app.loadShowcaseTemplateDesc')}
                            </span>
                          </div>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Empty Diagram Quick-Start Hint */}
                {!zenMode && activeDiagram && activeDiagram.nodes.length === 0 && viewMode === 'diagram' && (
                  <div
                    className="onboarding-card ui-scaled"
                    style={{
                      position: 'absolute',
                      top: '44%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                      padding: '16px 20px',
                      borderRadius: 12,
                      background: 'rgba(17, 20, 28, 0.88)',
                      border: '1px solid #2A3244',
                      backdropFilter: 'blur(14px)',
                      textAlign: 'center',
                      maxWidth: 440,
                      zIndex: 12,
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-title)', fontSize: 15, letterSpacing: '0.06em', marginBottom: 4 }}>
                      {t('app.emptyDiagramHeading', { name: activeDiagram.name.toUpperCase() })}
                    </div>
                    <div style={{ fontSize: 12, color: '#94A3B8', marginBottom: 12 }}>
                      {t('app.emptyDiagramSub')}
                    </div>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                      {getLocalizedDockTools(locale, activeDiagram.kind)
                        .slice(0, 3)
                        .map((qt) => (
                          <button
                            key={qt.tool}
                            type="button"
                            className="pill-btn"
                            onClick={() => void handleCreateNodeAt(qt.tool, 240, 180)}
                          >
                            <span>+ {qt.label}</span>
                          </button>
                        ))}
                      {canDslSplit && (
                        <button
                          type="button"
                          className="pill-btn primary"
                          onClick={() => setDslSplit(true)}
                        >
                          <Code2 size={12} />
                          <span>{t('app.liveDslBtn')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {activeDiagram && (
                  <FloatingDock
                    diagramKind={activeDiagram.kind}
                    diagramViewpoint={activeDiagram.viewpoint ?? null}
                    viewMode={viewMode}
                    zenMode={zenMode}
                    activeTool={activeTool}
                    connectRelationKind={connectRelationKind}
                    paletteOpen={studioPaletteOpen}
                    showLabels={settings.showDockLabels}
                    showToolHints={settings.showToolHints}
                    commits={gitCommits}
                    headRef={diffHeadRef}
                    walkthrough={activeDiagram.walkthrough}
                    zenStepIndex={zenStepIndex}
                    laserEnabled={laserEnabled}
                    xrayStats={{
                      incoming: xrayImpact?.incoming_count ?? 0,
                      outgoing: xrayImpact?.outgoing_count ?? 0,
                      warnings: diagnostics.filter((d) => d.severity !== 'info').length,
                    }}
                    onSelectTool={(tool, relKind) => {
                      setActiveTool(tool);
                      if (relKind) setConnectRelationKind(relKind);
                    }}
                    onTogglePalette={() => setStudioPaletteOpen((o) => !o)}
                    onChangeViewpoint={(vp) =>
                      void execCmd({
                        kind: 'set_diagram_viewpoint',
                        diagram_id: activeDiagram.id,
                        viewpoint: vp,
                      })
                    }
                    onAutoLayout={() =>
                      void execCmd({
                        kind: 'auto_layout',
                        diagram_id: activeDiagram.id,
                        keep_pinned: true,
                      })
                    }
                    showGhosts={showGhosts}
                    onToggleGhosts={() => setShowGhosts((g) => !g)}
                    onSelectCommitHead={(refStr) => setDiffHeadRef(refStr)}
                    onZenStep={(delta) => {
                      const total = Math.max(1, activeDiagram.walkthrough.length);
                      setZenStepIndex((i) => (i + delta + total) % total);
                    }}
                    onToggleLaser={() => setLaserEnabled((l) => !l)}
                    onFitView={() => engineRef.current?.fitToView()}
                    onExitZen={() => setZenMode(false)}
                  />
                )}

                {!zenMode && viewMode === 'xray' && activeDiagram && (
                  <XRayQuickFixOverlay
                    diagram={activeDiagram}
                    camera={activeCamera}
                    diagnostics={diagnostics}
                    onApplyQuickFix={(fix) => void handleApplyQuickFix(fix)}
                  />
                )}

                {!zenMode &&
                  activeDiagram &&
                  (settings.minimapMode === 'always' ||
                    (settings.minimapMode === 'xray' && viewMode === 'xray')) && (
                    <Minimap
                      diagram={activeDiagram}
                      viewportRect={
                        engineRef.current?.getViewportWorldRect() ?? { x: 0, y: 0, w: 900, h: 600 }
                      }
                      xrayImpact={xrayImpact}
                      onPanTo={(wx, wy) => engineRef.current?.panToWorldPoint(wx, wy)}
                    />
                  )}

                {inlineRename && (
                  <div
                    style={{
                      position: 'fixed',
                      left: Math.min(window.innerWidth - 220, Math.max(12, inlineRename.x - 80)),
                      top: Math.max(48, inlineRename.y - 16),
                      zIndex: 70,
                    }}
                  >
                    <input
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      className="input-dark ui-scaled"
                      style={{
                        width: 190,
                        borderColor: 'var(--accent-cobalt)',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
                      }}
                      value={inlineRename.value}
                      onChange={(e) => setInlineRename({ ...inlineRename, value: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitInlineRename();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setInlineRename(null);
                        }
                      }}
                      onBlur={commitInlineRename}
                    />
                  </div>
                )}
              </div>

              {!zenMode && isArchiProject && activeDiagram && viewMode === 'diagram' && (
                <StudioPalette
                  side="right"
                  open={studioPaletteOpen}
                  diagramKind={activeDiagram.kind}
                  diagramViewpoint={activeDiagram.viewpoint ?? null}
                  activeTool={activeTool}
                  connectRelationKind={connectRelationKind}
                  onSelectTool={(tool, relKind) => {
                    setActiveTool(tool);
                    if (relKind) setConnectRelationKind(relKind);
                  }}
                  onToggleOpen={() => setStudioPaletteOpen((o) => !o)}
                  onHoverHint={setPaletteHoverHint}
                />
              )}
            </main>

            {!zenMode && rightPanel === 'ai' && (
              <AiCopilotDrawer
                open
                onClose={() => setRightPanel(null)}
                config={copilotConfig}
                authStatus={authStatus}
                authBusy={authBusy}
                liveModels={liveModels}
                modelsLoading={modelsLoading}
                onRefreshModels={(prov) => refreshLiveModels(authStatus, prov)}
                onSelectModel={handleSelectModel}
                onStartChatgptOauth={() => void handleStartChatgptOauth()}
                onStartOpenrouterOauth={() => void handleStartOpenrouterOauth()}
                messages={copilotMessages}
                aiLog={snapshot.ai_log}
                canUndoAi={snapshot.can_undo_ai}
                lastAiLabel={snapshot.last_ai_label}
                busy={copilotBusy}
                statusEvent={copilotStatus}
                liveSteps={liveSteps}
                liveTrace={liveTrace}
                streamingDraft={streamingDraft}
                busyStartedAt={busyStartedAt}
                width={panelWidths.ai}
                onResize={(d) => resizePanel('ai', d)}
                onResetWidth={() => resetPanelWidth('ai')}
                demoScriptAvailable={demoScriptAvailable}
                onSendPrompt={(p, atts) => void handleSendCopilot(p, atts)}
                onClearChat={handleClearCopilotChat}
                onRetryLast={() => void handleRetryLastCopilot()}
                onUndoAi={() => void handleUndoAi()}
                onRunDemoScript={() => void handleRunScript('scripts/demo_add_notification.py')}
                onOpenFullSettings={() => openSettings('ai')}
                onNotify={notify}
              />
            )}

            {!zenMode && rightPanel === 'audit' && (
              <AuditPanel
                diagnostics={diagnostics}
                project={snapshot.project}
                width={panelWidths.audit}
                onResize={(d) => resizePanel('audit', d)}
                onResetWidth={() => resetPanelWidth('audit')}
                onClose={() => setRightPanel(null)}
                onRefresh={() => {
                  void bridge
                    .runLinter()
                    .then((list) => setDiagnostics(list))
                    .catch(() => {});
                }}
                onSelectElement={handleSelectElement}
                onApplyQuickFix={(fix) => void handleApplyQuickFix(fix)}
              />
            )}

            {!zenMode && isArchiProject && rightPanel === 'hints' && (
              <ArchiHintsPanel
                hoverHint={paletteHoverHint}
                selectedElement={selectedElementObj}
                selectedRelation={selectedRelationObj}
                activeDiagram={activeDiagram}
                width={panelWidths.hints}
                onResize={(d) => resizePanel('hints', d)}
                onResetWidth={() => resetPanelWidth('hints')}
                onClose={() => setRightPanel(null)}
              />
            )}

            {!zenMode && rightPanel === 'inspector' && (
              <Inspector
                collapsed={false}
                onToggleCollapse={() => setRightPanel(null)}
                hideCollapsedBar
                hideAuditTab
                width={panelWidths.inspector}
                onResize={(d) => resizePanel('inspector', d)}
                onResetWidth={() => resetPanelWidth('inspector')}
                onAutoSizeNode={(nid) => engineRef.current?.autoSizeNode(nid)}
                project={snapshot.project}
                diagram={activeDiagram}
                selectedNodeIds={selectedNodeIds}
                selectedEdgeId={selectedEdgeId}
                viewMode={viewMode}
                xrayImpact={xrayImpact}
                diagnostics={diagnostics}
                gitDiff={gitDiff}
                onExecuteCommand={(cmd) => {
                  if (cmd.kind === 'delete_element') {
                    const eid = String(cmd.element_id ?? '');
                    const elName = snapshot.project.elements[eid]?.name ?? eid;
                    confirmOrRun(
                      t('app.confirmDeleteTitle'),
                      t('app.confirmDeleteElement', { name: elName }),
                      () => void execCmd(cmd),
                    );
                  } else if (cmd.kind === 'delete_relation') {
                    confirmOrRun(
                      t('app.confirmDeleteTitle'),
                      t('app.confirmDeleteRelation'),
                      () => void execCmd(cmd),
                    );
                  } else {
                    void execCmd(cmd);
                  }
                }}
                onApplyQuickFix={(fix) => void handleApplyQuickFix(fix)}
                onSelectElement={handleSelectElement}
                onSelectDiagram={(id) => {
                  handleSelectDiagram(id);
                  setViewMode('diagram');
                }}
                onRemoveSelectedNodes={handleRemoveSelectedNodes}
                onClearSelection={() => setSelectedNodeIds([])}
                onNewDiagram={() => openWizardForKind()}
              />
            )}

            {!zenMode && (
              <ActivityRail
                side="right"
                ariaLabel={t('rail.rightAria')}
                topItems={[
                  {
                    id: 'inspector',
                    icon: <SlidersHorizontal size={16} />,
                    label: t('rail.inspector'),
                    active: inspectorActive,
                    onClick: () =>
                      setRightPanel((p) => (p === 'inspector' ? null : 'inspector')),
                  },
                  ...(isArchiProject
                    ? [
                        {
                          id: 'hints',
                          icon: <HelpCircle size={16} />,
                          label: t('archi.hintsTab'),
                          active: hintsActive,
                          onClick: () =>
                            setRightPanel((p) => (p === 'hints' ? null : 'hints')),
                        },
                      ]
                    : []),
                  {
                    id: 'ai',
                    icon: <Bot size={17} />,
                    label: t('topbar.copilotTitle'),
                    active: rightPanel === 'ai',
                    busy: copilotBusy,
                    accent: 'cyan',
                    dot: aiConnected ? 'emerald' : 'amber',
                    dividerBefore: true,
                    onClick: () => setRightPanel((p) => (p === 'ai' ? null : 'ai')),
                  },
                  {
                    id: 'audit',
                    icon: <AlertTriangle size={16} />,
                    label: t('rail.audit'),
                    active: auditActive,
                    accent: 'amber',
                    badge: diagnostics.length > 0 ? formatCount(diagnostics.length) : undefined,
                    badgeTone: hasDiagErrors ? 'coral' : 'amber',
                    dividerBefore: true,
                    onClick: () => setRightPanel((p) => (p === 'audit' ? null : 'audit')),
                  },
                ]}
                bottomItems={[
                  {
                    id: 'zen',
                    icon: <Maximize2 size={15} />,
                    label: t('rail.zen'),
                    onClick: toggleZenMode,
                  },
                ]}
              />
            )}
          </div>

          {zenMode && (
            <ZenOverlay
              step={activeStep}
              stepNumber={zenStepIndex + 1}
              onExit={() => setZenMode(false)}
            />
          )}
        </div>
      )}

      <NewProjectModal
        open={newProjectOpen}
        defaultMode={newProjectDefaultMode}
        onClose={() => setNewProjectOpen(false)}
        onImportArchimate={() => void handleImportArchimate()}
        onCreated={async (name, path, description, showcase, initialDiagram, mode) => {
          setNewProjectOpen(false);
          try {
            const next = await bridge.createWorkspace({
              name,
              path,
              description,
              showcase,
              initialDiagram,
              mode,
            });
            applyLoadedWorkspace(next);
            notify(t('app.notify.createdProject', { name: next.project.name }), 'success');
          } catch (err) {
            notify(err instanceof Error ? err.message : String(err), 'error');
          }
        }}
      />

      <NewDiagramModal
        open={newDiagramOpen}
        projectMode={snapshot.project.mode ?? 'modeling'}
        initialKind={newDiagramDefaultKind}
        packages={packagesList}
        onClose={() => setNewDiagramOpen(false)}
        onCreate={async (name, kind, viewpoint) => {
          const did = crypto.randomUUID();
          const cmds: Array<Record<string, unknown>> = [
            {
              kind: 'create_diagram',
              id: did,
              name,
              diagram_kind: kind,
            },
          ];
          if (kind === 'archimate_view' && viewpoint) {
            cmds.push({
              kind: 'set_diagram_viewpoint',
              diagram_id: did,
              viewpoint: viewpoint as ArchiViewpoint,
            });
          }
          await bridge.executeBatch('Create Diagram', cmds);
          await refreshState();
          setActiveDiagramId(did);
          setViewMode('diagram');
          setConnectRelationKind(defaultRelationForDiagram(kind));
        }}
      />

      {magicMenu && (
        <div
          className="magic-popover"
          style={{ left: magicMenu.x, top: magicMenu.y }}
          onMouseLeave={() => {}}
        >
          <div className="magic-popover-head">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={12} color="#38BDF8" />
              <span>{t('archi.magicTitle')}</span>
            </span>
            <button type="button" className="dock-btn" style={{ width: 20, height: 20 }} onClick={() => setMagicMenu(null)}>
              ×
            </button>
          </div>
          <div className="magic-popover-sub">
            {magicMenu.sourceName} → {magicMenu.targetName}
          </div>
          <div className="magic-popover-list">
            {magicMenu.options.map((rk) => {
              const meta = ARCHI_RELATIONS.find((x) => x.kind === rk);
              if (!meta) return null;
              return (
                <button
                  key={rk}
                  type="button"
                  className="context-item"
                  onClick={async () => {
                    const m = magicMenu;
                    setMagicMenu(null);
                    setActiveTool('select');
                    await execCmd({
                      kind: 'create_relation',
                      id: crypto.randomUUID(),
                      diagram_id: m.diagramId,
                      relation_kind: meta.relationKind,
                      source_id: m.sourceElementId,
                      target_id: m.targetElementId,
                      label: null,
                      stereotype: null,
                      source_multiplicity: null,
                      target_multiplicity: null,
                      guard: null,
                      order: null,
                      fragment_id: null,
                      operand_index: null,
                    });
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <RelationGlyph kind={meta.relationKind} color="#38BDF8" />
                    <span>{locale === 'sk' ? meta.labelSk : meta.labelEn}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {nestMenu && (
        <div
          className="magic-popover"
          style={{ left: nestMenu.x, top: nestMenu.y }}
        >
          <div className="magic-popover-head">
            <span>{t('archi.nestRelationTitle')}</span>
            <button type="button" className="dock-btn" style={{ width: 20, height: 20 }} onClick={() => setNestMenu(null)}>
              ×
            </button>
          </div>
          <div className="magic-popover-sub">
            {nestMenu.parentName} ⊃ {nestMenu.childName}
          </div>
          <div className="magic-popover-list">
            {nestMenu.options.map((rk) => {
              const meta = ARCHI_RELATIONS.find((x) => x.kind === rk);
              if (!meta) return null;
              return (
                <button
                  key={rk}
                  type="button"
                  className="context-item"
                  onClick={async () => {
                    const nm = nestMenu;
                    setNestMenu(null);
                    await execCmd({
                      kind: 'create_relation',
                      id: crypto.randomUUID(),
                      diagram_id: nm.diagramId,
                      relation_kind: meta.relationKind,
                      source_id: nm.parentElementId,
                      target_id: nm.childElementId,
                      label: null,
                      stereotype: null,
                      source_multiplicity: null,
                      target_multiplicity: null,
                      guard: null,
                      order: null,
                      fragment_id: null,
                      operand_index: null,
                    });
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <RelationGlyph kind={meta.relationKind} color="#34D399" />
                    <span>{locale === 'sk' ? meta.labelSk : meta.labelEn}</span>
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              className="context-item"
              onClick={() => setNestMenu(null)}
            >
              <span style={{ color: '#94A3B8' }}>{t('archi.nestVisualOnly')}</span>
            </button>
          </div>
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}

      {promptModal && (
        <div className="modal-backdrop" onClick={() => setPromptModal(null)}>
          <form
            className="modal-card"
            style={{ width: 'min(400px, 90vw)' }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const cb = promptModal.onConfirm;
              setPromptModal(null);
              cb(promptInputVal);
            }}
          >
            <div className="panel-header">
              <span>{promptModal.title.toUpperCase()}</span>
            </div>
            <div className="panel-scroll" style={{ padding: 14 }}>
              <div className="section-label">{promptModal.label}</div>
              <input
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                className="input-dark"
                value={promptInputVal}
                onChange={(e) => setPromptInputVal(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" className="pill-btn" onClick={() => setPromptModal(null)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="pill-btn primary">
                  {t('common.confirm')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {confirmModal && (
        <div className="modal-backdrop" onClick={() => setConfirmModal(null)}>
          <div
            className="modal-card"
            style={{ width: 'min(420px, calc(90vw / var(--ui-scale, 1)))' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="panel-header">
              <span>{confirmModal.title.toUpperCase()}</span>
            </div>
            <div className="panel-scroll" style={{ padding: 14 }}>
              <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.5 }}>
                {confirmModal.message}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <button type="button" className="pill-btn" onClick={() => setConfirmModal(null)}>
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  className="pill-btn primary"
                  style={{ background: '#EF4444', borderColor: '#EF4444' }}
                  onClick={() => {
                    const cb = confirmModal.onConfirm;
                    setConfirmModal(null);
                    cb();
                  }}
                >
                  {t('common.delete')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        project={snapshot.project}
        workspaceDir={snapshot.workspace_dir}
        mcpPort={snapshot.mcp_port}
        copilotConfig={copilotConfig}
        authStatus={authStatus}
        authBusy={authBusy}
        liveModels={liveModels}
        mcpClients={mcpClients}
        mcpBusy={mcpBusy}
        mcpCommandInfo={mcpCommandInfo}
        updateStatus={updateStatus}
        onCheckUpdates={() => void handleCheckUpdates(false)}
        onOpenUpdateModal={() => {
          setSettingsOpen(false);
          setUpdateModalOpen(true);
        }}
        onInstallUpdate={() => {
          setSettingsOpen(false);
          setUpdateModalOpen(true);
          void handleInstallUpdate();
        }}
        onUpdateCopilotConfig={updateCopilotConfig}
        onStartChatgptOauth={handleStartChatgptOauth}
        onSignOutChatgpt={handleSignOutChatgpt}
        onStartOpenrouterOauth={handleStartOpenrouterOauth}
        onSignOutOpenrouter={handleSignOutOpenrouter}
        onSaveApiKey={handleSaveApiKey}
        onDeleteApiKey={handleDeleteApiKey}
        onConnectMcpClient={handleConnectMcpClient}
        onDisconnectMcpClient={handleDisconnectMcpClient}
        onUpdateProjectMetadata={async (payload) => {
          await execCmd({
            kind: 'update_project_metadata',
            name: payload.name,
            description: payload.description,
            version: payload.version,
            default_diagram_id: payload.default_diagram_id,
            clear_default_diagram: payload.clear_default_diagram,
          });
        }}
        onOpenNewProject={() => setNewProjectOpen(true)}
        onOpenWorkspace={() => void handleOpenWorkspaceFolder()}
        onNotify={notify}
        onClose={() => setSettingsOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <ExportModal
        open={exportOpen}
        diagram={activeDiagram}
        projectMode={snapshot.project.mode ?? 'modeling'}
        defaultTheme={settings.defaultExportTheme}
        pngScale={settings.pngExportScale}
        onExportPng={(theme, scale) => engineRef.current?.exportPngDataUrl(scale, theme) ?? null}
        onNotify={notify}
        onClose={() => setExportOpen(false)}
      />

      <GitModal
        open={gitModalOpen}
        gitStatus={snapshot.git_status}
        branches={gitBranches}
        onInit={async () => {
          try {
            await bridge.gitInit();
            notify(t('app.notify.gitInit'), 'success');
            await refreshState();
          } catch (err) {
            notify(String(err), 'error');
          }
        }}
        onCommit={async (msg) => {
          try {
            const hash = await bridge.gitCommit(msg);
            notify(t('app.notify.gitCommitted', { hash: hash.slice(0, 7) }), 'success');
            await refreshState();
          } catch (err) {
            notify(String(err), 'error');
          }
        }}
        onCheckout={async (branch, create) => {
          try {
            const next = await bridge.gitCheckout(branch, create);
            setSnapshot(next);
            notify(t('app.notify.gitSwitched', { branch }), 'success');
            setGitBranches(await bridge.gitBranches());
          } catch (err) {
            notify(String(err), 'error');
          }
        }}
        onPushOrPublish={async (repoName, isPrivate) => {
          try {
            const msg = await bridge.gitPushOrPublish(repoName, isPrivate);
            notify(msg, 'success');
            await refreshState();
          } catch (err) {
            notify(String(err), 'error');
          }
        }}
        onOpenVisualDiff={() => setViewMode('git_diff')}
        onClose={() => setGitModalOpen(false)}
      />

      <McpPopover
        open={mcpOpen}
        mcpPort={snapshot.mcp_port}
        aiLog={snapshot.ai_log}
        mcpClients={mcpClients}
        mcpBusy={mcpBusy}
        mcpCommandInfo={mcpCommandInfo}
        onConnectMcpClient={handleConnectMcpClient}
        onDisconnectMcpClient={handleDisconnectMcpClient}
        onNotify={notify}
        onClose={() => setMcpOpen(false)}
      />

      <UpdateModal
        open={updateModalOpen}
        status={updateStatus}
        onCheck={() => void handleCheckUpdates(false)}
        onInstall={() => void handleInstallUpdate()}
        onClose={() => setUpdateModalOpen(false)}
      />

      <ToastStack
        items={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}
