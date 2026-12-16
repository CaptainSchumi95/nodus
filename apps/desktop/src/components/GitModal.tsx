import React, { useState } from 'react';
import { GitBranch, GitCommitHorizontal, UploadCloud, X } from 'lucide-react';
import { useI18n } from '../i18n';
import type { GitStatusReport } from '../types/nodus';

interface GitModalProps {
  open: boolean;
  gitStatus: GitStatusReport | null;
  branches: string[];
  onInit: () => void;
  onCommit: (message: string) => void;
  onCheckout: (branch: string, createIfMissing: boolean) => void;
  onPushOrPublish: (repoName: string | null, isPrivate: boolean) => void;
  onOpenVisualDiff: () => void;
  onClose: () => void;
}

export const GitModal: React.FC<GitModalProps> = ({
  open,
  gitStatus,
  branches,
  onInit,
  onCommit,
  onCheckout,
  onPushOrPublish,
  onOpenVisualDiff,
  onClose,
}) => {
  const { t } = useI18n();
  const [commitMsg, setCommitMsg] = useState('chore: update architecture model');
  const [newBranch, setNewBranch] = useState('');
  const [repoName, setRepoName] = useState('nodus-architecture');
  const [isPrivate, setIsPrivate] = useState(true);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="panel-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <GitBranch size={14} color="var(--accent-cobalt)" />
            <span>{t('git.title')}</span>
          </span>
          <button type="button" className="dock-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="panel-scroll" style={{ padding: 14, gap: 12 }}>
          {!gitStatus?.initialized ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
              <span style={{ color: '#94A3B8' }}>{t('git.notInit')}</span>
              <button type="button" className="pill-btn primary" onClick={onInit}>
                {t('git.initBtn')}
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
                <div>
                  <div className="section-label">{t('git.currentBranch')}</div>
                  <div className="mono" style={{ fontSize: 13, color: '#F1F5F9' }}>
                    {gitStatus.branch}{' '}
                    <span style={{ color: gitStatus.dirty_count > 0 ? '#F59E0B' : '#34D399' }}>
                      {t('git.changedCount', { count: gitStatus.dirty_count })}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => {
                    onClose();
                    onOpenVisualDiff();
                  }}
                >
                  {t('git.openVisualDiff')}
                </button>
              </div>

              {gitStatus.files.length > 0 && (
                <div style={{ maxHeight: 110, overflowY: 'auto', padding: 8, borderRadius: 8, border: '1px solid #232938', background: '#080A0F' }}>
                  {gitStatus.files.map((f) => (
                    <div key={f.path} className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '2px 0' }}>
                      <span style={{ color: '#CBD5E1' }}>{f.path}</span>
                      <span style={{ color: f.status === 'A' ? '#34D399' : f.status === 'D' ? '#F87171' : '#F59E0B' }}>
                        {f.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
                <div className="section-label">{t('git.commitChanges')}</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input-dark"
                    value={commitMsg}
                    onChange={(e) => setCommitMsg(e.target.value)}
                    placeholder={t('git.commitPlaceholder')}
                  />
                  <button
                    type="button"
                    className="pill-btn primary"
                    onClick={() => {
                      if (commitMsg.trim()) onCommit(commitMsg.trim());
                    }}
                  >
                    <GitCommitHorizontal size={12} />
                    <span>{t('git.commitBtn')}</span>
                  </button>
                </div>
              </div>

              <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
                <div className="section-label">{t('git.branches')}</div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                  {branches.map((b) => (
                    <button
                      key={b}
                      type="button"
                      className={`pill-btn mono ${b === gitStatus.branch ? 'active-cobalt' : ''}`}
                      onClick={() => onCheckout(b, false)}
                    >
                      {b}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input-dark mono"
                    placeholder={t('git.branchPlaceholder')}
                    value={newBranch}
                    onChange={(e) => setNewBranch(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      if (newBranch.trim()) {
                        onCheckout(newBranch.trim(), true);
                        setNewBranch('');
                      }
                    }}
                  >
                    {t('git.createSwitch')}
                  </button>
                </div>
              </div>

              <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017' }}>
                <div className="section-label">{t('git.remote')}</div>
                {!gitStatus.has_remote && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                    <input
                      className="input-dark mono"
                      value={repoName}
                      onChange={(e) => setRepoName(e.target.value)}
                      placeholder={t('git.repoPlaceholder')}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, whiteSpace: 'nowrap', color: '#94A3B8' }}>
                      <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
                      {t('git.private')}
                    </label>
                  </div>
                )}
                <button
                  type="button"
                  className="pill-btn primary"
                  onClick={() => onPushOrPublish(gitStatus.has_remote ? null : repoName, isPrivate)}
                >
                  <UploadCloud size={12} />
                  <span>{gitStatus.has_remote ? t('git.pushOrigin') : t('git.publishGithub')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
