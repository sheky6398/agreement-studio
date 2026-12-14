import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArchiveRestore, CheckCircle2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { formatShortDate } from '../../lib';
import { useAppStore } from '../../store/useAppStore';
import { Button, Modal, Pill } from '../../ui';
import {
  restoreFromBackupArchive,
  type BackupRestoreMode,
  type ParsedBackupArchive,
  type RestoreBackupResult,
} from './backup';

export interface RestoreModalProps {
  open: boolean;
  onClose: () => void;
  archive: ParsedBackupArchive | null;
  onRestored: (result: RestoreBackupResult) => void;
}

export const RestoreModal: React.FC<RestoreModalProps> = ({
  open,
  onClose,
  archive,
  onRestored,
}) => {
  const { t, lang } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);
  const initSettings = useAppStore((state) => state.initSettings);

  const [mode, setMode] = useState<BackupRestoreMode>('merge');
  const [confirmReplaceStep2, setConfirmReplaceStep2] = useState<boolean>(false);
  const [restoring, setRestoring] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setMode('merge');
      setConfirmReplaceStep2(false);
      setRestoring(false);
    }
  }, [open, archive]);

  if (!archive) {
    return null;
  }

  const handleRestoreAction = async (): Promise<void> => {
    if (restoring) {
      return;
    }

    if (mode === 'replace' && !confirmReplaceStep2) {
      setConfirmReplaceStep2(true);
      return;
    }

    setRestoring(true);
    try {
      const result = await restoreFromBackupArchive(archive, mode);
      await initSettings();
      addToast({
        id: 'backup-restored',
        message: t('backup.restoredToast', {
          docs: result.docsRestored,
          files: result.filesRestored,
        }),
        tone: 'success',
      });
      onRestored(result);
      onClose();
    } catch {
      addToast({
        message: t('backup.restoreErrorToast'),
        tone: 'danger',
      });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('backup.restoreModalTitle')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={restoring}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={mode === 'replace' ? 'danger' : 'primary'}
            size="sm"
            loading={restoring}
            onClick={() => void handleRestoreAction()}
          >
            {mode === 'merge'
              ? t('backup.restoreMergeCta')
              : confirmReplaceStep2
                ? t('backup.confirmReplaceFinalCta')
                : t('backup.confirmReplaceFirstCta')}
          </Button>
        </>
      }
    >
      <div className="as-restore-modal">
        <div className="as-restore-summary">
          <div className="as-restore-summary__head">
            <ArchiveRestore size={18} strokeWidth={2} aria-hidden="true" />
            <span className="tabular-nums">
              {formatShortDate(archive.manifest.createdAt, lang)}
            </span>
          </div>
          <div className="as-restore-counts tabular-nums">
            <Pill tone="primary" size="sm">
              {t('backup.countDocs', { count: archive.manifest.counts.docs })}
            </Pill>
            <Pill tone="neutral" size="sm">
              {t('backup.countVersions', { count: archive.manifest.counts.versions })}
            </Pill>
            <Pill tone="neutral" size="sm">
              {t('backup.countTemplates', { count: archive.manifest.counts.templates })}
            </Pill>
            <Pill tone="neutral" size="sm">
              {t('backup.countFiles', { count: archive.manifest.counts.files })}
            </Pill>
          </div>
        </div>

        <div className="as-restore-modes" role="radiogroup" aria-label={t('backup.restoreModeLabel')}>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'merge'}
            className={`as-restore-mode-card${mode === 'merge' ? ' as-restore-mode-card--active' : ''}`}
            onClick={() => {
              setMode('merge');
              setConfirmReplaceStep2(false);
            }}
          >
            <div className="as-restore-mode-card__title">
              <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('backup.modeMergeTitle')}</span>
            </div>
            <p className="as-restore-mode-card__desc">{t('backup.modeMergeDesc')}</p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={mode === 'replace'}
            className={`as-restore-mode-card as-restore-mode-card--danger${mode === 'replace' ? ' as-restore-mode-card--active' : ''}`}
            onClick={() => {
              setMode('replace');
              setConfirmReplaceStep2(false);
            }}
          >
            <div className="as-restore-mode-card__title">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('backup.modeReplaceTitle')}</span>
            </div>
            <p className="as-restore-mode-card__desc">{t('backup.modeReplaceDesc')}</p>
          </button>
        </div>

        {mode === 'replace' && confirmReplaceStep2 ? (
          <div className="as-banner as-banner--danger" role="alert">
            <span className="as-banner__icon" aria-hidden="true">
              <AlertTriangle size={18} strokeWidth={2.2} />
            </span>
            <div className="as-banner__body">
              <p className="as-banner__title">{t('backup.replaceSecondConfirmTitle')}</p>
              <p className="as-banner__desc">{t('backup.replaceSecondConfirmDesc')}</p>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

export default RestoreModal;
