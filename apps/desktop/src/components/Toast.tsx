import React from 'react';
import { X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'info' | 'success' | 'error';
}

interface ToastProps {
  items: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const ToastStack: React.FC<ToastProps> = ({ items, onDismiss }) => {
  if (items.length === 0) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 'calc(48px * var(--ui-scale, 1))',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 8,
        zIndex: 95,
        maxWidth: 'min(480px, 90vw)',
        pointerEvents: 'none',
      }}
    >
      {items.map((t) => {
        const border =
          t.kind === 'error'
            ? 'rgba(248, 113, 113, 0.55)'
            : t.kind === 'success'
              ? 'rgba(52, 211, 153, 0.55)'
              : 'rgba(var(--accent-rgb), 0.5)';
        return (
          <div
            key={t.id}
            className="toast-item ui-scaled"
            style={{
              pointerEvents: 'auto',
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(17, 20, 28, 0.96)',
              border: `1px solid ${border}`,
              backdropFilter: 'blur(14px)',
              boxShadow: '0 10px 26px rgba(0,0,0,0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: 12,
              color: '#F1F5F9',
            }}
          >
            <span>{t.text}</span>
            <button
              type="button"
              className="dock-btn"
              style={{ width: 20, height: 20 }}
              onClick={() => onDismiss(t.id)}
            >
              <X size={11} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
