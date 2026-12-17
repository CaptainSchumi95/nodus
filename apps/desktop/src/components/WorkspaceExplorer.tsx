import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  LayoutTemplate,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { ARCHI_CONCEPT_MAP, ARCHI_LAYERS, ARCHI_LAYER_MAP } from '../canvas/archimate';
import { formatAttrText, formatOpText } from '../canvas/shapes';
import { useI18n } from '../i18n';
import { getLocalizedArchiRelationLabel } from '../i18n/palette';
import type {
  ArchiLayer,
  Diagram,
  Element,
  GitCommitInfo,
  GitFileStatus,
  Package,
  Project,
  ViewMode,
  VisualDiffReport,
} from '../types/nodus';
import { renderDiagramIcon } from '../utils/diagramMeta';
import { ArchiConceptIcon } from './ArchiConceptIcon';
import { RelationGlyph } from './RelationGlyph';
import { ResizeHandle } from './ResizeHandle';

export type ExplorerTab = 'model' | 'diagrams' | 'files';

interface WorkspaceExplorerProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeTab?: ExplorerTab;
  onChangeTab?: (tab: ExplorerTab) => void;
  hideCollapsedBar?: boolean;
  dedicatedMode?: boolean;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  project: Project;
  activeDiagram: Diagram | null;
  workspaceDir: string | null;
  workspaceFiles: string[];
  gitFiles: GitFileStatus[];
  viewMode: ViewMode;
  gitDiff: VisualDiffReport | null;
  commits: GitCommitInfo[];
  branches: string[];
  baseRef: string;
  headRef: string;
  onChangeDiffRefs: (baseRef: string, headRef: string) => void;
  onSelectDiagram: (id: string) => void;
  onSelectElement: (elementId: string) => void;
  onSelectRelation?: (relationId: string) => void;
  onRunScript: (relPath: string) => void;
  onOpenWorkspace: () => void;
  onNewProject: () => void;
  onNewDiagram: () => void;
  onNewPackage: () => void;
  onNewShowcase: () => void;
  onPackageContextMenu: (pkg: Package, clientX: number, clientY: number) => void;
  onElementContextMenu: (el: Element, clientX: number, clientY: number) => void;
  onDiagramContextMenu: (diag: Diagram, clientX: number, clientY: number) => void;
}

export const WorkspaceExplorer: React.FC<WorkspaceExplorerProps> = ({
  collapsed,
  onToggleCollapse,
  activeTab,
  onChangeTab,
  hideCollapsedBar = false,
  dedicatedMode = false,
  width,
  onResize,
  onResetWidth,
  project,
  activeDiagram,
  workspaceDir,
  workspaceFiles,
  gitFiles,
  viewMode,
  gitDiff,
  commits,
  branches,
  baseRef,
  headRef,
  onChangeDiffRefs,
  onSelectDiagram,
  onSelectElement,
  onSelectRelation,
  onRunScript,
  onOpenWorkspace,
  onNewProject,
  onNewDiagram,
  onNewPackage,
  onNewShowcase,
  onPackageContextMenu,
  onElementContextMenu,
  onDiagramContextMenu,
}) => {
  const { locale, t } = useI18n();
  const [internalTab, setInternalTab] = useState<ExplorerTab>('model');
  const tab = activeTab ?? internalTab;
  const setTab = (next: ExplorerTab) => {
    if (onChangeTab) onChangeTab(next);
    else setInternalTab(next);
  };
  const [filter, setFilter] = useState('');
  const [collapsedPkgs, setCollapsedPkgs] = useState<Set<string>>(new Set());
  const [expandedEls, setExpandedEls] = useState<Set<string>>(new Set());

  const statusMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of gitFiles) m.set(f.path, f.status);
    return m;
  }, [gitFiles]);

  const packages = useMemo(
    () => Object.values(project.packages).sort((a, b) => a.name.localeCompare(b.name)),
    [project.packages],
  );

  const diagrams = useMemo(
    () => Object.values(project.diagrams).sort((a, b) => a.name.localeCompare(b.name)),
    [project.diagrams],
  );

  const elementsByPackage = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const map = new Map<string, Element[]>();
    for (const p of packages) map.set(p.id, []);
    const allEls = Object.values(project.elements).sort((a, b) => a.name.localeCompare(b.name));
    for (const el of allEls) {
      if (q && !el.name.toLowerCase().includes(q) && !el.kind.type.toLowerCase().includes(q)) {
        continue;
      }
      const list = map.get(el.package_id);
      if (list) list.push(el);
      else if (packages[0]) map.get(packages[0].id)?.push(el);
    }
    return map;
  }, [packages, project.elements, filter]);

  const placedElementIds = useMemo(() => {
    const set = new Set<string>();
    for (const d of diagrams) {
      for (const n of d.nodes) set.add(n.element_id);
    }
    return set;
  }, [diagrams]);

  const isArchiMode = project.mode === 'archimate';

  const elementsByArchiLayer = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const map = new Map<ArchiLayer, Element[]>();
    for (const l of ARCHI_LAYERS) map.set(l.layer, []);
    if (!isArchiMode) return map;
    const allEls = Object.values(project.elements).sort((a, b) => a.name.localeCompare(b.name));
    for (const el of allEls) {
      const conceptLabel =
        el.kind.type === 'archimate' ? ARCHI_CONCEPT_MAP[el.kind.data.concept]?.labelEn ?? '' : el.kind.type;
      if (q && !el.name.toLowerCase().includes(q) && !conceptLabel.toLowerCase().includes(q)) {
        continue;
      }
      const layer: ArchiLayer =
        el.kind.type === 'archimate'
          ? ARCHI_CONCEPT_MAP[el.kind.data.concept]?.layer ?? 'other'
          : 'other';
      map.get(layer)?.push(el);
    }
    return map;
  }, [isArchiMode, project.elements, filter]);

  if (collapsed) {
    if (hideCollapsedBar) return null;
    return (
      <div className="side-panel-collapsed" style={{ borderRight: '1px solid var(--border-subtle)' }}>
        <button type="button" className="dock-btn" onClick={onToggleCollapse} title={t('explorer.expand')}>
          <ChevronRight size={15} />
        </button>
      </div>
    );
  }

  const widthStyle = width
    ? { width, minWidth: width, maxWidth: width }
    : undefined;

  if (viewMode === 'git_diff') {
    const changedNodes = (gitDiff?.node_diffs ?? []).filter((n) => n.state !== 'unchanged');
    return (
      <aside className="side-panel" style={widthStyle}>
        {onResize && onResetWidth && (
          <ResizeHandle
            side="right"
            onResize={onResize}
            onReset={onResetWidth}
            ariaLabel={t('panel.resizeHint')}
          />
        )}
        <div className="panel-header">
          <span>{t('explorer.changes', { count: changedNodes.length })}</span>
          <button type="button" className="dock-btn" onClick={onToggleCollapse}>
            <ChevronLeft size={14} />
          </button>
        </div>
        <div className="panel-scroll">
          <div>
            <div className="section-label">{t('explorer.baseRef')}</div>
            <select
              className="input-dark mono"
              value={baseRef}
              onChange={(e) => onChangeDiffRefs(e.target.value, headRef)}
            >
              <option value="HEAD~1">{t('explorer.prevHead')}</option>
              <option value="HEAD">HEAD</option>
              {branches.map((b) => (
                <option key={b} value={b}>
                  branch: {b}
                </option>
              ))}
              {commits.map((c) => (
                <option key={c.hash} value={c.hash}>
                  {c.short_hash} · {c.message.slice(0, 22)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="section-label">{t('explorer.headRef')}</div>
            <select
              className="input-dark mono"
              value={headRef}
              onChange={(e) => onChangeDiffRefs(baseRef, e.target.value)}
            >
              <option value="WORKDIR">{t('explorer.workdirLive')}</option>
              <option value="HEAD">{t('explorer.headCurrent')}</option>
              {branches.map((b) => (
                <option key={b} value={b}>
                  branch: {b}
                </option>
              ))}
              {commits.map((c) => (
                <option key={c.hash} value={c.hash}>
                  {c.short_hash} · {c.message.slice(0, 22)}
                </option>
              ))}
            </select>
          </div>
          <div style={{ borderTop: '1px solid #232938', paddingTop: 8 }}>
            <div className="section-label">{t('explorer.modifiedElements')}</div>
            {changedNodes.length === 0 ? (
              <div style={{ color: '#64748B', fontSize: 12 }}>{t('explorer.noDiff')}</div>
            ) : (
              changedNodes.map((nd) => {
                const sym = nd.state === 'added' ? '+' : nd.state === 'removed' ? '-' : '~';
                const col =
                  nd.state === 'added' ? '#34D399' : nd.state === 'removed' ? '#F87171' : '#F59E0B';
                return (
                  <button
                    key={nd.element_id}
                    type="button"
                    className="tree-row"
                    style={{ width: '100%', background: 'transparent', border: 'none' }}
                    onClick={() => onSelectElement(nd.element_id)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 7, height: 7, borderRadius: 99, background: col }} />
                      <span className="mono" style={{ color: col }}>
                        {sym}
                      </span>
                      <span>{nd.name}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </aside>
    );
  }

  const togglePkg = (id: string) => {
    setCollapsedPkgs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleEl = (id: string) => {
    setExpandedEls((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <aside className="side-panel" style={widthStyle}>
      {onResize && onResetWidth && (
        <ResizeHandle
          side="right"
          onResize={onResize}
          onReset={onResetWidth}
          ariaLabel={t('panel.resizeHint')}
        />
      )}
      <div className="panel-header">
        {dedicatedMode ? (
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            {tab === 'model' ? (
              <Layers size={14} color="var(--accent-cobalt)" />
            ) : tab === 'diagrams' ? (
              <LayoutTemplate size={14} color="#38BDF8" />
            ) : (
              <Folder size={14} color="#38BDF8" />
            )}
            <span>
              {tab === 'model'
                ? t('explorer.modelTitle')
                : tab === 'diagrams'
                  ? t('explorer.diagramsTitle')
                  : t('explorer.filesTitle')}
            </span>
          </span>
        ) : (
          <span>{t('explorer.title')}</span>
        )}
        <div style={{ display: 'flex', gap: 2 }}>
          {(!dedicatedMode || tab === 'model' || tab === 'diagrams') && (
            <>
              <button type="button" className="dock-btn" onClick={onNewProject} title={t('topbar.newProject')}>
                <FilePlus2 size={13} />
              </button>
              <button type="button" className="dock-btn" onClick={onNewDiagram} title={t('topbar.newDiagramBtn')}>
                <LayoutTemplate size={13} />
              </button>
            </>
          )}
          {dedicatedMode && tab === 'files' && (
            <button type="button" className="dock-btn" onClick={onOpenWorkspace} title={t('topbar.openFolder')}>
              <FolderOpen size={13} />
            </button>
          )}
          <button type="button" className="dock-btn" onClick={onToggleCollapse} title={t('explorer.collapse')}>
            <ChevronLeft size={14} />
          </button>
        </div>
      </div>

      {!dedicatedMode && (
        <div className="seg-tabs">
          <button
            type="button"
            className={`seg-tab ${tab === 'model' ? 'active' : ''}`}
            onClick={() => setTab('model')}
          >
            {t('explorer.modelTab')}
          </button>
          <button
            type="button"
            className={`seg-tab ${tab === 'files' ? 'active' : ''}`}
            onClick={() => setTab('files')}
          >
            <span>{t('explorer.filesTab')}</span>
            {gitFiles.length > 0 && (
              <span className="mono" style={{ fontSize: 9.5, color: '#F59E0B' }}>
                ({gitFiles.length})
              </span>
            )}
          </button>
        </div>
      )}

      {tab === 'model' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '8px 10px 4px' }}>
            <input
              className="input-dark"
              placeholder={t('explorer.filterElements')}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>

          <div className="panel-scroll" style={{ flex: 1, paddingTop: 4, gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="section-label" style={{ marginBottom: 0 }}>
                {project.name.toUpperCase()}
              </span>
              <button
                type="button"
                className="dock-btn"
                style={{ width: 22, height: 22 }}
                onClick={onNewPackage}
                title={t('explorer.newPackage')}
              >
                <FolderPlus size={12} />
              </button>
            </div>

            {isArchiMode ? (
              <>
                {ARCHI_LAYERS.map((lMeta) => {
                  const els = elementsByArchiLayer.get(lMeta.layer) ?? [];
                  const pkgKey = `archi-layer:${lMeta.layer}`;
                  const isOpen = !collapsedPkgs.has(pkgKey);
                  return (
                    <div key={pkgKey}>
                      <div
                        className="tree-row"
                        style={{ fontWeight: 600, color: '#CBD5E1' }}
                        onClick={() => togglePkg(pkgKey)}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <Layers size={12} color={lMeta.accent} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {locale === 'sk' ? lMeta.labelSk : lMeta.labelEn}
                          </span>
                        </span>
                        <span className="mono" style={{ fontSize: 10, color: '#64748B' }}>
                          {els.length}
                        </span>
                      </div>

                      {isOpen && (
                        <div style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 1 }}>
                          {els.length === 0 ? (
                            <div style={{ fontSize: 11, color: '#64748B', padding: '2px 8px' }}>
                              {t('explorer.emptyPackage')}
                            </div>
                          ) : (
                            els.map((el) => {
                              const badge = elementBadge(el);
                              const isUnused = !placedElementIds.has(el.id);
                              return (
                                <div
                                  key={el.id}
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData('application/x-nodus-element', el.id);
                                  }}
                                  onClick={() => onSelectElement(el.id)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    onElementContextMenu(el, e.clientX, e.clientY);
                                  }}
                                  className="tree-row"
                                  style={{ padding: '4px 6px' }}
                                  title={
                                    isUnused
                                      ? `${t('explorer.elementHint')} · ${t('archi.unusedInViews')}`
                                      : t('explorer.elementHint')
                                  }
                                >
                                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                    {el.kind.type === 'archimate' ? (
                                      <ArchiConceptIcon concept={el.kind.data.concept} size={13} color={lMeta.accent} />
                                    ) : (
                                      <span className="type-badge" style={{ background: badge.bg, color: badge.fg }}>
                                        {badge.text}
                                      </span>
                                    )}
                                    <span
                                      style={{
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                        color: isUnused ? '#94A3B8' : undefined,
                                        fontStyle: isUnused ? 'italic' : undefined,
                                      }}
                                    >
                                      {el.name}
                                    </span>
                                  </span>
                                  {isUnused && (
                                    <span
                                      className="mono"
                                      style={{ fontSize: 9, color: '#64748B' }}
                                      title={t('archi.unusedInViews')}
                                    >
                                      ○
                                    </span>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Archi Relations Folder */}
                {(() => {
                  const allRels = Object.values(project.relations).filter((r) => {
                    const q = filter.trim().toLowerCase();
                    if (!q) return true;
                    const sn = project.elements[r.source_id]?.name.toLowerCase() ?? '';
                    const tn = project.elements[r.target_id]?.name.toLowerCase() ?? '';
                    return sn.includes(q) || tn.includes(q) || r.kind.includes(q);
                  });
                  const relOpen = !collapsedPkgs.has('archi-folder:relations');
                  return (
                    <div>
                      <div
                        className="tree-row"
                        style={{ fontWeight: 600, color: '#CBD5E1' }}
                        onClick={() => togglePkg('archi-folder:relations')}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          {relOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <Folder size={12} color="#38BDF8" />
                          <span>{t('explorer.relationsFolder')}</span>
                        </span>
                        <span className="mono" style={{ fontSize: 10, color: '#64748B' }}>
                          {allRels.length}
                        </span>
                      </div>
                      {relOpen && (
                        <div style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 1 }}>
                          {allRels.slice(0, 80).map((r) => {
                            const sn = project.elements[r.source_id]?.name ?? '?';
                            const tn = project.elements[r.target_id]?.name ?? '?';
                            const lbl = getLocalizedArchiRelationLabel(locale, r.kind);
                            return (
                              <button
                                key={r.id}
                                type="button"
                                className="tree-row"
                                style={{ width: '100%', background: 'transparent', border: 'none', padding: '3px 6px' }}
                                onClick={() =>
                                  onSelectRelation ? onSelectRelation(r.id) : onSelectElement(r.source_id)
                                }
                                title={`${sn} — ${lbl} → ${tn}`}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                  <RelationGlyph kind={r.kind} color="#38BDF8" />
                                  <span style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {sn} → {tn}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            ) : (
              packages.map((pkg) => {
              const els = elementsByPackage.get(pkg.id) ?? [];
              const isOpen = !collapsedPkgs.has(pkg.id);
              return (
                <div key={pkg.id}>
                  <div
                    className="tree-row"
                    style={{ fontWeight: 600, color: '#CBD5E1' }}
                    onClick={() => togglePkg(pkg.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onPackageContextMenu(pkg, e.clientX, e.clientY);
                    }}
                    title={t('explorer.packageHint')}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                      {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      <Folder size={12} color="#F59E0B" />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pkg.name}
                      </span>
                    </span>
                    <span className="mono" style={{ fontSize: 10, color: '#64748B' }}>
                      {els.length}
                    </span>
                  </div>

                  {isOpen && (
                    <div style={{ paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 1 }}>
                      {els.length === 0 ? (
                        <div style={{ fontSize: 11, color: '#64748B', padding: '2px 8px' }}>
                          {t('explorer.emptyPackage')}
                        </div>
                      ) : (
                        els.map((el) => {
                          const badge = elementBadge(el);
                          const members = getMemberPreview(el);
                          const hasMembers = members.length > 0;
                          const elOpen = expandedEls.has(el.id);
                          return (
                            <div key={el.id}>
                              <div
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.setData('application/x-nodus-element', el.id);
                                }}
                                onClick={() => onSelectElement(el.id)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  onElementContextMenu(el, e.clientX, e.clientY);
                                }}
                                className="tree-row"
                                style={{ padding: '4px 6px' }}
                                title={t('explorer.elementHint')}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                                  {hasMembers ? (
                                    <button
                                      type="button"
                                      style={{
                                        background: 'transparent',
                                        border: 'none',
                                        padding: 0,
                                        color: '#64748B',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                      }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleEl(el.id);
                                      }}
                                    >
                                      {elOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                                    </button>
                                  ) : (
                                    <span style={{ width: 11 }} />
                                  )}
                                  <span
                                    className="type-badge"
                                    style={{ background: badge.bg, color: badge.fg }}
                                  >
                                    {badge.text}
                                  </span>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {el.name}
                                  </span>
                                </span>
                              </div>

                              {elOpen && hasMembers && (
                                <div style={{ paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 1 }}>
                                  {members.map((m, idx) => (
                                    <div
                                      key={idx}
                                      className="mono"
                                      style={{
                                        fontSize: 10.5,
                                        color: '#64748B',
                                        padding: '1px 4px',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {m}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })
            )}
          </div>

          <div
            style={{
              borderTop: '1px solid #232938',
              padding: '8px 10px 10px',
              maxHeight: 195,
              overflowY: 'auto',
              background: 'rgba(11, 13, 18, 0.45)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span className="section-label" style={{ marginBottom: 0 }}>
                {t('explorer.diagrams', { count: diagrams.length })}
              </span>
              <button
                type="button"
                className="dock-btn"
                style={{ width: 20, height: 20 }}
                onClick={onNewDiagram}
                title={t('explorer.createDiagram')}
              >
                <Plus size={12} />
              </button>
            </div>

            {diagrams.length === 0 ? (
              <div style={{ fontSize: 11.5, color: '#64748B', padding: '4px 0' }}>
                {t('explorer.noDiagrams')}
              </div>
            ) : (
              diagrams.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className={`tree-row ${activeDiagram?.id === d.id ? 'active' : ''}`}
                  style={{
                    width: '100%',
                    background: activeDiagram?.id === d.id ? undefined : 'transparent',
                    border: 'none',
                  }}
                  onClick={() => onSelectDiagram(d.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onDiagramContextMenu(d, e.clientX, e.clientY);
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.name}
                  </span>
                  <span className="mono" style={{ fontSize: 9.5, color: '#64748B' }}>
                    {d.kind === 'eriksson_penker' ? 'EP' : d.kind.toUpperCase()}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : tab === 'diagrams' ? (
        <div className="panel-scroll" style={{ gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="section-label" style={{ marginBottom: 0 }}>
              {t('explorer.diagrams', { count: diagrams.length })}
            </span>
            <button
              type="button"
              className="pill-btn primary"
              style={{ height: 22, padding: '0 8px', fontSize: 10.5 }}
              onClick={onNewDiagram}
            >
              <Plus size={11} />
              <span>{t('explorer.createDiagram')}</span>
            </button>
          </div>
          {diagrams.length === 0 ? (
            <div style={{ fontSize: 12, color: '#64748B', padding: '12px 2px' }}>
              {t('explorer.noDiagrams')}
            </div>
          ) : (
            diagrams.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`tree-row ${activeDiagram?.id === d.id ? 'active' : ''}`}
                style={{
                  width: '100%',
                  background: activeDiagram?.id === d.id ? undefined : 'transparent',
                  border: 'none',
                  padding: '6px 8px',
                }}
                onClick={() => onSelectDiagram(d.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onDiagramContextMenu(d, e.clientX, e.clientY);
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  {renderDiagramIcon(d.kind, 13)}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.name}
                  </span>
                </span>
                <span className="mono" style={{ fontSize: 9.5, color: '#64748B' }}>
                  {d.nodes.length}
                </span>
              </button>
            ))
          )}
        </div>
      ) : (
        <div className="panel-scroll">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              className="mono"
              style={{
                fontSize: 10.5,
                color: '#64748B',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={workspaceDir ?? t('explorer.inMemory')}
            >
              {workspaceDir ? workspaceDir.split(/[\\/]/).slice(-2).join('/') : project.name}
            </span>
            <div style={{ display: 'flex', gap: 2 }}>
              <button type="button" className="dock-btn" style={{ width: 22, height: 22 }} onClick={onOpenWorkspace} title={t('topbar.openFolder')}>
                <FolderOpen size={12} />
              </button>
              <button type="button" className="dock-btn" style={{ width: 22, height: 22 }} onClick={onNewShowcase} title={t('explorer.resetShowcase')}>
                <RotateCcw size={12} />
              </button>
            </div>
          </div>

          <input
            className="input-dark"
            placeholder={t('explorer.filterFiles')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />

          <div>
            <div className="section-label">{t('explorer.workspaceFiles', { count: workspaceFiles.length })}</div>
            {workspaceFiles
              .filter((f) => !filter.trim() || f.toLowerCase().includes(filter.trim().toLowerCase()))
              .map((rel) => {
                const st = statusMap.get(rel);
                const isScript = rel.startsWith('scripts/') && rel.endsWith('.py') && !rel.endsWith('nodus_sdk.py');
                const stColor = st === 'A' ? '#34D399' : st === 'D' ? '#F87171' : '#F59E0B';
                return (
                  <div key={rel} className="tree-row">
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      {isScript ? <FileCode2 size={12} color="#38BDF8" /> : <Folder size={11} color="#64748B" />}
                      <span
                        className="mono"
                        style={{
                          fontSize: 11,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {rel}
                      </span>
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {st && (
                        <span className="mono" style={{ fontSize: 10, color: stColor, fontWeight: 700 }}>
                          {st}
                        </span>
                      )}
                      {isScript && (
                        <button
                          type="button"
                          className="dock-btn"
                          style={{ width: 20, height: 20 }}
                          title={t('explorer.runScript', { path: rel })}
                          onClick={() => onRunScript(rel)}
                        >
                          <Play size={11} color="#34D399" />
                        </button>
                      )}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </aside>
  );
};

function elementBadge(el: Element): { text: string; bg: string; fg: string } {
  switch (el.kind.type) {
    case 'class':
      return { text: 'C', bg: 'rgba(var(--accent-rgb),0.18)', fg: 'var(--accent-cobalt)' };
    case 'abstract_class':
      return { text: 'A', bg: 'rgba(167,139,250,0.18)', fg: '#A78BFA' };
    case 'interface':
      return { text: 'I', bg: 'rgba(56,189,248,0.18)', fg: '#38BDF8' };
    case 'enum':
      return { text: 'E', bg: 'rgba(167,139,250,0.18)', fg: '#A78BFA' };
    case 'package_node':
      return { text: 'P', bg: 'rgba(148,163,184,0.18)', fg: '#94A3B8' };
    case 'actor':
      return { text: 'Ac', bg: 'rgba(52,211,153,0.18)', fg: '#34D399' };
    case 'use_case':
      return { text: 'UC', bg: 'rgba(52,211,153,0.18)', fg: '#34D399' };
    case 'lifeline':
      return { text: 'LL', bg: 'rgba(var(--accent-rgb),0.18)', fg: 'var(--accent-cobalt)' };
    case 'bpmn_task':
      return { text: 'T', bg: 'rgba(var(--accent-rgb),0.18)', fg: 'var(--accent-cobalt)' };
    case 'bpmn_gateway':
      return { text: 'G', bg: 'rgba(167,139,250,0.18)', fg: '#A78BFA' };
    case 'bpmn_event':
      return { text: 'Ev', bg: 'rgba(52,211,153,0.18)', fg: '#34D399' };
    case 'ep_process':
      return { text: 'EP', bg: 'rgba(var(--accent-rgb),0.18)', fg: 'var(--accent-cobalt)' };
    case 'ep_goal':
      return { text: 'Gl', bg: 'rgba(52,211,153,0.18)', fg: '#34D399' };
    case 'ep_resource':
      return { text: 'Rs', bg: 'rgba(56,189,248,0.18)', fg: '#38BDF8' };
    case 'archimate': {
      const meta = ARCHI_CONCEPT_MAP[el.kind.data.concept];
      const lMeta = meta ? ARCHI_LAYER_MAP[meta.layer] : ARCHI_LAYER_MAP.other;
      const abbr = el.kind.data.concept
        .split('_')
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('')
        .slice(0, 2);
      return { text: abbr || 'AR', bg: lMeta.darkTint, fg: lMeta.accent };
    }
    case 'sketch_sticky':
      return { text: 'St', bg: 'rgba(245,158,11,0.18)', fg: '#F59E0B' };
    case 'sketch_group':
      return { text: 'Gr', bg: 'rgba(148,163,184,0.18)', fg: '#94A3B8' };
    default:
      return { text: 'N', bg: 'rgba(245,158,11,0.18)', fg: '#F59E0B' };
  }
}

function getMemberPreview(el: Element): string[] {
  if (
    el.kind.type === 'class' ||
    el.kind.type === 'abstract_class' ||
    el.kind.type === 'interface'
  ) {
    return [
      ...el.kind.data.attributes.map(formatAttrText),
      ...el.kind.data.operations.map(formatOpText),
    ];
  }
  if (el.kind.type === 'enum') {
    return el.kind.data.literals;
  }
  return [];
}
