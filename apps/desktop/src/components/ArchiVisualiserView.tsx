import React, { useMemo, useState } from 'react';
import { Network, Target } from 'lucide-react';
import {
  ARCHI_CONCEPT_MAP,
  ARCHI_LAYERS,
  ARCHI_LAYER_MAP,
  getArchiConceptColors,
} from '../canvas/archimate';
import { useI18n } from '../i18n';
import { getLocalizedArchiRelationLabel } from '../i18n/palette';
import { useSettings } from '../settings/context';
import type { ArchiLayer, Element, Project, Relation } from '../types/nodus';
import { ArchiConceptIcon } from './ArchiConceptIcon';

interface ArchiVisualiserViewProps {
  project: Project;
  focusElementId: string | null;
  onSelectElement: (elementId: string) => void;
  onJumpToElement: (elementId: string) => void;
}

interface PlacedNode {
  el: Element;
  x: number;
  y: number;
  ring: 0 | 1 | 2;
}

export const ArchiVisualiserView: React.FC<ArchiVisualiserViewProps> = ({
  project,
  focusElementId,
  onSelectElement,
  onJumpToElement,
}) => {
  const { locale, t } = useI18n();
  const { settings } = useSettings();
  const [depth, setDepth] = useState<1 | 2>(1);
  const [enabledLayers, setEnabledLayers] = useState<Set<ArchiLayer>>(
    () => new Set(ARCHI_LAYERS.map((l) => l.layer)),
  );

  const elementsList = useMemo(
    () => Object.values(project.elements).sort((a, b) => a.name.localeCompare(b.name)),
    [project.elements],
  );

  const centerEl = useMemo(() => {
    if (focusElementId && project.elements[focusElementId]) {
      return project.elements[focusElementId]!;
    }
    return elementsList[0] ?? null;
  }, [focusElementId, project.elements, elementsList]);

  const toggleLayer = (layer: ArchiLayer) => {
    setEnabledLayers((prev) => {
      const next = new Set(prev);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
  };

  const graph = useMemo(() => {
    if (!centerEl) return { nodes: [] as PlacedNode[], edges: [] as Relation[] };
    const allRels = Object.values(project.relations);
    const layerOf = (el: Element): ArchiLayer =>
      el.kind.type === 'archimate' ? ARCHI_CONCEPT_MAP[el.kind.data.concept].layer : 'other';

    const ring1Ids = new Set<string>();
    const ring2Ids = new Set<string>();
    const keptRels: Relation[] = [];

    for (const r of allRels) {
      if (r.source_id === centerEl.id && r.target_id !== centerEl.id) {
        const other = project.elements[r.target_id];
        if (other && enabledLayers.has(layerOf(other))) {
          ring1Ids.add(other.id);
          keptRels.push(r);
        }
      } else if (r.target_id === centerEl.id && r.source_id !== centerEl.id) {
        const other = project.elements[r.source_id];
        if (other && enabledLayers.has(layerOf(other))) {
          ring1Ids.add(other.id);
          keptRels.push(r);
        }
      }
    }

    if (depth === 2) {
      for (const r of allRels) {
        const sIn1 = ring1Ids.has(r.source_id);
        const tIn1 = ring1Ids.has(r.target_id);
        if (sIn1 && r.target_id !== centerEl.id && !ring1Ids.has(r.target_id)) {
          const other = project.elements[r.target_id];
          if (other && enabledLayers.has(layerOf(other))) {
            ring2Ids.add(other.id);
            keptRels.push(r);
          }
        } else if (tIn1 && r.source_id !== centerEl.id && !ring1Ids.has(r.source_id)) {
          const other = project.elements[r.source_id];
          if (other && enabledLayers.has(layerOf(other))) {
            ring2Ids.add(other.id);
            keptRels.push(r);
          }
        }
      }
    }

    const cx = 480;
    const cy = 310;
    const placed: PlacedNode[] = [{ el: centerEl, x: cx, y: cy, ring: 0 }];

    const r1List = Array.from(ring1Ids)
      .map((id) => project.elements[id]!)
      .filter(Boolean);
    const r1Radius = Math.max(175, Math.min(245, r1List.length * 24));
    r1List.forEach((el, idx) => {
      const angle = (idx / Math.max(1, r1List.length)) * Math.PI * 2 - Math.PI / 2;
      placed.push({
        el,
        x: cx + Math.cos(angle) * r1Radius,
        y: cy + Math.sin(angle) * r1Radius,
        ring: 1,
      });
    });

    const r2List = Array.from(ring2Ids)
      .map((id) => project.elements[id]!)
      .filter(Boolean);
    const r2Radius = r1Radius + 135;
    r2List.forEach((el, idx) => {
      const angle = (idx / Math.max(1, r2List.length)) * Math.PI * 2 - Math.PI / 2 + 0.18;
      placed.push({
        el,
        x: cx + Math.cos(angle) * r2Radius,
        y: cy + Math.sin(angle) * r2Radius,
        ring: 2,
      });
    });

    return { nodes: placed, edges: keptRels };
  }, [centerEl, project.elements, project.relations, depth, enabledLayers]);

  const posMap = useMemo(() => new Map(graph.nodes.map((n) => [n.el.id, n])), [graph.nodes]);

  return (
    <div className="archi-visualiser">
      <div className="archi-matrix-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
            <Network size={14} color="#38BDF8" />
            <span>{t('visualiser.title')}</span>
          </span>
          <select
            className="input-dark"
            style={{ width: 220, height: 28, fontSize: 12 }}
            value={centerEl?.id ?? ''}
            onChange={(e) => e.target.value && onSelectElement(e.target.value)}
          >
            {elementsList.map((el) => (
              <option key={el.id} value={el.id}>
                {el.name}
              </option>
            ))}
          </select>
          <div className="seg-choice-group">
            <button
              type="button"
              className={`seg-choice ${depth === 1 ? 'active' : ''}`}
              onClick={() => setDepth(1)}
            >
              1-Hop
            </button>
            <button
              type="button"
              className={`seg-choice ${depth === 2 ? 'active' : ''}`}
              onClick={() => setDepth(2)}
            >
              2-Hop
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {ARCHI_LAYERS.map((l) => {
            const on = enabledLayers.has(l.layer);
            return (
              <button
                key={l.layer}
                type="button"
                className={`pill-btn ${on ? 'active-cyan' : ''}`}
                style={{
                  height: 24,
                  fontSize: 10.5,
                  opacity: on ? 1 : 0.45,
                  borderColor: on ? l.accent : undefined,
                }}
                onClick={() => toggleLayer(l.layer)}
              >
                <span className="archi-layer-dot" style={{ background: l.accent }} />
                <span>{locale === 'sk' ? l.labelSk : l.labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {!centerEl ? (
        <div className="dashboard-empty" style={{ flex: 1 }}>
          <div style={{ color: '#94A3B8', fontSize: 13 }}>{t('visualiser.empty')}</div>
        </div>
      ) : (
        <div className="archi-visualiser-stage">
          <div className="archi-visualiser-hint mono">
            <Target size={11} color="#38BDF8" />
            <span>{t('visualiser.hint')}</span>
          </div>
          <svg viewBox="0 0 960 620" className="archi-visualiser-svg">
            <defs>
              <marker
                id="visArrow"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M 1 1 L 7 4 L 1 7 z" fill="#64748B" />
              </marker>
            </defs>

            <circle cx="480" cy="310" r="190" fill="none" stroke="rgba(56,189,248,0.10)" strokeDasharray="4 4" />
            {depth === 2 && (
              <circle cx="480" cy="310" r="325" fill="none" stroke="rgba(79,140,255,0.08)" strokeDasharray="4 4" />
            )}

            {graph.edges.map((rel) => {
              const s = posMap.get(rel.source_id);
              const d = posMap.get(rel.target_id);
              if (!s || !d) return null;
              const mx = (s.x + d.x) * 0.5;
              const my = (s.y + d.y) * 0.5;
              const label = rel.label?.trim() || getLocalizedArchiRelationLabel(locale, rel.kind);
              return (
                <g key={rel.id}>
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={d.x}
                    y2={d.y}
                    stroke="#475569"
                    strokeWidth="1.5"
                    markerEnd="url(#visArrow)"
                  />
                  <rect
                    x={mx - 42}
                    y={my - 9}
                    width="84"
                    height="16"
                    rx="4"
                    fill="#0B0D12"
                    fillOpacity="0.92"
                    stroke="#232938"
                    strokeWidth="0.8"
                  />
                  <text
                    x={mx}
                    y={my + 2}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="9.5"
                    fontFamily="'Roboto Condensed', sans-serif"
                  >
                    {label.slice(0, 16)}
                  </text>
                </g>
              );
            })}

            {graph.nodes.map((node) => {
              const isCenter = node.ring === 0;
              const concept = node.el.kind.type === 'archimate' ? node.el.kind.data.concept : null;
              const col = concept
                ? getArchiConceptColors(concept, settings.archimateColorStyle)
                : {
                    accent: '#4F8CFF',
                    fillTop: '#161B26',
                    border: '#4F8CFF',
                    textPrimary: '#F1F5F9',
                  };
              const accent = concept ? ARCHI_LAYER_MAP[ARCHI_CONCEPT_MAP[concept].layer].accent : '#4F8CFF';
              const w = isCenter ? 168 : 144;
              const h = isCenter ? 54 : 46;
              return (
                <g
                  key={node.el.id}
                  transform={`translate(${node.x - w * 0.5}, ${node.y - h * 0.5})`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectElement(node.el.id)}
                  onDoubleClick={() => onJumpToElement(node.el.id)}
                >
                  <rect
                    width={w}
                    height={h}
                    rx={isCenter ? 8 : 5}
                    fill={col.fillTop}
                    stroke={isCenter ? '#38BDF8' : accent}
                    strokeWidth={isCenter ? 2.2 : 1.3}
                  />
                  {concept && (
                    <g transform={`translate(${w - 20}, 8)`}>
                      <ArchiConceptIcon concept={concept} size={13} color={col.textPrimary} />
                    </g>
                  )}
                  <text
                    x={w * 0.5}
                    y={h * 0.5 + 4}
                    textAnchor="middle"
                    fill={col.textPrimary}
                    fontSize={isCenter ? '12.5' : '11.5'}
                    fontWeight="600"
                    fontFamily="'Oswald', 'Roboto Condensed', sans-serif"
                  >
                    {node.el.name.length > 20 ? `${node.el.name.slice(0, 19)}…` : node.el.name}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};
