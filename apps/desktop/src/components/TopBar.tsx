import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  Code2,
  Download,
  FilePlus2,
  FolderOpen,
  GitBranch,
  LayoutTemplate,
  Plus,
  Radar,
  RotateCcw,
  Search,
  Settings,
  Share,
} from 'lucide-react';
import nodusMarkUrl from '../assets/nodus-mark.svg';
import { useI18n } from '../i18n';
import { APP_STAGE } from '../settings/types';
import type { Diagram, GitStatusReport, UpdateStatus, ViewMode } from '../types/nodus';

export interface RecentWorkspace {
  name: string;
  path: string;
}

interface TopBarProps {
  projectName: string;
  diagrams: Diagram[];
  activeDiagramId: string | null;
  viewMode: ViewMode;
  dslSplit: boolean;
  canDslSplit: boolean;
  zoom: number;
  mcpPort: number;
  gitStatus: GitStatusReport | null;
  copilotOpen: boolean;
  recentWorkspaces: RecentWorkspace[];
  updateStatus: UpdateStatus;
  onSelectDiagram: (id: string) => void;
  onDiagramContextMenu: (diagram: Diagram, clientX: number, clientY: number) => void;
  onSelectMode: (mode: ViewMode) => void;
  onOpenNewProject: () => void;
  onOpenWorkspace: () => void;
  onOpenRecentWorkspace: (path: string) => void;
  onResetShowcase: () => void;
  onOpenNewDiagram: () => void;
  onToggleDslSplit: () => void;
  onZoomFit: () => void;
  onOpenCommandPalette: () => void;
  onToggleCopilot: () => void;
  onOpenExport: () => void;
  onOpenGitModal: () => void;
  onOpenMcpPopover: () => void;
  onOpenSettings: () => void;
  onOpenUpdateModal: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  diagrams,
  activeDiagramId,
  viewMode,
  dslSplit,
  canDslSplit,
  zoom,
  mcpPort,
  gitStatus,
  copilotOpen,
  recentWorkspaces,
  updateStatus,
  onSelectDiagram,
  onDiagramContextMenu,
  onSelectMode,
  onOpenNewProject,
  onOpenWorkspace,
  onOpenRecentWorkspace,
  onResetShowcase,
  onOpenNewDiagram,
  onToggleDslSplit,
  onZoomFit,
  onOpenCommandPalette,
  onToggleCopilot,
  onOpenExport,
  onOpenGitModal,
  onOpenMcpPopover,
  onOpenSettings,
  onOpenUpdateModal,
}) => {
  const { t } = useI18n();
  const [projMenuOpen, setProjMenuOpen] = useState(false);
  const projBtnRef = useRef<HTMLButtonElement | null>(null);
  const projMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!projMenuOpen) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        projMenuRef.current &&
        target &&
        !projMenuRef.current.contains(target) &&
        !projBtnRef.current?.contains(target)
      ) {
        setProjMenuOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setProjMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [projMenuOpen]);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <button
            type="button"
            className="brand-btn"
            onClick={onOpenSettings}
            title={t('topbar.openSettings')}
          >
            <img
              src={nodusMarkUrl}
              alt="Nodus"
              width={20}
              height={20}
              style={{ display: 'block', objectFit: 'contain' }}
            />
            <span className="brand-wordmark">NODUS</span>
            <span className="brand-beta">{APP_STAGE}</span>
          </button>

          <button
            ref={projBtnRef}
            type="button"
            className="pill-btn"
            style={{ height: 22, padding: '0 7px', fontSize: 11 }}
            onClick={() => setProjMenuOpen((o) => !o)}
            title={t('topbar.projectMenuTitle')}
          >
            <span style={{ maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {projectName}
            </span>
            <ChevronDown size={11} />
          </button>
        </div>

        {diagrams.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`tab-btn ${viewMode === 'diagram' && activeDiagramId === d.id ? 'active' : ''}`}
            onClick={() => {
              onSelectDiagram(d.id);
              onSelectMode('diagram');
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              onDiagramContextMenu(d, e.clientX, e.clientY);
            }}
            title={t('topbar.diagramTabTitle')}
          >
            {d.name.toUpperCase()}
          </button>
        ))}

        <button
          type="button"
          className={`tab-btn ${viewMode === 'xray' ? 'active' : ''}`}
          onClick={() => onSelectMode(viewMode === 'xray' ? 'diagram' : 'xray')}
        >
          XRAY_MAP
        </button>

        <button
          type="button"
          className={`tab-btn ${viewMode === 'git_diff' ? 'active' : ''}`}
          onClick={() => onSelectMode(viewMode === 'git_diff' ? 'diagram' : 'git_diff')}
        >
          GIT_DIFF
        </button>

        <button
          type="button"
          className="tab-btn"
          title={t('topbar.newDiagramBtn')}
          onClick={onOpenNewDiagram}
        >
          <Plus size={14} />
        </button>
      </div>

      {projMenuOpen && (
        <div
          ref={projMenuRef}
          className="context-menu"
          style={{ top: 42, left: 10, width: 254 }}
        >
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onOpenNewProject();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FilePlus2 size={13} color="var(--accent-cobalt)" />
              <span>{t('topbar.newProject')}</span>
            </span>
            <span className="kbd">{t('common.empty')}</span>
          </button>
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onOpenWorkspace();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderOpen size={13} color="#94A3B8" />
              <span>{t('topbar.openFolder')}</span>
            </span>
          </button>
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onOpenNewDiagram();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <LayoutTemplate size={13} color="#38BDF8" />
              <span>{t('topbar.newDiagramWizard')}</span>
            </span>
          </button>

          {recentWorkspaces.length > 0 && (
            <>
              <div className="context-sep" />
              <div className="section-label" style={{ padding: '2px 8px' }}>
                {t('topbar.recentProjects')}
              </div>
              {recentWorkspaces.slice(0, 5).map((rw) => (
                <button
                  key={rw.path}
                  type="button"
                  className="context-item"
                  onClick={() => {
                    setProjMenuOpen(false);
                    onOpenRecentWorkspace(rw.path);
                  }}
                  title={rw.path}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {rw.name}
                  </span>
                </button>
              ))}
            </>
          )}

          <div className="context-sep" />
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onResetShowcase();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <RotateCcw size={13} color="#34D399" />
              <span>{t('topbar.openShowcase')}</span>
            </span>
          </button>
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onOpenSettings();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Settings size={13} color="var(--accent-cobalt)" />
              <span>{t('topbar.settings')}</span>
            </span>
            <span className="kbd">CTRL+,</span>
          </button>
        </div>
      )}

      <div className="topbar-right">
        {updateStatus.state === 'available' && (
          <button
            type="button"
            className="pill-btn update-ready"
            onClick={onOpenUpdateModal}
            title={t('update.pillTitle')}
          >
            <Download size={12} />
            <span>{t('update.pillAvailable', { version: updateStatus.version })}</span>
          </button>
        )}
        {updateStatus.state === 'downloading' && (
          <button
            type="button"
            className="pill-btn active-cyan mono"
            onClick={onOpenUpdateModal}
            title={t('update.downloading', { version: updateStatus.version })}
          >
            <span>
              ↓{' '}
              {updateStatus.total && updateStatus.total > 0
                ? `${Math.min(100, Math.round((updateStatus.downloaded / updateStatus.total) * 100))}%`
                : '...'}
            </span>
          </button>
        )}
        {updateStatus.state === 'installing' && (
          <button type="button" className="pill-btn update-ready" onClick={onOpenUpdateModal}>
            <span>...</span>
          </button>
        )}

        <button type="button" className="pill-btn" onClick={onOpenMcpPopover} title={t('topbar.mcpTitle')}>
          <span className="dot-live" />
          <span className="mono">MCP :{mcpPort}</span>
        </button>

        <button type="button" className="pill-btn" onClick={onOpenGitModal} title={t('topbar.gitTitle')}>
          <GitBranch size={12} />
          <span className="mono">
            {gitStatus?.initialized ? gitStatus.branch : t('topbar.gitInit')}
            {gitStatus && gitStatus.dirty_count > 0 ? ` +${gitStatus.dirty_count}` : ''}
          </span>
          <span style={{ color: 'var(--accent-cobalt)', marginLeft: 2 }}>{t('topbar.gitPush')}</span>
        </button>

        {canDslSplit && (
          <button
            type="button"
            className={`pill-btn ${dslSplit ? 'active-cobalt' : ''}`}
            onClick={onToggleDslSplit}
            title={t('topbar.dslSplitTitle')}
          >
            <Code2 size={12} />
            <span>{t('topbar.dslSplit')}</span>
          </button>
        )}

        {viewMode === 'xray' && (
          <button
            type="button"
            className="pill-btn active-cyan"
            onClick={() => onSelectMode('diagram')}
          >
            <Radar size={12} />
            <span>{t('topbar.xrayActive')}</span>
          </button>
        )}

        <button type="button" className="pill-btn mono" onClick={onZoomFit} title={t('topbar.zoomFitTitle')}>
          {Math.round(zoom * 100)}%
        </button>

        <button type="button" className="pill-btn" onClick={onOpenCommandPalette}>
          <Search size={11} />
          <span>CMD+K</span>
        </button>

        <button
          type="button"
          className={`pill-btn ${copilotOpen ? 'active-cyan' : ''}`}
          onClick={onToggleCopilot}
          title={t('topbar.copilotTitle')}
        >
          <Bot size={12} />
          <span>{t('topbar.ai')}</span>
        </button>

        <button
          type="button"
          className="pill-btn"
          onClick={onOpenSettings}
          title={t('topbar.openSettings')}
        >
          <Settings size={13} />
        </button>

        <button type="button" className="pill-btn primary" onClick={onOpenExport}>
          <Share size={12} />
          <span>{t('topbar.export')}</span>
        </button>
      </div>
    </header>
  );
};
