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
    kind === 'message_flow' ||
    kind === 'data_association' ||
    kind === 'ep_achieve';

  const dash = kind === 'data_association' ? '2 2' : dashed ? '3 2.5' : undefined;

  return (
    <svg width="28" height="12" viewBox="0 0 28 12" fill="none" style={{ flexShrink: 0 }}>
      <line
        x1={kind === 'aggregation' || kind === 'composition' ? 10 : 2}
        y1="6"
        x2={
          kind === 'generalization' || kind === 'realization'
            ? 20
            : kind === 'association' || kind === 'note_link'
              ? 26
              : 24
        }
        y2="6"
        stroke={color}
        strokeWidth="1.5"
        strokeDasharray={dash}
      />

      {(kind === 'aggregation' || kind === 'composition') && (
        <polygon
          points="2,6 6,3 10,6 6,9"
          fill={kind === 'composition' ? color : '#0B0D12'}
          stroke={color}
          strokeWidth="1.4"
        />
      )}

      {(kind === 'generalization' || kind === 'realization') && (
        <polygon points="26,6 20,2.5 20,9.5" fill="#0B0D12" stroke={color} strokeWidth="1.4" />
      )}

      {(kind === 'sync_message' ||
        kind === 'sequence_flow' ||
        kind === 'ep_input' ||
        kind === 'ep_output' ||
        kind === 'ep_control' ||
        kind === 'ep_supply') && <polygon points="26,6 20,2.8 20,9.2" fill={color} />}

      {(kind === 'directed_association' ||
        kind === 'dependency' ||
        kind === 'include' ||
        kind === 'extend' ||
        kind === 'async_message' ||
        kind === 'return_message' ||
        kind === 'create_message' ||
        kind === 'destroy_message' ||
        kind === 'message_flow' ||
        kind === 'data_association' ||
        kind === 'ep_achieve') && (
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
