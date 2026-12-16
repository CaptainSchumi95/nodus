import React from 'react';
import { Copy, Server, X } from 'lucide-react';
import { useI18n } from '../i18n';
import type { AiLogEntry } from '../types/nodus';

interface McpPopoverProps {
  open: boolean;
  mcpPort: number;
  aiLog: AiLogEntry[];
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onClose: () => void;
}

export const McpPopover: React.FC<McpPopoverProps> = ({
  open,
  mcpPort,
  aiLog,
  onNotify,
  onClose,
}) => {
  const { t } = useI18n();
  if (!open) return null;

  const snippet = JSON.stringify(
    {
      mcpServers: {
        nodus: {
          command: 'nodus',
          args: ['mcp', '--rpc-url', `http://127.0.0.1:${mcpPort}`],
        },
      },
    },
    null,
    2,
  );

  const copySnippet = async () => {
    await navigator.clipboard.writeText(snippet);
    onNotify(t('mcp.copiedConfig'), 'success');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(500px, calc(92vw / var(--ui-scale, 1)))' }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Server size={14} color="#34D399" />
            <span>{t('mcp.title', { port: mcpPort })}</span>
          </span>
          <button type="button" className="dock-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="panel-scroll" style={{ padding: 14, gap: 12 }}>
          <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
            <div className="section-label">{t('mcp.endpoints')}</div>
            <div className="mono" style={{ fontSize: 11.5, color: '#34D399' }}>
              POST http://127.0.0.1:{mcpPort}/mcp
            </div>
            <div className="mono" style={{ fontSize: 11.5, color: '#38BDF8', marginTop: 2 }}>
              GET  http://127.0.0.1:{mcpPort}/sse
            </div>
          </div>

          <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span className="section-label" style={{ marginBottom: 0 }}>{t('mcp.clientConfig')}</span>
              <button type="button" className="pill-btn" onClick={copySnippet}>
                <Copy size={11} />
                <span>{t('mcp.copyJson')}</span>
              </button>
            </div>
            <pre className="mono" style={{ margin: 0, fontSize: 11, color: '#CBD5E1', background: '#080A0F', padding: 8, borderRadius: 6, overflow: 'auto' }}>
              {snippet}
            </pre>
          </div>

          <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
            <div className="section-label">{t('mcp.recentLogs', { count: aiLog.length })}</div>
            {aiLog.length === 0 ? (
              <div style={{ fontSize: 11.5, color: '#64748B' }}>{t('mcp.noLogs')}</div>
            ) : (
              aiLog.slice(-6).map((item) => (
                <div key={item.id} className="mono" style={{ fontSize: 11, color: item.status === 'ok' ? '#34D399' : '#F87171', padding: '2px 0' }}>
                  [{item.status}] {item.summary}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
