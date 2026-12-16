import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useI18n } from '../i18n';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string[];
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, commands, onClose }) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q),
    );
  }, [commands, query]);

  if (!open) return null;

  const runItem = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    onClose();
    cmd.action();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(560px, calc(92vw / var(--ui-scale, 1)))' }} onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 14px',
            borderBottom: '1px solid #232938',
          }}
        >
          <Search size={16} color="var(--accent-cobalt)" />
          <input
            autoFocus
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: 14,
              color: '#F1F5F9',
            }}
            placeholder={t('palette.placeholder')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runItem(filtered[selectedIdx]);
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
          />
          <span className="kbd">ESC</span>
        </div>

        <div style={{ maxHeight: 340, overflowY: 'auto', padding: 6 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 18, textAlign: 'center', color: '#64748B' }}>{t('palette.empty')}</div>
          ) : (
            filtered.map((cmd, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => runItem(cmd)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 7,
                    border: 'none',
                    borderLeft: active ? '2px solid var(--accent-cobalt)' : '2px solid transparent',
                    background: active ? 'rgba(var(--accent-rgb), 0.14)' : 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ color: '#F1F5F9', fontSize: 13 }}>{cmd.label}</span>
                    <span className="mono" style={{ color: '#64748B', fontSize: 11 }}>
                      [{cmd.category}]
                    </span>
                  </span>
                  {cmd.shortcut && (
                    <span style={{ display: 'flex', gap: 4 }}>
                      {cmd.shortcut.map((k) => (
                        <span key={k} className="kbd">
                          {k}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div
          style={{
            padding: '7px 14px',
            borderTop: '1px solid #232938',
            fontSize: 11,
            color: '#64748B',
          }}
        >
          {t('palette.footer')}
        </div>
      </div>
    </div>
  );
};
