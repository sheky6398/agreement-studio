import React from 'react';
import { cn } from '../lib/cn';

export interface ListRowProps {
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
  disabled?: boolean;
  divider?: boolean;
  align?: 'center' | 'start';
  className?: string;
  ariaLabel?: string;
}

export const ListRow: React.FC<ListRowProps> = ({
  leading,
  title,
  subtitle,
  meta,
  trailing,
  onClick,
  onContextMenu,
  disabled = false,
  divider = false,
  align = 'center',
  className,
  ariaLabel,
}) => {
  const mainContent = (
    <>
      {leading ? (
        <span className="as-list-row__leading" aria-hidden="true">
          {leading}
        </span>
      ) : null}
      <span className="as-list-row__body">
        <span className="as-list-row__title">{title}</span>
        {subtitle ? <span className="as-list-row__subtitle">{subtitle}</span> : null}
      </span>
      {meta ? <span className="as-list-row__meta">{meta}</span> : null}
    </>
  );

  return (
    <div
      className={cn(
        'as-list-row',
        align === 'start' && 'as-list-row--start',
        divider && 'as-list-row--divider',
        className
      )}
      onContextMenu={onContextMenu}
    >
      {onClick ? (
        <button
          type="button"
          className="as-list-row__main"
          onClick={onClick}
          disabled={disabled}
          aria-label={ariaLabel}
        >
          {mainContent}
        </button>
      ) : (
        <div className="as-list-row__main">{mainContent}</div>
      )}
      {trailing ? <div className="as-list-row__trailing">{trailing}</div> : null}
    </div>
  );
};
