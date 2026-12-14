import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  FileImage,
  FolderOpen,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import {
  detectFileKind,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_PAGES,
} from '../../import/importPipeline';
import { useImportStore, type ImportTarget } from '../../store/useImportStore';
import { Button, Card, IconButton, ListRow, Sheet } from '../../ui';

export interface UploadSheetProps {
  open: boolean;
  onClose: () => void;
  target?: ImportTarget;
  templateName?: string;
}

interface StagedCameraPage {
  id: string;
  file: File;
  previewUrl?: string;
}

function createPreviewUrl(file: File): string | undefined {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      return URL.createObjectURL(file);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function revokePreviewUrl(url?: string): void {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke errors in test/sandboxed environments
    }
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UploadSheet: React.FC<UploadSheetProps> = ({
  open,
  onClose,
  target = 'document',
  templateName,
}) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const startImportJob = useImportStore((state) => state.startImportJob);

  const browseInputId = useId();
  const cameraInputId = useId();
  const browseInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [cameraFiles, setCameraFiles] = useState<StagedCameraPage[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const stagedRef = useRef<StagedCameraPage[]>(cameraFiles);
  stagedRef.current = cameraFiles;

  const clearStaging = useCallback((): void => {
    for (const item of stagedRef.current) {
      revokePreviewUrl(item.previewUrl);
    }
    setCameraFiles([]);
    setErrorMsg('');
  }, []);

  useEffect(() => {
    if (!open) {
      clearStaging();
    }
  }, [open, clearStaging]);

  useEffect(() => {
    return () => {
      for (const item of stagedRef.current) {
        revokePreviewUrl(item.previewUrl);
      }
    };
  }, []);

  const handleClose = (): void => {
    clearStaging();
    onClose();
  };

  const handleBrowseChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    if (file.size <= 0) {
      setErrorMsg(t('upload.emptyFile'));
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setErrorMsg(t('upload.fileTooLarge'));
      return;
    }
    if (!detectFileKind(file)) {
      setErrorMsg(t('upload.unsupportedFile'));
      return;
    }

    setErrorMsg('');
    startImportJob([file], navigate, { target, templateName });
    handleClose();
  };

  const handleCameraChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const incoming = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (incoming.length === 0) {
      return;
    }

    for (const file of incoming) {
      if (file.size <= 0) {
        setErrorMsg(t('upload.emptyFile'));
        return;
      }
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        setErrorMsg(t('upload.fileTooLarge'));
        return;
      }
      if (detectFileKind(file) !== 'image') {
        setErrorMsg(t('upload.unsupportedFile'));
        return;
      }
    }

    if (cameraFiles.length + incoming.length > MAX_IMPORT_PAGES) {
      setErrorMsg(t('upload.tooManyPages'));
      return;
    }

    const nextItems: StagedCameraPage[] = incoming.map((file) => ({
      id: nanoid(),
      file,
      previewUrl: createPreviewUrl(file),
    }));

    setErrorMsg('');
    setCameraFiles((prev) => [...prev, ...nextItems]);
  };

  const handleRemoveCameraPage = (id: string): void => {
    setErrorMsg('');
    setCameraFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        revokePreviewUrl(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleStartCameraImport = (): void => {
    if (cameraFiles.length === 0) {
      return;
    }
    if (cameraFiles.length > MAX_IMPORT_PAGES) {
      setErrorMsg(t('upload.tooManyPages'));
      return;
    }
    const files = cameraFiles.map((item) => item.file);
    startImportJob(files, navigate, { target, templateName });
    handleClose();
  };

  return (
    <Sheet open={open} onClose={handleClose} title={t('upload.sheetTitle')}>
      <div className="as-sheet-list">
        <input
          id={browseInputId}
          ref={browseInputRef}
          type="file"
          accept=".pdf,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*"
          onChange={handleBrowseChange}
          hidden
          tabIndex={-1}
          aria-label={t('upload.browseFiles')}
        />
        <input
          id={cameraInputId}
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          onChange={handleCameraChange}
          hidden
          tabIndex={-1}
          aria-label={t('upload.scanCamera')}
        />

        {errorMsg ? (
          <div className="as-banner as-banner--danger" role="alert">
            <span className="as-banner__icon" aria-hidden="true">
              <AlertCircle size={18} strokeWidth={2} />
            </span>
            <div className="as-banner__body">
              <p className="as-banner__title">{errorMsg}</p>
            </div>
          </div>
        ) : null}

        {cameraFiles.length === 0 ? (
          <Card padding="none">
            <ListRow
              divider
              leading={<FolderOpen size={20} strokeWidth={2} />}
              title={t('upload.browseFiles')}
              subtitle={t('upload.browseFilesDesc')}
              onClick={() => {
                setErrorMsg('');
                browseInputRef.current?.click();
              }}
            />
            <ListRow
              leading={<Camera size={20} strokeWidth={2} />}
              title={t('upload.scanCamera')}
              subtitle={t('upload.scanCameraDesc')}
              onClick={() => {
                setErrorMsg('');
                cameraInputRef.current?.click();
              }}
            />
          </Card>
        ) : (
          <div className="as-upload-queue">
            <div className="as-upload-queue__header">
              <h3 className="as-upload-queue__title">
                {t('upload.cameraQueueTitle', { count: cameraFiles.length })}
              </h3>
            </div>

            <Card padding="none">
              <ul className="as-upload-queue__list">
                {cameraFiles.map((item, idx) => (
                  <li
                    key={item.id}
                    className={`as-upload-queue__item${
                      idx < cameraFiles.length - 1 ? ' as-upload-queue__item--divider' : ''
                    }`}
                  >
                    <div className="as-upload-queue__thumb" aria-hidden="true">
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt=""
                          className="as-upload-queue__thumb-img"
                        />
                      ) : (
                        <FileImage size={20} strokeWidth={2} />
                      )}
                    </div>
                    <div className="as-upload-queue__meta">
                      <span className="as-upload-queue__name">{item.file.name}</span>
                      <span className="as-upload-queue__sub tabular-nums">
                        {idx + 1} · {formatFileSize(item.file.size)}
                      </span>
                    </div>
                    <IconButton
                      size="sm"
                      variant="danger"
                      aria-label={`${t('common.delete')} ${item.file.name}`}
                      onClick={() => handleRemoveCameraPage(item.id)}
                    >
                      <Trash2 size={18} strokeWidth={2} aria-hidden="true" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </Card>

            <div className="as-button-stack">
              <Button
                variant="outline"
                size="sm"
                fullWidth
                leftIcon={<Plus size={18} strokeWidth={2} />}
                disabled={cameraFiles.length >= MAX_IMPORT_PAGES}
                onClick={() => {
                  setErrorMsg('');
                  cameraInputRef.current?.click();
                }}
              >
                {t('upload.addAnotherPage')}
              </Button>
              <Button
                variant="primary"
                size="md"
                fullWidth
                leftIcon={<Upload size={18} strokeWidth={2} />}
                onClick={handleStartCameraImport}
              >
                {t('upload.startImport', { count: cameraFiles.length })}
              </Button>
            </div>
          </div>
        )}

        <p className="as-upload-hint">{t('upload.limitsHint')}</p>
      </div>
    </Sheet>
  );
};

export default UploadSheet;
