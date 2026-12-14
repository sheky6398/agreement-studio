import React, { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Copy,
  Edit3,
  ExternalLink,
  FileText,
  MoreVertical,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  deleteDoc,
  duplicateDoc,
  getDocCounts,
  listDocs,
  renameDoc,
} from '../../db';
import { useTranslation, type TranslationKey } from '../../i18n';
import { formatRelativeTime, toNfc } from '../../lib';
import type { AgreementDoc, DocStatus, DocType, Lang } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  ListRow,
  Modal,
  Pill,
  Sheet,
  SkeletonCard,
  TextField,
} from '../../ui';
import { SaveAsTemplateModal } from '../templates';
import { UploadSheet } from '../upload';

function getDocTypeLabel(
  type: DocType,
  t: (key: TranslationKey) => string
): string {
  switch (type) {
    case 'rent':
      return t('docType.rent');
    case 'sale':
      return t('docType.sale');
    case 'leave_licence':
      return t('docType.leave_licence');
    case 'other':
    default:
      return t('docType.other');
  }
}

function getLangLabel(lang: Lang, t: (key: TranslationKey) => string): string {
  switch (lang) {
    case 'hi':
      return t('common.hindi');
    case 'en':
      return t('common.english');
    case 'mixed':
    default:
      return t('common.mixed');
  }
}

function parseStatusParam(raw: string | null): DocStatus | 'all' {
  if (raw === 'draft' || raw === 'completed') {
    return raw;
  }
  return 'all';
}

export const DocumentsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, lang } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);

  const statusFilter = parseStatusParam(searchParams.get('status'));
  const [query, setQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<DocType | 'all'>('all');

  const [docs, setDocs] = useState<AgreementDoc[]>([]);
  const [totalOnDevice, setTotalOnDevice] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);

  const [actionDoc, setActionDoc] = useState<AgreementDoc | null>(null);
  const [renameTarget, setRenameTarget] = useState<AgreementDoc | null>(null);
  const [renameValue, setRenameValue] = useState<string>('');
  const [renameError, setRenameError] = useState<string>('');
  const [renaming, setRenaming] = useState<boolean>(false);

  const [deleteTarget, setDeleteTarget] = useState<AgreementDoc | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [saveTemplateTarget, setSaveTemplateTarget] = useState<AgreementDoc | null>(null);
  const [uploadSheetOpen, setUploadSheetOpen] = useState<boolean>(false);

  const loadDocuments = useCallback(async (): Promise<void> => {
    const [filteredDocs, counts] = await Promise.all([
      listDocs({
        query,
        status: statusFilter,
        type: typeFilter,
      }),
      getDocCounts(),
    ]);
    setDocs(filteredDocs);
    setTotalOnDevice(counts.total);
  }, [query, statusFilter, typeFilter]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await loadDocuments();
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadDocuments]);

  const handleStatusChange = (nextStatus: DocStatus | 'all'): void => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextStatus === 'all') {
      nextParams.delete('status');
    } else {
      nextParams.set('status', nextStatus);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleClearFilters = (): void => {
    setQuery('');
    setTypeFilter('all');
    handleStatusChange('all');
  };

  const handleOpenRename = (doc: AgreementDoc): void => {
    setActionDoc(null);
    setRenameTarget(doc);
    setRenameValue(doc.title);
    setRenameError('');
  };

  const handleSubmitRename = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!renameTarget) {
      return;
    }
    const cleaned = toNfc(renameValue).trim();
    if (cleaned.length === 0) {
      setRenameError(t('documents.renameRequired'));
      return;
    }
    setRenaming(true);
    try {
      await renameDoc(renameTarget.id, cleaned);
      setRenameTarget(null);
      await loadDocuments();
      addToast({
        message: t('documents.renamedToast'),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setRenaming(false);
    }
  };

  const handleDuplicate = async (doc: AgreementDoc): Promise<void> => {
    setActionDoc(null);
    try {
      const copy = await duplicateDoc(doc.id);
      await loadDocuments();
      addToast({
        message: t('documents.duplicatedToast', { title: copy.title }),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleSaveAsTemplate = (doc: AgreementDoc): void => {
    setActionDoc(null);
    setSaveTemplateTarget(doc);
  };

  const handleOpenDelete = (doc: AgreementDoc): void => {
    setActionDoc(null);
    setDeleteTarget(doc);
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deleteTarget) {
      return;
    }
    setDeleting(true);
    try {
      await deleteDoc(deleteTarget.id);
      setDeleteTarget(null);
      await loadDocuments();
      addToast({
        message: t('documents.deletedToast'),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setDeleting(false);
    }
  };

  const statusOptions: Array<{ value: DocStatus | 'all'; label: string }> = [
    { value: 'all', label: t('documents.filterAll') },
    { value: 'draft', label: t('documents.filterDraft') },
    { value: 'completed', label: t('documents.filterCompleted') },
  ];

  const typeOptions: Array<{ value: DocType | 'all'; label: string }> = [
    { value: 'all', label: t('documents.typeAll') },
    { value: 'rent', label: t('docType.rent') },
    { value: 'sale', label: t('docType.sale') },
    { value: 'leave_licence', label: t('docType.leave_licence') },
  ];

  return (
    <div className="as-page">
      <header className="as-page-header">
        <div className="as-page-header__row">
          <div className="as-page-header__title-group">
            <h1 className="as-heading">{t('documents.title')}</h1>
            <Pill tone="primary" size="sm" className="tabular-nums">
              {docs.length}
            </Pill>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Upload size={16} strokeWidth={2} />}
            onClick={() => setUploadSheetOpen(true)}
          >
            {t('documents.uploadButton')}
          </Button>
        </div>
      </header>

      <TextField
        type="search"
        value={query}
        onChange={setQuery}
        placeholder={t('documents.searchPlaceholder')}
        leadingIcon={<Search size={18} strokeWidth={2} />}
        clearable
        inputProps={{ 'aria-label': t('documents.searchPlaceholder') }}
      />

      <div className="as-filter-row" role="group" aria-label={t('documents.filterAll')}>
        {statusOptions.map((opt) => (
          <Pill
            key={opt.value}
            size="md"
            tone="neutral"
            active={statusFilter === opt.value}
            onClick={() => handleStatusChange(opt.value)}
          >
            {opt.label}
          </Pill>
        ))}
      </div>

      <div className="as-filter-row" role="group" aria-label={t('documents.typeAll')}>
        {typeOptions.map((opt) => (
          <Pill
            key={opt.value}
            size="sm"
            tone="neutral"
            active={typeFilter === opt.value}
            onClick={() => setTypeFilter(opt.value)}
          >
            {opt.label}
          </Pill>
        ))}
      </div>

      {loading ? (
        <SkeletonCard rows={4} />
      ) : docs.length > 0 ? (
        <Card padding="none">
          {docs.map((doc, idx) => (
            <ListRow
              key={doc.id}
              divider={idx < docs.length - 1}
              leading={<FileText size={20} strokeWidth={2} />}
              title={doc.title}
              subtitle={`${getDocTypeLabel(doc.type, t)} · ${getLangLabel(doc.lang, t)} · ${formatRelativeTime(doc.updatedAt, lang)}`}
              meta={
                <Pill tone={doc.status === 'completed' ? 'success' : 'warning'} size="sm" dot>
                  {doc.status === 'completed' ? t('common.completed') : t('common.draft')}
                </Pill>
              }
              trailing={
                <IconButton
                  aria-label={t('documents.moreActions', { title: doc.title })}
                  size="sm"
                  variant="ghost"
                  icon={<MoreVertical size={20} strokeWidth={2} aria-hidden="true" />}
                  onClick={() => setActionDoc(doc)}
                />
              }
              onClick={() => navigate(`/doc/${doc.id}`)}
              onContextMenu={(event) => {
                event.preventDefault();
                setActionDoc(doc);
              }}
            />
          ))}
        </Card>
      ) : totalOnDevice === 0 ? (
        <Card padding="sm">
          <EmptyState
            icon={<FileText size={24} />}
            title={t('documents.emptyTitle')}
            description={t('documents.emptyDesc')}
            actionLabel={t('documents.emptyAction')}
            onAction={() => navigate('/templates')}
          />
        </Card>
      ) : (
        <Card padding="sm">
          <EmptyState
            icon={<Search size={24} />}
            title={t('documents.filteredEmptyTitle')}
            description={t('documents.filteredEmptyDesc')}
            actionLabel={t('documents.clearFilters')}
            onAction={handleClearFilters}
          />
        </Card>
      )}

      <Sheet
        open={actionDoc !== null}
        onClose={() => setActionDoc(null)}
        title={t('documents.menuTitle')}
      >
        {actionDoc ? (
          <div className="as-sheet-list">
            <p className="as-sheet-doc-label">{actionDoc.title}</p>

            <button
              type="button"
              className="as-sheet-action-btn"
              onClick={() => {
                const targetId = actionDoc.id;
                setActionDoc(null);
                navigate(`/doc/${targetId}`);
              }}
            >
              <ExternalLink size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('common.open')}</span>
            </button>

            <button
              type="button"
              className="as-sheet-action-btn"
              onClick={() => handleOpenRename(actionDoc)}
            >
              <Edit3 size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('common.rename')}</span>
            </button>

            <button
              type="button"
              className="as-sheet-action-btn"
              onClick={() => void handleDuplicate(actionDoc)}
            >
              <Copy size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('common.duplicate')}</span>
            </button>

            <button
              type="button"
              className="as-sheet-action-btn"
              onClick={() => handleSaveAsTemplate(actionDoc)}
            >
              <BookmarkPlus size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('templates.saveAsTemplateAction')}</span>
            </button>

            <button
              type="button"
              className="as-sheet-action-btn as-sheet-action-btn--danger"
              onClick={() => handleOpenDelete(actionDoc)}
            >
              <Trash2 size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('common.delete')}</span>
            </button>
          </div>
        ) : null}
      </Sheet>

      <Modal
        open={renameTarget !== null}
        onClose={() => {
          setRenameTarget(null);
          setRenameError('');
        }}
        title={t('documents.renameTitle')}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRenameTarget(null);
                setRenameError('');
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="rename-doc-form"
              loading={renaming}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form
          id="rename-doc-form"
          className="as-form-stack"
          onSubmit={(e) => void handleSubmitRename(e)}
        >
          <TextField
            label={t('documents.renameLabel')}
            placeholder={t('documents.renamePlaceholder')}
            value={renameValue}
            onChange={(val) => {
              setRenameValue(val);
              if (renameError) {
                setRenameError('');
              }
            }}
            error={renameError}
            clearable
            required
            autoFocus
          />
        </form>
      </Modal>

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={t('documents.deleteConfirmTitle')}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              autoFocus
              onClick={() => setDeleteTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t('documents.deleteConfirmButton')}
            </Button>
          </>
        }
      >
        {deleteTarget ? (
          <p className="as-modal-copy">
            {t('documents.deleteConfirmBody', { title: deleteTarget.title })}
          </p>
        ) : null}
      </Modal>
      <SaveAsTemplateModal
        open={saveTemplateTarget !== null}
        onClose={() => setSaveTemplateTarget(null)}
        docId={saveTemplateTarget?.id ?? null}
        defaultName={saveTemplateTarget?.title ?? ''}
      />
      <UploadSheet open={uploadSheetOpen} onClose={() => setUploadSheetOpen(false)} />
    </div>
  );
};

export default DocumentsPage;
