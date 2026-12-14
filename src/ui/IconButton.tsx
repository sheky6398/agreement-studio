import React from 'react';
import { cn } from '../lib/cn';

export type IconButtonVariant = 'ghost' | 'surface' | 'primary' | 'danger';
export type IconButtonSize = 'md' | 'sm';

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  'aria-label': string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  icon?: React.ReactNode;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      variant = 'ghost',
      size = 'sm',
      icon,
      children,
      type = 'button',
      className,
      ...rest
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'as-icon-btn',
          `as-icon-btn--${variant}`,
          `as-icon-btn--${size}`,
          className
        )}
        {...rest}
      >
        {children ?? icon}
      </button>
    );
  }
);
