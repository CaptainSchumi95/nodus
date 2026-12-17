import React from 'react';
import type { RelationKind } from '../types/nodus';

interface RelationGlyphProps {
  kind: RelationKind;
  color?: string;
}

export const RelationGlyph: React.FC<RelationGlyphProps> = ({ kind, color = '#94A3B8' }) => {
  const dashed =
    kind === 'realization' ||
    kind === 'dependency' ||
    kind === 'note_link' ||
    kind === 'include' ||
    kind === 'extend' ||
    kind === 'return_message' ||
    kind === 'object_flow' ||
    kind === 'message_flow' ||
    kind === 'data_association' ||
    kind === 'ep_achieve' ||
    kind === 'archi_realization' ||
    kind === 'archi_flow' ||
    kind === 'archi_influence';

  const dash =
    kind === 'data_association' || kind === 'archi_access'
      ? '2 2'
      : dashed
        ? '3 2.5'
        : undefined;

  const isDiamond =
    kind === 'aggregation' ||
    kind === 'composition' ||
    kind === 'archi_aggregation' ||
    kind === 'archi_composition';

  const isHollowTriangle =
    kind === 'generalization' ||
    kind === 'realization' ||
    kind === 'archi_realization' ||
    kind === 'archi_specialization';

  const isFilledTriangle =
    kind === 'sync_message' ||
    kind === 'sequence_flow' ||
    kind === 'ep_input' ||
    kind === 'ep_output' ||
    kind === 'ep_control' ||
    kind === 'ep_supply' ||
    kind === 'archi_assignment' ||
    kind === 'archi_triggering' ||
    kind === 'archi_flow';

  const isOpenArrow =
    kind === 'directed_association' ||
    kind === 'dependency' ||
    kind === 'include' ||
    kind === 'extend' ||
    kind === 'async_message' ||
    kind === 'return_message' ||
    kind === 'create_message' ||
    kind === 'destroy_message' ||
    kind === 'control_flow' ||
    kind === 'object_flow' ||
    kind === 'transition' ||
    kind === 'message_flow' ||
    kind === 'data_association' ||
    kind === 'ep_achieve' ||
    kind === 'archi_serving' ||
    kind === 'archi_access' ||
    kind === 'archi_influence';

  return (
    <svg width="28" height="12" viewBox="0 0 28 12" fill="none" style={{ flexShrink: 0 }}>
      <line
        x1={isDiamond ? 10 : kind === 'archi_assignment' ? 7 : 2}
        y1="6"
        x2={
          isHollowTriangle
            ? 20
            : kind === 'association' || kind === 'note_link' || kind === 'archi_association' || isDiamond
              ? 26
              : 24
        }
        y2="6"
        stroke={color}
        strokeWidth="1.5"
        strokeDasharray={dash}
      />

      {isDiamond && (
        <polygon
          points="2,6 6,3 10,6 6,9"
          fill={kind === 'composition' || kind === 'archi_composition' ? color : '#0B0D12'}
          stroke={color}
          strokeWidth="1.4"
        />
      )}

      {kind === 'archi_assignment' && <circle cx="4.5" cy="6" r="2.4" fill={color} />}

      {isHollowTriangle && (
        <polygon points="26,6 20,2.5 20,9.5" fill="#0B0D12" stroke={color} strokeWidth="1.4" />
      )}

      {isFilledTriangle && <polygon points="26,6 20,2.8 20,9.2" fill={color} />}

      {isOpenArrow && (
        <polyline
          points="21,2.5 26,6 21,9.5"
          fill="none"
          stroke={color}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
};
