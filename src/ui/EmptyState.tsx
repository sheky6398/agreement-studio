import React from 'react';
import { cn } from '../lib/cn';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  className,
}) => {
  return (
    <div className={cn('as-empty', className)}>
      {icon ? (
        <div className="as-empty__icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <h3 className="as-empty__title">{title}</h3>
      {description ? <p className="as-empty__desc">{description}</p> : null}
      {actionLabel && onAction ? (
        <div className="as-empty__actions">
          <Button variant="primary" size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
          {secondaryActionLabel && onSecondaryAction ? (
            <Button variant="outline" size="sm" onClick={onSecondaryAction}>
              {secondaryActionLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
