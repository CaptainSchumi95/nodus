import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FolderKanban,
  FolderOpen,
  GitCompare,
  Grid3X3,
  Home,
  LayoutTemplate,
  Network,
  Plus,
  Radar,
  Redo2,
  Search,
  Settings,
  Share,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import nodusMarkUrl from '../assets/nodus-mark.svg';
import { useI18n } from '../i18n';
import { APP_STAGE, type SettingsTab } from '../settings/types';
import type { Diagram, ProjectMode, UpdateStatus, ViewMode } from '../types/nodus';
import { diagramKindColor, renderDiagramIcon } from '../utils/diagramMeta';

export interface RecentWorkspace {
  name: string;
  path: string;
  mode?: ProjectMode;
}

interface TopBarProps {
  projectName: string;
  projectMode?: ProjectMode;
  diagrams: Diagram[];
  activeDiagramId: string | null;
  viewMode: ViewMode;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  recentWorkspaces: RecentWorkspace[];
  updateStatus: UpdateStatus;
  onGoHome: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSelectDiagram: (id: string) => void;
  onDiagramContextMenu: (diagram: Diagram, clientX: number, clientY: number) => void;
  onSelectMode: (mode: ViewMode) => void;
  onOpenNewProject: () => void;
  onOpenWorkspace: () => void;
  onImportArchimate?: () => void;
  onOpenRecentWorkspace: (path: string) => void;
  onOpenNewDiagram: () => void;
  onZoomFit: () => void;
  onOpenCommandPalette: () => void;
  onOpenExport: () => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onOpenUpdateModal: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  projectMode = 'modeling',
  diagrams,
  activeDiagramId,
  viewMode,
  zoom,
  canUndo,
  canRedo,
  recentWorkspaces,
  updateStatus,
  onGoHome,
  onUndo,
  onRedo,
  onSelectDiagram,
  onDiagramContextMenu,
  onSelectMode,
  onOpenNewProject,
  onOpenWorkspace,
  onImportArchimate,
  onOpenRecentWorkspace,
  onOpenNewDiagram,
  onZoomFit,
  onOpenCommandPalette,
  onOpenExport,
  onOpenSettings,
  onOpenUpdateModal,
}) => {
  const { t } = useI18n();
  const [projMenuOpen, setProjMenuOpen] = useState(false);
  const [tabMenuOpen, setTabMenuOpen] = useState(false);
  const [sliderDragging, setSliderDragging] = useState(false);
  const [tabScroll, setTabScroll] = useState({
    hasOverflow: false,
    canLeft: false,
    canRight: false,
    thumbPct: 100,
    thumbLeftPct: 0,
  });

  const projBtnRef = useRef<HTMLButtonElement | null>(null);
  const projMenuRef = useRef<HTMLDivElement | null>(null);
  const tabMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const tabMenuRef = useRef<HTMLDivElement | null>(null);
  const tabStripRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const syncTabScroll = useCallback(() => {
    const el = tabStripRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const hasOverflow = maxScroll > 2;
    const thumbPct = hasOverflow
      ? Math.max(14, (el.clientWidth / Math.max(1, el.scrollWidth)) * 100)
      : 100;
    const thumbLeftPct =
      hasOverflow && maxScroll > 0
        ? (el.scrollLeft / maxScroll) * (100 - thumbPct)
        : 0;
    const next = {
      hasOverflow,
      canLeft: el.scrollLeft > 2,
      canRight: el.scrollLeft < maxScroll - 2,
      thumbPct,
      thumbLeftPct,
    };
    setTabScroll((prev) =>
      prev.hasOverflow === next.hasOverflow &&
      prev.canLeft === next.canLeft &&
      prev.canRight === next.canRight &&
      Math.abs(prev.thumbPct - next.thumbPct) < 0.25 &&
      Math.abs(prev.thumbLeftPct - next.thumbLeftPct) < 0.25
        ? prev
        : next,
    );
  }, []);

  useEffect(() => {
    const el = tabStripRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => syncTabScroll());
    ro.observe(el);
    el.addEventListener('scroll', syncTabScroll, { passive: true });
    const raf = requestAnimationFrame(syncTabScroll);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener('scroll', syncTabScroll);
    };
  }, [syncTabScroll]);

  const diagramSig = diagrams.map((d) => `${d.id}:${d.name}`).join('|');
  useEffect(() => {
    const raf = requestAnimationFrame(syncTabScroll);
    return () => cancelAnimationFrame(raf);
  }, [diagramSig, syncTabScroll]);

  useEffect(() => {
    if (!activeDiagramId || !tabStripRef.current) return;
    const btn = tabStripRef.current.querySelector<HTMLElement>(
      `[data-diagram-id="${CSS.escape(activeDiagramId)}"]`,
    );
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [activeDiagramId]);

  useEffect(() => {
    if (!projMenuOpen && !tabMenuOpen) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        projMenuOpen &&
        projMenuRef.current &&
        target &&
        !projMenuRef.current.contains(target) &&
        !projBtnRef.current?.contains(target)
      ) {
        setProjMenuOpen(false);
      }
      if (
        tabMenuOpen &&
        tabMenuRef.current &&
        target &&
        !tabMenuRef.current.contains(target) &&
        !tabMenuBtnRef.current?.contains(target)
      ) {
        setTabMenuOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setProjMenuOpen(false);
        setTabMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [projMenuOpen, tabMenuOpen]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const strip = tabStripRef.current;
    const track = trackRef.current;
    if (!strip || !track) return;
    const rect = track.getBoundingClientRect();
    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    if (rect.width <= 0 || maxScroll <= 0) return;
    const ratio = (e.clientX - rect.left) / rect.width;
    const halfThumb = (tabScroll.thumbPct / 100) * 0.5;
    const norm = Math.max(0, Math.min(1, (ratio - halfThumb) / Math.max(0.05, 1 - tabScroll.thumbPct / 100)));
    strip.scrollLeft = norm * maxScroll;
  };

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const strip = tabStripRef.current;
    const track = trackRef.current;
    if (!strip || !track) return;
    const thumbEl = e.currentTarget;
    thumbEl.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startScroll = strip.scrollLeft;
    const maxScroll = Math.max(1, strip.scrollWidth - strip.clientWidth);
    const trackWidth = track.getBoundingClientRect().width;
    const usablePx = Math.max(1, trackWidth * (1 - tabScroll.thumbPct / 100));
    setSliderDragging(true);

    const onMove = (ev: PointerEvent) => {
      const deltaRatio = (ev.clientX - startX) / usablePx;
      strip.scrollLeft = Math.max(0, Math.min(maxScroll, startScroll + deltaRatio * maxScroll));
    };

    const finish = (ev: PointerEvent) => {
      try {
        thumbEl.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
      setSliderDragging(false);
      thumbEl.removeEventListener('pointermove', onMove);
      thumbEl.removeEventListener('pointerup', finish);
      thumbEl.removeEventListener('pointercancel', finish);
    };

    thumbEl.addEventListener('pointermove', onMove);
    thumbEl.addEventListener('pointerup', finish);
    thumbEl.addEventListener('pointercancel', finish);
  };

  const isCrowded = diagrams.length >= 6;
  const scrollPct = Math.round(
    (tabScroll.thumbLeftPct / Math.max(1, 100 - tabScroll.thumbPct)) * 100,
  );

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <button
            type="button"
            className="brand-btn"
            onClick={onGoHome}
            title={t('topbar.goHome')}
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

          <span className={`studio-badge ${projectMode === 'archimate' ? 'is-archi' : 'is-uml'}`}>
            {projectMode === 'archimate' ? 'ARCHI' : 'UML'}
          </span>

          <button
            ref={projBtnRef}
            type="button"
            className="pill-btn"
            style={{ height: 22, padding: '0 7px', fontSize: 11 }}
            onClick={() => setProjMenuOpen((o) => !o)}
            title={t('topbar.projectMenuTitle')}
          >
            <span style={{ maxWidth: 112, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {projectName}
            </span>
            <ChevronDown size={11} />
          </button>

          <div className="topbar-undo-group">
            <button
              type="button"
              className="dock-btn"
              style={{ width: 24, height: 24 }}
              disabled={!canUndo}
              onClick={onUndo}
              title={t('dock.undoTitle')}
            >
              <Undo2 size={13} opacity={canUndo ? 1 : 0.32} />
            </button>
            <button
              type="button"
              className="dock-btn"
              style={{ width: 24, height: 24 }}
              disabled={!canRedo}
              onClick={onRedo}
              title={t('dock.redoTitle')}
            >
              <Redo2 size={13} opacity={canRedo ? 1 : 0.32} />
            </button>
          </div>
        </div>

        <div className="tab-strip-wrap">
          {tabScroll.canLeft && (
            <button
              type="button"
              className="tab-scroll-btn"
              onClick={() => tabStripRef.current?.scrollBy({ left: -180, behavior: 'smooth' })}
              title={t('topbar.scrollTabsLeft')}
              aria-label={t('topbar.scrollTabsLeft')}
            >
              <ChevronLeft size={13} />
            </button>
          )}

          <div
            className={`tab-strip-viewport ${tabScroll.canLeft ? 'fade-left' : ''} ${tabScroll.canRight ? 'fade-right' : ''}`}
          >
            <div
              ref={tabStripRef}
              className={`tab-strip ${isCrowded ? 'is-crowded' : ''}`}
              onWheel={(e) => {
                const el = e.currentTarget;
                if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.preventDefault();
                  el.scrollBy({ left: e.deltaY, behavior: 'auto' });
                }
              }}
            >
              {diagrams.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  data-diagram-id={d.id}
                  className={`tab-btn ${viewMode === 'diagram' && activeDiagramId === d.id ? 'active' : ''}`}
                  style={{ '--tab-accent': diagramKindColor(d.kind) } as React.CSSProperties}
                  onClick={() => {
                    onSelectDiagram(d.id);
                    onSelectMode('diagram');
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onDiagramContextMenu(d, e.clientX, e.clientY);
                  }}
                  title={`${d.name} · ${d.kind.replace('_', ' ').toUpperCase()} — ${t('topbar.diagramTabTitle')}`}
                >
                  {renderDiagramIcon(d.kind, 12)}
                  <span className="tab-label">{d.name}</span>
                </button>
              ))}
            </div>

            {tabScroll.hasOverflow && (
              <div
                ref={trackRef}
                role="scrollbar"
                aria-orientation="horizontal"
                aria-label={t('topbar.tabSliderAria')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Number.isFinite(scrollPct) ? scrollPct : 0}
                className={`tab-slider-track ${sliderDragging ? 'dragging' : ''}`}
                onPointerDown={handleTrackPointerDown}
              >
                <div
                  className={`tab-slider-thumb ${sliderDragging ? 'dragging' : ''}`}
                  style={{
                    width: `${tabScroll.thumbPct}%`,
                    left: `${tabScroll.thumbLeftPct}%`,
                  }}
                  onPointerDown={handleThumbPointerDown}
                />
              </div>
            )}
          </div>

          {tabScroll.canRight && (
            <button
              type="button"
              className="tab-scroll-btn"
              onClick={() => tabStripRef.current?.scrollBy({ left: 180, behavior: 'smooth' })}
              title={t('topbar.scrollTabsRight')}
              aria-label={t('topbar.scrollTabsRight')}
            >
              <ChevronRight size={13} />
            </button>
          )}

          {tabScroll.hasOverflow && (
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <button
                ref={tabMenuBtnRef}
                type="button"
                className="tab-overflow-btn"
                onClick={() => setTabMenuOpen((o) => !o)}
                title={t('topbar.allDiagrams', { count: diagrams.length })}
              >
                <ChevronDown size={12} />
                <span className="mono">{diagrams.length}</span>
              </button>

              {tabMenuOpen && (
                <div
                  ref={tabMenuRef}
                  className="context-menu"
                  style={{
                    position: 'absolute',
                    top: 32,
                    right: 0,
                    width: 248,
                    maxHeight: 320,
                    overflowY: 'auto',
                  }}
                >
                  <div className="section-label" style={{ padding: '4px 8px' }}>
                    {t('topbar.allDiagrams', { count: diagrams.length })}
                  </div>
                  {diagrams.map((d) => {
                    const isAct = viewMode === 'diagram' && activeDiagramId === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        className="context-item"
                        onClick={() => {
                          setTabMenuOpen(false);
                          onSelectDiagram(d.id);
                          onSelectMode('diagram');
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flex: 1 }}>
                          {renderDiagramIcon(d.kind, 13)}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {d.name}
                          </span>
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                          <span className="mono" style={{ fontSize: 10, color: '#64748B' }}>
                            {d.nodes.length}
                          </span>
                          {isAct && <Check size={12} color="var(--accent-cobalt)" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="tab-add-btn"
            title={t('topbar.newDiagramBtn')}
            onClick={onOpenNewDiagram}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {projMenuOpen && (
        <div
          ref={projMenuRef}
          className="context-menu"
          style={{ top: 44, left: 10, width: 254 }}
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
          {projectMode === 'archimate' && onImportArchimate && (
            <button
              type="button"
              className="context-item"
              onClick={() => {
                setProjMenuOpen(false);
                onImportArchimate();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Upload size={13} color="#34D399" />
                <span>{t('archi.importFile')}</span>
              </span>
            </button>
          )}
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onGoHome();
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Home size={13} color="#38BDF8" />
              <span>{t('topbar.backDashboard')}</span>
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
              onOpenSettings('project');
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FolderKanban size={13} color="#38BDF8" />
              <span>{t('topbar.projectSettings')}</span>
            </span>
          </button>
          <button
            type="button"
            className="context-item"
            onClick={() => {
              setProjMenuOpen(false);
              onOpenSettings('general');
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

        {viewMode === 'archi_matrix' && (
          <button
            type="button"
            className="pill-btn active-cyan"
            onClick={() => onSelectMode('diagram')}
          >
            <Grid3X3 size={12} />
            <span>{t('archi.matrixBtn')}</span>
            <X size={11} />
          </button>
        )}

        {viewMode === 'archi_visualiser' && (
          <button
            type="button"
            className="pill-btn active-cyan"
            onClick={() => onSelectMode('diagram')}
          >
            <Network size={12} />
            <span>{t('visualiser.pill')}</span>
            <X size={11} />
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
            <X size={11} />
          </button>
        )}

        {viewMode === 'git_diff' && (
          <button
            type="button"
            className="pill-btn active-amber"
            onClick={() => onSelectMode('diagram')}
          >
            <GitCompare size={12} />
            <span>{t('topbar.gitDiffActive')}</span>
            <X size={11} />
          </button>
        )}

        <button type="button" className="pill-btn mono" onClick={onZoomFit} title={t('topbar.zoomFitTitle')}>
          {Math.round(zoom * 100)}%
        </button>

        <button type="button" className="pill-btn" onClick={onOpenCommandPalette}>
          <Search size={11} />
          <span>CMD+K</span>
        </button>

        <button type="button" className="pill-btn primary" onClick={onOpenExport}>
          <Share size={12} />
          <span>{t('topbar.export')}</span>
        </button>
      </div>
    </header>
  );
};
