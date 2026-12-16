import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Info,
  RefreshCw,
  Wand2,
  XOctagon,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { Diagnostic, Project, QuickFix } from '../types/nodus';
import { ResizeHandle } from './ResizeHandle';

type AuditFilter = 'all' | 'error' | 'warning' | 'info';

interface AuditPanelProps {
  diagnostics: Diagnostic[];
  project: Project;
  width?: number;
  onResize?: (delta: number) => void;
  onResetWidth?: () => void;
  onClose: () => void;
  onRefresh: () => void;
  onSelectElement: (elementId: string) => void;
  onApplyQuickFix: (fix: QuickFix) => void;
}

export const AuditPanel: React.FC<AuditPanelProps> = ({
  diagnostics,
  project,
  width,
  onResize,
  onResetWidth,
  onClose,
  onRefresh,
  onSelectElement,
  onApplyQuickFix,
}) => {
  const { t } = useI18n();
  const [filter, setFilter] = useState<AuditFilter>('all');

  const counts = useMemo(() => {
    let error = 0;
    let warning = 0;
    let info = 0;
    for (const d of diagnostics) {
      if (d.severity === 'error') error += 1;
      else if (d.severity === 'warning') warning += 1;
      else info += 1;
    }
    return { all: diagnostics.length, error, warning, info };
  }, [diagnostics]);

  const visible = useMemo(() => {
    if (filter === 'all') return diagnostics;
    return diagnostics.filter((d) => d.severity === filter);
  }, [diagnostics, filter]);

  const widthStyle = width
    ? { width, minWidth: width, maxWidth: width }
    : undefined;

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

      <div className="panel-header" style={{ height: 38 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <AlertTriangle size={14} color="#F59E0B" />
          <span>{t('audit.title')}</span>
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <button type="button" className="dock-btn" onClick={onRefresh} title={t('audit.refresh')}>
            <RefreshCw size={12} />
          </button>
          <button type="button" className="dock-btn" onClick={onClose} title={t('common.close')}>
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div className="audit-filter-bar">
        {(['all', 'error', 'warning', 'info'] as AuditFilter[]).map((key) => {
          const count = counts[key];
          const label =
            key === 'all'
              ? t('audit.all')
              : key === 'error'
                ? t('audit.errors')
                : key === 'warning'
                  ? t('audit.warnings')
                  : t('audit.info');
          const dotColor =
            key === 'error'
              ? '#F87171'
              : key === 'warning'
                ? '#F59E0B'
                : key === 'info'
                  ? '#38BDF8'
                  : undefined;
          return (
            <button
              key={key}
              type="button"
              className={`audit-filter-chip ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {dotColor && (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 999,
                    background: dotColor,
                    display: 'inline-block',
                  }}
                />
              )}
              <span>{label}</span>
              <span className="mono" style={{ opacity: 0.78 }}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="panel-scroll">
        {diagnostics.length === 0 ? (
          <div className="audit-empty">
            <CheckCircle2 size={22} color="#34D399" />
            <span>{t('inspector.noAuditIssues')}</span>
          </div>
        ) : visible.length === 0 ? (
          <div style={{ color: '#64748B', fontSize: 12, textAlign: 'center', padding: '18px 8px' }}>
            {t('audit.noMatch')}
          </div>
        ) : (
          visible.map((d) => {
            const col =
              d.severity === 'error' ? '#F87171' : d.severity === 'warning' ? '#F59E0B' : '#38BDF8';
            const SevIcon =
              d.severity === 'error' ? XOctagon : d.severity === 'warning' ? AlertTriangle : Info;
            const targetEl = d.element_ids[0] ? project.elements[d.element_ids[0]] : undefined;
            return (
              <div
                key={d.id}
                className="audit-card"
                style={{
                  borderColor:
                    d.severity === 'error' ? 'rgba(248, 113, 113, 0.35)' : undefined,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: col, fontSize: 11.5, fontWeight: 700 }}>
                    <SevIcon size={12} />
                    <span>{d.code}</span>
                  </span>
                  {targetEl && (
                    <button
                      type="button"
                      className="pill-btn"
                      style={{ height: 20, fontSize: 10, padding: '0 6px' }}
                      onClick={() => onSelectElement(targetEl.id)}
                    >
                      {targetEl.name}
                    </button>
                  )}
                </div>
                <div
                  style={{ fontSize: 12, color: '#CBD5E1', lineHeight: 1.45, cursor: d.element_ids[0] ? 'pointer' : 'default' }}
                  onClick={() => {
                    if (d.element_ids[0]) onSelectElement(d.element_ids[0]);
                  }}
                >
                  {d.message}
                </div>
                {d.quick_fix && (
                  <button
                    type="button"
                    className="pill-btn primary"
                    style={{ width: '100%', justifyContent: 'center', marginTop: 2 }}
                    onClick={() => onApplyQuickFix(d.quick_fix!)}
                  >
                    <Wand2 size={11} />
                    <span>{d.quick_fix.label}</span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
