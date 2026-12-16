import React, { useState } from 'react';
import {
  Bot,
  Check,
  Play,
  Send,
  Settings,
  Undo2,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { AiLogEntry, CopilotConfig, CopilotMessage } from '../types/nodus';

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  config: CopilotConfig;
  onUpdateConfig: (next: CopilotConfig) => void;
  messages: CopilotMessage[];
  aiLog: AiLogEntry[];
  canUndoAi: boolean;
  lastAiLabel: string | null;
  busy: boolean;
  demoScriptAvailable: boolean;
  onSendPrompt: (prompt: string) => void;
  onUndoAi: () => void;
  onRunDemoScript: () => void;
  onOpenFullSettings?: () => void;
}

export const AiCopilotDrawer: React.FC<AiCopilotDrawerProps> = ({
  open,
  onClose,
  config,
  onUpdateConfig,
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
}) => {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!open) return null;

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    setPrompt('');
    onSendPrompt(trimmed);
  };

  return (
    <aside className="side-panel right">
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
            onChange={(e) =>
              onUpdateConfig({
                ...config,
                provider: e.target.value as CopilotConfig['provider'],
              })
            }
          >
            <option value="gemini">Google Gemini</option>
            <option value="claude">Anthropic Claude</option>
            <option value="openai">OpenAI</option>
            <option value="ollama">Local Ollama</option>
          </select>

          <input
            className="input-dark mono"
            placeholder={t('copilot.modelPlaceholder')}
            value={config.model}
            onChange={(e) => onUpdateConfig({ ...config, model: e.target.value })}
          />

          {config.provider !== 'ollama' ? (
            <input
              type="password"
              className="input-dark mono"
              placeholder={t('copilot.apiKeyPlaceholder')}
              value={config.api_key}
              onChange={(e) => onUpdateConfig({ ...config, api_key: e.target.value })}
            />
          ) : (
            <input
              className="input-dark mono"
              placeholder="http://127.0.0.1:11434"
              value={config.base_url ?? 'http://127.0.0.1:11434'}
              onChange={(e) => onUpdateConfig({ ...config, base_url: e.target.value })}
            />
          )}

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
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="input-dark"
            placeholder={busy ? t('copilot.inputBusy') : t('copilot.inputPlaceholder')}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
          />
          {demoScriptAvailable && (
            <button
              type="button"
              className="pill-btn"
              title={t('copilot.runDemoTitle')}
              onClick={onRunDemoScript}
            >
              <Play size={12} color="#34D399" />
            </button>
          )}
          <button
            type="button"
            className="pill-btn primary"
            disabled={busy}
            onClick={submit}
          >
            <Send size={12} />
          </button>
        </div>
      </div>
    </aside>
  );
};
