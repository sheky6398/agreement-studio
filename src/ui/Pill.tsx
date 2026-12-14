import React from 'react';
import { cn } from '../lib/cn';

export type PillTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
export type PillSize = 'sm' | 'md';

export interface PillProps {
  tone?: PillTone;
  size?: PillSize;
  icon?: React.ReactNode;
  dot?: boolean;
  active?: boolean;
  onClick?: () => void;
  className?: string;
  children: React.ReactNode;
  'aria-pressed'?: boolean;
}

export const Pill: React.FC<PillProps> = ({
  tone = 'neutral',
  size = 'sm',
  icon,
  dot = false,
  active = false,
  onClick,
  className,
  children,
  'aria-pressed': ariaPressed,
}) => {
  const classes = cn(
    'as-pill',
    `as-pill--${tone}`,
    `as-pill--${size}`,
    Boolean(onClick) && 'as-pill--interactive',
    active && 'as-pill--active',
    className
  );

  const inner = (
    <>
      {icon ? (
        <span className="as-btn__icon" aria-hidden="true">
          {icon}
        </span>
      ) : dot ? (
        <span className="as-pill__dot" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        aria-pressed={ariaPressed ?? active}
      >
        {inner}
      </button>
    );
  }

  return <span className={classes}>{inner}</span>;
};
