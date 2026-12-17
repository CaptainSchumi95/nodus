import React, { useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Pin,
  Plus,
  SlidersHorizontal,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ARCHI_CONCEPT_MAP, ARCHI_LAYER_MAP, ARCHI_VIEWPOINTS } from '../canvas/archimate';
import { formatAttrText, formatOpText } from '../canvas/shapes';
import { useI18n } from '../i18n';
import { getLocalizedRelationOptions } from '../i18n/palette';
import type {
  ArchiAccessType,
  ArchiViewpoint,
  Diagram,
  Diagnostic,
  Project,
  QuickFix,
  RelationKind,
  ViewMode,
  VisualDiffReport,
  XRayImpact,
} from '../types/nodus';
import { RelationGlyph } from './RelationGlyph';
import { ResizeHandle } from './ResizeHandle';

export type InspectorTab = 'element' | 'notes' | 'links' | 'audit';

interface InspectorProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeTab?: InspectorTab;
  onChangeTab?: (tab: InspectorTab) => void;
  hideCollapsedBar?: boolean;
  hideAuditTab?: boolean;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  onAutoSizeNode?: (nodeId: string) => void;
  project: Project;
  diagram: Diagram | null;
  selectedNodeIds: string[];
  selectedEdgeId: string | null;
  viewMode: ViewMode;
  xrayImpact: XRayImpact | null;
  diagnostics: Diagnostic[];
  gitDiff: VisualDiffReport | null;
  onExecuteCommand: (cmd: Record<string, unknown>) => void;
  onApplyQuickFix: (fix: QuickFix) => void;
  onSelectElement: (elementId: string) => void;
  onSelectDiagram?: (diagramId: string) => void;
  onRemoveSelectedNodes?: () => void;
  onClearSelection?: () => void;
  onNewDiagram: () => void;
}

export const Inspector: React.FC<InspectorProps> = ({
  collapsed,
  onToggleCollapse,
  activeTab,
  onChangeTab,
  hideCollapsedBar = false,
  hideAuditTab = false,
  width,
  onResize,
  onResetWidth,
  onAutoSizeNode,
  project,
  diagram,
  selectedNodeIds,
  selectedEdgeId,
  viewMode,
  xrayImpact,
  diagnostics,
  gitDiff,
  onExecuteCommand,
  onApplyQuickFix,
  onSelectElement,
  onSelectDiagram,
  onRemoveSelectedNodes,
  onClearSelection,
  onNewDiagram,
}) => {
  const { locale, t } = useI18n();
  const [internalTab, setInternalTab] = useState<InspectorTab>('element');
  const rawTab = activeTab ?? internalTab;
  const tab: InspectorTab = hideAuditTab && rawTab === 'audit' ? 'element' : rawTab;
  const setTab = (next: InspectorTab) => {
    if (onChangeTab) onChangeTab(next);
    else setInternalTab(next);
  };
  const [newMemberSig, setNewMemberSig] = useState('');
  const [newLiteral, setNewLiteral] = useState('');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkKind, setLinkKind] = useState<RelationKind>('dependency');

  if (collapsed) {
    if (hideCollapsedBar) return null;
    return (
      <div className="side-panel-collapsed" style={{ borderLeft: '1px solid var(--border-subtle)' }}>
        <button type="button" className="dock-btn" onClick={onToggleCollapse} title={t('inspector.expand')}>
          <ChevronLeft size={15} />
        </button>
      </div>
    );
  }

  const widthStyle = width
    ? { width, minWidth: width, maxWidth: width }
    : undefined;

  if (viewMode === 'git_diff' && gitDiff) {
    const changed = gitDiff.node_diffs.filter((n) => n.state !== 'unchanged');
    return (
      <aside className="side-panel right" style={widthStyle}>
        {onResize && onResetWidth && (
          <ResizeHandle
            side="left"
            onResize={(d) => onResize(-d)}
            onReset={onResetWidth}
            ariaLabel={t('panel.resizeHint')}
          />
        )}
        <div className="panel-header">
          <span>{t('inspector.diffTitle')}</span>
          <button type="button" className="dock-btn" onClick={onToggleCollapse}>
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="panel-scroll">
          <div style={{ fontSize: 12, color: '#94A3B8' }}>
            <div className="mono" style={{ color: '#F1F5F9', marginBottom: 6 }}>
              {gitDiff.base_ref} → {gitDiff.head_ref}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className="badge-chip" style={{ background: 'rgba(52,211,153,0.16)', color: '#34D399' }}>
                {t('inspector.addedCount', { count: gitDiff.added_count })}
              </span>
              <span className="badge-chip" style={{ background: 'rgba(245,158,11,0.16)', color: '#F59E0B' }}>
                {t('inspector.modifiedCount', { count: gitDiff.modified_count })}
              </span>
              <span className="badge-chip" style={{ background: 'rgba(248,113,113,0.16)', color: '#F87171' }}>
                {t('inspector.removedCount', { count: gitDiff.removed_count })}
              </span>
            </div>
          </div>

          {changed.map((nd) => (
            <div
              key={nd.element_id}
              style={{
                padding: 9,
                borderRadius: 8,
                border: '1px solid #232938',
                background: 'rgba(11,13,18,0.55)',
              }}
            >
              <div
                style={{
                  fontWeight: 700,
                  marginBottom: 4,
                  color:
                    nd.state === 'added' ? '#34D399' : nd.state === 'removed' ? '#F87171' : '#F59E0B',
                  cursor: 'pointer',
                }}
                onClick={() => onSelectElement(nd.element_id)}
              >
                {nd.name}
              </div>
              {nd.member_diffs
                .filter((m) => m.state !== 'unchanged')
                .map((m, i) => (
                  <div
                    key={i}
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: m.state === 'added' ? '#34D399' : '#F87171',
                    }}
                  >
                    {m.state === 'added' ? '+ ' : '- '}
                    {m.text.replace(/^[+\-#~]\s*/, '')}
                  </div>
                ))}
            </div>
          ))}
        </div>
      </aside>
    );
  }

  const selectedNode =
    diagram && selectedNodeIds.length === 1
      ? diagram.nodes.find((n) => n.id === selectedNodeIds[0]) ?? null
      : null;
  const selectedElement = selectedNode ? project.elements[selectedNode.element_id] ?? null : null;
  const selectedEdge =
    diagram && selectedEdgeId ? diagram.edges.find((e) => e.id === selectedEdgeId) ?? null : null;
  const selectedRel = selectedEdge ? project.relations[selectedEdge.relation_id] ?? null : null;

  const elementRelations = selectedElement
    ? Object.values(project.relations).filter(
        (r) => r.source_id === selectedElement.id || r.target_id === selectedElement.id,
      )
    : [];
  const otherElements = selectedElement
    ? Object.values(project.elements)
        .filter((e) => e.id !== selectedElement.id)
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  const relOptions = getLocalizedRelationOptions(locale, diagram?.kind ?? 'class');

  return (
    <aside className="side-panel right" style={widthStyle}>
      {onResize && onResetWidth && (
        <ResizeHandle
          side="left"
          onResize={(d) => onResize(-d)}
          onReset={onResetWidth}
          ariaLabel={t('panel.resizeHint')}
        />
      )}
      <div className="panel-header">
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <SlidersHorizontal size={14} color="var(--accent-cobalt)" />
          <span>{t('inspector.title')}</span>
        </span>
        <button type="button" className="dock-btn" onClick={onToggleCollapse}>
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="seg-tabs">
        <button type="button" className={`seg-tab ${tab === 'element' ? 'active' : ''}`} onClick={() => setTab('element')}>
          {t('inspector.tabElement')}
        </button>
        <button type="button" className={`seg-tab ${tab === 'notes' ? 'active' : ''}`} onClick={() => setTab('notes')}>
          {t('inspector.tabNotes')}
        </button>
        <button type="button" className={`seg-tab ${tab === 'links' ? 'active' : ''}`} onClick={() => setTab('links')}>
          {t('inspector.tabLinks')}
        </button>
        {!hideAuditTab && (
          <button type="button" className={`seg-tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>
            <span>{t('inspector.tabAudit')}</span>
            {diagnostics.length > 0 && (
              <span className="mono" style={{ fontSize: 9.5, color: '#F59E0B' }}>
                ({diagnostics.length})
              </span>
            )}
          </button>
        )}
      </div>

      <div className="panel-scroll">
        {viewMode === 'xray' && xrayImpact && (
          <div
            style={{
              padding: 10,
              borderRadius: 8,
              border: '1px solid rgba(56, 189, 248, 0.35)',
              background: 'rgba(13, 18, 28, 0.8)',
            }}
          >
            <div className="section-label" style={{ color: '#38BDF8' }}>
              {t('inspector.xrayImpact')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '4px 12px', fontSize: 12 }}>
              <span style={{ color: '#94A3B8' }}>{t('inspector.incoming')}</span>
              <span className="mono" style={{ color: '#38BDF8' }}>{xrayImpact.incoming_count}</span>
              <span style={{ color: '#94A3B8' }}>{t('inspector.outgoing')}</span>
              <span className="mono" style={{ color: 'var(--accent-cobalt)' }}>{xrayImpact.outgoing_count}</span>
              <span style={{ color: '#94A3B8' }}>{t('inspector.impactRadius')}</span>
              <span className="mono" style={{ color: '#F1F5F9' }}>{xrayImpact.impact_radius}</span>
              <span style={{ color: '#94A3B8' }}>{t('inspector.cycles')}</span>
              <span className="mono" style={{ color: xrayImpact.cycle_element_ids.length > 0 ? '#F87171' : '#34D399' }}>
                {xrayImpact.cycle_element_ids.length > 0 ? t('inspector.detected') : t('common.none')}
              </span>
            </div>
          </div>
        )}

        {tab === 'element' && (
          <>
            {selectedNode && selectedElement ? (
              <>
                <div>
                  <div className="section-label">
                    {t('inspector.selected', { kind: selectedElement.kind.type.toUpperCase() })}
                  </div>
                  <input
                    className="input-dark"
                    value={selectedElement.name}
                    onChange={(e) =>
                      onExecuteCommand({
                        kind: 'update_element',
                        element_id: selectedElement.id,
                        name: e.target.value,
                      })
                    }
                  />
                </div>

                <div>
                  <div className="section-label">{t('inspector.stereotype')}</div>
                  <input
                    className="input-dark mono"
                    placeholder={t('inspector.stereotypePlaceholder')}
                    value={selectedElement.stereotype ?? ''}
                    onChange={(e) =>
                      onExecuteCommand({
                        kind: 'update_element',
                        element_id: selectedElement.id,
                        stereotype: e.target.value,
                      })
                    }
                  />
                </div>

                {(selectedElement.kind.type === 'class' || selectedElement.kind.type === 'abstract_class') && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="section-label" style={{ marginBottom: 0 }}>
                      {t('inspector.abstractClass')}
                    </span>
                    <button
                      type="button"
                      className={`pill-btn ${selectedElement.kind.type === 'abstract_class' ? 'active-cobalt' : ''}`}
                      onClick={() => {
                        if (selectedElement.kind.type === 'class') {
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'abstract_class',
                              data: {
                                attributes: selectedElement.kind.data.attributes,
                                operations: selectedElement.kind.data.operations,
                              },
                            },
                          });
                        } else if (selectedElement.kind.type === 'abstract_class') {
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'class',
                              data: {
                                is_active: false,
                                attributes: selectedElement.kind.data.attributes,
                                operations: selectedElement.kind.data.operations,
                              },
                            },
                          });
                        }
                      }}
                    >
                      {selectedElement.kind.type === 'abstract_class'
                        ? t('inspector.enabled')
                        : t('inspector.concrete')}
                    </button>
                  </div>
                )}

                {(selectedElement.kind.type === 'class' ||
                  selectedElement.kind.type === 'abstract_class' ||
                  selectedElement.kind.type === 'interface') && (
                  <>
                    <div>
                      <div className="section-label">
                        {t('inspector.attributes', { count: selectedElement.kind.data.attributes.length })}
                      </div>
                      {selectedElement.kind.data.attributes.map((a) => (
                        <div key={a.id} className="tree-row" style={{ padding: '3px 6px' }}>
                          <span className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {formatAttrText(a)}
                          </span>
                          <button
                            type="button"
                            className="dock-btn"
                            style={{ width: 20, height: 20 }}
                            onClick={() => {
                              if (
                                selectedElement.kind.type === 'class' ||
                                selectedElement.kind.type === 'abstract_class' ||
                                selectedElement.kind.type === 'interface'
                              ) {
                                onExecuteCommand({
                                  kind: 'replace_members',
                                  element_id: selectedElement.id,
                                  attributes: selectedElement.kind.data.attributes.filter((x) => x.id !== a.id),
                                  operations: selectedElement.kind.data.operations,
                                });
                              }
                            }}
                          >
                            <Trash2 size={11} color="#F87171" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div>
                      <div className="section-label">
                        {t('inspector.operations', { count: selectedElement.kind.data.operations.length })}
                      </div>
                      {selectedElement.kind.data.operations.map((o) => (
                        <div key={o.id} className="tree-row" style={{ padding: '3px 6px' }}>
                          <span className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {formatOpText(o)}
                          </span>
                          <button
                            type="button"
                            className="dock-btn"
                            style={{ width: 20, height: 20 }}
                            onClick={() => {
                              if (
                                selectedElement.kind.type === 'class' ||
                                selectedElement.kind.type === 'abstract_class' ||
                                selectedElement.kind.type === 'interface'
                              ) {
                                onExecuteCommand({
                                  kind: 'replace_members',
                                  element_id: selectedElement.id,
                                  attributes: selectedElement.kind.data.attributes,
                                  operations: selectedElement.kind.data.operations.filter((x) => x.id !== o.id),
                                });
                              }
                            }}
                          >
                            <Trash2 size={11} color="#F87171" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          className="input-dark mono"
                          placeholder={t('inspector.addMemberPlaceholder')}
                          value={newMemberSig}
                          onChange={(e) => setNewMemberSig(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && newMemberSig.trim()) {
                              const sig = newMemberSig.trim();
                              onExecuteCommand({
                                kind: sig.includes('(') ? 'add_operation_signature' : 'add_attribute_signature',
                                element_id: selectedElement.id,
                                signature: sig,
                              });
                              setNewMemberSig('');
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="pill-btn primary"
                          onClick={() => {
                            const sig = newMemberSig.trim();
                            if (!sig) return;
                            onExecuteCommand({
                              kind: sig.includes('(') ? 'add_operation_signature' : 'add_attribute_signature',
                              element_id: selectedElement.id,
                              signature: sig,
                            });
                            setNewMemberSig('');
                          }}
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                  </>
                )}

                {selectedElement.kind.type === 'enum' && (
                  <div>
                    <div className="section-label">
                      {t('inspector.enumLiterals', { count: selectedElement.kind.data.literals.length })}
                    </div>
                    {selectedElement.kind.data.literals.map((lit, i) => (
                      <div key={i} className="tree-row" style={{ padding: '3px 6px' }}>
                        <span className="mono" style={{ fontSize: 11 }}>{lit}</span>
                        <button
                          type="button"
                          className="dock-btn"
                          style={{ width: 20, height: 20 }}
                          onClick={() => {
                            if (selectedElement.kind.type === 'enum') {
                              onExecuteCommand({
                                kind: 'set_enum_literals',
                                element_id: selectedElement.id,
                                literals: selectedElement.kind.data.literals.filter((_, idx) => idx !== i),
                              });
                            }
                          }}
                        >
                          <Trash2 size={11} color="#F87171" />
                        </button>
                      </div>
                    ))}
                    <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                      <input
                        className="input-dark mono"
                        placeholder={t('inspector.addLiteralPlaceholder')}
                        value={newLiteral}
                        onChange={(e) => setNewLiteral(e.target.value)}
                      />
                      <button
                        type="button"
                        className="pill-btn primary"
                        onClick={() => {
                          const lit = newLiteral.trim().toUpperCase();
                          if (!lit || selectedElement.kind.type !== 'enum') return;
                          onExecuteCommand({
                            kind: 'set_enum_literals',
                            element_id: selectedElement.id,
                            literals: [...selectedElement.kind.data.literals, lit],
                          });
                          setNewLiteral('');
                        }}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                )}

                {selectedElement.kind.type === 'bpmn_task' && (
                  <>
                    <div>
                      <div className="section-label">{t('inspector.bpmnTaskKind')}</div>
                      <select
                        className="input-dark"
                        value={selectedElement.kind.data.task_kind}
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'bpmn_task') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'bpmn_task',
                              data: {
                                task_kind: e.target.value,
                                implementation: selectedElement.kind.data.implementation,
                              },
                            },
                          });
                        }}
                      >
                        {['generic', 'user', 'service', 'script', 'send', 'receive', 'manual'].map((tk) => (
                          <option key={tk} value={tk}>{tk.toUpperCase()}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="section-label">{t('inspector.implementation')}</div>
                      <input
                        className="input-dark mono"
                        placeholder="e.g. PaymentAPI"
                        value={selectedElement.kind.data.implementation ?? ''}
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'bpmn_task') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'bpmn_task',
                              data: {
                                task_kind: selectedElement.kind.data.task_kind,
                                implementation: e.target.value.trim() || null,
                              },
                            },
                          });
                        }}
                      />
                    </div>
                  </>
                )}

                {selectedElement.kind.type === 'bpmn_event' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <div>
                      <div className="section-label">{t('inspector.eventKind')}</div>
                      <select
                        className="input-dark"
                        value={selectedElement.kind.data.event_kind}
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'bpmn_event') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'bpmn_event',
                              data: { ...selectedElement.kind.data, event_kind: e.target.value },
                            },
                          });
                        }}
                      >
                        {['start', 'intermediate_catch', 'intermediate_throw', 'end', 'boundary'].map((ek) => (
                          <option key={ek} value={ek}>{ek}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div className="section-label">{t('inspector.trigger')}</div>
                      <select
                        className="input-dark"
                        value={selectedElement.kind.data.trigger}
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'bpmn_event') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'bpmn_event',
                              data: { ...selectedElement.kind.data, trigger: e.target.value },
                            },
                          });
                        }}
                      >
                        {['none', 'message', 'timer', 'error', 'signal', 'terminate'].map((tr) => (
                          <option key={tr} value={tr}>{tr}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {selectedElement.kind.type === 'bpmn_gateway' && (
                  <div>
                    <div className="section-label">{t('inspector.bpmnGatewayKind')}</div>
                    <select
                      className="input-dark"
                      value={selectedElement.kind.data.gateway_kind}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_element',
                          element_id: selectedElement.id,
                          element_kind: { type: 'bpmn_gateway', data: { gateway_kind: e.target.value } },
                        })
                      }
                    >
                      <option value="exclusive">Exclusive (X)</option>
                      <option value="parallel">Parallel (+)</option>
                      <option value="inclusive">Inclusive (O)</option>
                    </select>
                  </div>
                )}

                {selectedElement.kind.type === 'lifeline' && (
                  <div>
                    <div className="section-label">{t('inspector.lifelineRole')}</div>
                    <select
                      className="input-dark"
                      value={selectedElement.kind.data.role}
                      onChange={(e) => {
                        if (selectedElement.kind.type !== 'lifeline') return;
                        onExecuteCommand({
                          kind: 'update_element',
                          element_id: selectedElement.id,
                          element_kind: {
                            type: 'lifeline',
                            data: { ...selectedElement.kind.data, role: e.target.value },
                          },
                        });
                      }}
                    >
                      {['actor', 'service', 'entity', 'boundary', 'database', 'generic'].map((r) => (
                        <option key={r} value={r}>{r.toUpperCase()}</option>
                      ))}
                    </select>
                  </div>
                )}

                {selectedElement.kind.type === 'state_node' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div>
                      <div className="section-label">{t('inspector.stateEntry')}</div>
                      <input
                        className="input-dark mono"
                        value={selectedElement.kind.data.entry_action ?? ''}
                        placeholder="init()"
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'state_node') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'state_node',
                              data: {
                                ...selectedElement.kind.data,
                                entry_action: e.target.value || null,
                              },
                            },
                          });
                        }}
                      />
                    </div>
                    <div>
                      <div className="section-label">{t('inspector.stateDo')}</div>
                      <input
                        className="input-dark mono"
                        value={selectedElement.kind.data.do_activity ?? ''}
                        placeholder="process()"
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'state_node') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'state_node',
                              data: {
                                ...selectedElement.kind.data,
                                do_activity: e.target.value || null,
                              },
                            },
                          });
                        }}
                      />
                    </div>
                    <div>
                      <div className="section-label">{t('inspector.stateExit')}</div>
                      <input
                        className="input-dark mono"
                        value={selectedElement.kind.data.exit_action ?? ''}
                        placeholder="cleanup()"
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'state_node') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'state_node',
                              data: {
                                ...selectedElement.kind.data,
                                exit_action: e.target.value || null,
                              },
                            },
                          });
                        }}
                      />
                    </div>
                  </div>
                )}

                {selectedElement.kind.type === 'ep_resource' && (
                  <>
                    <div>
                      <div className="section-label">{t('inspector.epResourceKind')}</div>
                      <select
                        className="input-dark"
                        value={selectedElement.kind.data.resource_kind}
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'ep_resource') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'ep_resource',
                              data: { ...selectedElement.kind.data, resource_kind: e.target.value },
                            },
                          });
                        }}
                      >
                        {['information', 'physical', 'people', 'system'].map((rk) => (
                          <option key={rk} value={rk}>{rk.toUpperCase()}</option>
                        ))}
                      </select>
                    </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#CBD5E1' }}>
                      <input
                        type="checkbox"
                        checked={selectedElement.kind.data.is_rule}
                        onChange={(e) => {
                          if (selectedElement.kind.type !== 'ep_resource') return;
                          onExecuteCommand({
                            kind: 'update_element',
                            element_id: selectedElement.id,
                            element_kind: {
                              type: 'ep_resource',
                              data: { ...selectedElement.kind.data, is_rule: e.target.checked },
                            },
                          });
                        }}
                      />
                      {t('inspector.controlRule')}
                    </label>
                  </>
                )}

                {selectedElement.kind.type === 'archimate' && (() => {
                  const meta = ARCHI_CONCEPT_MAP[selectedElement.kind.data.concept];
                  const lMeta = meta ? ARCHI_LAYER_MAP[meta.layer] : ARCHI_LAYER_MAP.other;
                  const tagEntries = Object.entries(selectedElement.tags ?? {});
                  return (
                    <>
                      <div className="archi-hint-card" style={{ borderColor: `${lMeta.accent}44` }}>
                        <div className="archi-hint-head">
                          <span className="archi-layer-dot" style={{ background: lMeta.accent }} />
                          <span style={{ color: lMeta.accent, fontWeight: 700, fontSize: 11 }}>
                            {meta ? (locale === 'sk' ? meta.labelSk : meta.labelEn) : selectedElement.kind.data.concept}
                          </span>
                          <span className="mono" style={{ fontSize: 10, color: '#64748B', marginLeft: 'auto' }}>
                            {locale === 'sk' ? lMeta.labelSk : lMeta.labelEn}
                          </span>
                        </div>
                        {meta && (
                          <div style={{ fontSize: 11.5, color: '#94A3B8', lineHeight: 1.45 }}>
                            {locale === 'sk' ? meta.hintSk : meta.hintEn}
                          </div>
                        )}
                      </div>

                      <div className="archi-tags-section">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div className="section-label" style={{ marginBottom: 0 }}>
                            {t('archi.properties')}
                          </div>
                          <button
                            type="button"
                            className="pill-btn"
                            style={{ height: 22, fontSize: 10.5, padding: '0 7px' }}
                            onClick={() => {
                              const existing = { ...(selectedElement.tags ?? {}) };
                              let idx = Object.keys(existing).length + 1;
                              let key = `prop_${idx}`;
                              while (key in existing) {
                                idx += 1;
                                key = `prop_${idx}`;
                              }
                              existing[key] = '';
                              onExecuteCommand({
                                kind: 'update_element',
                                element_id: selectedElement.id,
                                tags: existing,
                              });
                            }}
                          >
                            <Plus size={10} />
                            <span>{t('archi.addProperty')}</span>
                          </button>
                        </div>
                        {tagEntries.length === 0 ? (
                          <div style={{ fontSize: 11, color: '#64748B' }}>{t('archi.noProperties')}</div>
                        ) : (
                          <div className="archi-tags-list">
                            {tagEntries.map(([k, v]) => (
                              <div key={k} className="archi-tag-row">
                                <input
                                  className="input-dark mono"
                                  style={{ fontSize: 11 }}
                                  defaultValue={k}
                                  onBlur={(e) => {
                                    const nextKey = e.target.value.trim();
                                    if (!nextKey || nextKey === k) return;
                                    const nextTags = { ...(selectedElement.tags ?? {}) };
                                    delete nextTags[k];
                                    nextTags[nextKey] = v;
                                    onExecuteCommand({
                                      kind: 'update_element',
                                      element_id: selectedElement.id,
                                      tags: nextTags,
                                    });
                                  }}
                                />
                                <input
                                  className="input-dark mono"
                                  style={{ fontSize: 11 }}
                                  value={v}
                                  onChange={(e) => {
                                    const nextTags = { ...(selectedElement.tags ?? {}), [k]: e.target.value };
                                    onExecuteCommand({
                                      kind: 'update_element',
                                      element_id: selectedElement.id,
                                      tags: nextTags,
                                    });
                                  }}
                                />
                                <button
                                  type="button"
                                  className="dock-btn"
                                  style={{ width: 22, height: 22, color: '#F87171' }}
                                  onClick={() => {
                                    const nextTags = { ...(selectedElement.tags ?? {}) };
                                    delete nextTags[k];
                                    onExecuteCommand({
                                      kind: 'update_element',
                                      element_id: selectedElement.id,
                                      tags: nextTags,
                                    });
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}

                {selectedElement.kind.type === 'sketch_sticky' && (
                  <div>
                    <div className="section-label">{t('archi.stickyColor')}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {(['amber', 'cyan', 'emerald', 'violet', 'rose'] as const).map((col) => {
                        const swatchHex: Record<string, string> = {
                          amber: '#F59E0B',
                          cyan: '#38BDF8',
                          emerald: '#34D399',
                          violet: '#A78BFA',
                          rose: '#FB7185',
                        };
                        const isCur = (selectedElement.kind.type === 'sketch_sticky' ? selectedElement.kind.data.color ?? 'amber' : 'amber') === col;
                        return (
                          <button
                            key={col}
                            type="button"
                            className={`accent-swatch ${isCur ? 'active' : ''}`}
                            style={{ background: swatchHex[col] }}
                            onClick={() =>
                              onExecuteCommand({
                                kind: 'update_element',
                                element_id: selectedElement.id,
                                element_kind: { type: 'sketch_sticky', data: { color: col } },
                              })
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {diagram && (
                  <div style={{ paddingTop: 6, borderTop: '1px solid #232938', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="section-label" style={{ marginBottom: 0 }}>
                      {t('inspector.symbolAccent')}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`pill-btn ${!selectedNode.accent_override ? 'active' : ''}`}
                        style={{ padding: '2px 8px', fontSize: 10 }}
                        onClick={() =>
                          onExecuteCommand({
                            kind: 'set_node_style',
                            diagram_id: diagram.id,
                            node_id: selectedNode.id,
                            accent_override: null,
                          })
                        }
                      >
                        {t('inspector.defaultAccent')}
                      </button>
                      {['#4F8CFF', '#38BDF8', '#A78BFA', '#34D399', '#F59E0B', '#FB7185'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`accent-swatch ${selectedNode.accent_override === hex ? 'active' : ''}`}
                          style={{ background: hex }}
                          title={hex}
                          onClick={() =>
                            onExecuteCommand({
                              kind: 'set_node_style',
                              diagram_id: diagram.id,
                              node_id: selectedNode.id,
                              accent_override: hex,
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ paddingTop: 6, borderTop: '1px solid #232938', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="section-label" style={{ marginBottom: 0 }}>
                    {t('inspector.size')}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'center' }}>
                    <input
                      type="number"
                      min={24}
                      max={2400}
                      className="input-dark mono"
                      value={Math.round(selectedNode.width)}
                      onChange={(e) => {
                        if (!diagram) return;
                        const w = Number(e.target.value);
                        if (!Number.isFinite(w) || w < 24) return;
                        onExecuteCommand({
                          kind: 'move_resize_node',
                          diagram_id: diagram.id,
                          node_id: selectedNode.id,
                          x: selectedNode.x,
                          y: selectedNode.y,
                          width: Math.min(2400, Math.max(24, w)),
                          height: selectedNode.height,
                          pinned: true,
                        });
                      }}
                      title="W"
                    />
                    <input
                      type="number"
                      min={24}
                      max={2400}
                      className="input-dark mono"
                      value={Math.round(selectedNode.height)}
                      onChange={(e) => {
                        if (!diagram) return;
                        const h = Number(e.target.value);
                        if (!Number.isFinite(h) || h < 24) return;
                        onExecuteCommand({
                          kind: 'move_resize_node',
                          diagram_id: diagram.id,
                          node_id: selectedNode.id,
                          x: selectedNode.x,
                          y: selectedNode.y,
                          width: selectedNode.width,
                          height: Math.min(2400, Math.max(24, h)),
                          pinned: true,
                        });
                      }}
                      title="H"
                    />
                    {onAutoSizeNode && (
                      <button
                        type="button"
                        className="pill-btn"
                        style={{ height: 28, fontSize: 11 }}
                        onClick={() => onAutoSizeNode(selectedNode.id)}
                      >
                        {t('inspector.autoSize')}
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid #232938' }}>
                  <button
                    type="button"
                    className={`pill-btn ${selectedNode.pinned ? 'active-cobalt' : ''}`}
                    onClick={() =>
                      diagram &&
                      onExecuteCommand({
                        kind: 'set_node_pinned',
                        diagram_id: diagram.id,
                        node_id: selectedNode.id,
                        pinned: !selectedNode.pinned,
                      })
                    }
                  >
                    <Pin size={11} />
                    <span>{selectedNode.pinned ? t('inspector.pinned') : t('inspector.pinPosition')}</span>
                  </button>

                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() =>
                      diagram &&
                      onExecuteCommand({
                        kind: 'remove_node_from_diagram',
                        diagram_id: diagram.id,
                        node_id: selectedNode.id,
                      })
                    }
                  >
                    {t('inspector.removeFromDiagram')}
                  </button>

                  <button
                    type="button"
                    className="pill-btn"
                    style={{ color: '#F87171', borderColor: 'rgba(248,113,113,0.35)' }}
                    onClick={() =>
                      onExecuteCommand({
                        kind: 'delete_element',
                        element_id: selectedElement.id,
                      })
                    }
                  >
                    <Trash2 size={11} />
                    <span>{t('common.delete')}</span>
                  </button>
                </div>
              </>
            ) : selectedEdge && selectedRel ? (
              <>
                <div>
                  <div className="section-label">
                    {t('inspector.selectedRelation', { kind: selectedRel.kind.toUpperCase() })}
                  </div>
                  <input
                    className="input-dark"
                    placeholder={t('inspector.label')}
                    value={selectedRel.label ?? ''}
                    onChange={(e) =>
                      onExecuteCommand({
                        kind: 'update_relation',
                        relation_id: selectedRel.id,
                        label: e.target.value,
                      })
                    }
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <div>
                    <div className="section-label">{t('inspector.srcMultiplicity')}</div>
                    <input
                      className="input-dark mono"
                      placeholder="1"
                      value={selectedRel.source_multiplicity ?? ''}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_relation',
                          relation_id: selectedRel.id,
                          source_multiplicity: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div>
                    <div className="section-label">{t('inspector.dstMultiplicity')}</div>
                    <input
                      className="input-dark mono"
                      placeholder="0..*"
                      value={selectedRel.target_multiplicity ?? ''}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_relation',
                          relation_id: selectedRel.id,
                          target_multiplicity: e.target.value,
                        })
                      }
                    />
                  </div>
                </div>

                {selectedRel.kind === 'archi_access' && (
                  <div>
                    <div className="section-label">{t('archi.accessType')}</div>
                    <select
                      className="input-dark"
                      value={selectedRel.access_type ?? 'write'}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_relation',
                          relation_id: selectedRel.id,
                          access_type: e.target.value as ArchiAccessType,
                        })
                      }
                    >
                      <option value="access">{t('archi.accessNone')}</option>
                      <option value="read">{t('archi.accessRead')}</option>
                      <option value="write">{t('archi.accessWrite')}</option>
                      <option value="read_write">{t('archi.accessReadWrite')}</option>
                    </select>
                  </div>
                )}

                {selectedRel.kind === 'archi_influence' && (
                  <div>
                    <div className="section-label">{t('archi.influenceStrength')}</div>
                    <input
                      className="input-dark mono"
                      placeholder="+, ++, -, --"
                      value={selectedRel.influence_strength ?? ''}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_relation',
                          relation_id: selectedRel.id,
                          influence_strength: e.target.value,
                        })
                      }
                    />
                  </div>
                )}

                {selectedRel.kind === 'archi_association' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#CBD5E1' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedRel.is_directed)}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_relation',
                          relation_id: selectedRel.id,
                          is_directed: e.target.checked,
                        })
                      }
                    />
                    {t('archi.directedAssociation')}
                  </label>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() =>
                      diagram &&
                      onExecuteCommand({
                        kind: 'update_diagram_edge',
                        diagram_id: diagram.id,
                        edge_id: selectedEdge.id,
                        routing: selectedEdge.routing === 'orthogonal' ? 'straight' : 'orthogonal',
                        source_port: null,
                        target_port: null,
                        waypoints: null,
                        y_position: null,
                      })
                    }
                  >
                    {t('inspector.routing')}:{' '}
                    {selectedEdge.routing === 'orthogonal' ? t('inspector.orthogonal') : t('inspector.straight')}
                  </button>
                  {selectedEdge.waypoints.length > 0 && (
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() =>
                        diagram &&
                        onExecuteCommand({
                          kind: 'update_diagram_edge',
                          diagram_id: diagram.id,
                          edge_id: selectedEdge.id,
                          routing: null,
                          source_port: null,
                          target_port: null,
                          waypoints: [],
                          y_position: null,
                        })
                      }
                    >
                      {t('inspector.resetRouting', { count: selectedEdge.waypoints.length })}
                    </button>
                  )}
                  <button
                    type="button"
                    className="pill-btn"
                    style={{ color: '#F87171' }}
                    onClick={() =>
                      onExecuteCommand({
                        kind: 'delete_relation',
                        relation_id: selectedRel.id,
                      })
                    }
                  >
                    <Trash2 size={11} />
                    <span>{t('common.delete')}</span>
                  </button>
                </div>
                <div style={{ fontSize: 11, color: '#64748B', lineHeight: 1.4 }}>
                  {t('inspector.edgeRoutingHint')}
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {diagram && (
                  <div style={{ padding: 10, borderRadius: 8, border: '1px solid #232938', background: '#0D1017', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="section-label" style={{ marginBottom: 0 }}>
                      {t('inspector.diagramSummary')}
                    </div>
                    <input
                      className="input-dark"
                      value={diagram.name}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'rename_diagram',
                          diagram_id: diagram.id,
                          name: e.target.value,
                        })
                      }
                    />
                    <div className="mono" style={{ fontSize: 11.5, color: '#94A3B8' }}>
                      {t('inspector.kind')}: {diagram.kind} · {t('inspector.nodes')}: {diagram.nodes.length} · {t('inspector.edges')}: {diagram.edges.length}
                    </div>
                    {diagram.kind === 'archimate_view' && (
                      <div>
                        <div className="section-label">{t('archi.viewpoint')}</div>
                        <select
                          className="input-dark"
                          value={diagram.viewpoint ?? 'total'}
                          onChange={(e) =>
                            onExecuteCommand({
                              kind: 'set_diagram_viewpoint',
                              diagram_id: diagram.id,
                              viewpoint: (e.target.value || null) as ArchiViewpoint | null,
                            })
                          }
                        >
                          {ARCHI_VIEWPOINTS.map((vp) => (
                            <option key={vp.id} value={vp.id}>
                              {locale === 'sk' ? vp.labelSk : vp.labelEn}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="pill-btn"
                        onClick={() =>
                          onExecuteCommand({
                            kind: 'auto_layout',
                            diagram_id: diagram.id,
                            keep_pinned: true,
                          })
                        }
                      >
                        <LayoutGrid size={11} />
                        <span>{t('inspector.autoLayout')}</span>
                      </button>
                      <button type="button" className="pill-btn primary" onClick={onNewDiagram}>
                        <Plus size={11} />
                        <span>{t('inspector.openWizard')}</span>
                      </button>
                    </div>
                  </div>
                )}
                {selectedNodeIds.length > 1 ? (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      border: '1px solid rgba(79, 140, 255, 0.35)',
                      background: 'rgba(13, 18, 28, 0.85)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: 12.5, color: '#F1F5F9', fontWeight: 700 }}>
                      {t('inspector.multiSelectedTitle', { count: selectedNodeIds.length })}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#94A3B8', lineHeight: 1.45 }}>
                      {t('inspector.multiSelectedHint')}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                      {onRemoveSelectedNodes && (
                        <button
                          type="button"
                          className="pill-btn"
                          style={{ borderColor: 'rgba(248, 113, 113, 0.45)', color: '#F87185' }}
                          onClick={onRemoveSelectedNodes}
                        >
                          <Trash2 size={11} />
                          <span>{t('inspector.removeFromDiagram')}</span>
                        </button>
                      )}
                      {onClearSelection && (
                        <button type="button" className="pill-btn" onClick={onClearSelection}>
                          <span>{t('inspector.clearSelection')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{ fontSize: 12, color: '#F1F5F9', fontWeight: 600 }}>
                      {t('inspector.noSelectionTitle')}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#64748B', lineHeight: 1.45 }}>
                      {t('inspector.noSelectionHint')}
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'notes' && (
          <>
            {selectedElement ? (
              <>
                <div className="section-label">
                  {t('inspector.documentation', { name: selectedElement.name.toUpperCase() })}
                </div>
                <textarea
                  className="input-dark"
                  rows={6}
                  placeholder={t('inspector.docPlaceholder')}
                  value={selectedElement.documentation}
                  onChange={(e) =>
                    onExecuteCommand({
                      kind: 'update_element',
                      element_id: selectedElement.id,
                      documentation: e.target.value,
                    })
                  }
                />
                {selectedElement.kind.type === 'note' && (
                  <>
                    <div className="section-label">{t('inspector.noteText')}</div>
                    <textarea
                      className="input-dark"
                      rows={5}
                      value={selectedElement.kind.data.body}
                      onChange={(e) =>
                        onExecuteCommand({
                          kind: 'update_element',
                          element_id: selectedElement.id,
                          element_kind: { type: 'note', data: { body: e.target.value } },
                        })
                      }
                    />
                  </>
                )}
              </>
            ) : (
              <div style={{ color: '#64748B', fontSize: 12 }}>{t('inspector.selectForNotes')}</div>
            )}
          </>
        )}

        {tab === 'links' && (
          <>
            {selectedElement ? (
              <>
                <div className="section-label">
                  {t('inspector.linksTitle', {
                    name: selectedElement.name.toUpperCase(),
                    count: elementRelations.length,
                  })}
                </div>
                {elementRelations.length === 0 ? (
                  <div style={{ color: '#64748B', fontSize: 12 }}>{t('inspector.noLinks')}</div>
                ) : (
                  elementRelations.map((r) => {
                    const isOutgoing = r.source_id === selectedElement.id;
                    const peerId = isOutgoing ? r.target_id : r.source_id;
                    const peer = project.elements[peerId];
                    return (
                      <div key={r.id} className="tree-row" style={{ padding: '5px 6px' }}>
                        <span
                          style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, cursor: 'pointer' }}
                          onClick={() => onSelectElement(peerId)}
                        >
                          <RelationGlyph kind={r.kind} color={isOutgoing ? 'var(--accent-cobalt)' : '#38BDF8'} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {isOutgoing ? '→ ' : '← '}
                            {peer?.name ?? 'Unknown'}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="dock-btn"
                          style={{ width: 20, height: 20 }}
                          onClick={() =>
                            onExecuteCommand({ kind: 'delete_relation', relation_id: r.id })
                          }
                          title={t('inspector.deleteRelation')}
                        >
                          <Trash2 size={11} color="#F87171" />
                        </button>
                      </div>
                    );
                  })
                )}

                {project.mode === 'archimate' && (() => {
                  const usedInViews = Object.values(project.diagrams).filter((d) =>
                    d.nodes.some((n) => n.element_id === selectedElement.id),
                  );
                  return (
                    <div style={{ paddingTop: 8, borderTop: '1px solid #232938', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div className="section-label" style={{ marginBottom: 2 }}>
                        {t('archi.usedInViews', { count: usedInViews.length })}
                      </div>
                      {usedInViews.length === 0 ? (
                        <div style={{ color: '#64748B', fontSize: 11 }}>{t('archi.noViewsUsed')}</div>
                      ) : (
                        usedInViews.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            className={`tree-row ${diagram?.id === d.id ? 'active' : ''}`}
                            style={{ padding: '4px 6px', width: '100%', textAlign: 'left', border: 'none', background: 'transparent' }}
                            onClick={() => onSelectDiagram?.(d.id)}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11.5 }}>
                              {d.name}
                            </span>
                            {d.viewpoint && (
                              <span className="pill-badge muted" style={{ fontSize: 9 }}>
                                {d.viewpoint}
                              </span>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  );
                })()}

                {otherElements.length > 0 && (
                  <div style={{ paddingTop: 8, borderTop: '1px solid #232938', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="section-label">{t('inspector.addLink')}</div>
                    <select
                      className="input-dark"
                      value={linkKind}
                      onChange={(e) => setLinkKind(e.target.value as RelationKind)}
                    >
                      {relOptions.map((o) => (
                        <option key={o.kind} value={o.kind}>{o.label}</option>
                      ))}
                    </select>
                    <select
                      className="input-dark"
                      value={linkTargetId || otherElements[0]?.id || ''}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                    >
                      {otherElements.map((el) => (
                        <option key={el.id} value={el.id}>
                          {el.name} ({el.kind.type})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="pill-btn primary"
                      style={{ justifyContent: 'center' }}
                      onClick={() => {
                        const dstId = linkTargetId || otherElements[0]?.id;
                        if (!dstId) return;
                        onExecuteCommand({
                          kind: 'create_relation',
                          id: null,
                          diagram_id: diagram?.id ?? null,
                          relation_kind: linkKind,
                          source_id: selectedElement.id,
                          target_id: dstId,
                          label: null,
                          stereotype: null,
                          source_multiplicity: null,
                          target_multiplicity: null,
                          guard: null,
                          order: null,
                          fragment_id: null,
                          operand_index: null,
                        });
                      }}
                    >
                      <Plus size={12} />
                      <span>{t('inspector.createLink')}</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div style={{ color: '#64748B', fontSize: 12 }}>{t('inspector.selectForLinks')}</div>
            )}
          </>
        )}

        {tab === 'audit' && (
          <div>
            <div className="section-label">{t('inspector.lintAudit', { count: diagnostics.length })}</div>
            {diagnostics.length === 0 ? (
              <div style={{ color: '#34D399', fontSize: 12 }}>{t('inspector.noAuditIssues')}</div>
            ) : (
              diagnostics.map((d) => {
                const col =
                  d.severity === 'error' ? '#F87171' : d.severity === 'warning' ? '#F59E0B' : '#38BDF8';
                return (
                  <div
                    key={d.id}
                    style={{
                      padding: 8,
                      borderRadius: 8,
                      border: `1px solid ${d.severity === 'error' ? 'rgba(248,113,113,0.4)' : '#232938'}`,
                      background: 'rgba(11,13,18,0.6)',
                      marginBottom: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: col, fontSize: 11.5, fontWeight: 700 }}>
                      <AlertTriangle size={12} />
                      <span>{d.code}</span>
                    </div>
                    <div
                      style={{ fontSize: 12, color: '#CBD5E1', margin: '4px 0 6px', cursor: 'pointer' }}
                      onClick={() => {
                        if (d.element_ids[0]) onSelectElement(d.element_ids[0]);
                      }}
                    >
                      {d.message}
                    </div>
                    {d.quick_fix && (
                      <button
                        type="button"
                        className="pill-btn primary"
                        style={{ width: '100%', justifyContent: 'center' }}
                        onClick={() => onApplyQuickFix(d.quick_fix!)}
                      >
                        <Wand2 size={11} />
                        <span>{d.quick_fix.label}</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
