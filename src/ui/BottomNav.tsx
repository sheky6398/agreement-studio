import React from 'react';
import { FileText, Home, LayoutTemplate, Settings } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';

export interface BottomNavProps {
  className?: string;
}

export const BottomNav: React.FC<BottomNavProps> = ({ className }) => {
  const { t, lang } = useTranslation();

  const items = [
    {
      to: '/',
      end: true,
      label: t('nav.home'),
      icon: <Home size={21} strokeWidth={2} aria-hidden="true" />,
    },
    {
      to: '/documents',
      end: false,
      label: t('nav.documents'),
      icon: <FileText size={21} strokeWidth={2} aria-hidden="true" />,
    },
    {
      to: '/templates',
      end: false,
      label: t('nav.templates'),
      icon: <LayoutTemplate size={21} strokeWidth={2} aria-hidden="true" />,
    },
    {
      to: '/settings',
      end: false,
      label: t('nav.settings'),
      icon: <Settings size={21} strokeWidth={2} aria-hidden="true" />,
    },
  ];

  return (
    <nav
      className={cn('as-bottom-nav no-print', className)}
      aria-label={lang === 'hi' ? 'मुख्य नेविगेशन' : 'Primary navigation'}
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className="as-bottom-nav__link"
        >
          <span className="as-bottom-nav__indicator" aria-hidden="true" />
          <span className="as-bottom-nav__icon-wrap">{item.icon}</span>
          <span className="as-bottom-nav__label">{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
};
