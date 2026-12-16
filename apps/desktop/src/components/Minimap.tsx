import React from 'react';
import { computeDiagramBounds } from '../canvas/geometry';
import type { Diagram, XRayImpact } from '../types/nodus';

interface MinimapProps {
  diagram: Diagram;
  viewportRect: { x: number; y: number; w: number; h: number };
  xrayImpact: XRayImpact | null;
  onPanTo: (wx: number, wy: number) => void;
}

export const Minimap: React.FC<MinimapProps> = ({ diagram, viewportRect, xrayImpact, onPanTo }) => {
  const w = 154;
  const h = 102;
  const b = computeDiagramBounds(diagram);
  const bw = Math.max(200, b.maxX - b.minX + 80);
  const bh = Math.max(160, b.maxY - b.minY + 80);
  const scale = Math.min((w - 16) / bw, (h - 16) / bh);
  const offX = (w - bw * scale) * 0.5 - (b.minX - 40) * scale;
  const offY = (h - bh * scale) * 0.5 - (b.minY - 40) * scale;

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    onPanTo((sx - offX) / scale, (sy - offY) / scale);
  };

  return (
    <div
      style={{
        position: 'absolute',
        right: 16,
        bottom: 18,
        width: w,
        height: h,
        borderRadius: 8,
        background: 'rgba(13, 16, 23, 0.88)',
        border: '1px solid #2A3244',
        backdropFilter: 'blur(12px)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
        overflow: 'hidden',
        zIndex: 18,
      }}
    >
      <svg width={w} height={h} style={{ cursor: 'crosshair', display: 'block' }} onClick={handleClick}>
        {diagram.nodes.map((n) => {
          let stroke = '#334155';
          if (xrayImpact) {
            if (n.element_id === xrayImpact.element_id) stroke = '#4F8CFF';
            else if (xrayImpact.cycle_element_ids.includes(n.element_id)) stroke = '#F87171';
            else if (xrayImpact.incoming_element_ids.includes(n.element_id)) stroke = '#38BDF8';
            else if (xrayImpact.outgoing_element_ids.includes(n.element_id)) stroke = '#4F8CFF';
          }
          return (
            <rect
              key={n.id}
              x={n.x * scale + offX}
              y={n.y * scale + offY}
              width={Math.max(4, n.width * scale)}
              height={Math.max(3, n.height * scale)}
              rx={1.5}
              fill="rgba(30, 41, 59, 0.7)"
              stroke={stroke}
              strokeWidth={1}
            />
          );
        })}
        <rect
          x={viewportRect.x * scale + offX}
          y={viewportRect.y * scale + offY}
          width={Math.max(10, viewportRect.w * scale)}
          height={Math.max(8, viewportRect.h * scale)}
          fill="rgba(79, 140, 255, 0.08)"
          stroke="#4F8CFF"
          strokeWidth={1}
        />
      </svg>
    </div>
  );
};
