import React, { useId } from 'react';
import { cn } from '../lib/cn';

export interface AppLogoProps {
  size?: number;
  className?: string;
  decorative?: boolean;
}

export const AppLogo: React.FC<AppLogoProps> = ({
  size = 36,
  className,
  decorative = true,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `as-logo-bg-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={cn('as-app-logo', className)}
      aria-hidden={decorative ? true : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'Agreement Studio'}
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="6"
          y1="4"
          x2="58"
          y2="60"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#1F4FD8" />
          <stop offset="100%" stopColor="#163BB0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill={`url(#${gradId})`} />
      <path
        d="M20 12C17.7909 12 16 13.7909 16 16V48C16 50.2091 17.7909 52 20 52H44C46.2091 52 48 50.2091 48 48V21.5L38.5 12H20Z"
        fill="#FFFFFF"
      />
      <path
        d="M38.5 12V18.5C38.5 20.1569 39.8431 21.5 41.5 21.5H48L38.5 12Z"
        fill="#D7E3FF"
      />
      <rect x="21" y="21" width="12" height="2.6" rx="1.3" fill="#B8CBFA" />
      <rect x="21" y="26.5" width="21" height="2.4" rx="1.2" fill="#DCE6FC" />
      <rect x="21" y="31.5" width="21" height="2.4" rx="1.2" fill="#DCE6FC" />
      <rect x="21" y="36.5" width="14" height="2.4" rx="1.2" fill="#DCE6FC" />
      <circle cx="45" cy="45" r="10.5" fill="#FFFFFF" />
      <circle cx="45" cy="45" r="9" fill="#10A36A" />
      <path
        d="M40.8 45.2L43.7 48.1L49.4 42.1"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
