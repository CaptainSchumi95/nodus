import React from 'react';
import { AlertTriangle, Wand2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { CameraState, Diagram, Diagnostic, QuickFix } from '../types/nodus';

interface XRayQuickFixOverlayProps {
  diagram: Diagram;
  camera: CameraState;
  diagnostics: Diagnostic[];
  onApplyQuickFix: (fix: QuickFix) => void;
}

export const XRayQuickFixOverlay: React.FC<XRayQuickFixOverlayProps> = ({
  diagram,
  camera,
  diagnostics,
  onApplyQuickFix,
}) => {
  const { t } = useI18n();
  const actionable = diagnostics.find((d) => d.quick_fix && d.element_ids.some((eid) => diagram.nodes.some((n) => n.element_id === eid)));
  if (!actionable || !actionable.quick_fix) return null;

  const targetNode = diagram.nodes.find((n) => actionable.element_ids.includes(n.element_id));
  if (!targetNode) return null;

  const left = (targetNode.x + targetNode.width + 26) * camera.zoom + camera.pan_x;
  const top = Math.max(18, targetNode.y * camera.zoom + camera.pan_y - 24);

  return (
    <div
      className="ui-scaled"
      style={{
        position: 'absolute',
        left,
        top,
        width: 220,
        padding: 10,
        borderRadius: 10,
        background: 'rgba(17, 20, 28, 0.94)',
        border: '1px solid rgba(248, 113, 113, 0.65)',
        boxShadow: '0 12px 32px rgba(248, 113, 113, 0.16)',
        backdropFilter: 'blur(14px)',
        zIndex: 22,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#F87171', fontSize: 11, fontWeight: 700, letterSpacing: '0.05em' }}>
        <AlertTriangle size={12} />
        <span>{t('xray.warning', { code: actionable.code })}</span>
      </div>
      <div style={{ fontSize: 11.5, color: '#CBD5E1', margin: '6px 0 9px' }}>
        {actionable.message}
      </div>
      <button
        type="button"
        className="pill-btn primary"
        style={{ width: '100%', justifyContent: 'center' }}
        onClick={() => onApplyQuickFix(actionable.quick_fix!)}
      >
        <Wand2 size={11} />
        <span>{actionable.quick_fix.label.toUpperCase()}</span>
      </button>
    </div>
  );
};
