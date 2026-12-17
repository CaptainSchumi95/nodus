import type {
  AppStateSnapshot,
  ArchiConcept,
  ArchiRelationKind,
  ArchiViewpoint,
  AuthStatus,
  CommandOutcome,
  CopilotConfig,
  CopilotStatusEvent,
  CopilotWireMessage,
  CopilotResponse,
  DiagramKind,
  Diagnostic,
  GitCommitInfo,
  GitStatusReport,
  McpClientStatus,
  McpCommandInfo,
  ModelOption,
  ProjectMode,
  QuickFix,
  VisualDiffReport,
  WorkspaceSummary,
  XRayImpact,
} from '../types/nodus';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

const HTTP_RPC_URL = 'http://127.0.0.1:4812';

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    throw new Error('This action requires the Nodus desktop app.');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function httpRpc<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
  const resp = await fetch(`${HTTP_RPC_URL}/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, params }),
  });
  const json = (await resp.json()) as { ok: boolean; data?: T; error?: string };
  if (!json.ok) {
    throw new Error(json.error ?? `RPC ${action} failed`);
  }
  return json.data as T;
}

export async function getAppState(): Promise<AppStateSnapshot> {
  if (isTauri()) return tauriInvoke('get_app_state');
  return httpRpc('get_app_state');
}

export async function executeCommand(
  command: Record<string, unknown>,
  actor: 'human' | 'ai_agent' | 'script' = 'human',
): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('execute_command', { command, actor });
  return httpRpc('execute_command', { command, actor });
}

export async function executeBatch(
  label: string,
  commands: Array<Record<string, unknown>>,
  actor: 'human' | 'ai_agent' | 'script' = 'human',
): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('execute_batch', { label, commands, actor });
  const results: CommandOutcome[] = [];
  for (const c of commands) {
    results.push(await httpRpc('execute_command', { command: c, actor }));
  }
  return results[results.length - 1] ?? { batch_id: '', created_ids: [], changed_element_ids: [], changed_diagram_ids: [] };
}

export async function undo(): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('undo');
  return httpRpc('undo');
}

export async function redo(): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('redo');
  return httpRpc('redo');
}

export async function undoLastAiBatch(): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('undo_last_ai_batch');
  return httpRpc('undo_last_ai_batch');
}

export async function openWorkspace(path: string): Promise<AppStateSnapshot> {
  return tauriInvoke('open_workspace', { path });
}

export async function listKnownWorkspaces(extraPaths?: string[]): Promise<WorkspaceSummary[]> {
  if (!isTauri()) return [];
  return tauriInvoke('list_known_workspaces', { extraPaths: extraPaths ?? null });
}

export async function deleteWorkspace(path: string): Promise<boolean> {
  return tauriInvoke('delete_workspace', { path });
}

export async function createWorkspace(opts: {
  path?: string | null;
  name: string;
  description?: string;
  showcase: boolean;
  initialDiagram?: DiagramKind | null;
  mode?: ProjectMode | null;
}): Promise<AppStateSnapshot> {
  return tauriInvoke('create_workspace', {
    path: opts.path ?? null,
    name: opts.name,
    description: opts.description ?? null,
    showcase: opts.showcase,
    initialDiagram: opts.initialDiagram ?? null,
    mode: opts.mode ?? null,
  });
}

export async function resetShowcase(): Promise<AppStateSnapshot> {
  return tauriInvoke('reset_showcase');
}

export async function getDiagramDsl(diagramId: string): Promise<string> {
  if (isTauri()) return tauriInvoke('get_diagram_dsl', { diagramId });
  const res = await httpRpc<{ dsl: string }>('get_diagram_dsl', { diagram_id: diagramId });
  return res.dsl;
}

export async function applyDiagramDsl(diagramId: string, source: string): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('apply_diagram_dsl', { diagramId, source });
  return httpRpc('apply_diagram_dsl', { diagram_id: diagramId, source });
}

export async function getXrayImpact(elementId: string): Promise<XRayImpact> {
  if (isTauri()) return tauriInvoke('get_xray_impact', { elementId });
  return httpRpc('get_xray_impact', { element_id: elementId });
}

export async function runLinter(): Promise<Diagnostic[]> {
  if (isTauri()) return tauriInvoke('run_linter_cmd');
  return httpRpc('run_linter');
}

export async function applyQuickFix(quickFix: QuickFix): Promise<CommandOutcome> {
  if (isTauri()) return tauriInvoke('apply_quick_fix_cmd', { quickFix });
  return httpRpc('apply_quick_fix', { quick_fix: quickFix });
}

export async function gitInit(): Promise<GitStatusReport> {
  return tauriInvoke('git_init_cmd');
}

export async function gitStatus(): Promise<GitStatusReport> {
  if (isTauri()) return tauriInvoke('git_status_cmd');
  return httpRpc('git_status');
}

export async function gitCommit(message: string): Promise<string> {
  return tauriInvoke('git_commit_cmd', { message });
}

export async function gitBranches(): Promise<string[]> {
  if (isTauri()) return tauriInvoke('git_branches_cmd');
  return httpRpc('git_branches');
}

export async function gitCheckout(target: string, createIfMissing: boolean): Promise<AppStateSnapshot> {
  return tauriInvoke('git_checkout_cmd', { target, createIfMissing });
}

export async function gitLog(limit = 20): Promise<GitCommitInfo[]> {
  if (isTauri()) return tauriInvoke('git_log_cmd', { limit });
  return httpRpc('git_log', { limit });
}

export async function gitVisualDiff(baseRef: string, headRef: string, diagramId: string): Promise<VisualDiffReport> {
  if (isTauri()) return tauriInvoke('git_visual_diff_cmd', { baseRef, headRef, diagramId });
  return httpRpc('git_visual_diff', { base_ref: baseRef, head_ref: headRef, diagram_id: diagramId });
}

export async function gitPushOrPublish(repoName: string | null, isPrivate: boolean): Promise<string> {
  return tauriInvoke('git_push_or_publish', { repoName, private: isPrivate });
}

export async function exportSvg(diagramId: string, theme: 'dark_studio' | 'print_light'): Promise<string> {
  if (isTauri()) return tauriInvoke('export_svg_cmd', { diagramId, theme });
  const res = await httpRpc<{ svg: string }>('export_svg', { diagram_id: diagramId, theme });
  return res.svg;
}

export async function exportPlantuml(diagramId: string): Promise<string> {
  if (isTauri()) return tauriInvoke('export_plantuml_cmd', { diagramId });
  const res = await httpRpc<{ plantuml: string }>('export_plantuml', { diagram_id: diagramId });
  return res.plantuml;
}

export async function getValidArchimateRelations(
  sourceConcept: ArchiConcept,
  targetConcept: ArchiConcept,
): Promise<ArchiRelationKind[]> {
  if (isTauri()) {
    return tauriInvoke('get_valid_archimate_relations', { sourceConcept, targetConcept });
  }
  const res = await httpRpc<{ relations: Array<{ slug: ArchiRelationKind }> }>(
    'get_valid_archimate_relations',
    { source: sourceConcept, target: targetConcept },
  );
  return res.relations.map((r) => r.slug);
}

export async function setProjectMode(mode: ProjectMode): Promise<CommandOutcome> {
  return executeCommand({ kind: 'set_project_mode', mode }, 'human');
}

export async function setDiagramViewpoint(
  diagramId: string,
  viewpoint: ArchiViewpoint | null,
): Promise<CommandOutcome> {
  return executeCommand({ kind: 'set_diagram_viewpoint', diagram_id: diagramId, viewpoint }, 'human');
}

export async function importArchimateFile(
  filePath: string,
  targetDir?: string | null,
): Promise<AppStateSnapshot> {
  return tauriInvoke('import_archimate_file', {
    filePath,
    targetDir: targetDir ?? null,
  });
}

export async function exportArchimateXml(format: 'native' | 'exchange'): Promise<string> {
  return tauriInvoke('export_archimate_xml_cmd', { format });
}

export async function exportArchimateReport(format: 'html' | 'markdown'): Promise<string> {
  return tauriInvoke('export_archimate_report_cmd', { format });
}

export async function pickOpenFile(filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    directory: false,
    multiple: false,
    title: 'Import Model File',
    filters,
  });
  return typeof selected === 'string' ? selected : null;
}

export async function runPythonScript(relPath: string): Promise<string> {
  return tauriInvoke('run_python_script', { relPath });
}

export async function copilotChat(
  config: CopilotConfig,
  messages: CopilotWireMessage[],
  activeDiagramName: string | null,
): Promise<CopilotResponse> {
  return tauriInvoke('copilot_chat', { config, messages, activeDiagramName });
}

export async function listProviderModels(
  provider: string,
  baseUrl?: string,
): Promise<ModelOption[]> {
  return tauriInvoke('list_provider_models', { provider, baseUrl: baseUrl ?? null });
}

export async function getAuthStatus(): Promise<AuthStatus> {
  return tauriInvoke('get_auth_status');
}

export async function setProviderApiKey(provider: string, apiKey: string): Promise<AuthStatus> {
  return tauriInvoke('set_provider_api_key', { provider, apiKey });
}

export async function deleteProviderApiKey(provider: string): Promise<AuthStatus> {
  return tauriInvoke('delete_provider_api_key', { provider });
}

export async function startOpenrouterOauth(): Promise<AuthStatus> {
  return tauriInvoke('start_openrouter_oauth');
}

export async function startChatgptOauth(opts?: {
  customClientId?: string;
  forceReregister?: boolean;
}): Promise<AuthStatus> {
  return tauriInvoke('start_chatgpt_oauth', {
    customClientId: opts?.customClientId ?? null,
    forceReregister: opts?.forceReregister ?? false,
  });
}

export async function signOutOpenrouter(): Promise<AuthStatus> {
  return tauriInvoke('sign_out_openrouter');
}

export async function signOutChatgpt(clearClientRegistration = false): Promise<AuthStatus> {
  return tauriInvoke('sign_out_chatgpt', { clearClientRegistration });
}

export async function getMcpClientStatuses(): Promise<McpClientStatus[]> {
  return tauriInvoke('get_mcp_client_statuses');
}

export async function getMcpCommandInfo(): Promise<McpCommandInfo> {
  return tauriInvoke('get_mcp_command_info');
}

export async function connectMcpClient(clientId: string): Promise<McpClientStatus[]> {
  return tauriInvoke('connect_mcp_client', { clientId });
}

export async function disconnectMcpClient(clientId: string): Promise<McpClientStatus[]> {
  return tauriInvoke('disconnect_mcp_client', { clientId });
}

export async function pickWorkspaceFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({ directory: true, multiple: false, title: 'Open Nodus Workspace Folder' });
  return typeof selected === 'string' ? selected : null;
}

export async function saveTextWithDialog(defaultName: string, content: string, ext: string): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: defaultName, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return false;
    await tauriInvoke('save_text_file', { path, content });
    return true;
  }
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = defaultName;
  a.click();
  return true;
}

export async function savePngWithDialog(defaultName: string, dataUrl: string): Promise<boolean> {
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: defaultName, filters: [{ name: 'PNG Image', extensions: ['png'] }] });
    if (!path) return false;
    await tauriInvoke('save_binary_base64_file', { path, base64Data: dataUrl });
    return true;
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = defaultName;
  a.click();
  return true;
}

export async function subscribeEvents(
  onDelta: (payload: unknown) => void,
  onAiActivity: (payload: unknown) => void,
): Promise<() => void> {
  if (isTauri()) {
    const { listen } = await import('@tauri-apps/api/event');
    const u1 = await listen('nodus://state-delta', (ev) => onDelta(ev.payload));
    const u2 = await listen('nodus://ai-activity', (ev) => onAiActivity(ev.payload));
    return () => {
      u1();
      u2();
    };
  }
  const es = new EventSource(`${HTTP_RPC_URL}/sse`);
  es.onmessage = (ev) => {
    try {
      const parsed = JSON.parse(ev.data) as { type?: string };
      if (parsed.type === 'ai_activity') onAiActivity(parsed);
      else onDelta(parsed);
    } catch {
      // ignore heartbeat/parse
    }
  };
  return () => es.close();
}

export async function subscribeCopilotStatus(
  onStatus: (ev: CopilotStatusEvent) => void,
): Promise<() => void> {
  if (!isTauri()) {
    return () => {};
  }
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<CopilotStatusEvent>('nodus://copilot-status', (ev) =>
    onStatus(ev.payload),
  );
  return () => {
    unlisten();
  };
}
