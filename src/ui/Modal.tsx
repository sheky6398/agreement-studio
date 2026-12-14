import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import { IconButton } from './IconButton';

export interface NativeDialogControllerOptions {
  open: boolean;
  onClose: () => void;
  closeOnBackdrop: boolean;
  closeOnEscape: boolean;
}

export interface NativeDialogController {
  dialogRef: React.RefObject<HTMLDialogElement>;
  panelRef: React.RefObject<HTMLDivElement>;
  handleCancel: (event: React.SyntheticEvent<HTMLDialogElement>) => void;
  handleClose: () => void;
  handlePointerDown: (event: React.PointerEvent<HTMLDialogElement>) => void;
  handlePointerUp: (event: React.PointerEvent<HTMLDialogElement>) => void;
  handleClick: (event: React.MouseEvent<HTMLDialogElement>) => void;
}

export function useNativeDialog({
  open,
  onClose,
  closeOnBackdrop,
  closeOnEscape,
}: NativeDialogControllerOptions): NativeDialogController {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pointerDownInsideRef = useRef(false);
  const pointerDownOutsideRef = useRef(false);
  const closedByPointerRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  const isPointOutsidePanel = (clientX: number, clientY: number): boolean => {
    const panel = panelRef.current;
    if (!panel) return false;
    const rect = panel.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return false;
    }
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  const handleCancel = (event: React.SyntheticEvent<HTMLDialogElement>): void => {
    event.preventDefault();
    if (closeOnEscape) {
      onClose();
    }
  };

  const handleClose = (): void => {
    if (open) {
      onClose();
    }
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDialogElement>): void => {
    closedByPointerRef.current = false;
    if (!closeOnBackdrop) return;

    const dialog = dialogRef.current;
    const panel = panelRef.current;
    if (!dialog || !panel) return;

    const target = event.target as Node;
    if (panel.contains(target) && !isPointOutsidePanel(event.clientX, event.clientY)) {
      pointerDownInsideRef.current = true;
      pointerDownOutsideRef.current = false;
      return;
    }

    if (event.target === dialog || isPointOutsidePanel(event.clientX, event.clientY)) {
      pointerDownOutsideRef.current = true;
      pointerDownInsideRef.current = false;
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDialogElement>): void => {
    if (!closeOnBackdrop) return;
    const dialog = dialogRef.current;
    const wasOutside = pointerDownOutsideRef.current;
    pointerDownOutsideRef.current = false;

    if (!wasOutside || !dialog) return;

    if (event.target === dialog || isPointOutsidePanel(event.clientX, event.clientY)) {
      pointerDownInsideRef.current = false;
      closedByPointerRef.current = true;
      onClose();
    }
  };

  const handleClick = (event: React.MouseEvent<HTMLDialogElement>): void => {
    if (!closeOnBackdrop) return;
    if (closedByPointerRef.current) {
      closedByPointerRef.current = false;
      return;
    }
    if (pointerDownInsideRef.current) {
      pointerDownInsideRef.current = false;
      return;
    }
    if (event.target === dialogRef.current) {
      onClose();
    }
  };

  return {
    dialogRef,
    panelRef,
    handleCancel,
    handleClose,
    handlePointerDown,
    handlePointerUp,
    handleClick,
  };
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  ariaLabel?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  className?: string;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  ariaLabel,
  children,
  footer,
  closeOnBackdrop = true,
  closeOnEscape = true,
  showCloseButton = true,
  className,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const {
    dialogRef,
    panelRef,
    handleCancel,
    handleClose,
    handlePointerDown,
    handlePointerUp,
    handleClick,
  } = useNativeDialog({
    open,
    onClose,
    closeOnBackdrop,
    closeOnEscape,
  });

  return (
    <dialog
      ref={dialogRef}
      className={cn('as-dialog-reset as-modal-dialog', className)}
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel ?? t('common.open') : undefined}
      onCancel={handleCancel}
      onClose={handleClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onClick={handleClick}
    >
      {open ? (
        <div ref={panelRef} className="as-modal-panel">
          {title || showCloseButton ? (
            <div className="as-dialog-header">
              {title ? (
                <h2 id={titleId} className="as-dialog-title">
                  {title}
                </h2>
              ) : (
                <span />
              )}
              {showCloseButton ? (
                <IconButton
                  aria-label={t('common.close')}
                  size="sm"
                  variant="ghost"
                  onClick={onClose}
                >
                  <X size={20} strokeWidth={2} aria-hidden="true" />
                </IconButton>
              ) : null}
            </div>
          ) : null}
          <div className="as-dialog-body">{children}</div>
          {footer ? <div className="as-dialog-footer">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
};
