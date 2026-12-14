import React, { useId } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import { IconButton } from './IconButton';
import { useNativeDialog } from './Modal';

export interface SheetProps {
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

export const Sheet: React.FC<SheetProps> = ({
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
      className={cn('as-dialog-reset as-sheet-dialog', className)}
      aria-labelledby={title ? titleId : undefined}
      aria-label={!title ? ariaLabel ?? t('common.open') : undefined}
      onCancel={handleCancel}
      onClose={handleClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onClick={handleClick}
    >
      {open ? (
        <div ref={panelRef} className="as-sheet-panel">
          <div className="as-sheet-handle-row" aria-hidden="true">
            <span className="as-sheet-handle" />
          </div>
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
