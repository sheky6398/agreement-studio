import React from 'react';
import { cn } from '../lib/cn';

export type SkeletonVariant = 'text' | 'rect' | 'circle';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  radius?: string | number;
  variant?: SkeletonVariant;
  className?: string;
  style?: React.CSSProperties;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width,
  height,
  radius,
  variant = 'rect',
  className,
  style,
}) => {
  return (
    <span
      aria-hidden="true"
      className={cn('as-skeleton', `as-skeleton--${variant}`, className)}
      style={{
        width: width ?? (variant === 'text' ? '100%' : undefined),
        height: height ?? (variant === 'text' ? 14 : 44),
        borderRadius: radius,
        ...style,
      }}
    />
  );
};

export interface SkeletonCardProps {
  rows?: number;
  className?: string;
}

export const SkeletonCard: React.FC<SkeletonCardProps> = ({
  rows = 3,
  className,
}) => {
  return (
    <div
      className={cn('as-card as-card--pad-md', className)}
      aria-hidden="true"
      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton
          key={index}
          variant="text"
          width={index === 0 ? '60%' : index === rows - 1 ? '40%' : '88%'}
          height={index === 0 ? 16 : 13}
        />
      ))}
    </div>
  );
};
