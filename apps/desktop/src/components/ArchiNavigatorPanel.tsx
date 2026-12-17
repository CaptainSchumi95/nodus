import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Compass } from 'lucide-react';
import { useI18n } from '../i18n';
import { getLocalizedArchiRelationLabel } from '../i18n/palette';
import type { Element, Project, Relation } from '../types/nodus';
import { ArchiConceptIcon } from './ArchiConceptIcon';
import { ResizeHandle } from './ResizeHandle';

interface ArchiNavigatorPanelProps {
  project: Project;
  focusElementId: string | null;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  onClose: () => void;
  onSelectElement: (elementId: string) => void;
  onSelectRelation?: (relationId: string) => void;
}

const NavBranch: React.FC<{
  project: Project;
  elementId: string;
  depth: number;
  visited: Set<string>;
  onSelectElement: (id: string) => void;
  onSelectRelation?: (relId: string) => void;
}> = ({ project, elementId, depth, visited, onSelectElement, onSelectRelation }) => {
  const { locale, t } = useI18n();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const { outgoing, incoming } = useMemo(() => {
    const out: Array<{ rel: Relation; target: Element }> = [];
    const inc: Array<{ rel: Relation; source: Element }> = [];
    for (const r of Object.values(project.relations)) {
      if (r.source_id === elementId) {
        const dst = project.elements[r.target_id];
        if (dst) out.push({ rel: r, target: dst });
      }
      if (r.target_id === elementId) {
        const src = project.elements[r.source_id];
        if (src) inc.push({ rel: r, source: src });
      }
    }
    out.sort((a, b) => a.target.name.localeCompare(b.target.name));
    inc.sort((a, b) => a.source.name.localeCompare(b.source.name));
    return { outgoing: out, incoming: inc };
  }, [project.elements, project.relations, elementId]);

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (depth > 4) return null;

  return (
    <div style={{ paddingLeft: depth > 0 ? 12 : 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
      {outgoing.length > 0 && (
        <div className="nav-group-label">
          <ArrowUpRight size={11} color="#4F8CFF" />
          <span>{t('navigator.outgoing', { count: outgoing.length })}</span>
        </div>
      )}
      {outgoing.map(({ rel, target }) => {
        const key = `out:${rel.id}:${target.id}`;
        const canExpand = !visited.has(target.id) && depth < 4;
        const isOpen = expanded.has(key);
        const relLbl = getLocalizedArchiRelationLabel(locale, rel.kind);
        return (
          <div key={key}>
            <div
              className="tree-row"
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-nodus-element', target.id)}
              onClick={() => onSelectElement(target.id)}
              title={`${relLbl} → ${target.name}`}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                {canExpand ? (
                  <button
                    type="button"
                    className="dock-btn"
                    style={{ width: 16, height: 16 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(key);
                    }}
                  >
                    {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  </button>
                ) : (
                  <span style={{ width: 16 }} />
                )}
                {target.kind.type === 'archimate' && (
                  <ArchiConceptIcon concept={target.kind.data.concept} size={13} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {target.name}
                </span>
              </span>
              <span
                className="mono"
                style={{ fontSize: 9.5, color: '#64748B', flexShrink: 0 }}
                onClick={(e) => {
                  if (onSelectRelation) {
                    e.stopPropagation();
                    onSelectRelation(rel.id);
                  }
                }}
              >
                {relLbl}
              </span>
            </div>
            {isOpen && (
              <NavBranch
                project={project}
                elementId={target.id}
                depth={depth + 1}
                visited={new Set([...visited, target.id])}
                onSelectElement={onSelectElement}
                onSelectRelation={onSelectRelation}
              />
            )}
          </div>
        );
      })}

      {incoming.length > 0 && (
        <div className="nav-group-label" style={{ marginTop: 4 }}>
          <ArrowDownLeft size={11} color="#38BDF8" />
          <span>{t('navigator.incoming', { count: incoming.length })}</span>
        </div>
      )}
      {incoming.map(({ rel, source }) => {
        const key = `in:${rel.id}:${source.id}`;
        const canExpand = !visited.has(source.id) && depth < 4;
        const isOpen = expanded.has(key);
        const relLbl = getLocalizedArchiRelationLabel(locale, rel.kind);
        return (
          <div key={key}>
            <div
              className="tree-row"
              draggable
              onDragStart={(e) => e.dataTransfer.setData('application/x-nodus-element', source.id)}
              onClick={() => onSelectElement(source.id)}
              title={`${source.name} — ${relLbl}`}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                {canExpand ? (
                  <button
                    type="button"
                    className="dock-btn"
                    style={{ width: 16, height: 16 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(key);
                    }}
                  >
                    {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  </button>
                ) : (
                  <span style={{ width: 16 }} />
                )}
                {source.kind.type === 'archimate' && (
                  <ArchiConceptIcon concept={source.kind.data.concept} size={13} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {source.name}
                </span>
              </span>
              <span
                className="mono"
                style={{ fontSize: 9.5, color: '#64748B', flexShrink: 0 }}
                onClick={(e) => {
                  if (onSelectRelation) {
                    e.stopPropagation();
                    onSelectRelation(rel.id);
                  }
                }}
              >
                {relLbl}
              </span>
            </div>
            {isOpen && (
              <NavBranch
                project={project}
                elementId={source.id}
                depth={depth + 1}
                visited={new Set([...visited, source.id])}
                onSelectElement={onSelectElement}
                onSelectRelation={onSelectRelation}
              />
            )}
          </div>
        );
      })}

      {outgoing.length === 0 && incoming.length === 0 && (
        <div style={{ fontSize: 11.5, color: '#64748B', padding: '6px 4px' }}>
          {t('navigator.noRelations')}
        </div>
      )}
    </div>
  );
};

export const ArchiNavigatorPanel: React.FC<ArchiNavigatorPanelProps> = ({
  project,
  focusElementId,
  width,
  onResize,
  onResetWidth,
  onClose,
  onSelectElement,
  onSelectRelation,
}) => {
  const { t } = useI18n();
  const elements = useMemo(
    () => Object.values(project.elements).sort((a, b) => a.name.localeCompare(b.name)),
    [project.elements],
  );
  const rootEl =
    (focusElementId && project.elements[focusElementId]) || elements[0] || null;
  const widthStyle = width ? { width, minWidth: width, maxWidth: width } : undefined;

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
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Compass size={14} color="#38BDF8" />
          <span>{t('navigator.title')}</span>
        </span>
        <button type="button" className="dock-btn" onClick={onClose} title={t('explorer.collapse')}>
          <ChevronLeft size={14} />
        </button>
      </div>

      <div className="panel-scroll">
        {!rootEl ? (
          <div style={{ fontSize: 12, color: '#64748B' }}>{t('navigator.empty')}</div>
        ) : (
          <>
            <div>
              <div className="section-label">{t('navigator.focusElement')}</div>
              <select
                className="input-dark"
                value={rootEl.id}
                onChange={(e) => onSelectElement(e.target.value)}
              >
                {elements.map((el) => (
                  <option key={el.id} value={el.id}>
                    {el.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="nav-root-card">
              {rootEl.kind.type === 'archimate' && (
                <ArchiConceptIcon concept={rootEl.kind.data.concept} size={16} />
              )}
              <span style={{ fontWeight: 700, fontSize: 12.5, color: '#F1F5F9' }}>
                {rootEl.name}
              </span>
            </div>
            <NavBranch
              project={project}
              elementId={rootEl.id}
              depth={0}
              visited={new Set([rootEl.id])}
              onSelectElement={onSelectElement}
              onSelectRelation={onSelectRelation}
            />
          </>
        )}
      </div>
    </aside>
  );
};
