import React, { useEffect, useState } from 'react';
import { FolderOpen, FilePlus2, Layers, Sparkles, Upload, X } from 'lucide-react';
import * as bridge from '../api/bridge';
import { useI18n } from '../i18n';
import type { DiagramKind, ProjectMode } from '../types/nodus';

interface NewProjectModalProps {
  open: boolean;
  defaultMode?: ProjectMode;
  onCreated: (
    name: string,
    path: string | null,
    description: string,
    showcase: boolean,
    initialDiagram: DiagramKind | null,
    mode: ProjectMode,
  ) => void;
  onImportArchimate?: () => void;
  onClose: () => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  defaultMode = 'modeling',
  onCreated,
  onImportArchimate,
  onClose,
}) => {
  const { t } = useI18n();
  const [name, setName] = useState(t('newProject.defaultName'));
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<ProjectMode>(defaultMode);
  const [template, setTemplate] = useState<'empty' | 'showcase'>('empty');
  const [initialDiagram, setInitialDiagram] = useState<DiagramKind | 'none'>(
    defaultMode === 'archimate' ? 'archimate_view' : 'class',
  );
  const [customPath, setCustomPath] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(t('newProject.defaultName'));
      setDescription('');
      setMode(defaultMode);
      setTemplate('empty');
      setInitialDiagram(defaultMode === 'archimate' ? 'archimate_view' : 'class');
      setCustomPath(null);
    }
  }, [open, defaultMode, t]);

  if (!open) return null;

  const handleModeChange = (nextMode: ProjectMode) => {
    setMode(nextMode);
    setInitialDiagram(nextMode === 'archimate' ? 'archimate_view' : 'class');
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim() || t('newProject.defaultName');
    onCreated(
      trimmed,
      customPath,
      description.trim(),
      template === 'showcase',
      template === 'showcase' ? null : initialDiagram === 'none' ? null : initialDiagram,
      mode,
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-card" style={{ width: 'min(540px, calc(92vw / var(--ui-scale, 1)))' }} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="panel-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <FilePlus2 size={14} color="var(--accent-cobalt)" />
            <span>{t('newProject.title')}</span>
          </span>
          <button type="button" className="dock-btn" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div className="panel-scroll" style={{ padding: 14, gap: 12 }}>
          <div>
            <div className="section-label">{t('newProject.name')}</div>
            <input
              autoFocus
              className="input-dark"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('newProject.namePlaceholder')}
            />
          </div>

          <div>
            <div className="section-label">{t('newProject.description')}</div>
            <textarea
              className="input-dark"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('newProject.descPlaceholder')}
            />
          </div>

          <div>
            <div className="section-label">{t('archi.studioMode')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                className={`studio-mode-card ${mode === 'modeling' ? 'active' : ''}`}
                onClick={() => handleModeChange('modeling')}
              >
                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#F1F5F9', marginBottom: 2 }}>
                  {t('archi.modeModeling')}
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8', lineHeight: 1.35 }}>
                  {t('archi.modeModelingDesc')}
                </div>
              </button>
              <button
                type="button"
                className={`studio-mode-card ${mode === 'archimate' ? 'active-cyan' : ''}`}
                onClick={() => handleModeChange('archimate')}
              >
                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#38BDF8', marginBottom: 2, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Layers size={12} />
                  <span>{t('archi.modeArchimate')}</span>
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8', lineHeight: 1.35 }}>
                  {t('archi.modeArchimateDesc')}
                </div>
              </button>
            </div>
          </div>

          <div>
            <div className="section-label">{t('newProject.template')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                onClick={() => setTemplate('empty')}
                style={{
                  textAlign: 'left',
                  padding: 10,
                  borderRadius: 8,
                  border: `1px solid ${template === 'empty' ? 'var(--accent-cobalt)' : '#232938'}`,
                  background: template === 'empty' ? 'rgba(var(--accent-rgb), 0.12)' : '#0D1017',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#F1F5F9', marginBottom: 3 }}>
                  {t('newProject.emptyTitle')}
                </div>
                <div style={{ fontSize: 11.5, color: '#94A3B8', lineHeight: 1.35 }}>
                  {t('newProject.emptyDesc')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTemplate('showcase')}
                style={{
                  textAlign: 'left',
                  padding: 10,
                  borderRadius: 8,
                  border: `1px solid ${template === 'showcase' ? '#38BDF8' : '#232938'}`,
                  background: template === 'showcase' ? 'rgba(56, 189, 248, 0.12)' : '#0D1017',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 12.5, color: '#F1F5F9', marginBottom: 3, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Sparkles size={12} color="#38BDF8" />
                  <span>{mode === 'archimate' ? t('archi.showcaseTitle') : t('newProject.showcaseTitle')}</span>
                </div>
                <div style={{ fontSize: 11.5, color: '#94A3B8', lineHeight: 1.35 }}>
                  {mode === 'archimate' ? t('archi.showcaseDesc') : t('newProject.showcaseDesc')}
                </div>
              </button>
            </div>
          </div>

          {template === 'empty' && (
            <div>
              <div className="section-label">{t('newProject.initialDiagram')}</div>
              <select
                className="input-dark"
                value={initialDiagram}
                onChange={(e) => setInitialDiagram(e.target.value as DiagramKind | 'none')}
              >
                <option value="none">{t('newProject.initialNone')}</option>
                {mode === 'archimate' ? (
                  <>
                    <option value="archimate_view">{t('archi.initialView')}</option>
                    <option value="archimate_sketch">{t('archi.initialSketch')}</option>
                  </>
                ) : (
                  <>
                    <option value="class">{t('newProject.initialClass')}</option>
                    <option value="use_case">{t('newProject.initialUseCase')}</option>
                    <option value="sequence">{t('newProject.initialSequence')}</option>
                    <option value="activity">{t('newProject.initialActivity')}</option>
                    <option value="state_machine">{t('newProject.initialStateMachine')}</option>
                    <option value="component">{t('newProject.initialComponent')}</option>
                    <option value="bpmn">{t('newProject.initialBpmn')}</option>
                    <option value="eriksson_penker">{t('newProject.initialEp')}</option>
                  </>
                )}
              </select>
            </div>
          )}

          <div>
            <div className="section-label">{t('newProject.folder')}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div
                className="input-dark mono"
                style={{ flex: 1, color: customPath ? '#F1F5F9' : '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {customPath ?? t('newProject.defaultFolder')}
              </div>
              <button
                type="button"
                className="pill-btn"
                onClick={async () => {
                  const picked = await bridge.pickWorkspaceFolder().catch(() => null);
                  if (picked) setCustomPath(picked);
                }}
              >
                <FolderOpen size={12} />
                <span>{t('newProject.choose')}</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 6, borderTop: '1px solid #232938' }}>
            <div>
              {onImportArchimate && (
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => {
                    onClose();
                    onImportArchimate();
                  }}
                >
                  <Upload size={12} color="#34D399" />
                  <span>{t('archi.importFile')}</span>
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="pill-btn" onClick={onClose}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="pill-btn primary">
                {t('newProject.submit')}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
