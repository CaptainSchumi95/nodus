import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  GitCommitHorizontal,
  LayoutGrid,
  Maximize2,
  Palette,
  Shapes,
  Wand2,
  X,
} from 'lucide-react';
import { ARCHI_VIEWPOINTS } from '../canvas/archimate';
import { useI18n } from '../i18n';
import { getLocalizedToolHint } from '../i18n/palette';
import { useSettings } from '../settings/context';
import type {
  ActiveTool,
  ArchiViewpoint,
  DiagramKind,
  GitCommitInfo,
  RelationKind,
  ViewMode,
  WalkthroughStep,
} from '../types/nodus';

interface FloatingDockProps {
  diagramKind: DiagramKind;
  diagramViewpoint?: ArchiViewpoint | null;
  viewMode: ViewMode;
  zenMode: boolean;
  activeTool: ActiveTool;
  connectRelationKind: RelationKind;
  paletteOpen: boolean;
  showLabels?: boolean;
  showToolHints?: boolean;
  commits: GitCommitInfo[];
  headRef: string;
  walkthrough: WalkthroughStep[];
  zenStepIndex: number;
  laserEnabled: boolean;
  xrayStats: { incoming: number; outgoing: number; warnings: number };
  onSelectTool: (tool: ActiveTool, relKind?: RelationKind) => void;
  onTogglePalette: () => void;
  onChangeViewpoint?: (vp: ArchiViewpoint | null) => void;
  onAutoLayout: () => void;
  showGhosts: boolean;
  onToggleGhosts: () => void;
  onSelectCommitHead: (refStr: string) => void;
  onZenStep: (delta: number) => void;
  onToggleLaser: () => void;
  onFitView: () => void;
  onExitZen: () => void;
}

export const FloatingDock: React.FC<FloatingDockProps> = ({
  diagramKind,
  diagramViewpoint,
  viewMode,
  zenMode,
  activeTool,
  connectRelationKind,
  paletteOpen,
  showLabels = true,
  showToolHints = true,
  commits,
  headRef,
  walkthrough,
  zenStepIndex,
  laserEnabled,
  xrayStats,
  onSelectTool,
  onTogglePalette,
  onChangeViewpoint,
  onAutoLayout,
  showGhosts,
  onToggleGhosts,
  onSelectCommitHead,
  onZenStep,
  onToggleLaser,
  onFitView,
  onExitZen,
}) => {
  const { locale, t } = useI18n();
  const { settings, updateSettings } = useSettings();

  if (zenMode) {
    const total = Math.max(1, walkthrough.length);
    return (
      <div className="dock-anchor">
        <div className="floating-dock" style={{ gap: 8, padding: '0 12px' }}>
          <button type="button" className="dock-btn" onClick={() => onZenStep(-1)} title={t('dock.prevStep')}>
            <ChevronLeft size={15} />
          </button>
          <span className="mono" style={{ fontSize: 12, color: '#F1F5F9' }}>
            {String(zenStepIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
          </span>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
            {Array.from({ length: total }).map((_, idx) => (
              <span
                key={idx}
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 99,
                  background: idx === zenStepIndex ? 'var(--accent-cobalt)' : '#334155',
                }}
              />
            ))}
          </div>
          <button type="button" className="dock-btn" onClick={() => onZenStep(1)} title={t('dock.nextStep')}>
            <ChevronRight size={15} />
          </button>
          <div className="dock-sep" />
          <button
            type="button"
            className={`dock-btn ${laserEnabled ? 'active' : ''}`}
            onClick={onToggleLaser}
            title={t('dock.laserTitle')}
          >
            <Wand2 size={14} />
          </button>
          <button type="button" className="dock-btn" onClick={onFitView} title={t('dock.fitTitle')}>
            <Maximize2 size={14} />
          </button>
          <button type="button" className="pill-btn" onClick={onExitZen}>
            {t('dock.exitZen')}
          </button>
        </div>
      </div>
    );
  }

  if (viewMode === 'xray') {
    return (
      <div className="dock-anchor">
        <div className="floating-dock" style={{ padding: '0 16px', gap: 14, fontSize: 11.5 }}>
          <span style={{ color: '#94A3B8', fontWeight: 700, letterSpacing: '0.06em' }}>
            {t('dock.xrayFocus')}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#38BDF8' }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: '#38BDF8' }} />
            {t('dock.incoming', { count: xrayStats.incoming })}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--accent-cobalt)' }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: 'var(--accent-cobalt)' }} />
            {t('dock.outgoing', { count: xrayStats.outgoing })}
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#F87171' }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: '#F87171' }} />
            {t('dock.warnings', { count: xrayStats.warnings })}
          </span>
        </div>
      </div>
    );
  }

  if (viewMode === 'archi_matrix' || viewMode === 'archi_visualiser') {
    return null;
  }

  if (viewMode === 'git_diff') {
    const recent = [...commits].slice(0, 4).reverse();
    return (
      <div className="dock-anchor">
        <div className="floating-dock" style={{ padding: '0 14px', gap: 10 }}>
          {recent.map((c) => {
            const isActive = headRef === c.hash || (headRef === 'HEAD' && c.hash === commits[0]?.hash);
            return (
              <button
                key={c.hash}
                type="button"
                className={`pill-btn mono ${isActive ? 'active-cobalt' : ''}`}
                onClick={() => onSelectCommitHead(c.hash)}
                title={c.message}
              >
                <GitCommitHorizontal size={12} />
                <span>{c.short_hash}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`pill-btn mono ${headRef === 'WORKDIR' ? 'active-cobalt' : ''}`}
            onClick={() => onSelectCommitHead('WORKDIR')}
          >
            WORKDIR
          </button>
          <div className="dock-sep" />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#CBD5E1', cursor: 'pointer' }}>
            <input type="checkbox" checked={showGhosts} onChange={onToggleGhosts} />
            {t('dock.showGhosts')}
          </label>
        </div>
      </div>
    );
  }

  const toolHint = getLocalizedToolHint(locale, diagramKind, activeTool, connectRelationKind);
  const lblClass = showLabels ? '' : 'no-label';
  const isArchi = diagramKind === 'archimate_view' || diagramKind === 'archimate_sketch';

  return (
    <>
      {showToolHints && toolHint && (
        <div className="sheet-anchor">
          <div className="tool-hint-pill">
            <span className="mono" style={{ color: '#38BDF8' }}>
              {toolHint}
            </span>
            <button
              type="button"
              className="dock-btn"
              style={{ width: 18, height: 18 }}
              onClick={() => onSelectTool('select')}
              title={t('dock.cancelTool')}
            >
              <X size={11} />
            </button>
          </div>
        </div>
      )}

      <div className="dock-anchor">
        <div className="floating-dock">
          <button
            type="button"
            className={`dock-tool ${lblClass} ${paletteOpen ? 'active' : ''}`}
            onClick={onTogglePalette}
            title={t('dock.paletteTitle')}
          >
            <Shapes size={14} />
            {showLabels && <span className="dock-tool-lbl">{t('dock.palette')}</span>}
          </button>

          <button
            type="button"
            className={`dock-tool ${lblClass}`}
            onClick={onFitView}
            title={t('dock.fitTitle')}
          >
            <Maximize2 size={14} />
            {showLabels && <span className="dock-tool-lbl">{t('dock.fitBtn')}</span>}
          </button>

          <button
            type="button"
            className={`dock-tool ${lblClass}`}
            onClick={onAutoLayout}
            title={t('dock.autoLayoutTitle')}
          >
            <LayoutGrid size={14} />
            {showLabels && <span className="dock-tool-lbl">{t('dock.layoutBtn')}</span>}
          </button>

          {isArchi && diagramKind === 'archimate_view' && onChangeViewpoint && (
            <>
              <div className="dock-sep" />
              <select
                className="dock-select"
                value={diagramViewpoint ?? 'total'}
                onChange={(e) => onChangeViewpoint((e.target.value || null) as ArchiViewpoint | null)}
                title={t('archi.viewpoint')}
              >
                {ARCHI_VIEWPOINTS.map((vp) => (
                  <option key={vp.id} value={vp.id}>
                    {locale === 'sk' ? vp.labelSk : vp.labelEn}
                  </option>
                ))}
              </select>
            </>
          )}

          {isArchi && (
            <button
              type="button"
              className={`dock-tool ${lblClass} ${settings.archimateColorStyle === 'archi_classic' ? 'active' : ''}`}
              onClick={() =>
                updateSettings({
                  archimateColorStyle:
                    settings.archimateColorStyle === 'archi_classic' ? 'nodus_dark' : 'archi_classic',
                })
              }
              title={t('settings.appearance.archiStyleDesc')}
            >
              <Palette size={13} />
              {showLabels && (
                <span className="dock-tool-lbl">
                  {settings.archimateColorStyle === 'archi_classic'
                    ? t('settings.appearance.archiClassic')
                    : t('settings.appearance.archiNodusDark')}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </>
  );
};
