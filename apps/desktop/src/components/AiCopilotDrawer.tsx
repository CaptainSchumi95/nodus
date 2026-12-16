import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  Copy,
  Eye,
  FileImage,
  FileText,
  LogIn,
  Paperclip,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Wrench,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type {
  AiLogEntry,
  AuthStatus,
  CopilotConfig,
  CopilotMessage,
  CopilotProvider,
  CopilotStatusEvent,
  CopilotTraceItem,
  CopilotUiAttachment,
  ModelOption,
  PlanStep,
} from '../types/nodus';
import { processFilesToAttachments } from '../utils/attachments';
import {
  FALLBACK_MODELS,
  PROVIDER_META,
  PROVIDER_ORDER,
  formatModelDisplayName,
  isProviderConnected,
} from '../utils/models';
import { MarkdownView } from './MarkdownView';
import { ResizeHandle } from './ResizeHandle';

const STARBURST_FRAMES = ['·', '✢', '✳', '✶', '✻', '✽', '✶', '✳'];

function formatElapsed(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

function formatTok(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  config: CopilotConfig;
  authStatus: AuthStatus | null;
  authBusy: string | null;
  liveModels: Partial<Record<CopilotProvider, ModelOption[]>>;
  modelsLoading: boolean;
  onRefreshModels: (provider?: CopilotProvider) => Promise<void> | void;
  onSelectModel: (provider: CopilotProvider, modelId: string) => void;
  onStartChatgptOauth: () => Promise<void> | void;
  onStartOpenrouterOauth: () => Promise<void> | void;
  messages: CopilotMessage[];
  aiLog: AiLogEntry[];
  canUndoAi: boolean;
  lastAiLabel: string | null;
  busy: boolean;
  statusEvent?: CopilotStatusEvent | null;
  liveSteps?: PlanStep[];
  liveTrace?: CopilotTraceItem[];
  streamingDraft?: string;
  busyStartedAt?: number | null;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  demoScriptAvailable: boolean;
  onSendPrompt: (prompt: string, attachments: CopilotUiAttachment[]) => void;
  onClearChat: () => void;
  onRetryLast: () => void;
  onUndoAi: () => void;
  onRunDemoScript: () => void;
  onOpenFullSettings: () => void;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const AiCopilotDrawer: React.FC<AiCopilotDrawerProps> = ({
  open,
  onClose,
  config,
  authStatus,
  authBusy,
  liveModels,
  modelsLoading,
  onRefreshModels,
  onSelectModel,
  onStartChatgptOauth,
  onStartOpenrouterOauth,
  messages,
  aiLog,
  canUndoAi,
  lastAiLabel,
  busy,
  statusEvent,
  liveSteps = [],
  liveTrace = [],
  streamingDraft = '',
  busyStartedAt = null,
  width,
  onResize,
  onResetWidth,
  demoScriptAvailable,
  onSendPrompt,
  onClearChat,
  onRetryLast,
  onUndoAi,
  onRunDemoScript,
  onOpenFullSettings,
  onNotify,
}) => {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [customModelId, setCustomModelId] = useState('');
  const [activityExpanded, setActivityExpanded] = useState(false);
  const [stagedAttachments, setStagedAttachments] = useState<CopilotUiAttachment[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [processingLabel, setProcessingLabel] = useState<string | null>(null);
  const [expandedPdfGroups, setExpandedPdfGroups] = useState<Set<string>>(() => new Set());
  const [dragOver, setDragOver] = useState(false);
  const [glyphIdx, setGlyphIdx] = useState(0);
  const [verbIdx, setVerbIdx] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [expandedWorkedMsgs, setExpandedWorkedMsgs] = useState<Set<number>>(() => new Set());
  const [liveTraceOpen, setLiveTraceOpen] = useState(false);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const pickerBtnRef = useRef<HTMLButtonElement | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        pickerRef.current &&
        target &&
        !pickerRef.current.contains(target) &&
        !pickerBtnRef.current?.contains(target)
      ) {
        setPickerOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (!open) return;
    const box = scrollBoxRef.current;
    const nearBottom =
      !box || box.scrollHeight - box.scrollTop - box.clientHeight < 150;
    if (nearBottom) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, messages.length, busy, liveSteps.length, liveTrace.length, streamingDraft.length]);

  useEffect(() => {
    if (!busy) {
      setGlyphIdx(0);
      setVerbIdx(0);
      setLiveTraceOpen(false);
      return;
    }
    const reduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.reducedMotion === 'true';
    setNowMs(Date.now());
    const tClock = window.setInterval(() => setNowMs(Date.now()), 1000);
    if (reduced) {
      setGlyphIdx(2);
      return () => window.clearInterval(tClock);
    }
    const tGlyph = window.setInterval(
      () => setGlyphIdx((i) => (i + 1) % STARBURST_FRAMES.length),
      135,
    );
    const tVerb = window.setInterval(() => setVerbIdx((v) => (v + 1) % 5), 2800);
    return () => {
      window.clearInterval(tClock);
      window.clearInterval(tGlyph);
      window.clearInterval(tVerb);
    };
  }, [busy]);

  const anyRemoteConnected = useMemo(() => {
    return (['chatgpt', 'openrouter', 'gemini', 'claude', 'openai'] as CopilotProvider[]).some(
      (p) => isProviderConnected(p, authStatus),
    );
  }, [authStatus]);

  const activeConnected = isProviderConnected(config.provider, authStatus);
  const activeModelDisplay = formatModelDisplayName(
    config.provider,
    config.model,
    liveModels,
    t('copilot.modelAuto'),
  );

  const orderedProviders = useMemo(() => {
    return [...PROVIDER_ORDER].sort((a, b) => {
      if (a === config.provider && b !== config.provider) return -1;
      if (b === config.provider && a !== config.provider) return 1;
      const ca = isProviderConnected(a, authStatus) ? 1 : 0;
      const cb = isProviderConnected(b, authStatus) ? 1 : 0;
      return cb - ca;
    });
  }, [authStatus, config.provider]);

  if (!open) return null;

  const ingestFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setProcessingFiles(true);
    setProcessingLabel(null);
    try {
      const { attachments, warnings } = await processFilesToAttachments(
        files,
        stagedAttachments.filter((a) => a.kind === 'image').length,
        (info) => {
          setProcessingLabel(
            t('copilot.processingProgress', {
              name: info.fileName,
              page: info.page,
              total: info.total,
            }),
          );
        },
      );
      if (attachments.length > 0) {
        setStagedAttachments((prev) => [...prev, ...attachments]);
      }
      for (const w of warnings) {
        onNotify(w, 'info');
      }
    } finally {
      setProcessingFiles(false);
      setProcessingLabel(null);
    }
  };

  const togglePdfGroup = (key: string) => {
    setExpandedPdfGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderAttachmentGroups = (
    items: CopilotUiAttachment[],
    removable: boolean,
    scopeKey: string,
  ) => {
    const groups: Array<{ key: string; items: CopilotUiAttachment[] }> = [];
    const byKey = new Map<string, CopilotUiAttachment[]>();
    for (const att of items) {
      const key = att.group_id ?? att.id;
      let arr = byKey.get(key);
      if (!arr) {
        arr = [];
        byKey.set(key, arr);
        groups.push({ key, items: arr });
      }
      arr.push(att);
    }

    return (
      <div className="attachment-strip" style={{ paddingTop: 0 }}>
        {groups.map((grp) => {
          const first = grp.items[0]!;
          if (grp.items.length === 1 && first.kind === 'image') {
            return (
              <div key={grp.key} className="attachment-thumb" title={first.name}>
                {first.preview_url && <img src={first.preview_url} alt={first.name} />}
                <div className="attachment-thumb-label">{first.name}</div>
                {removable && (
                  <button
                    type="button"
                    className="attachment-remove-btn"
                    onClick={() =>
                      setStagedAttachments((prev) => prev.filter((item) => item.id !== first.id))
                    }
                    aria-label="Remove attachment"
                  >
                    <X size={10} />
                  </button>
                )}
              </div>
            );
          }

          const expandKey = `${scopeKey}:${grp.key}`;
          const expanded = expandedPdfGroups.has(expandKey);
          const renderedPages = grp.items.filter((a) => Boolean(a.preview_url));
          const heroThumb =
            renderedPages.find((a) => a.is_diagram_page) ?? renderedPages[0] ?? null;
          const totalPages = first.total_pages ?? grp.items.length;
          const docName = first.source_name ?? first.name;

          return (
            <div key={grp.key} className="attachment-pdf-card">
              <div className="attachment-pdf-header">
                <div className="attachment-pdf-preview">
                  {heroThumb ? (
                    <img src={heroThumb.preview_url} alt={docName} />
                  ) : (
                    <FileText size={15} color="#4F8CFF" />
                  )}
                </div>
                <div className="attachment-pdf-meta">
                  <div
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: '#F1F5F9',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={docName}
                  >
                    {docName}
                  </div>
                  <div className="mono" style={{ fontSize: 10, color: '#94A3B8' }}>
                    {t('copilot.pdfSummary', {
                      pages: totalPages,
                      images: renderedPages.length,
                    })}
                  </div>
                </div>
                {renderedPages.length > 0 && (
                  <button
                    type="button"
                    className="copilot-icon-btn"
                    onClick={() => togglePdfGroup(expandKey)}
                    aria-label="Toggle PDF pages"
                  >
                    {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                )}
                {removable && (
                  <button
                    type="button"
                    className="copilot-icon-btn"
                    onClick={() =>
                      setStagedAttachments((prev) =>
                        prev.filter((item) => (item.group_id ?? item.id) !== grp.key),
                      )
                    }
                    aria-label="Remove PDF"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              {expanded && renderedPages.length > 0 && (
                <div className="attachment-pdf-pages">
                  {renderedPages.map((pg) => (
                    <div key={pg.id} className="attachment-thumb" title={pg.name}>
                      <img src={pg.preview_url} alt={pg.name} />
                      <div className="attachment-thumb-label">
                        p.{pg.page_number ?? '?'}
                        {pg.is_diagram_page ? ' · diag' : ''}
                      </div>
                      {removable && (
                        <button
                          type="button"
                          className="attachment-remove-btn"
                          onClick={() =>
                            setStagedAttachments((prev) =>
                              prev.filter((item) => item.id !== pg.id),
                            )
                          }
                          aria-label="Remove page"
                        >
                          <X size={10} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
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

  const q = modelSearch.trim().toLowerCase();
  let lastErrorIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.is_error) {
      lastErrorIdx = i;
      break;
    }
  }

  const widthStyle = width
    ? { width, minWidth: width, maxWidth: width, position: 'relative' as const }
    : { position: 'relative' as const };

  return (
    <aside
      className="side-panel right copilot-panel"
      style={widthStyle}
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
      {onResize && onResetWidth && (
        <ResizeHandle
          side="left"
          onResize={(d) => onResize(-d)}
          onReset={onResetWidth}
          ariaLabel={t('panel.resizeHint')}
        />
      )}
      {dragOver && (
        <div className="copilot-drop-overlay">
          <FileImage size={28} color="#4F8CFF" />
          <span>{t('copilot.dropOverlay')}</span>
        </div>
      )}

      {/* Minimal Antigravity-style Header */}
      <div className="panel-header" style={{ height: 38 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span
            style={{
              width: 20,
              height: 20,
              borderRadius: 6,
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Bot size={13} color="#38BDF8" />
          </span>
          <span>{t('copilot.title')}</span>
          <span
            className={`status-dot ${activeConnected ? 'ok' : 'warn'}`}
            title={`${PROVIDER_META[config.provider].name} · ${
              activeConnected ? t('copilot.modelConnected') : t('copilot.modelNotConnected')
            }`}
          />
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            type="button"
            className="dock-btn"
            disabled={messages.length === 0 || busy}
            onClick={onClearChat}
            title={t('copilot.newChat')}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="dock-btn"
            onClick={onOpenFullSettings}
            title={t('copilot.settingsTitle')}
          >
            <SlidersHorizontal size={13} />
          </button>
          <button type="button" className="dock-btn" onClick={onClose} title={t('common.close')}>
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Chat & Activity Stream */}
      <div ref={scrollBoxRef} className="panel-scroll">
        {messages.length === 0 && !anyRemoteConnected && config.provider !== 'ollama' && (
          <div
            style={{
              margin: 'auto 0',
              padding: 16,
              borderRadius: 12,
              border: '1px solid #232938',
              background: 'rgba(13, 16, 23, 0.85)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontFamily: 'var(--font-title)', fontSize: 14, letterSpacing: '0.06em', color: '#F1F5F9' }}>
              {t('copilot.onboardingTitle')}
            </div>
            <div style={{ fontSize: 12, color: '#94A3B8', lineHeight: 1.48 }}>
              {t('copilot.onboardingSub')}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
              <button
                type="button"
                className="pill-btn primary"
                style={{ justifyContent: 'center', height: 32 }}
                disabled={authBusy === 'chatgpt'}
                onClick={() => void onStartChatgptOauth()}
              >
                <LogIn size={13} />
                <span>
                  {authBusy === 'chatgpt'
                    ? t('copilot.chatgptSigningIn')
                    : t('copilot.chatgptSignIn')}
                </span>
              </button>
              <button
                type="button"
                className="pill-btn"
                style={{ justifyContent: 'center', height: 30 }}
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
              <button
                type="button"
                className="dock-btn"
                style={{ alignSelf: 'center', fontSize: 11.5, color: '#94A3B8', width: 'auto', padding: '4px 8px' }}
                onClick={onOpenFullSettings}
              >
                {t('copilot.otherKeysLink')}
              </button>
            </div>
          </div>
        )}

        {messages.length === 0 && (anyRemoteConnected || config.provider === 'ollama') && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6 }}>
            <div style={{ color: '#94A3B8', fontSize: 12, lineHeight: 1.5 }}>
              {t('copilot.emptyHint')}
            </div>
            <div style={{ fontSize: 11.5, color: '#64748B' }}>{t('copilot.starterAttachHint')}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 2 }}>
              <button
                type="button"
                className="palette-item"
                style={{ fontSize: 12, color: '#CBD5E1' }}
                disabled={busy}
                onClick={() => submit(t('copilot.starterBpmn'))}
              >
                <Sparkles size={12} color="#38BDF8" />
                <span>{t('copilot.starterBpmn')}</span>
              </button>
              <button
                type="button"
                className="palette-item"
                style={{ fontSize: 12, color: '#CBD5E1' }}
                disabled={busy}
                onClick={() => submit(t('copilot.starterClass'))}
              >
                <Sparkles size={12} color="var(--accent-cobalt)" />
                <span>{t('copilot.starterClass')}</span>
              </button>
            </div>
          </div>
        )}

        {messages.map((m, idx) => {
          if (m.role === 'user') {
            return (
              <div key={idx} className="chat-bubble user">
                {m.attachments && m.attachments.length > 0 && (
                  <div style={{ marginBottom: 6 }}>
                    {renderAttachmentGroups(m.attachments, false, `msg_${idx}`)}
                  </div>
                )}
                {m.content}
              </div>
            );
          }

          if (m.is_error) {
            return (
              <div key={idx} className="chat-bubble error">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7 }}>
                    <AlertCircle size={14} color="#FB7185" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span style={{ flex: 1, minWidth: 0 }}>{m.content}</span>
                  </div>
                  {idx === lastErrorIdx && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="pill-btn"
                        style={{ height: 24, fontSize: 11 }}
                        onClick={() => setPickerOpen(true)}
                      >
                        <ChevronUp size={11} />
                        <span>{t('copilot.switchModelBtn')}</span>
                      </button>
                      <button
                        type="button"
                        className="pill-btn primary"
                        style={{ height: 24, fontSize: 11 }}
                        disabled={busy}
                        onClick={onRetryLast}
                      >
                        <RotateCcw size={11} />
                        <span>{t('copilot.retryBtn')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          }

          const hasMeta =
            m.duration_ms !== undefined ||
            (m.steps && m.steps.length > 0) ||
            (m.trace && m.trace.length > 0);
          const metaExpanded = expandedWorkedMsgs.has(idx);
          const workedSec = Math.max(1, Math.round((m.duration_ms ?? 1000) / 1000));

          return (
            <div key={idx} className="nb-msg-wrap">
              {hasMeta && (
                <button
                  type="button"
                  className="nb-worked-toggle"
                  onClick={() =>
                    setExpandedWorkedMsgs((prev) => {
                      const next = new Set(prev);
                      if (next.has(idx)) next.delete(idx);
                      else next.add(idx);
                      return next;
                    })
                  }
                >
                  <span>
                    {t('copilot.workedFor', { duration: formatElapsed(workedSec) })}
                  </span>
                  {metaExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              )}

              {metaExpanded && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 4 }}>
                  {m.steps && m.steps.length > 0 && (
                    <div className="nb-plan-card">
                      {m.steps.map((st, sIdx) => (
                        <div key={sIdx} className={`nb-plan-row is-${st.status}`}>
                          {st.status === 'done' ? (
                            <CheckCircle2 size={13} color="#64748B" style={{ flexShrink: 0 }} />
                          ) : st.status === 'failed' ? (
                            <AlertCircle size={13} color="#F87171" style={{ flexShrink: 0 }} />
                          ) : (
                            <Circle size={13} color="#64748B" style={{ flexShrink: 0 }} />
                          )}
                          <span>{st.title}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {m.trace && m.trace.length > 0 && (
                    <div className="nb-trace-list">
                      {m.trace.map((tr) => (
                        <div key={tr.id} className="nb-trace-item">
                          {tr.kind === 'tool' ? (
                            <Wrench size={11} color="#38BDF8" style={{ flexShrink: 0, marginTop: 2 }} />
                          ) : (
                            <Sparkles size={11} color="#94A3B8" style={{ flexShrink: 0, marginTop: 2 }} />
                          )}
                          <span>{tr.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="chat-bubble assistant is-md">
                <MarkdownView content={m.content} />
                <div className="nb-msg-footer">
                  <span className="nb-usage-meta mono">
                    {m.usage && m.usage.total_tokens > 0
                      ? `${formatTok(m.usage.total_tokens)} tok${
                          m.usage.cached_tokens > 0
                            ? ` · ${formatTok(m.usage.cached_tokens)} cached`
                            : ''
                        }`
                      : ''}
                  </span>
                  <button
                    type="button"
                    className="dock-btn"
                    style={{ width: 20, height: 20 }}
                    title={t('copilot.copyReply')}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(m.content);
                        setCopiedMsgIdx(idx);
                        window.setTimeout(() => setCopiedMsgIdx(null), 1400);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    {copiedMsgIdx === idx ? (
                      <Check size={11} color="#34D399" />
                    ) : (
                      <Copy size={11} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {busy && (() => {
          const verbs = [
            t('copilot.verb.0'),
            t('copilot.verb.1'),
            t('copilot.verb.2'),
            t('copilot.verb.3'),
            t('copilot.verb.4'),
          ];
          const livePhrase = statusEvent?.focus?.trim()
            ? statusEvent.focus.trim()
            : statusEvent?.phase === 'tool' && statusEvent.detail
              ? t('copilot.phaseTool', { detail: statusEvent.detail })
              : (statusEvent?.phase === 'streaming' || statusEvent?.phase === 'text_delta') &&
                  (statusEvent.detail === 'reply' || statusEvent.phase === 'text_delta')
                ? t('copilot.phaseReply')
                : statusEvent?.phase === 'streaming' && statusEvent.detail
                  ? t('copilot.phaseStreaming', { tool: statusEvent.detail })
                  : verbs[verbIdx]!;
          const elapsedSec = busyStartedAt
            ? Math.max(0, Math.floor((nowMs - busyStartedAt) / 1000))
            : 0;
          const liveNotes = liveTrace.filter((tr) => tr.kind === 'note');

          return (
            <div className="nb-live-block">
              {liveNotes.length > 0 && (
                <div className="nb-live-notes">
                  {liveNotes.slice(-2).map((n) => (
                    <div key={n.id} className="nb-live-note">
                      <MarkdownView content={n.text} />
                    </div>
                  ))}
                </div>
              )}

              {liveSteps.length > 0 && (
                <div className="nb-plan-card">
                  {liveSteps.map((st, sIdx) => (
                    <div
                      key={sIdx}
                      className={`nb-plan-row is-${st.status === 'in_progress' ? 'active' : st.status}`}
                    >
                      {st.status === 'done' ? (
                        <CheckCircle2 size={14} color="#64748B" style={{ flexShrink: 0 }} />
                      ) : st.status === 'in_progress' ? (
                        <span className="nb-dots-grid" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                          <span />
                        </span>
                      ) : st.status === 'failed' ? (
                        <AlertCircle size={14} color="#F87171" style={{ flexShrink: 0 }} />
                      ) : (
                        <Circle size={14} color="#64748B" style={{ flexShrink: 0 }} />
                      )}
                      <span>{st.title}</span>
                    </div>
                  ))}
                </div>
              )}

              {streamingDraft.trim().length > 0 && (
                <div className="chat-bubble assistant is-md is-streaming">
                  <MarkdownView content={streamingDraft} />
                </div>
              )}

              <div className="nodusbot-thinking">
                <button
                  type="button"
                  className="nb-status-row"
                  onClick={() => setLiveTraceOpen((o) => !o)}
                >
                  <span className="nb-starburst" aria-hidden="true">
                    {STARBURST_FRAMES[glyphIdx]}
                  </span>
                  <span className="nb-shimmer-text">{livePhrase}</span>
                  <span className="nb-status-meta mono">
                    {statusEvent && statusEvent.turn > 1
                      ? `${t('copilot.turnLabel', { turn: statusEvent.turn })} · `
                      : ''}
                    {formatElapsed(elapsedSec)}
                  </span>
                  {liveTraceOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                <div className="nb-progress-track">
                  <div className="nb-progress-bar" />
                </div>
                {liveTraceOpen && liveTrace.length > 0 && (
                  <div className="nb-trace-list" style={{ marginTop: 6 }}>
                    {liveTrace.slice(-10).map((tr) => (
                      <div key={tr.id} className="nb-trace-item">
                        {tr.kind === 'tool' ? (
                          <Wrench size={11} color="#38BDF8" style={{ flexShrink: 0, marginTop: 2 }} />
                        ) : (
                          <Sparkles size={11} color="#94A3B8" style={{ flexShrink: 0, marginTop: 2 }} />
                        )}
                        <span>{tr.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {aiLog.length > 0 && (
          <div
            style={{
              padding: '7px 9px',
              borderRadius: 8,
              background: '#0A0C11',
              border: '1px solid #232938',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <button
              type="button"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                color: '#94A3B8',
              }}
              onClick={() => setActivityExpanded((v) => !v)}
            >
              <span className="section-label" style={{ marginBottom: 0 }}>
                {t('copilot.activity')} ({aiLog.length})
              </span>
              {activityExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
            {(activityExpanded ? aiLog.slice(-16) : aiLog.slice(-4)).map((entry) => (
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
                <Check size={10} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.summary}</span>
              </div>
            ))}
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Unified Antigravity-style Composer + Upward Model Picker Popover */}
      <div className="copilot-composer-wrap">
        {pickerOpen && (
          <div ref={pickerRef} className="model-picker-popover">
            <div className="model-picker-search">
              <Search size={13} color="#64748B" />
              <input
                className="input-dark"
                style={{ border: 'none', background: 'transparent', padding: '2px 0', flex: 1 }}
                placeholder={t('copilot.searchModels')}
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                autoFocus
              />
              <button
                type="button"
                className="copilot-icon-btn"
                disabled={modelsLoading}
                onClick={() => void onRefreshModels()}
                title={t('copilot.refreshModels')}
              >
                <RefreshCw size={12} className={modelsLoading ? 'spin' : undefined} />
              </button>
            </div>

            <div className="model-picker-list">
              {orderedProviders.map((prov) => {
                const connected = isProviderConnected(prov, authStatus);
                const rawList = liveModels[prov]?.length
                  ? liveModels[prov]!
                  : FALLBACK_MODELS[prov];
                const filtered = q
                  ? rawList.filter(
                      (m) =>
                        m.label.toLowerCase().includes(q) ||
                        m.id.toLowerCase().includes(q) ||
                        PROVIDER_META[prov].name.toLowerCase().includes(q),
                    )
                  : rawList;

                if (q && filtered.length === 0) return null;

                return (
                  <div key={prov} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <div className="model-picker-group-hdr">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className={`status-dot ${connected ? 'ok' : 'warn'}`} />
                        <span>{PROVIDER_META[prov].name}</span>
                        {prov === 'chatgpt' && connected && authStatus?.chatgpt.email && (
                          <span style={{ fontWeight: 400, textTransform: 'none', color: '#64748B' }}>
                            · {authStatus.chatgpt.email}
                          </span>
                        )}
                      </span>
                      {connected ? (
                        <span style={{ color: '#34D399', fontSize: 10 }}>
                          {t('copilot.modelConnected')}
                        </span>
                      ) : prov === 'chatgpt' ? (
                        <button
                          type="button"
                          className="pill-btn"
                          style={{ height: 19, padding: '0 6px', fontSize: 10 }}
                          disabled={authBusy === 'chatgpt'}
                          onClick={() => {
                            setPickerOpen(false);
                            void onStartChatgptOauth();
                          }}
                        >
                          {t('copilot.modelSignInAction')}
                        </button>
                      ) : prov === 'openrouter' ? (
                        <button
                          type="button"
                          className="pill-btn"
                          style={{ height: 19, padding: '0 6px', fontSize: 10 }}
                          disabled={authBusy === 'openrouter'}
                          onClick={() => {
                            setPickerOpen(false);
                            void onStartOpenrouterOauth();
                          }}
                        >
                          {t('copilot.modelSignInAction')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="pill-btn"
                          style={{ height: 19, padding: '0 6px', fontSize: 10 }}
                          onClick={() => {
                            setPickerOpen(false);
                            onOpenFullSettings();
                          }}
                        >
                          API Key
                        </button>
                      )}
                    </div>

                    {filtered.slice(0, 30).map((item) => {
                      const isActive =
                        config.provider === prov &&
                        (config.model === item.id || (!config.model && rawList[0]?.id === item.id));
                      return (
                        <button
                          key={`${prov}:${item.id}`}
                          type="button"
                          className={`model-picker-item ${isActive ? 'active' : ''}`}
                          onClick={() => {
                            onSelectModel(prov, item.id);
                            setPickerOpen(false);
                          }}
                        >
                          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.label}
                          </span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                            {item.supports_vision && (
                              <span title="PDF & Image Vision">
                                <Eye size={11} color="#64748B" />
                              </span>
                            )}
                            {item.badge && (
                              <span
                                className="badge-chip"
                                style={{
                                  fontSize: 9.5,
                                  padding: '1px 5px',
                                  background: 'rgba(56, 189, 248, 0.12)',
                                  color: '#38BDF8',
                                }}
                              >
                                {item.badge}
                              </span>
                            )}
                            {isActive && <Check size={12} color="var(--accent-cobalt)" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}

              {q &&
                orderedProviders.every((prov) => {
                  const rawList = liveModels[prov]?.length
                    ? liveModels[prov]!
                    : FALLBACK_MODELS[prov];
                  return !rawList.some(
                    (m) =>
                      m.label.toLowerCase().includes(q) ||
                      m.id.toLowerCase().includes(q) ||
                      PROVIDER_META[prov].name.toLowerCase().includes(q),
                  );
                }) && (
                  <div style={{ padding: 12, textAlign: 'center', fontSize: 12, color: '#64748B' }}>
                    {t('copilot.noMatchingModels')}
                  </div>
                )}
            </div>

            <div className="model-picker-footer">
              <input
                className="input-dark mono"
                style={{ flex: 1, fontSize: 11, height: 26, padding: '2px 7px' }}
                placeholder={t('copilot.customModelPlaceholder')}
                value={customModelId}
                onChange={(e) => setCustomModelId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && customModelId.trim()) {
                    e.preventDefault();
                    onSelectModel(config.provider, customModelId.trim());
                    setCustomModelId('');
                    setPickerOpen(false);
                  }
                }}
              />
              <button
                type="button"
                className="pill-btn"
                style={{ height: 26, fontSize: 11, whiteSpace: 'nowrap' }}
                onClick={() => {
                  setPickerOpen(false);
                  onOpenFullSettings();
                }}
              >
                {t('copilot.modelManageAccounts')}
              </button>
            </div>
          </div>
        )}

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
          <div className="mono" style={{ fontSize: 11, color: '#38BDF8', marginBottom: 6 }}>
            {processingLabel ?? t('copilot.processingFiles')}
          </div>
        )}

        <div className="copilot-composer">
          {stagedAttachments.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {renderAttachmentGroups(stagedAttachments, true, 'staged')}
              <button
                type="button"
                className="pill-btn"
                style={{
                  alignSelf: 'flex-start',
                  borderColor: 'rgba(var(--accent-rgb), 0.45)',
                  color: '#93C5FD',
                  fontSize: 11,
                  height: 23,
                }}
                disabled={busy || processingFiles}
                onClick={() => submit(t('copilot.recreateModelioPrompt'))}
              >
                <Sparkles size={11} />
                <span>{t('copilot.recreateModelioChip')}</span>
              </button>
            </div>
          )}

          <textarea
            rows={2}
            className="copilot-composer-input"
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

          <div className="copilot-composer-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
              <button
                type="button"
                className="copilot-icon-btn"
                title={t('copilot.attachTitle')}
                disabled={busy || processingFiles}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={13} />
              </button>

              <button
                ref={pickerBtnRef}
                type="button"
                className="model-picker-pill"
                onClick={() => setPickerOpen((o) => !o)}
                title={`${PROVIDER_META[config.provider].name} · ${config.model || activeModelDisplay}`}
              >
                <span className={`status-dot ${activeConnected ? 'ok' : 'warn'}`} />
                <span className="model-picker-pill-label">{activeModelDisplay}</span>
                <ChevronUp size={12} style={{ flexShrink: 0, color: '#94A3B8' }} />
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              {canUndoAi && (
                <button
                  type="button"
                  className="pill-btn"
                  style={{ height: 24, padding: '0 7px', fontSize: 10.5, borderColor: '#38BDF8', color: '#38BDF8' }}
                  onClick={onUndoAi}
                  title={lastAiLabel ?? t('copilot.undoAiTitle')}
                >
                  <Undo2 size={11} />
                  <span>{t('copilot.undoAi')}</span>
                </button>
              )}

              {demoScriptAvailable && (
                <button
                  type="button"
                  className="copilot-icon-btn"
                  title={t('copilot.runDemoTitle')}
                  onClick={onRunDemoScript}
                >
                  <Play size={12} color="#34D399" />
                </button>
              )}

              <button
                type="button"
                className="copilot-send-btn"
                disabled={
                  busy ||
                  processingFiles ||
                  (!prompt.trim() && stagedAttachments.length === 0)
                }
                onClick={() => submit()}
              >
                <ArrowUp size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
