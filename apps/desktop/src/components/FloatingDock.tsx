import React, { useEffect, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Cloud,
  Columns,
  Database,
  Diamond,
  Folder,
  GitCommitHorizontal,
  Hand,
  Hexagon,
  LayoutGrid,
  Maximize2,
  MousePointer2,
  Redo2,
  Shapes,
  Sparkles,
  Square,
  StickyNote,
  Undo2,
  User,
  Wand2,
  X,
} from 'lucide-react';
import {
  ARCHI_CONCEPTS,
  ARCHI_LAYERS,
  ARCHI_LAYER_MAP,
  allowsConceptInViewpoint,
} from '../canvas/archimate';
import { useI18n } from '../i18n';
import {
  getLocalizedDockTools,
  getLocalizedPaletteSections,
  getLocalizedRelationOptions,
  getLocalizedToolHint,
} from '../i18n/palette';
import type {
  ActiveTool,
  ArchiLayer,
  ArchiViewpoint,
  DiagramKind,
  GitCommitInfo,
  RelationKind,
  ViewMode,
  WalkthroughStep,
} from '../types/nodus';
import { RelationGlyph } from './RelationGlyph';

interface FloatingDockProps {
  diagramKind: DiagramKind;
  diagramViewpoint?: ArchiViewpoint | null;
  viewMode: ViewMode;
  zenMode: boolean;
  activeTool: ActiveTool;
  connectRelationKind: RelationKind;
  canUndo: boolean;
  canRedo: boolean;
  showGhosts: boolean;
  showLabels?: boolean;
  showToolHints?: boolean;
  commits: GitCommitInfo[];
  headRef: string;
  walkthrough: WalkthroughStep[];
  zenStepIndex: number;
  laserEnabled: boolean;
  xrayStats: { incoming: number; outgoing: number; warnings: number };
  onSelectTool: (tool: ActiveTool, relKind?: RelationKind) => void;
  onUndo: () => void;
  onRedo: () => void;
  onAutoLayout: () => void;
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
  canUndo,
  canRedo,
  showGhosts,
  showLabels = true,
  showToolHints = true,
  commits,
  headRef,
  walkthrough,
  zenStepIndex,
  laserEnabled,
  xrayStats,
  onSelectTool,
  onUndo,
  onRedo,
  onAutoLayout,
  onToggleGhosts,
  onSelectCommitHead,
  onZenStep,
  onToggleLaser,
  onFitView,
  onExitZen,
}) => {
  const { locale, t } = useI18n();
  const [linksOpen, setLinksOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [archiLayerTab, setArchiLayerTab] = useState<ArchiLayer>('business');

  useEffect(() => {
    setLinksOpen(false);
    setPaletteOpen(false);
  }, [diagramKind, viewMode, zenMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLinksOpen(false);
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  if (viewMode === 'archi_matrix') {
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

  const dockTools = getLocalizedDockTools(locale, diagramKind);
  const relOptions = getLocalizedRelationOptions(locale, diagramKind);
  const paletteSections = getLocalizedPaletteSections(locale, diagramKind);
  const toolHint = getLocalizedToolHint(locale, diagramKind, activeTool, connectRelationKind);
  const lblClass = showLabels ? '' : 'no-label';

  return (
    <>
      {((showToolHints && toolHint && !linksOpen && !paletteOpen) || linksOpen || paletteOpen) && (
        <div className="sheet-anchor">
          {showToolHints && toolHint && !linksOpen && !paletteOpen && (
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
          )}

          {linksOpen && (
            <div className="palette-sheet" style={{ width: 'min(420px, calc((100% - 28px) / var(--ui-scale, 1)))', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="section-label" style={{ marginBottom: 0 }}>
                  {t('dock.connectorHeader')}
                </span>
                <button type="button" className="dock-btn" style={{ width: 22, height: 22 }} onClick={() => setLinksOpen(false)}>
                  <X size={12} />
                </button>
              </div>
              {relOptions.map((opt) => {
                const isAct = activeTool === 'connect' && connectRelationKind === opt.kind;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    className={`palette-item ${isAct ? 'active' : ''}`}
                    onClick={() => {
                      onSelectTool('connect', opt.kind);
                      setLinksOpen(false);
                    }}
                  >
                    <RelationGlyph kind={opt.kind} color={isAct ? 'var(--accent-cobalt)' : '#94A3B8'} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#F1F5F9' }}>{opt.label}</div>
                      <div style={{ fontSize: 11, color: '#94A3B8' }}>{opt.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {paletteOpen && (
            <div className="palette-sheet">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="section-label" style={{ marginBottom: 0, color: '#F1F5F9' }}>
                  {t('dock.paletteHeader', { kind: diagramKind.replace('_', ' ').toUpperCase() })}
                </span>
                <button type="button" className="dock-btn" style={{ width: 22, height: 22 }} onClick={() => setPaletteOpen(false)}>
                  <X size={12} />
                </button>
              </div>

              {diagramKind === 'archimate_view' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="archi-palette-tabs">
                    {ARCHI_LAYERS.map((l) => (
                      <button
                        key={l.layer}
                        type="button"
                        className={`archi-palette-tab ${archiLayerTab === l.layer ? 'active' : ''}`}
                        onClick={() => setArchiLayerTab(l.layer)}
                        style={
                          archiLayerTab === l.layer
                            ? { borderColor: l.accent, color: l.accent }
                            : undefined
                        }
                      >
                        <span className="archi-layer-dot" style={{ background: l.accent }} />
                        <span>{locale === 'sk' ? l.labelSk : l.labelEn}</span>
                      </button>
                    ))}
                  </div>
                  <div className="palette-grid">
                    {ARCHI_CONCEPTS.filter((c) => c.layer === archiLayerTab).map((c) => {
                      const tool: ActiveTool = `create_archi_${c.concept}`;
                      const isAct = activeTool === tool;
                      const allowed = allowsConceptInViewpoint(diagramViewpoint, c.concept);
                      const accent = ARCHI_LAYER_MAP[c.layer].accent;
                      return (
                        <button
                          key={c.concept}
                          type="button"
                          className={`palette-item ${isAct ? 'active' : ''}`}
                          style={{ opacity: allowed ? 1 : 0.44 }}
                          title={locale === 'sk' ? c.hintSk : c.hintEn}
                          onClick={() => {
                            onSelectTool(tool);
                            setPaletteOpen(false);
                          }}
                        >
                          <span className="archi-layer-dot" style={{ background: accent, width: 9, height: 9 }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: '#F1F5F9' }}>
                              {locale === 'sk' ? c.labelSk : c.labelEn}
                            </div>
                            <div
                              style={{
                                fontSize: 10.5,
                                color: '#64748B',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {locale === 'sk' ? c.hintSk : c.hintEn}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                paletteSections.map((sec) => (
                  <div key={sec.title}>
                    <div className="section-label">{sec.title}</div>
                    <div className="palette-grid">
                      {sec.items.map((item) => {
                        const isAct =
                          item.tool === 'connect'
                            ? activeTool === 'connect' && connectRelationKind === item.relationKind
                            : activeTool === item.tool;
                        return (
                          <button
                            key={`${item.tool}-${item.relationKind ?? ''}`}
                            type="button"
                            className={`palette-item ${isAct ? 'active' : ''}`}
                            onClick={() => {
                              onSelectTool(item.tool, item.relationKind);
                              setPaletteOpen(false);
                            }}
                          >
                            {item.relationKind ? (
                              <RelationGlyph kind={item.relationKind} color={isAct ? 'var(--accent-cobalt)' : '#94A3B8'} />
                            ) : (
                              renderToolIcon(item.tool, item.accent)
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: '#F1F5F9' }}>{item.label}</div>
                              <div
                                style={{
                                  fontSize: 10.5,
                                  color: '#64748B',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={item.description}
                              >
                                {item.description}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      <div className="dock-anchor">
        <div className="floating-dock">
          <button
            type="button"
            className={`dock-tool ${lblClass} ${activeTool === 'select' ? 'active' : ''}`}
            onClick={() => onSelectTool('select')}
            title={t('dock.selectTitle')}
          >
            <MousePointer2 size={14} />
            {showLabels && <span className="dock-tool-lbl">{t('dock.select')}</span>}
          </button>
          <button
            type="button"
            className={`dock-tool ${lblClass} ${activeTool === 'pan' ? 'active' : ''}`}
            onClick={() => onSelectTool('pan')}
            title={t('dock.panTitle')}
          >
            <Hand size={14} />
            {showLabels && <span className="dock-tool-lbl">{t('dock.pan')}</span>}
          </button>

          <div className="dock-sep" />

          {dockTools.map((toolItem) => (
            <button
              key={toolItem.tool}
              type="button"
              className={`dock-tool ${lblClass} ${activeTool === toolItem.tool ? 'active' : ''}`}
              onClick={() => onSelectTool(toolItem.tool)}
              title={`${toolItem.label} — ${toolItem.description}`}
            >
              {renderToolIcon(toolItem.tool, activeTool === toolItem.tool ? '#FFFFFF' : toolItem.accent)}
              {showLabels && <span className="dock-tool-lbl">{toolItem.shortLabel}</span>}
            </button>
          ))}

          <div className="dock-sep" />

          <button
            type="button"
            className={`dock-tool ${lblClass} ${activeTool === 'connect' || linksOpen ? 'active' : ''}`}
            onClick={() => {
              setPaletteOpen(false);
              setLinksOpen((o) => !o);
            }}
            title={t('dock.linksTitle')}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <RelationGlyph
                kind={connectRelationKind}
                color={activeTool === 'connect' ? '#FFFFFF' : '#94A3B8'}
              />
              <ChevronDown size={10} />
            </div>
            {showLabels && <span className="dock-tool-lbl">{t('dock.links')}</span>}
          </button>

          <button
            type="button"
            className={`dock-tool ${lblClass} ${paletteOpen ? 'active' : ''}`}
            onClick={() => {
              setLinksOpen(false);
              setPaletteOpen((o) => !o);
            }}
            title={t('dock.paletteTitle')}
          >
            <Shapes size={14} />
            {showLabels && <span className="dock-tool-lbl">{t('dock.palette')}</span>}
          </button>

          <div className="dock-sep" />

          <button type="button" className="dock-btn" disabled={!canUndo} onClick={onUndo} title={t('dock.undoTitle')}>
            <Undo2 size={14} opacity={canUndo ? 1 : 0.35} />
          </button>
          <button type="button" className="dock-btn" disabled={!canRedo} onClick={onRedo} title={t('dock.redoTitle')}>
            <Redo2 size={14} opacity={canRedo ? 1 : 0.35} />
          </button>
          <button type="button" className="dock-btn" onClick={onAutoLayout} title={t('dock.autoLayoutTitle')}>
            <LayoutGrid size={14} />
          </button>
        </div>
      </div>
    </>
  );
};

function renderToolIcon(tool: ActiveTool, color: string): React.ReactNode {
  if (tool === 'magic_connect') {
    return <Sparkles size={14} color={color} />;
  }
  if (tool === 'create_sketch_sticky') {
    return <StickyNote size={14} color={color} />;
  }
  if (tool === 'create_sketch_group') {
    return <Folder size={14} color={color} />;
  }
  switch (tool) {
    case 'create_package_node':
    case 'create_bpmn_pool':
      return <Folder size={14} color={color} />;
    case 'create_interface':
    case 'create_use_case':
    case 'create_bpmn_start':
    case 'create_bpmn_intermediate':
    case 'create_bpmn_end':
    case 'create_bpmn_boundary_error':
      return <Circle size={14} color={color} />;
    case 'create_enum':
      return <Hexagon size={14} color={color} />;
    case 'create_note':
      return <StickyNote size={14} color={color} />;
    case 'create_actor':
    case 'create_lifeline_actor':
    case 'create_ep_people':
      return <User size={14} color={color} />;
    case 'create_bpmn_gateway_xor':
    case 'create_bpmn_gateway_and':
    case 'create_bpmn_gateway_or':
      return <Diamond size={14} color={color} />;
    case 'create_bpmn_datastore':
    case 'create_lifeline_db':
      return <Database size={14} color={color} />;
    case 'create_bpmn_lane':
      return <Columns size={14} color={color} />;
    case 'create_ep_goal':
      return <Cloud size={14} color={color} />;
    case 'create_boundary':
    case 'create_fragment_alt':
    case 'create_fragment_opt':
    case 'create_fragment_loop':
    case 'create_ep_info':
    case 'create_ep_physical':
    case 'create_ep_rule':
      return <Square size={14} color={color} />;
    default:
      return <Box size={14} color={color} />;
  }
}
