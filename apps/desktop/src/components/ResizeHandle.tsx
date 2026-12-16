import React, { useState } from 'react';

interface ResizeHandleProps {
  side: 'left' | 'right';
  onResize: (deltaCssPx: number) => void;
  onReset: () => void;
  ariaLabel: string;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  side,
  onResize,
  onReset,
  ariaLabel,
}) => {
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    const el = ev.currentTarget;
    el.setPointerCapture(ev.pointerId);
    let lastX = ev.clientX;
    setDragging(true);
    document.body.classList.add('is-resizing-panel');

    const getScale = () => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--ui-scale');
      const parsed = parseFloat(raw);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
    };

    const onMove = (moveEv: PointerEvent) => {
      const dxScreen = moveEv.clientX - lastX;
      lastX = moveEv.clientX;
      if (dxScreen !== 0) {
        onResize(dxScreen / getScale());
      }
    };

    const finish = (upEv: PointerEvent) => {
      try {
        el.releasePointerCapture(upEv.pointerId);
      } catch {
        // ignore if already released
      }
      setDragging(false);
      document.body.classList.remove('is-resizing-panel');
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', finish);
      el.removeEventListener('pointercancel', finish);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      title={ariaLabel}
      tabIndex={0}
      className={`resize-handle ${side} ${dragging ? 'dragging' : ''}`}
      onPointerDown={handlePointerDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onReset();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onResize(-16);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onResize(16);
        } else if (e.key === 'Enter' || e.key === 'Home') {
          e.preventDefault();
          onReset();
        }
      }}
    />
  );
};
