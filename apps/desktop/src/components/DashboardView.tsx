import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  FilePlus2,
  FolderKanban,
  FolderOpen,
  Layers,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import nodusMarkUrl from '../assets/nodus-mark.svg';
import { useI18n } from '../i18n';
import { APP_STAGE, APP_VERSION } from '../settings/types';
import type { ProjectMode, UpdateStatus, WorkspaceSummary } from '../types/nodus';

interface DashboardViewProps {
  projects: WorkspaceSummary[];
  loading: boolean;
  activeWorkspaceDir: string | null;
  activeProjectName: string | null;
  activeProjectMode: ProjectMode | null;
  hasOpenWork: boolean;
  updateStatus: UpdateStatus;
  onResumeStudio: () => void;
  onOpenProject: (path: string) => void;
  onDeleteProject: (proj: WorkspaceSummary) => void;
  onCreateProject: (mode: ProjectMode) => void;
  onLoadShowcase: (mode: ProjectMode) => void;
  onImportArchimate: () => void;
  onOpenFolder: () => void;
  onRefresh: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onOpenUpdateModal: () => void;
}

type StudioFilter = 'all' | 'modeling' | 'archimate';

function formatRelativeTime(ms: number, locale: 'en' | 'sk'): string {
  if (!ms) return '';
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return locale === 'sk' ? 'práve teraz' : 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return locale === 'sk' ? `pred ${mins} min` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return locale === 'sk' ? `pred ${hrs} h` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return locale === 'sk' ? `pred ${days} d` : `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  projects,
  loading,
  activeWorkspaceDir,
  activeProjectName,
  activeProjectMode,
  hasOpenWork,
  updateStatus,
  onResumeStudio,
  onOpenProject,
  onDeleteProject,
  onCreateProject,
  onLoadShowcase,
  onImportArchimate,
  onOpenFolder,
  onRefresh,
  onOpenCommandPalette,
  onOpenSettings,
  onOpenUpdateModal,
}) => {
  const { locale, t } = useI18n();
  const [filter, setFilter] = useState<StudioFilter>('all');
  const [query, setQuery] = useState('');

  const umlCount = useMemo(
    () => projects.filter((p) => p.mode !== 'archimate').length,
    [projects],
  );
  const archiCount = useMemo(
    () => projects.filter((p) => p.mode === 'archimate').length,
    [projects],
  );

  const visibleProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter === 'modeling' && p.mode === 'archimate') return false;
      if (filter === 'archimate' && p.mode !== 'archimate') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.path.toLowerCase().includes(q)
      );
    });
  }, [projects, filter, query]);

  const normPath = (p: string | null) =>
    (p ?? '').replace(/\\/g, '/').toLowerCase();
  const activeNorm = normPath(activeWorkspaceDir);

  return (
    <div className="dashboard-shell">
      <header className="dashboard-topbar">
        <div className="dashboard-brand">
          <img
            src={nodusMarkUrl}
            alt="Nodus"
            width={24}
            height={24}
            style={{ display: 'block', objectFit: 'contain' }}
          />
          <span className="dashboard-wordmark">{t('dashboard.studioTitle')}</span>
          <span className="brand-beta">
            {APP_STAGE} v{APP_VERSION}
          </span>
        </div>

        <div className="dashboard-top-actions">
          {updateStatus.state === 'available' && (
            <button
              type="button"
              className="pill-btn update-ready"
              onClick={onOpenUpdateModal}
            >
              <span>{t('update.pillAvailable', { version: updateStatus.version })}</span>
            </button>
          )}
          <button type="button" className="pill-btn" onClick={onOpenCommandPalette}>
            <Search size={12} />
            <span>CMD+K</span>
          </button>
          <button type="button" className="pill-btn" onClick={onOpenSettings}>
            <Settings size={12} />
            <span>{t('topbar.settings')}</span>
          </button>
          {hasOpenWork && activeProjectName && (
            <button
              type="button"
              className="pill-btn primary"
              onClick={onResumeStudio}
              title={t('dashboard.resumeHint')}
            >
              <span>{t('dashboard.resume', { name: activeProjectName })}</span>
              {activeProjectMode && (
                <span className="mono" style={{ fontSize: 9.5, opacity: 0.85 }}>
                  · {activeProjectMode === 'archimate' ? 'ARCHI' : 'UML'}
                </span>
              )}
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      </header>

      <div className="dashboard-scroll">
        <div className="dashboard-container">
          <div className="dashboard-hero-head">
            <div>
              <h1 className="dashboard-h1">{t('dashboard.welcomeHeading')}</h1>
              <p className="dashboard-sub">{t('dashboard.welcomeSub')}</p>
            </div>
          </div>

          <section className="studio-launcher-grid">
            <div className="studio-card is-uml">
              <div className="studio-card-top">
                <div className="studio-icon-badge is-uml">
                  <FolderKanban size={20} color="#4F8CFF" />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="studio-card-eyebrow">MODELIO-INSPIRED STUDIO</div>
                  <div className="studio-card-title">{t('dashboard.umlTitle')}</div>
                </div>
              </div>
              <p className="studio-card-desc">{t('dashboard.umlDesc')}</p>
              <div className="studio-card-chips">
                <span>Class</span>
                <span>Use Case</span>
                <span>Sequence</span>
                <span>Activity</span>
                <span>State Machine</span>
                <span>Component</span>
                <span>BPMN 2.0</span>
                <span>Eriksson-Penker</span>
              </div>
              <div className="studio-card-actions">
                <button
                  type="button"
                  className="pill-btn primary"
                  onClick={() => onCreateProject('modeling')}
                >
                  <FilePlus2 size={13} />
                  <span>{t('dashboard.newUmlProject')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => onLoadShowcase('modeling')}
                >
                  <Sparkles size={13} color="#4F8CFF" />
                  <span>{t('dashboard.umlTemplate')}</span>
                </button>
              </div>
            </div>

            <div className="studio-card is-archi">
              <div className="studio-card-top">
                <div className="studio-icon-badge is-archi">
                  <Layers size={20} color="#38BDF8" />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="studio-card-eyebrow">ARCHI-INSPIRED STUDIO</div>
                  <div className="studio-card-title">{t('dashboard.archiTitle')}</div>
                </div>
              </div>
              <p className="studio-card-desc">{t('dashboard.archiDesc')}</p>
              <div className="studio-card-chips">
                <span>62 Concepts</span>
                <span>23 Viewpoints</span>
                <span>Visualiser</span>
                <span>Navigator</span>
                <span>Magic Connector</span>
                <span>Relation Matrix</span>
                <span>.archimate XML</span>
              </div>
              <div className="studio-card-actions">
                <button
                  type="button"
                  className="pill-btn active-cyan"
                  onClick={() => onCreateProject('archimate')}
                >
                  <FilePlus2 size={13} />
                  <span>{t('dashboard.newArchiProject')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={onImportArchimate}
                >
                  <Upload size={13} color="#34D399" />
                  <span>{t('dashboard.importArchi')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => onLoadShowcase('archimate')}
                >
                  <Sparkles size={13} color="#38BDF8" />
                  <span>{t('dashboard.archiTemplate')}</span>
                </button>
              </div>
            </div>
          </section>

          <section className="dashboard-library">
            <div className="dashboard-library-bar">
              <div className="seg-choice-group">
                <button
                  type="button"
                  className={`seg-choice ${filter === 'all' ? 'active' : ''}`}
                  onClick={() => setFilter('all')}
                >
                  {t('dashboard.filterAll', { count: projects.length })}
                </button>
                <button
                  type="button"
                  className={`seg-choice ${filter === 'modeling' ? 'active' : ''}`}
                  onClick={() => setFilter('modeling')}
                >
                  {t('dashboard.filterUml', { count: umlCount })}
                </button>
                <button
                  type="button"
                  className={`seg-choice ${filter === 'archimate' ? 'active' : ''}`}
                  onClick={() => setFilter('archimate')}
                >
                  {t('dashboard.filterArchi', { count: archiCount })}
                </button>
              </div>

              <div className="dashboard-library-tools">
                <div className="dashboard-search-box">
                  <Search size={12} color="#64748B" />
                  <input
                    className="dashboard-search-input"
                    placeholder={t('dashboard.searchPlaceholder')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <button type="button" className="pill-btn" onClick={onOpenFolder}>
                  <FolderOpen size={12} />
                  <span>{t('topbar.openFolder')}</span>
                </button>
                <button
                  type="button"
                  className="dock-btn"
                  onClick={onRefresh}
                  title={t('dashboard.refresh')}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} />
                </button>
              </div>
            </div>

            {visibleProjects.length === 0 ? (
              <div className="dashboard-empty">
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#CBD5E1', marginBottom: 4 }}>
                  {t('dashboard.emptyTitle')}
                </div>
                <div style={{ fontSize: 12, color: '#64748B', maxWidth: 440 }}>
                  {t('dashboard.emptyDesc')}
                </div>
              </div>
            ) : (
              <div className="project-grid">
                {visibleProjects.map((proj) => {
                  const isActive = activeNorm && activeNorm === normPath(proj.path);
                  const isArchi = proj.mode === 'archimate';
                  return (
                    <div
                      key={proj.path}
                      className={`project-card ${isArchi ? 'is-archi' : 'is-uml'} ${isActive ? 'is-current' : ''}`}
                      onClick={() => onOpenProject(proj.path)}
                    >
                      <div className="project-card-head">
                        <span className={`studio-badge ${isArchi ? 'is-archi' : 'is-uml'}`}>
                          {isArchi ? 'NODUS ARCHI' : 'NODUS UML'}
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          {isActive && (
                            <span className="project-open-tag">{t('dashboard.openTag')}</span>
                          )}
                          <button
                            type="button"
                            className="dock-btn project-del-btn"
                            title={t('dashboard.deleteProject')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteProject(proj);
                            }}
                          >
                            <Trash2 size={12} color="#F87171" />
                          </button>
                        </div>
                      </div>

                      <div className="project-card-title">{proj.name}</div>
                      <div className="project-card-desc">
                        {proj.description?.trim() || t('dashboard.noDescription')}
                      </div>

                      <div className="project-card-meta mono">
                        <span>{t('dashboard.counts', { diagrams: proj.diagram_count, elements: proj.element_count })}</span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={10} />
                          {formatRelativeTime(proj.updated_at_ms, locale)}
                        </span>
                      </div>
                      <div className="project-card-path mono" title={proj.path}>
                        {proj.path}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
