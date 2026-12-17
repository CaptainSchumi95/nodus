import React, { useMemo, useState } from 'react';
import { Grid3X3, Plus, Search, X } from 'lucide-react';
import * as bridge from '../api/bridge';
import {
  ARCHI_CONCEPT_MAP,
  ARCHI_LAYERS,
  ARCHI_LAYER_MAP,
  ARCHI_RELATIONS,
  ARCHI_RELATION_BY_KIND,
} from '../canvas/archimate';
import { useI18n } from '../i18n';
import type {
  ArchiLayer,
  ArchiRelationKind,
  Element,
  Project,
  Relation,
  RelationKind,
} from '../types/nodus';
import { RelationGlyph } from './RelationGlyph';

interface ArchiMatrixViewProps {
  project: Project;
  onSelectElement: (elementId: string) => void;
  onSelectRelation: (relationId: string) => void;
  onCreateRelation: (
    sourceId: string,
    targetId: string,
    relationKind: RelationKind,
  ) => Promise<void>;
}

const SHORT_CODES: Record<RelationKind, string> = {
  archi_composition: 'Co',
  archi_aggregation: 'Ag',
  archi_assignment: 'As',
  archi_realization: 'Re',
  archi_serving: 'Se',
  archi_access: 'Ac',
  archi_influence: 'In',
  archi_association: '~',
  archi_triggering: 'Tr',
  archi_flow: 'Fl',
  archi_specialization: 'Sp',
  generalization: 'Ge',
  realization: 'Re',
  association: '~',
  directed_association: '->',
  aggregation: 'Ag',
  composition: 'Co',
  dependency: 'De',
  note_link: 'N',
  include: 'Inc',
  extend: 'Ext',
  sync_message: 'Sm',
  async_message: 'Am',
  return_message: 'Rm',
  create_message: 'Cm',
  destroy_message: 'Dm',
  control_flow: 'Cf',
  object_flow: 'Of',
  transition: 'Tr',
  sequence_flow: 'Sf',
  message_flow: 'Mf',
  data_association: 'Da',
  ep_input: 'In',
  ep_output: 'Out',
  ep_control: 'Ct',
  ep_achieve: 'Ac',
  ep_supply: 'Su',
};

export const ArchiMatrixView: React.FC<ArchiMatrixViewProps> = ({
  project,
  onSelectElement,
  onSelectRelation,
  onCreateRelation,
}) => {
  const { locale, t } = useI18n();
  const [rowLayer, setRowLayer] = useState<'all' | ArchiLayer>('all');
  const [colLayer, setColLayer] = useState<'all' | ArchiLayer>('all');
  const [rowFilter, setRowFilter] = useState('');
  const [colFilter, setColFilter] = useState('');
  const [activeCell, setActiveCell] = useState<{
    rowEl: Element;
    colEl: Element;
    validRels: ArchiRelationKind[];
    loading: boolean;
  } | null>(null);

  const archiElements = useMemo(() => {
    return Object.values(project.elements)
      .filter((e) => e.kind.type === 'archimate')
      .sort((a, b) => {
        const ca = a.kind.type === 'archimate' ? a.kind.data.concept : null;
        const cb = b.kind.type === 'archimate' ? b.kind.data.concept : null;
        if (!ca || !cb) return 0;
        const la = ARCHI_LAYERS.findIndex((l) => l.layer === ARCHI_CONCEPT_MAP[ca].layer);
        const lb = ARCHI_LAYERS.findIndex((l) => l.layer === ARCHI_CONCEPT_MAP[cb].layer);
        if (la !== lb) return la - lb;
        return a.name.localeCompare(b.name);
      });
  }, [project.elements]);

  const rowElements = useMemo(() => {
    const q = rowFilter.trim().toLowerCase();
    return archiElements.filter((el) => {
      if (el.kind.type !== 'archimate') return false;
      const layer = ARCHI_CONCEPT_MAP[el.kind.data.concept].layer;
      if (rowLayer !== 'all' && layer !== rowLayer) return false;
      if (q && !el.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [archiElements, rowLayer, rowFilter]);

  const colElements = useMemo(() => {
    const q = colFilter.trim().toLowerCase();
    return archiElements.filter((el) => {
      if (el.kind.type !== 'archimate') return false;
      const layer = ARCHI_CONCEPT_MAP[el.kind.data.concept].layer;
      if (colLayer !== 'all' && layer !== colLayer) return false;
      if (q && !el.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [archiElements, colLayer, colFilter]);

  const relationsByPair = useMemo(() => {
    const map = new Map<string, Relation[]>();
    for (const rel of Object.values(project.relations)) {
      const k1 = `${rel.source_id}::${rel.target_id}`;
      const list = map.get(k1) ?? [];
      list.push(rel);
      map.set(k1, list);
    }
    return map;
  }, [project.relations]);

  const openCell = async (rowEl: Element, colEl: Element) => {
    if (rowEl.id === colEl.id) return;
    if (rowEl.kind.type !== 'archimate' || colEl.kind.type !== 'archimate') return;
    setActiveCell({ rowEl, colEl, validRels: [], loading: true });
    try {
      const valid = await bridge.getValidArchimateRelations(
        rowEl.kind.data.concept,
        colEl.kind.data.concept,
      );
      setActiveCell({ rowEl, colEl, validRels: valid, loading: false });
    } catch {
      setActiveCell({
        rowEl,
        colEl,
        validRels: ARCHI_RELATIONS.map((r) => r.kind),
        loading: false,
      });
    }
  };

  const activeCellRels = activeCell
    ? relationsByPair.get(`${activeCell.rowEl.id}::${activeCell.colEl.id}`) ?? []
    : [];

  return (
    <div className="archi-matrix-shell">
      <div className="archi-matrix-toolbar">
        <div className="archi-matrix-title">
          <Grid3X3 size={15} color="#38BDF8" />
          <span>{t('archi.matrixTitle')}</span>
          <span className="archi-matrix-count mono">
            {rowElements.length} x {colElements.length}
          </span>
        </div>

        <div className="archi-matrix-filters">
          <label className="archi-matrix-filter">
            <span>{t('archi.matrixRows')}</span>
            <select
              className="insp-input"
              value={rowLayer}
              onChange={(e) => setRowLayer(e.target.value as 'all' | ArchiLayer)}
            >
              <option value="all">{t('archi.allLayers')}</option>
              {ARCHI_LAYERS.map((l) => (
                <option key={l.layer} value={l.layer}>
                  {locale === 'sk' ? l.labelSk : l.labelEn}
                </option>
              ))}
            </select>
            <div className="archi-matrix-search">
              <Search size={11} />
              <input
                value={rowFilter}
                onChange={(e) => setRowFilter(e.target.value)}
                placeholder={t('explorer.filterElements')}
              />
            </div>
          </label>

          <label className="archi-matrix-filter">
            <span>{t('archi.matrixCols')}</span>
            <select
              className="insp-input"
              value={colLayer}
              onChange={(e) => setColLayer(e.target.value as 'all' | ArchiLayer)}
            >
              <option value="all">{t('archi.allLayers')}</option>
              {ARCHI_LAYERS.map((l) => (
                <option key={l.layer} value={l.layer}>
                  {locale === 'sk' ? l.labelSk : l.labelEn}
                </option>
              ))}
            </select>
            <div className="archi-matrix-search">
              <Search size={11} />
              <input
                value={colFilter}
                onChange={(e) => setColFilter(e.target.value)}
                placeholder={t('explorer.filterElements')}
              />
            </div>
          </label>
        </div>
      </div>

      {archiElements.length === 0 ? (
        <div className="empty-state" style={{ padding: 48 }}>
          {t('archi.matrixEmpty')}
        </div>
      ) : (
        <div className="archi-matrix-body">
          <div className="archi-matrix-scroll">
            <table className="archi-matrix-table">
              <thead>
                <tr>
                  <th className="archi-matrix-corner">
                    {t('archi.matrixCorner')}
                  </th>
                  {colElements.map((colEl) => {
                    const meta =
                      colEl.kind.type === 'archimate'
                        ? ARCHI_CONCEPT_MAP[colEl.kind.data.concept]
                        : null;
                    const accent = meta ? ARCHI_LAYER_MAP[meta.layer].accent : '#94A3B8';
                    return (
                      <th
                        key={colEl.id}
                        className="archi-matrix-colhdr"
                        title={`${colEl.name} (${meta ? (locale === 'sk' ? meta.labelSk : meta.labelEn) : ''})`}
                        onClick={() => onSelectElement(colEl.id)}
                      >
                        <div className="archi-matrix-colinner">
                          <span className="archi-layer-dot" style={{ background: accent }} />
                          <span className="archi-matrix-colname">{colEl.name}</span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rowElements.map((rowEl) => {
                  const meta =
                    rowEl.kind.type === 'archimate'
                      ? ARCHI_CONCEPT_MAP[rowEl.kind.data.concept]
                      : null;
                  const accent = meta ? ARCHI_LAYER_MAP[meta.layer].accent : '#94A3B8';
                  return (
                    <tr key={rowEl.id}>
                      <th
                        className="archi-matrix-rowhdr"
                        onClick={() => onSelectElement(rowEl.id)}
                        title={`${rowEl.name} (${meta ? (locale === 'sk' ? meta.labelSk : meta.labelEn) : ''})`}
                      >
                        <span className="archi-layer-dot" style={{ background: accent }} />
                        <span className="archi-matrix-rowname">{rowEl.name}</span>
                        {meta && (
                          <span className="archi-matrix-concept">
                            {locale === 'sk' ? meta.labelSk : meta.labelEn}
                          </span>
                        )}
                      </th>
                      {colElements.map((colEl) => {
                        if (rowEl.id === colEl.id) {
                          return <td key={colEl.id} className="archi-matrix-cell diag">—</td>;
                        }
                        const rels = relationsByPair.get(`${rowEl.id}::${colEl.id}`) ?? [];
                        const isSelected =
                          activeCell?.rowEl.id === rowEl.id && activeCell?.colEl.id === colEl.id;
                        return (
                          <td
                            key={colEl.id}
                            className={`archi-matrix-cell${rels.length > 0 ? ' filled' : ''}${isSelected ? ' active' : ''}`}
                            onClick={() => void openCell(rowEl, colEl)}
                            title={`${rowEl.name} -> ${colEl.name}`}
                          >
                            {rels.length > 0 ? (
                              <div className="archi-matrix-badges">
                                {rels.slice(0, 2).map((r) => (
                                  <span key={r.id} className="archi-matrix-badge mono">
                                    {SHORT_CODES[r.kind] ?? '?'}
                                  </span>
                                ))}
                                {rels.length > 2 && (
                                  <span className="archi-matrix-more mono">+{rels.length - 2}</span>
                                )}
                              </div>
                            ) : (
                              <span className="archi-matrix-plus">
                                <Plus size={10} />
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {activeCell && (
            <div className="archi-matrix-drawer">
              <div className="archi-matrix-drawer-head">
                <div className="archi-matrix-pair">
                  <span style={{ color: '#F1F5F9', fontWeight: 600 }}>{activeCell.rowEl.name}</span>
                  <span style={{ color: '#64748B' }}>→</span>
                  <span style={{ color: '#38BDF8', fontWeight: 600 }}>{activeCell.colEl.name}</span>
                </div>
                <button
                  type="button"
                  className="dock-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={() => setActiveCell(null)}
                >
                  <X size={13} />
                </button>
              </div>

              {activeCellRels.length > 0 && (
                <div className="archi-matrix-existing">
                  <div className="insp-label" style={{ marginBottom: 4 }}>
                    {t('archi.existingRelations')}
                  </div>
                  {activeCellRels.map((r) => {
                    const rm = ARCHI_RELATION_BY_KIND[r.kind];
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className="archi-matrix-rel-row"
                        onClick={() => onSelectRelation(r.id)}
                      >
                        <RelationGlyph kind={r.kind} color="#38BDF8" />
                        <span>{rm ? (locale === 'sk' ? rm.labelSk : rm.labelEn) : r.kind}</span>
                        {r.label && <span className="mono" style={{ color: '#64748B' }}>· {r.label}</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="insp-label" style={{ marginTop: 8, marginBottom: 6 }}>
                {t('archi.addValidRelation')}
              </div>
              {activeCell.loading ? (
                <div className="empty-state">{t('common.loading')}</div>
              ) : (
                <div className="archi-matrix-add-grid">
                  {activeCell.validRels.map((rk) => {
                    const meta = ARCHI_RELATIONS.find((x) => x.kind === rk);
                    if (!meta) return null;
                    return (
                      <button
                        key={rk}
                        type="button"
                        className="pill-btn"
                        style={{ justifyContent: 'flex-start', padding: '5px 8px' }}
                        onClick={() =>
                          void onCreateRelation(
                            activeCell.rowEl.id,
                            activeCell.colEl.id,
                            meta.relationKind,
                          )
                        }
                      >
                        <RelationGlyph kind={meta.relationKind} color="#38BDF8" />
                        <span>{locale === 'sk' ? meta.labelSk : meta.labelEn}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
