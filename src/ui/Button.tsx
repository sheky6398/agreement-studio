import React from 'react';
import { cn } from '../lib/cn';

export type ButtonVariant = 'primary' | 'outline' | 'danger' | 'success' | 'ghost';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      fullWidth = false,
      loading = false,
      leftIcon,
      rightIcon,
      disabled,
      type = 'button',
      className,
      children,
      ...rest
    },
    ref
  ) {
    const isDisabled = Boolean(disabled || loading);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading ? true : undefined}
        className={cn(
          'as-btn',
          `as-btn--${variant}`,
          `as-btn--${size}`,
          fullWidth && 'as-btn--full',
          className
        )}
        {...rest}
      >
        {loading ? (
          <span className="as-spinner" aria-hidden="true" />
        ) : leftIcon ? (
          <span className="as-btn__icon" aria-hidden="true">
            {leftIcon}
          </span>
        ) : null}
        <span>{children}</span>
        {!loading && rightIcon ? (
          <span className="as-btn__icon" aria-hidden="true">
            {rightIcon}
          </span>
        ) : null}
      </button>
    );
  }
);
