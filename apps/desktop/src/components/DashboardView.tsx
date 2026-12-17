import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  FolderKanban,
  FolderOpen,
  Layers,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Terminal,
  Trash2,
  Upload,
  X,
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

type NavSection = 'all' | 'modeling' | 'archimate' | 'samples';

function formatRelativeTime(ms: number, locale: 'en' | 'sk'): string {
  if (!ms) return '—';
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
  const [section, setSection] = useState<NavSection>('all');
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
      if (section === 'modeling' && p.mode === 'archimate') return false;
      if (section === 'archimate' && p.mode !== 'archimate') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.path.toLowerCase().includes(q)
      );
    });
  }, [projects, section, query]);

  const normPath = (p: string | null) => (p ?? '').replace(/\\/g, '/').toLowerCase();
  const activeNorm = normPath(activeWorkspaceDir);

  const sectionTitle =
    section === 'modeling'
      ? t('dashboard.umlTitle')
      : section === 'archimate'
        ? t('dashboard.archiTitle')
        : section === 'samples'
          ? t('dashboard.navSamples')
          : t('dashboard.navAll');

  return (
    <div className="ide-home">
      <aside className="ide-sidebar">
        <div className="ide-sidebar-brand">
          <img
            src={nodusMarkUrl}
            alt="Nodus"
            width={18}
            height={18}
            style={{ display: 'block', objectFit: 'contain' }}
          />
          <span className="ide-brand-name">NODUS</span>
          <span className="ide-brand-ver mono">
            v{APP_VERSION} {APP_STAGE.toLowerCase()}
          </span>
        </div>

        <div className="ide-nav">
          <div className="ide-nav-label">{t('dashboard.navWorkspaces')}</div>
          <button
            type="button"
            className={`ide-nav-item ${section === 'all' ? 'active' : ''}`}
            onClick={() => setSection('all')}
          >
            <LayoutGrid size={14} />
            <span className="ide-nav-txt">{t('dashboard.navAll')}</span>
            <span className="ide-nav-count mono">{projects.length}</span>
          </button>
          <button
            type="button"
            className={`ide-nav-item ${section === 'modeling' ? 'active' : ''}`}
            onClick={() => setSection('modeling')}
          >
            <FolderKanban size={14} />
            <span className="ide-nav-txt">{t('dashboard.umlTitle')}</span>
            <span className="ide-nav-count mono">{umlCount}</span>
          </button>
          <button
            type="button"
            className={`ide-nav-item ${section === 'archimate' ? 'active' : ''}`}
            onClick={() => setSection('archimate')}
          >
            <Layers size={14} />
            <span className="ide-nav-txt">{t('dashboard.archiTitle')}</span>
            <span className="ide-nav-count mono">{archiCount}</span>
          </button>

          <div className="ide-nav-divider" />
          <div className="ide-nav-label">{t('dashboard.navResources')}</div>
          <button
            type="button"
            className={`ide-nav-item ${section === 'samples' ? 'active' : ''}`}
            onClick={() => setSection('samples')}
          >
            <FolderOpen size={14} />
            <span className="ide-nav-txt">{t('dashboard.navSamples')}</span>
          </button>
        </div>

        <div className="ide-sidebar-footer">
          {updateStatus.state === 'available' && (
            <button
              type="button"
              className="ide-footer-btn is-update"
              onClick={onOpenUpdateModal}
            >
              <span>{t('update.pillAvailable', { version: updateStatus.version })}</span>
            </button>
          )}
          <button type="button" className="ide-footer-btn" onClick={onOpenSettings}>
            <Settings size={13} />
            <span>{t('topbar.settings')}</span>
          </button>
          <button type="button" className="ide-footer-btn" onClick={onOpenCommandPalette}>
            <Terminal size={13} />
            <span>{t('topbar.cmdPaletteLabel')}</span>
            <span className="kbd" style={{ marginLeft: 'auto' }}>Ctrl+K</span>
          </button>
        </div>
      </aside>

      <main className="ide-main">
        <header className="ide-header">
          <div className="ide-header-title-wrap">
            <h1 className="ide-header-title">{sectionTitle}</h1>
            {section !== 'samples' && (
              <span className="ide-header-count mono">{visibleProjects.length}</span>
            )}
          </div>

          <div className="ide-header-actions">
            {section !== 'samples' && (
              <>
                <div className="ide-search">
                  <Search size={12} color="#64748B" />
                  <input
                    className="ide-search-input"
                    placeholder={t('dashboard.searchPlaceholder')}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      className="dock-btn"
                      style={{ width: 18, height: 18 }}
                      onClick={() => setQuery('')}
                      title={t('dashboard.clearSearch')}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="dock-btn"
                  onClick={onRefresh}
                  title={t('dashboard.refresh')}
                >
                  <RefreshCw size={13} className={loading ? 'spin' : ''} />
                </button>
              </>
            )}

            {section === 'modeling' ? (
              <button
                type="button"
                className="pill-btn primary"
                onClick={() => onCreateProject('modeling')}
              >
                <Plus size={13} />
                <span>{t('dashboard.newUmlProject')}</span>
              </button>
            ) : section === 'archimate' ? (
              <>
                <button
                  type="button"
                  className="pill-btn active-cyan"
                  onClick={() => onCreateProject('archimate')}
                >
                  <Plus size={13} />
                  <span>{t('dashboard.newArchiProject')}</span>
                </button>
                <button type="button" className="pill-btn" onClick={onImportArchimate}>
                  <Upload size={12} />
                  <span>{t('dashboard.importArchi')}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="pill-btn primary"
                  onClick={() => onCreateProject('modeling')}
                >
                  <Plus size={13} />
                  <span>{t('dashboard.newUmlShort')}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => onCreateProject('archimate')}
                >
                  <Plus size={13} />
                  <span>{t('dashboard.newArchiShort')}</span>
                </button>
              </>
            )}

            <button type="button" className="pill-btn" onClick={onOpenFolder}>
              <FolderOpen size={12} />
              <span>{t('topbar.openFolder')}</span>
            </button>
          </div>
        </header>

        <div className="ide-content">
          {hasOpenWork && activeProjectName && (
            <div
              className={`ide-session-bar ${activeProjectMode === 'archimate' ? 'is-archi' : 'is-uml'}`}
            >
              <div className="ide-session-left">
                <span className="ide-session-kicker mono">{t('dashboard.activeSession')}</span>
                <span className="ide-session-name">{activeProjectName}</span>
                <span className={`studio-badge ${activeProjectMode === 'archimate' ? 'archi' : 'uml'}`}>
                  {activeProjectMode === 'archimate' ? t('dashboard.archiTag') : t('dashboard.umlTag')}
                </span>
              </div>
              <button
                type="button"
                className="pill-btn primary"
                onClick={onResumeStudio}
                title={t('dashboard.resumeHint')}
              >
                <span>{t('dashboard.continue')}</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {section === 'samples' ? (
            <div className="ide-resource-groups">
              <section className="ide-group">
                <div className="ide-group-head">{t('dashboard.samplesHeading')}</div>
                <div className="ide-table">
                  <div className="ide-res-row">
                    <div className="ide-res-info">
                      <div className="ide-res-title-line">
                        <span className="ide-res-title">E-Commerce Order Platform</span>
                        <span className="studio-badge uml">{t('dashboard.umlTag')}</span>
                      </div>
                      <div className="ide-res-desc">{t('dashboard.umlDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => onLoadShowcase('modeling')}
                    >
                      <span>{t('dashboard.openSample')}</span>
                      <ChevronRight size={13} />
                    </button>
                  </div>

                  <div className="ide-res-row">
                    <div className="ide-res-info">
                      <div className="ide-res-title-line">
                        <span className="ide-res-title">ArchiBank Digital Platform</span>
                        <span className="studio-badge archi">{t('dashboard.archiTag')}</span>
                      </div>
                      <div className="ide-res-desc">{t('dashboard.archiDesc')}</div>
                    </div>
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => onLoadShowcase('archimate')}
                    >
                      <span>{t('dashboard.openSample')}</span>
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              </section>

              <section className="ide-group">
                <div className="ide-group-head">{t('dashboard.importHeading')}</div>
                <div className="ide-table">
                  <div className="ide-res-row">
                    <div className="ide-res-info">
                      <div className="ide-res-title-line">
                        <span className="ide-res-title">{t('dashboard.importArchi')}</span>
                        <span className="studio-badge archi">.archimate / .xml</span>
                      </div>
                      <div className="ide-res-desc">{t('archi.modeArchimateDesc')}</div>
                    </div>
                    <button type="button" className="pill-btn" onClick={onImportArchimate}>
                      <Upload size={12} />
                      <span>{t('dashboard.browseFile')}</span>
                    </button>
                  </div>

                  <div className="ide-res-row">
                    <div className="ide-res-info">
                      <div className="ide-res-title-line">
                        <span className="ide-res-title">{t('topbar.openFolder')}</span>
                        <span className="studio-badge uml">nodus.toml</span>
                      </div>
                      <div className="ide-res-desc">{t('dashboard.noDescription')}</div>
                    </div>
                    <button type="button" className="pill-btn" onClick={onOpenFolder}>
                      <FolderOpen size={12} />
                      <span>{t('dashboard.browseFolder')}</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          ) : visibleProjects.length === 0 ? (
            <div className="ide-empty">
              <div className="ide-empty-title">{t('dashboard.emptyTitle')}</div>
              <div className="ide-empty-desc">{t('dashboard.emptyDesc')}</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                {query ? (
                  <button type="button" className="pill-btn" onClick={() => setQuery('')}>
                    {t('dashboard.clearSearch')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="pill-btn primary"
                      onClick={() =>
                        onCreateProject(section === 'archimate' ? 'archimate' : 'modeling')
                      }
                    >
                      <Plus size={13} />
                      <span>
                        {section === 'archimate'
                          ? t('dashboard.newArchiProject')
                          : t('dashboard.newUmlProject')}
                      </span>
                    </button>
                    <button type="button" className="pill-btn" onClick={onOpenFolder}>
                      <FolderOpen size={12} />
                      <span>{t('topbar.openFolder')}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="ide-table">
              <div className="ide-table-head">
                <div>{t('dashboard.colProject')}</div>
                <div>{t('dashboard.colStudio')}</div>
                <div>{t('dashboard.colContent')}</div>
                <div>{t('dashboard.colModified')}</div>
                <div />
              </div>

              {visibleProjects.map((proj) => {
                const isActive = activeNorm && activeNorm === normPath(proj.path);
                const isArchi = proj.mode === 'archimate';
                return (
                  <div
                    key={proj.path}
                    className={`ide-table-row ${isActive ? 'is-current' : ''}`}
                    onClick={() => onOpenProject(proj.path)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenProject(proj.path);
                      }
                    }}
                  >
                    <div className="ide-cell-project">
                      <div className="ide-proj-name-row">
                        {isActive && (
                          <span className="ide-active-dot" title={t('dashboard.openTag')} />
                        )}
                        <span className="ide-proj-name">{proj.name}</span>
                      </div>
                      <div className="ide-proj-sub mono" title={proj.path}>
                        {proj.description?.trim() ? `${proj.description.trim()} · ${proj.path}` : proj.path}
                      </div>
                    </div>

                    <div>
                      <span className={`studio-badge ${isArchi ? 'archi' : 'uml'}`}>
                        {isArchi ? t('dashboard.archiTag') : t('dashboard.umlTag')}
                      </span>
                    </div>

                    <div className="ide-cell-mono mono">
                      {t('dashboard.counts', {
                        diagrams: proj.diagram_count,
                        elements: proj.element_count,
                      })}
                    </div>

                    <div className="ide-cell-mono mono">
                      {formatRelativeTime(proj.updated_at_ms, locale)}
                    </div>

                    <div className="ide-cell-actions">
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
                      <ChevronRight size={14} className="ide-row-arrow" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
