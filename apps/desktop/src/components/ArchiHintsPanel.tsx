import React from 'react';
import { ChevronRight, HelpCircle } from 'lucide-react';
import {
  ARCHI_CONCEPT_MAP,
  ARCHI_LAYER_MAP,
  ARCHI_RELATIONS,
  ARCHI_RELATION_BY_KIND,
  ARCHI_VIEWPOINTS,
} from '../canvas/archimate';
import { useI18n } from '../i18n';
import type { Diagram, Element, Relation } from '../types/nodus';
import { ArchiConceptIcon } from './ArchiConceptIcon';
import { RelationGlyph } from './RelationGlyph';
import { ResizeHandle } from './ResizeHandle';
import type { PaletteHoverHint } from './StudioPalette';

interface ArchiHintsPanelProps {
  hoverHint: PaletteHoverHint;
  selectedElement: Element | null;
  selectedRelation: Relation | null;
  activeDiagram: Diagram | null;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  onClose: () => void;
}

export const ArchiHintsPanel: React.FC<ArchiHintsPanelProps> = ({
  hoverHint,
  selectedElement,
  selectedRelation,
  activeDiagram,
  width,
  onResize,
  onResetWidth,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const widthStyle = width ? { width, minWidth: width, maxWidth: width } : undefined;

  const conceptMeta =
    hoverHint?.kind === 'concept'
      ? ARCHI_CONCEPT_MAP[hoverHint.concept]
      : selectedElement?.kind.type === 'archimate'
        ? ARCHI_CONCEPT_MAP[selectedElement.kind.data.concept]
        : null;

  const relationMeta =
    hoverHint?.kind === 'relation'
      ? ARCHI_RELATIONS.find((r) => r.kind === hoverHint.relation) ?? null
      : !conceptMeta && selectedRelation
        ? ARCHI_RELATION_BY_KIND[selectedRelation.kind] ?? null
        : null;

  const viewpointMeta =
    !conceptMeta && !relationMeta && activeDiagram?.viewpoint
      ? ARCHI_VIEWPOINTS.find((v) => v.id === activeDiagram.viewpoint) ?? null
      : null;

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
          <HelpCircle size={14} color="#38BDF8" />
          <span>{t('hints.title')}</span>
        </span>
        <button type="button" className="dock-btn" onClick={onClose} title={t('common.close')}>
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="panel-scroll" style={{ gap: 12 }}>
        {conceptMeta ? (
          <div className="archi-hint-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <ArchiConceptIcon concept={conceptMeta.concept} size={18} />
              <div style={{ fontWeight: 700, fontSize: 13.5, color: '#F1F5F9' }}>
                {locale === 'sk' ? conceptMeta.labelSk : conceptMeta.labelEn}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              <span
                className="badge-chip"
                style={{
                  background: ARCHI_LAYER_MAP[conceptMeta.layer].darkTint,
                  color: ARCHI_LAYER_MAP[conceptMeta.layer].accent,
                }}
              >
                {locale === 'sk'
                  ? ARCHI_LAYER_MAP[conceptMeta.layer].labelSk
                  : ARCHI_LAYER_MAP[conceptMeta.layer].labelEn}
              </span>
              <span className="badge-chip" style={{ background: '#0D1017', color: '#94A3B8' }}>
                {conceptMeta.aspect.toUpperCase()}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.55 }}>
              {locale === 'sk' ? conceptMeta.hintSk : conceptMeta.hintEn}
            </div>
            <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid #232938', fontSize: 11.5, color: '#94A3B8', lineHeight: 1.45 }}>
              {t('hints.magicTip')}
            </div>
          </div>
        ) : relationMeta ? (
          <div className="archi-hint-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <RelationGlyph kind={relationMeta.relationKind} color="#38BDF8" />
              <div style={{ fontWeight: 700, fontSize: 13.5, color: '#F1F5F9' }}>
                {locale === 'sk' ? relationMeta.labelSk : relationMeta.labelEn}
              </div>
            </div>
            <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.55 }}>
              {locale === 'sk' ? relationMeta.hintSk : relationMeta.hintEn}
            </div>
          </div>
        ) : viewpointMeta ? (
          <div className="archi-hint-card">
            <div className="section-label">{t('archi.viewpoint')}</div>
            <div style={{ fontWeight: 700, fontSize: 13.5, color: '#F1F5F9', marginBottom: 6 }}>
              {locale === 'sk' ? viewpointMeta.labelSk : viewpointMeta.labelEn}
            </div>
            <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.55 }}>
              {locale === 'sk' ? viewpointMeta.hintSk : viewpointMeta.hintEn}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#64748B', lineHeight: 1.55 }}>
            {t('hints.idle')}
          </div>
        )}
      </div>
    </aside>
  );
};
