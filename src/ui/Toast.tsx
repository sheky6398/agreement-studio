import React, { useCallback, useEffect, useRef } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import type { AppToast, ToastTone } from '../model/types';
import { useAppStore } from '../store/useAppStore';
import { IconButton } from './IconButton';

export interface ToastProps {
  toast: AppToast;
  onDismiss: (id: string) => void;
}

const DEFAULT_TOAST_MS = 3500;
const ACTION_TOAST_MS = 5000;

function ToastToneIcon({ tone }: { tone: ToastTone }): React.ReactElement {
  switch (tone) {
    case 'success':
      return <CheckCircle2 size={18} strokeWidth={2.2} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle size={18} strokeWidth={2.2} aria-hidden="true" />;
    case 'danger':
      return <AlertCircle size={18} strokeWidth={2.2} aria-hidden="true" />;
    case 'info':
    default:
      return <Info size={18} strokeWidth={2.2} aria-hidden="true" />;
  }
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  const { t } = useTranslation();
  const tone: ToastTone = toast.tone ?? 'info';
  const durationMs =
    toast.durationMs ?? (toast.actionLabel ? ACTION_TOAST_MS : DEFAULT_TOAST_MS);

  const remainingMsRef = useRef<number>(durationMs);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isHoveredRef = useRef<boolean>(false);
  const isFocusedRef = useRef<boolean>(false);

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback((): void => {
    clearTimer();
    if (durationMs <= 0 || isHoveredRef.current || isFocusedRef.current) {
      return;
    }
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      onDismiss(toast.id);
    }, Math.max(0, remainingMsRef.current));
  }, [clearTimer, durationMs, onDismiss, toast.id]);

  const pauseTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingMsRef.current = Math.max(800, remainingMsRef.current - elapsed);
      clearTimer();
    }
  }, [clearTimer]);

  useEffect(() => {
    remainingMsRef.current = durationMs;
    startTimer();
    return () => {
      clearTimer();
    };
  }, [durationMs, startTimer, clearTimer]);

  const handleAction = (): void => {
    clearTimer();
    toast.onAction?.();
    onDismiss(toast.id);
  };

  return (
    <div
      className={cn('as-toast', `as-toast--${tone}`)}
      role="status"
      aria-live="polite"
      onMouseEnter={() => {
        isHoveredRef.current = true;
        pauseTimer();
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
        startTimer();
      }}
      onFocusCapture={() => {
        isFocusedRef.current = true;
        pauseTimer();
      }}
      onBlurCapture={(event) => {
        const nextFocus = event.relatedTarget as Node | null;
        if (!event.currentTarget.contains(nextFocus)) {
          isFocusedRef.current = false;
          startTimer();
        }
      }}
    >
      <span className="as-toast__icon">
        <ToastToneIcon tone={tone} />
      </span>
      <span className="as-toast__message">{toast.message}</span>
      {toast.actionLabel && toast.onAction ? (
        <button
          type="button"
          className="as-toast__action"
          onClick={handleAction}
        >
          {toast.actionLabel}
        </button>
      ) : null}
      <IconButton
        aria-label={t('common.close')}
        size="sm"
        variant="ghost"
        className="as-toast__dismiss"
        onClick={() => onDismiss(toast.id)}
      >
        <X size={18} strokeWidth={2} aria-hidden="true" />
      </IconButton>
    </div>
  );
};

export interface ToastContainerProps {
  hasBottomNav?: boolean;
  toasts?: AppToast[];
  onDismiss?: (id: string) => void;
  className?: string;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  hasBottomNav = true,
  toasts: propToasts,
  onDismiss: propOnDismiss,
  className,
}) => {
  const { t } = useTranslation();
  const storeToasts = useAppStore((state) => state.toasts);
  const storeDismiss = useAppStore((state) => state.dismissToast);

  const items = propToasts ?? storeToasts;
  const dismiss = propOnDismiss ?? storeDismiss;

  return (
    <div
      className={cn(
        'as-toast-region no-print',
        !hasBottomNav && 'as-toast-region--no-nav',
        className
      )}
      role="region"
      aria-label={t('common.notifications')}
    >
      {items.map((item) => (
        <Toast key={item.id} toast={item} onDismiss={dismiss} />
      ))}
    </div>
  );
};
