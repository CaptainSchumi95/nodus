import React, { useEffect, useRef } from 'react';
import { useSettings } from '../settings/context';

export interface ContextMenuItem {
  id: string;
  label?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  icon?: React.ReactNode;
  onClick?: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const { settings } = useSettings();
  const scale = settings.uiScale;

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onScroll = () => onClose();
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  const left = Math.min(window.innerWidth - Math.round(228 * scale), Math.max(8, x));
  const top = Math.min(
    window.innerHeight - Math.round(Math.min(360, items.length * 30 + 16) * scale),
    Math.max(8, y),
  );

  return (
    <div ref={ref} style={{ position: 'fixed', left, top, zIndex: 120 }}>
      <div className="context-menu ui-scaled" style={{ position: 'static' }}>
        {items.map((item) => {
          if (item.separator) {
            return <div key={item.id} className="context-sep" />;
          }
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              className={`context-item ${item.danger ? 'danger' : ''}`}
              onClick={() => {
                onClose();
                item.onClick?.();
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.shortcut && <span className="kbd">{item.shortcut}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};
