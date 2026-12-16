import React from 'react';
import { Check, Download, RefreshCw, Sparkles, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { APP_VERSION } from '../settings/types';
import type { UpdateStatus } from '../types/nodus';

interface UpdateModalProps {
  open: boolean;
  status: UpdateStatus;
  onCheck: () => void;
  onInstall: () => void;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  status,
  onCheck,
  onInstall,
  onClose,
}) => {
  const { t } = useI18n();
  if (!open) return null;

  const isInstalling = status.state === 'installing';
  const isDownloading = status.state === 'downloading';
  const isBusy = status.state === 'checking' || isDownloading || isInstalling;

  const pct =
    isDownloading && status.total && status.total > 0
      ? Math.min(100, Math.round((status.downloaded / status.total) * 100))
      : null;

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        if (!isInstalling) onClose();
      }}
    >
      <div
        className="modal-card"
        style={{ width: 'min(520px, calc(92vw / var(--ui-scale, 1)))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-header" style={{ height: 42 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Download size={14} color="#34D399" />
            <span>{t('update.modalTitle')}</span>
          </span>
          {!isInstalling && (
            <button type="button" className="dock-btn" onClick={onClose} title={t('common.close')}>
              <X size={14} />
            </button>
          )}
        </div>

        <div className="panel-scroll" style={{ padding: 16, gap: 12 }}>
          {status.state === 'available' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge-chip" style={{ background: '#0D1017', border: '1px solid #2A3244', color: '#94A3B8' }}>
                    v{status.currentVersion}
                  </span>
                  <span style={{ color: '#64748B' }}>→</span>
                  <span className="badge-chip" style={{ background: 'rgba(52, 211, 153, 0.16)', border: '1px solid rgba(52, 211, 153, 0.45)', color: '#34D399' }}>
                    <Sparkles size={11} />
                    v{status.version}
                  </span>
                </div>
                {status.date && (
                  <span className="mono" style={{ fontSize: 11, color: '#64748B' }}>
                    {status.date.slice(0, 10)}
                  </span>
                )}
              </div>

              <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.5 }}>
                {t('update.readyDesc', { version: status.version })}
              </div>

              {status.body && status.body.trim() && (
                <div
                  style={{
                    maxHeight: 200,
                    overflow: 'auto',
                    padding: 10,
                    borderRadius: 8,
                    border: '1px solid #232938',
                    background: '#080A0F',
                    fontSize: 12,
                    color: '#CBD5E1',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {status.body.trim()}
                </div>
              )}

              <div style={{ fontSize: 11.5, color: '#64748B', lineHeight: 1.45 }}>
                {t('update.inPlaceHint')}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
                <button type="button" className="pill-btn" onClick={onClose}>
                  <span>{t('update.laterBtn')}</span>
                </button>
                <button type="button" className="pill-btn primary" onClick={onInstall}>
                  <Download size={12} />
                  <span>{t('update.installRestartBtn')}</span>
                </button>
              </div>
            </>
          )}

          {isDownloading && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12.5 }}>
                <span style={{ color: '#F1F5F9', fontWeight: 600 }}>
                  {t('update.downloading', { version: status.version })}
                </span>
                <span className="mono" style={{ color: '#38BDF8', fontSize: 11.5 }}>
                  {status.total && status.total > 0
                    ? `${formatMb(status.downloaded)} MB / ${formatMb(status.total)} MB (${pct ?? 0}%)`
                    : `${formatMb(status.downloaded)} MB`}
                </span>
              </div>
              <div className="update-progress-track">
                <div
                  className={`update-progress-fill ${pct === null ? 'indeterminate' : ''}`}
                  style={{ width: pct !== null ? `${pct}%` : '45%' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" className="pill-btn" onClick={onClose}>
                  <span>{t('common.close')}</span>
                </button>
              </div>
            </>
          )}

          {isInstalling && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid rgba(52, 211, 153, 0.4)',
                  background: 'rgba(52, 211, 153, 0.08)',
                  color: '#34D399',
                  fontSize: 12.5,
                  lineHeight: 1.5,
                }}
              >
                {t('update.installing', { version: status.version })}
              </div>
              <div className="update-progress-track">
                <div className="update-progress-fill" style={{ width: '100%' }} />
              </div>
            </div>
          )}

          {(status.state === 'idle' ||
            status.state === 'checking' ||
            status.state === 'up_to_date' ||
            status.state === 'error') && (
            <>
              <div
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid #232938',
                  background: '#080A0F',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                {status.state === 'up_to_date' ? (
                  <Check size={16} color="#34D399" />
                ) : (
                  <RefreshCw size={15} color={status.state === 'error' ? '#FB7185' : '#38BDF8'} />
                )}
                <div style={{ fontSize: 12.5, color: status.state === 'error' ? '#FB7185' : '#E2E8F0', lineHeight: 1.45 }}>
                  {status.state === 'checking'
                    ? t('update.checking')
                    : status.state === 'up_to_date'
                      ? t('update.upToDateMsg', { version: APP_VERSION })
                      : status.state === 'error'
                        ? status.message
                        : t('update.idleMsg', { version: APP_VERSION })}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="pill-btn" onClick={onClose}>
                  <span>{t('common.close')}</span>
                </button>
                <button type="button" className="pill-btn primary" disabled={isBusy} onClick={onCheck}>
                  <RefreshCw size={12} />
                  <span>{t('update.checkAgainBtn')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
