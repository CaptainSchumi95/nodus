import React, { useRef, useState } from 'react';
import {
  Bot,
  Check,
  FileImage,
  KeyRound,
  LogIn,
  LogOut,
  Paperclip,
  Play,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type {
  AiLogEntry,
  AuthStatus,
  CopilotConfig,
  CopilotMessage,
  CopilotProvider,
  CopilotUiAttachment,
} from '../types/nodus';
import { processFilesToAttachments } from '../utils/attachments';

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  config: CopilotConfig;
  onUpdateConfig: (next: CopilotConfig) => void;
  authStatus: AuthStatus | null;
  authBusy: string | null;
  onStartChatgptOauth: () => Promise<void> | void;
  onSignOutChatgpt: () => Promise<void> | void;
  onStartOpenrouterOauth: () => Promise<void> | void;
  onSignOutOpenrouter: () => Promise<void> | void;
  onSaveApiKey: (provider: string, apiKey: string) => Promise<void> | void;
  onDeleteApiKey: (provider: string) => Promise<void> | void;
  messages: CopilotMessage[];
  aiLog: AiLogEntry[];
  canUndoAi: boolean;
  lastAiLabel: string | null;
  busy: boolean;
  demoScriptAvailable: boolean;
  onSendPrompt: (prompt: string, attachments: CopilotUiAttachment[]) => void;
  onUndoAi: () => void;
  onRunDemoScript: () => void;
  onOpenFullSettings?: () => void;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

const MODEL_PLACEHOLDERS: Record<CopilotProvider, string> = {
  chatgpt: 'gpt-5.4',
  openrouter: 'google/gemini-2.5-flash',
  gemini: 'gemini-2.5-flash',
  claude: 'claude-sonnet-4-20250514',
  openai: 'gpt-4o-mini',
  ollama: 'llama3.2-vision',
};

export const AiCopilotDrawer: React.FC<AiCopilotDrawerProps> = ({
  open,
  onClose,
  config,
  onUpdateConfig,
  authStatus,
  authBusy,
  onStartChatgptOauth,
  onSignOutChatgpt,
  onStartOpenrouterOauth,
  onSignOutOpenrouter,
  onSaveApiKey,
  onDeleteApiKey,
  messages,
  aiLog,
  canUndoAi,
  lastAiLabel,
  busy,
  demoScriptAvailable,
  onSendPrompt,
  onUndoAi,
  onRunDemoScript,
  onOpenFullSettings,
  onNotify,
}) => {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<CopilotUiAttachment[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  if (!open) return null;

  const isProviderAuthenticated = (): boolean => {
    if (config.provider === 'ollama') return true;
    if (config.provider === 'chatgpt') return Boolean(authStatus?.chatgpt.connected);
    if (config.provider === 'openrouter') return Boolean(authStatus?.openrouter_connected);
    return Boolean(authStatus?.has_api_key?.[config.provider]);
  };

  const authenticated = isProviderAuthenticated();

  const ingestFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setProcessingFiles(true);
    try {
      const { attachments, warnings } = await processFilesToAttachments(
        files,
        stagedAttachments.length,
      );
      if (attachments.length > 0) {
        setStagedAttachments((prev) => [...prev, ...attachments]);
      }
      for (const w of warnings) {
        onNotify(w, 'info');
      }
    } finally {
      setProcessingFiles(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || item.kind !== 'file') continue;
      const f = item.getAsFile();
      if (f) files.push(f);
    }
    if (files.length > 0) {
      e.preventDefault();
      await ingestFiles(files);
    }
  };

  const submit = (overridePrompt?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    if (busy || processingFiles) return;
    if (!text && stagedAttachments.length === 0) return;
    const attachmentsToSend = stagedAttachments;
    if (!overridePrompt) {
      setPrompt('');
    }
    setStagedAttachments([]);
    onSendPrompt(text, attachmentsToSend);
  };

  return (
    <aside
      className="side-panel right"
      style={{ position: 'relative' }}
      onDragEnter={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          dragDepthRef.current += 1;
          setDragOver(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragOver(false);
        if (e.dataTransfer?.files?.length) {
          void ingestFiles(e.dataTransfer.files);
        }
      }}
    >
      {dragOver && (
        <div className="copilot-drop-overlay">
          <FileImage size={28} color="#4F8CFF" />
          <span>{t('copilot.dropOverlay')}</span>
        </div>
      )}

      <div className="panel-header">
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Bot size={14} color="#38BDF8" />
          <span>{t('copilot.title')}</span>
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span
            className="badge-chip"
            style={{ background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}
          >
            <span className="dot-live" />
            {t('copilot.live')}
          </span>
          <button
            type="button"
            className="dock-btn"
            onClick={() => setSettingsOpen((s) => !s)}
            title={t('copilot.settingsTitle')}
          >
            <Settings size={13} />
          </button>
          <button type="button" className="dock-btn" onClick={onClose}>
            <X size={13} />
          </button>
        </div>
      </div>

      {!authenticated && !settingsOpen && (
        <div
          style={{
            padding: '8px 10px',
            borderBottom: '1px solid #232938',
            background: 'rgba(var(--accent-rgb), 0.08)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span style={{ fontSize: 11.5, color: '#CBD5E1', lineHeight: 1.35 }}>
            {config.provider === 'chatgpt'
              ? t('copilot.authMissingChatgpt')
              : config.provider === 'openrouter'
                ? t('copilot.authMissingOpenrouter')
                : t('copilot.authMissingKey')}
          </span>
          {config.provider === 'chatgpt' ? (
            <button
              type="button"
              className="pill-btn primary"
              style={{ flexShrink: 0 }}
              disabled={authBusy === 'chatgpt'}
              onClick={() => void onStartChatgptOauth()}
            >
              <LogIn size={11} />
              <span>{t('copilot.connectNow')}</span>
            </button>
          ) : config.provider === 'openrouter' ? (
            <button
              type="button"
              className="pill-btn primary"
              style={{ flexShrink: 0 }}
              disabled={authBusy === 'openrouter'}
              onClick={() => void onStartOpenrouterOauth()}
            >
              <LogIn size={11} />
              <span>{t('copilot.connectNow')}</span>
            </button>
          ) : onOpenFullSettings ? (
            <button
              type="button"
              className="pill-btn primary"
              style={{ flexShrink: 0 }}
              onClick={onOpenFullSettings}
            >
              <span>{t('copilot.configureInSettings')}</span>
            </button>
          ) : null}
        </div>
      )}

      {settingsOpen && (
        <div
          style={{
            padding: 10,
            borderBottom: '1px solid #232938',
            background: '#0D1017',
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
          }}
        >
          <div className="section-label">{t('copilot.provider')}</div>
          <select
            className="input-dark"
            value={config.provider}
            onChange={(e) => {
              setKeyDraft('');
              onUpdateConfig({
                ...config,
                provider: e.target.value as CopilotProvider,
                api_key: '',
              });
            }}
          >
            <option value="chatgpt">ChatGPT (Sign in · Plus/Pro/Team)</option>
            <option value="openrouter">OpenRouter (1-Click Sign in)</option>
            <option value="gemini">Google Gemini (API Key)</option>
            <option value="claude">Anthropic Claude (API Key)</option>
            <option value="openai">OpenAI Platform (API Key)</option>
            <option value="ollama">Local Ollama</option>
          </select>

          <input
            className="input-dark mono"
            placeholder={MODEL_PLACEHOLDERS[config.provider]}
            value={config.model}
            onChange={(e) => onUpdateConfig({ ...config, model: e.target.value })}
          />

          {config.provider === 'chatgpt' ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              {authStatus?.chatgpt.connected ? (
                <>
                  <span className="badge-chip" style={{ background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}>
                    <Check size={10} />
                    {authStatus.chatgpt.email ?? t('copilot.chatgptSignedIn')}
                  </span>
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={authBusy === 'chatgpt'}
                    onClick={() => void onSignOutChatgpt()}
                  >
                    <LogOut size={11} />
                    <span>{t('copilot.signOut')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="pill-btn primary"
                  disabled={authBusy === 'chatgpt'}
                  onClick={() => void onStartChatgptOauth()}
                >
                  <LogIn size={11} />
                  <span>
                    {authBusy === 'chatgpt'
                      ? t('copilot.chatgptSigningIn')
                      : t('copilot.chatgptSignIn')}
                  </span>
                </button>
              )}
            </div>
          ) : config.provider === 'openrouter' ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              {authStatus?.openrouter_connected ? (
                <>
                  <span className="badge-chip" style={{ background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}>
                    <Check size={10} />
                    {t('copilot.openrouterSignedIn')}
                  </span>
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={authBusy === 'openrouter'}
                    onClick={() => void onSignOutOpenrouter()}
                  >
                    <LogOut size={11} />
                    <span>{t('copilot.disconnect')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="pill-btn primary"
                  disabled={authBusy === 'openrouter'}
                  onClick={() => void onStartOpenrouterOauth()}
                >
                  <LogIn size={11} />
                  <span>
                    {authBusy === 'openrouter'
                      ? t('copilot.openrouterSigningIn')
                      : t('copilot.openrouterSignIn')}
                  </span>
                </button>
              )}
            </div>
          ) : null}

          {config.provider === 'ollama' ? (
            <input
              className="input-dark mono"
              placeholder="http://127.0.0.1:11434"
              value={config.base_url ?? 'http://127.0.0.1:11434'}
              onChange={(e) => onUpdateConfig({ ...config, base_url: e.target.value })}
            />
          ) : config.provider !== 'chatgpt' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {authStatus?.has_api_key?.[config.provider] && (
                <span className="badge-chip" style={{ alignSelf: 'flex-start', background: 'rgba(52, 211, 153, 0.14)', color: '#34D399' }}>
                  <KeyRound size={10} />
                  {t('copilot.savedInKeyring')}
                </span>
              )}
              <div style={{ display: 'flex', gap: 5 }}>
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
                  disabled={!keyDraft.trim() || authBusy === `key:${config.provider}`}
                  onClick={async () => {
                    const val = keyDraft.trim();
                    if (!val) return;
                    await onSaveApiKey(config.provider, val);
                    setKeyDraft('');
                  }}
                >
                  <Check size={11} />
                </button>
                {authStatus?.has_api_key?.[config.provider] && (
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={authBusy === `key:${config.provider}`}
                    onClick={() => void onDeleteApiKey(config.provider)}
                    title={t('copilot.clearKey')}
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            </div>
          ) : null}

          {onOpenFullSettings && (
            <button
              type="button"
              className="pill-btn"
              style={{ alignSelf: 'flex-start', marginTop: 2 }}
              onClick={onOpenFullSettings}
            >
              <Settings size={11} />
              <span>{t('copilot.openAllSettings')}</span>
            </button>
          )}
        </div>
      )}

      <div className="panel-scroll">
        {messages.length === 0 && (
          <div style={{ color: '#94A3B8', fontSize: 12, lineHeight: 1.5 }}>
            {t('copilot.emptyHint')}
          </div>
        )}

        {messages.map((m, idx) => (
          <div
            key={idx}
            style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '94%',
              padding: '8px 10px',
              borderRadius: 8,
              background:
                m.role === 'user' ? 'rgba(var(--accent-rgb), 0.16)' : 'rgba(22, 27, 38, 0.9)',
              border: `1px solid ${m.role === 'user' ? 'rgba(var(--accent-rgb),0.35)' : '#232938'}`,
              fontSize: 12,
              lineHeight: 1.45,
              whiteSpace: 'pre-wrap',
            }}
          >
            {m.attachments && m.attachments.length > 0 && (
              <div className="chat-thumb-grid">
                {m.attachments.map((att) => (
                  <div key={att.id} className="chat-thumb-item" title={att.name}>
                    <img src={att.preview_url} alt={att.name} />
                    <div className="attachment-thumb-label">{att.name}</div>
                  </div>
                ))}
              </div>
            )}
            {m.content}
          </div>
        ))}

        {aiLog.length > 0 && (
          <div
            style={{
              padding: 8,
              borderRadius: 8,
              background: '#0A0C11',
              border: '1px solid #232938',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div className="section-label" style={{ marginBottom: 2 }}>
              {t('copilot.activity')}
            </div>
            {aiLog.slice(-8).map((entry) => (
              <div
                key={entry.id}
                className="mono"
                style={{
                  fontSize: 10.5,
                  color: entry.status === 'ok' ? '#34D399' : '#F87171',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={entry.summary}
              >
                <Check size={10} />
                <span>{entry.summary}</span>
              </div>
            ))}
          </div>
        )}

        {canUndoAi && (
          <button
            type="button"
            className="pill-btn"
            style={{ alignSelf: 'flex-start', borderColor: '#38BDF8', color: '#38BDF8' }}
            onClick={onUndoAi}
            title={lastAiLabel ?? t('copilot.undoAiTitle')}
          >
            <Undo2 size={12} />
            <span>{t('copilot.undoAi')}</span>
          </button>
        )}
      </div>

      <div
        style={{
          padding: 10,
          borderTop: '1px solid #232938',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,application/pdf"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files?.length) {
              void ingestFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />

        {processingFiles && (
          <div className="mono" style={{ fontSize: 11, color: '#38BDF8' }}>
            {t('copilot.processingFiles')}
          </div>
        )}

        {stagedAttachments.length > 0 && (
          <>
            <div className="attachment-strip">
              {stagedAttachments.map((att) => (
                <div key={att.id} className="attachment-thumb" title={att.name}>
                  <img src={att.preview_url} alt={att.name} />
                  <div className="attachment-thumb-label">{att.name}</div>
                  <button
                    type="button"
                    className="attachment-remove-btn"
                    onClick={() =>
                      setStagedAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    aria-label="Remove attachment"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="pill-btn"
              style={{
                alignSelf: 'flex-start',
                borderColor: 'rgba(var(--accent-rgb), 0.45)',
                color: '#93C5FD',
                fontSize: 11,
              }}
              disabled={busy || processingFiles}
              onClick={() => submit(t('copilot.recreateModelioPrompt'))}
            >
              <Sparkles size={11} />
              <span>{t('copilot.recreateModelioChip')}</span>
            </button>
          </>
        )}

        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
          <button
            type="button"
            className="pill-btn"
            style={{ height: 34, padding: '0 9px' }}
            title={t('copilot.attachTitle')}
            disabled={busy || processingFiles}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={13} />
          </button>
          <textarea
            rows={2}
            className="input-dark copilot-textarea"
            placeholder={busy ? t('copilot.inputBusy') : t('copilot.inputPlaceholder')}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={(e) => void handlePaste(e)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {demoScriptAvailable && (
            <button
              type="button"
              className="pill-btn"
              style={{ height: 34 }}
              title={t('copilot.runDemoTitle')}
              onClick={onRunDemoScript}
            >
              <Play size={12} color="#34D399" />
            </button>
          )}
          <button
            type="button"
            className="pill-btn primary"
            style={{ height: 34 }}
            disabled={busy || processingFiles || (!prompt.trim() && stagedAttachments.length === 0)}
            onClick={() => submit()}
          >
            <Send size={12} />
          </button>
        </div>
      </div>
    </aside>
  );
};
