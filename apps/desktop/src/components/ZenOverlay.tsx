import React from 'react';
import { Sparkles } from 'lucide-react';
import nodusMarkUrl from '../assets/nodus-mark.svg';
import { useI18n } from '../i18n';
import { APP_STAGE } from '../settings/types';
import type { WalkthroughStep } from '../types/nodus';

interface ZenOverlayProps {
  step: WalkthroughStep | null;
  stepNumber: number;
  onExit: () => void;
}

export const ZenOverlay: React.FC<ZenOverlayProps> = ({ step, stepNumber, onExit }) => {
  const { t } = useI18n();
  return (
    <>
      <div
        className="ui-scaled"
        style={{
          position: 'fixed',
          top: 16,
          left: 20,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          zIndex: 50,
        }}
      >
        <img src={nodusMarkUrl} alt="Nodus" width={18} height={18} style={{ display: 'block', objectFit: 'contain' }} />
        <span style={{ fontFamily: 'var(--font-title)', fontSize: 14, letterSpacing: '0.1em', color: '#94A3B8' }}>
          {t('zen.badge')}
        </span>
        <span className="brand-beta">{APP_STAGE}</span>
        <span style={{ fontFamily: 'var(--font-title)', fontSize: 13, letterSpacing: '0.08em', color: '#64748B' }}>
          · {t('zen.mode')}
        </span>
      </div>

      <button
        type="button"
        className="pill-btn mono ui-scaled"
        style={{ position: 'fixed', top: 16, right: 20, zIndex: 50 }}
        onClick={onExit}
      >
        ESC
      </button>

      {step && (
        <div
          className="ui-scaled"
          style={{
            position: 'fixed',
            top: 58,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(420px, 84vw)',
            padding: '12px 16px',
            borderRadius: 10,
            background: 'rgba(17, 20, 28, 0.92)',
            border: '1px solid rgba(var(--accent-rgb), 0.55)',
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.55)',
            backdropFilter: 'blur(16px)',
            zIndex: 45,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '3px 8px',
              borderRadius: 5,
              background: 'rgba(var(--accent-rgb), 0.16)',
              color: '#38BDF8',
              fontFamily: 'var(--font-title)',
              fontSize: 12,
              letterSpacing: '0.06em',
              marginBottom: 6,
            }}
          >
            <Sparkles size={12} />
            <span>
              {t('zen.step', {
                num: String(stepNumber).padStart(2, '0'),
                title: step.title.toUpperCase(),
              })}
            </span>
          </div>
          <div style={{ fontSize: 12.5, color: '#CBD5E1', lineHeight: 1.45 }}>
            {step.description}
          </div>
        </div>
      )}
    </>
  );
};
