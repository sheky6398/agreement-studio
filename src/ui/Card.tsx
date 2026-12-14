import React from 'react';
import { cn } from '../lib/cn';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  padding?: CardPadding;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(function Card(
  { interactive = false, padding = 'md', className, children, ...rest },
  ref
) {
  return (
    <div
      ref={ref}
      className={cn(
        'as-card',
        `as-card--pad-${padding}`,
        interactive && 'as-card--interactive',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
});
