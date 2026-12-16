import React from 'react';

export type RailAccent = 'cobalt' | 'cyan' | 'amber' | 'coral' | 'emerald';

export interface RailItem {
  id: string;
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  accent?: RailAccent;
  disabled?: boolean;
  dot?: 'emerald' | 'amber' | 'coral';
  badge?: string;
  badgeTone?: 'amber' | 'coral' | 'cobalt';
  dividerBefore?: boolean;
  busy?: boolean;
  onClick: () => void;
}

interface ActivityRailProps {
  side: 'left' | 'right';
  ariaLabel: string;
  topItems: RailItem[];
  bottomItems?: RailItem[];
  footer?: React.ReactNode;
}

export const ActivityRail: React.FC<ActivityRailProps> = ({
  side,
  ariaLabel,
  topItems,
  bottomItems = [],
  footer,
}) => {
  const renderItem = (item: RailItem) => {
    const classes = [
      'rail-btn',
      `accent-${item.accent ?? 'cobalt'}`,
      item.active ? 'active' : '',
      item.disabled ? 'is-disabled' : '',
      item.busy ? 'is-busy' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <React.Fragment key={item.id}>
        {item.dividerBefore && <div className="rail-sep" aria-hidden="true" />}
        <button
          type="button"
          className={classes}
          aria-label={item.label}
          aria-pressed={item.active ? true : undefined}
          aria-disabled={item.disabled ? true : undefined}
          data-tip={item.label}
          onClick={() => {
            if (!item.disabled) item.onClick();
          }}
        >
          {item.icon}
          {item.dot && <span className={`rail-dot tone-${item.dot}`} aria-hidden="true" />}
          {item.badge && (
            <span className={`rail-badge tone-${item.badgeTone ?? 'amber'}`} aria-hidden="true">
              {item.badge}
            </span>
          )}
        </button>
      </React.Fragment>
    );
  };

  return (
    <nav className={`activity-rail ${side}`} aria-label={ariaLabel}>
      <div className="rail-group">{topItems.map(renderItem)}</div>
      {(bottomItems.length > 0 || footer) && (
        <div className="rail-group bottom">
          {bottomItems.map(renderItem)}
          {footer && <div className="rail-footer">{footer}</div>}
        </div>
      )}
    </nav>
  );
};
