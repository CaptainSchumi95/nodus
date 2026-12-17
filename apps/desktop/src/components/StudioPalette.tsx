import React, { useMemo, useState } from 'react';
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
  Hand,
  Hexagon,
  MousePointer2,
  Search,
  Sparkles,
  Square,
  StickyNote,
  User,
} from 'lucide-react';
import {
  ARCHI_CONCEPTS,
  ARCHI_LAYERS,
  ARCHI_RELATIONS,
  allowsConceptInViewpoint,
} from '../canvas/archimate';
import { useI18n } from '../i18n';
import { getLocalizedPaletteSections } from '../i18n/palette';
import type {
  ActiveTool,
  ArchiConcept,
  ArchiLayer,
  ArchiRelationKind,
  ArchiViewpoint,
  DiagramKind,
  RelationKind,
} from '../types/nodus';
import { ArchiConceptIcon } from './ArchiConceptIcon';
import { RelationGlyph } from './RelationGlyph';

export type PaletteHoverHint =
  | { kind: 'concept'; concept: ArchiConcept }
  | { kind: 'relation'; relation: ArchiRelationKind }
  | null;

interface StudioPaletteProps {
  side: 'left' | 'right';
  open: boolean;
  diagramKind: DiagramKind;
  diagramViewpoint?: ArchiViewpoint | null;
  activeTool: ActiveTool;
  connectRelationKind: RelationKind;
  onSelectTool: (tool: ActiveTool, relKind?: RelationKind) => void;
  onToggleOpen: () => void;
  onHoverHint?: (hint: PaletteHoverHint) => void;
}

export const StudioPalette: React.FC<StudioPaletteProps> = ({
  side,
  open,
  diagramKind,
  diagramViewpoint,
  activeTool,
  connectRelationKind,
  onSelectTool,
  onToggleOpen,
  onHoverHint,
}) => {
  const { locale, t } = useI18n();
  const isArchi = diagramKind === 'archimate_view' || diagramKind === 'archimate_sketch';
  const [filter, setFilter] = useState('');
  const [hideFilteredOut, setHideFilteredOut] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(['strategy', 'physical', 'implementation', 'other']),
  );

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const sections = useMemo(
    () => (isArchi ? [] : getLocalizedPaletteSections(locale, diagramKind)),
    [isArchi, locale, diagramKind],
  );

  const q = filter.trim().toLowerCase();

  if (!open) {
    return (
      <div className={`studio-palette-collapsed ${side}`}>
        <button
          type="button"
          className="dock-btn"
          onClick={onToggleOpen}
          title={t('palette.expand')}
        >
          {side === 'left' ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
        <span className="studio-palette-vert">{t('palette.title')}</span>
      </div>
    );
  }

  return (
    <aside className={`studio-palette ${side}`}>
      <div className="panel-header" style={{ height: 34, padding: '0 8px' }}>
        <span style={{ fontSize: 10.5, letterSpacing: '0.07em' }}>
          {isArchi ? t('palette.archiTitle') : t('palette.umlTitle')}
        </span>
        <button
          type="button"
          className="dock-btn"
          style={{ width: 22, height: 22 }}
          onClick={onToggleOpen}
          title={t('palette.collapse')}
        >
          {side === 'left' ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
        </button>
      </div>

      {/* Primary Pointer & Pan Controls */}
      <div className="studio-palette-core">
        <button
          type="button"
          className={`palette-mini-btn ${activeTool === 'select' ? 'active' : ''}`}
          onClick={() => onSelectTool('select')}
          title={t('dock.selectTitle')}
        >
          <MousePointer2 size={13} />
          <span>{t('dock.select')}</span>
        </button>
        <button
          type="button"
          className={`palette-mini-btn ${activeTool === 'pan' ? 'active' : ''}`}
          onClick={() => onSelectTool('pan')}
          title={t('dock.panTitle')}
        >
          <Hand size={13} />
          <span>{t('dock.pan')}</span>
        </button>
        {isArchi && (
          <button
            type="button"
            className={`palette-mini-btn span-2 magic ${activeTool === 'magic_connect' ? 'active' : ''}`}
            onClick={() => onSelectTool('magic_connect')}
            title={t('archi.magicTitle')}
          >
            <Sparkles size={13} color={activeTool === 'magic_connect' ? '#FFFFFF' : '#38BDF8'} />
            <span>Magic Connector</span>
          </button>
        )}
      </div>

      {isArchi && (
        <div className="studio-palette-search">
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1 }}>
            <Search size={11} color="#64748B" />
            <input
              className="studio-palette-input"
              placeholder={t('palette.searchArchi')}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          {diagramViewpoint && diagramViewpoint !== 'total' && diagramViewpoint !== 'layered' && (
            <button
              type="button"
              className={`pill-btn ${hideFilteredOut ? 'active-cyan' : ''}`}
              style={{ height: 20, fontSize: 9.5, padding: '0 6px' }}
              onClick={() => setHideFilteredOut((v) => !v)}
              title={t('palette.viewpointFilterHint')}
            >
              VP
            </button>
          )}
        </div>
      )}

      <div className="studio-palette-scroll">
        {isArchi ? (
          <>
            {diagramKind === 'archimate_sketch' && (
              <div className="palette-drawer">
                <div className="palette-drawer-head static">
                  <span>{t('palette.sketchTools')}</span>
                </div>
                <div className="palette-drawer-list">
                  <button
                    type="button"
                    className={`palette-row ${activeTool === 'create_sketch_sticky' ? 'active' : ''}`}
                    onClick={() => onSelectTool('create_sketch_sticky')}
                  >
                    <StickyNote size={13} color="#F59E0B" />
                    <span>Sticky Note</span>
                  </button>
                  <button
                    type="button"
                    className={`palette-row ${activeTool === 'create_sketch_group' ? 'active' : ''}`}
                    onClick={() => onSelectTool('create_sketch_group')}
                  >
                    <Folder size={13} color="#94A3B8" />
                    <span>Sketch Group</span>
                  </button>
                </div>
              </div>
            )}

            {/* Archi Relations Drawer */}
            <div className="palette-drawer">
              <button
                type="button"
                className="palette-drawer-head"
                onClick={() => toggleGroup('__relations')}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {collapsedGroups.has('__relations') ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                  <span>{t('palette.relations')}</span>
                </span>
                <span className="mono" style={{ fontSize: 9.5, color: '#64748B' }}>
                  {ARCHI_RELATIONS.length}
                </span>
              </button>
              {!collapsedGroups.has('__relations') && (
                <div className="palette-drawer-list">
                  {ARCHI_RELATIONS.filter((r) => {
                    if (!q) return true;
                    return (
                      r.labelEn.toLowerCase().includes(q) ||
                      r.labelSk.toLowerCase().includes(q)
                    );
                  }).map((r) => {
                    const isAct = activeTool === 'connect' && connectRelationKind === r.relationKind;
                    return (
                      <button
                        key={r.kind}
                        type="button"
                        className={`palette-row ${isAct ? 'active' : ''}`}
                        onClick={() => onSelectTool('connect', r.relationKind)}
                        onMouseEnter={() => onHoverHint?.({ kind: 'relation', relation: r.kind })}
                        onMouseLeave={() => onHoverHint?.(null)}
                        title={locale === 'sk' ? r.hintSk : r.hintEn}
                      >
                        <RelationGlyph kind={r.relationKind} color={isAct ? '#FFFFFF' : '#94A3B8'} />
                        <span className="palette-row-lbl">{locale === 'sk' ? r.labelSk : r.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Archi 8 Layer Drawers */}
            {ARCHI_LAYERS.map((lMeta) => {
              const layerConcepts = ARCHI_CONCEPTS.filter((c) => {
                if (c.layer !== lMeta.layer) return false;
                if (hideFilteredOut && !allowsConceptInViewpoint(diagramViewpoint, c.concept)) {
                  return false;
                }
                if (!q) return true;
                return (
                  c.labelEn.toLowerCase().includes(q) ||
                  c.labelSk.toLowerCase().includes(q) ||
                  c.concept.includes(q)
                );
              });
              if (layerConcepts.length === 0) return null;
              const isOpen = q ? true : !collapsedGroups.has(lMeta.layer);
              return (
                <div key={lMeta.layer} className="palette-drawer">
                  <button
                    type="button"
                    className="palette-drawer-head"
                    onClick={() => toggleGroup(lMeta.layer)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                      <span className="archi-layer-dot" style={{ background: lMeta.accent }} />
                      <span>{locale === 'sk' ? lMeta.labelSk : lMeta.labelEn}</span>
                    </span>
                    <span className="mono" style={{ fontSize: 9.5, color: '#64748B' }}>
                      {layerConcepts.length}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="palette-drawer-list">
                      {layerConcepts.map((c) => {
                        const tool: ActiveTool = `create_archi_${c.concept}`;
                        const isAct = activeTool === tool;
                        const allowed = allowsConceptInViewpoint(diagramViewpoint, c.concept);
                        return (
                          <button
                            key={c.concept}
                            type="button"
                            className={`palette-row ${isAct ? 'active' : ''}`}
                            style={{ opacity: allowed ? 1 : 0.44 }}
                            onClick={() => onSelectTool(tool)}
                            onMouseEnter={() => onHoverHint?.({ kind: 'concept', concept: c.concept })}
                            onMouseLeave={() => onHoverHint?.(null)}
                            title={locale === 'sk' ? c.hintSk : c.hintEn}
                          >
                            <ArchiConceptIcon concept={c.concept} size={14} color={isAct ? '#FFFFFF' : lMeta.accent} />
                            <span className="palette-row-lbl">{locale === 'sk' ? c.labelSk : c.labelEn}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        ) : (
          sections.map((sec) => {
            const key = `uml:${sec.title}`;
            const isOpen = !collapsedGroups.has(key);
            return (
              <div key={sec.title} className="palette-drawer">
                <button
                  type="button"
                  className="palette-drawer-head"
                  onClick={() => toggleGroup(key)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                    <span>{sec.title}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 9.5, color: '#64748B' }}>
                    {sec.items.length}
                  </span>
                </button>
                {isOpen && (
                  <div className="palette-drawer-list">
                    {sec.items.map((item) => {
                      const isAct =
                        item.tool === 'connect'
                          ? activeTool === 'connect' && connectRelationKind === item.relationKind
                          : activeTool === item.tool;
                      return (
                        <button
                          key={`${item.tool}-${item.relationKind ?? ''}`}
                          type="button"
                          className={`palette-row ${isAct ? 'active' : ''}`}
                          onClick={() => onSelectTool(item.tool, item.relationKind)}
                          title={item.description}
                        >
                          {item.relationKind ? (
                            <RelationGlyph
                              kind={item.relationKind}
                              color={isAct ? '#FFFFFF' : '#94A3B8'}
                            />
                          ) : (
                            renderUmlToolIcon(item.tool, isAct ? '#FFFFFF' : item.accent)
                          )}
                          <span className="palette-row-lbl">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};

function renderUmlToolIcon(tool: ActiveTool, color: string): React.ReactNode {
  switch (tool) {
    case 'create_package_node':
    case 'create_bpmn_pool':
      return <Folder size={13} color={color} />;
    case 'create_interface':
    case 'create_use_case':
    case 'create_bpmn_start':
    case 'create_bpmn_intermediate':
    case 'create_bpmn_end':
    case 'create_bpmn_boundary_error':
    case 'create_activity_initial':
    case 'create_activity_final':
    case 'create_state_initial':
    case 'create_state_final':
      return <Circle size={13} color={color} />;
    case 'create_enum':
      return <Hexagon size={13} color={color} />;
    case 'create_note':
      return <StickyNote size={13} color={color} />;
    case 'create_actor':
    case 'create_lifeline_actor':
    case 'create_ep_people':
      return <User size={13} color={color} />;
    case 'create_bpmn_gateway_xor':
    case 'create_bpmn_gateway_and':
    case 'create_bpmn_gateway_or':
    case 'create_activity_decision':
    case 'create_choice_pseudo':
      return <Diamond size={13} color={color} />;
    case 'create_bpmn_datastore':
    case 'create_lifeline_db':
      return <Database size={13} color={color} />;
    case 'create_bpmn_lane':
    case 'create_activity_fork':
      return <Columns size={13} color={color} />;
    case 'create_ep_goal':
      return <Cloud size={13} color={color} />;
    case 'create_boundary':
    case 'create_fragment_alt':
    case 'create_fragment_opt':
    case 'create_fragment_loop':
    case 'create_ep_info':
    case 'create_ep_physical':
    case 'create_ep_rule':
      return <Square size={13} color={color} />;
    default:
      return <Box size={13} color={color} />;
  }
}

export type { ArchiLayer };
