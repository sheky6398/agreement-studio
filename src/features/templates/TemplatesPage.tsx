import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  ChevronRight,
  LayoutTemplate,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { deleteTemplate, listTemplates } from '../../db';
import { useTranslation, type TranslationKey } from '../../i18n';
import type { DocType, Lang, Template, TiptapJSON } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  ListRow,
  Modal,
  Pill,
  SkeletonCard,
} from '../../ui';
import { UploadSheet } from '../upload';
import { CreateTemplateSheet } from './CreateTemplateSheet';
import { NewFromTemplateSheet } from './NewFromTemplateSheet';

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

function countClauses(content: TiptapJSON): number {
  const nodes = Array.isArray(content.content) ? content.content : [];
  let count = 0;
  for (const node of nodes) {
    if (node.type === 'clause') {
      count += 1;
    }
  }
  return count;
}

export const TemplatesPage: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);

  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);
  const [createOpen, setCreateOpen] = useState<boolean>(false);
  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [importTemplateName, setImportTemplateName] = useState<string | undefined>(undefined);
  const [deleteTarget, setDeleteTarget] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const loadTemplates = useCallback(async (): Promise<void> => {
    const items = await listTemplates();
    setTemplates(items);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await loadTemplates();
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadTemplates]);

  const builtInTemplates = useMemo(
    () => templates.filter((tpl) => tpl.builtIn),
    [templates]
  );
  const userTemplates = useMemo(
    () => templates.filter((tpl) => !tpl.builtIn),
    [templates]
  );

  const handleSelectTemplate = (tpl: Template): void => {
    setSelectedTemplate(tpl);
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deleteTarget || deleting) {
      return;
    }
    setDeleting(true);
    try {
      await deleteTemplate(deleteTarget.id);
      addToast({ message: t('templates.deletedToast'), tone: 'info' });
      setDeleteTarget(null);
      await loadTemplates();
    } finally {
      setDeleting(false);
    }
  };

  const renderTemplateRow = (tpl: Template, hasDivider: boolean): React.ReactNode => {
    const clausesCount = countClauses(tpl.content);
    return (
      <ListRow
        key={tpl.id}
        divider={hasDivider}
        leading={<LayoutTemplate size={20} strokeWidth={2} />}
        title={tpl.name}
        subtitle={
          <span className="tabular-nums">
            {getDocTypeLabel(tpl.type, t)} · {getLangLabel(tpl.lang, t)} ·{' '}
            {t('templates.clausesCount', { count: clausesCount })} ·{' '}
            {t('templates.fieldsCount', { count: tpl.fields.length })}
          </span>
        }
        meta={
          <Pill tone={tpl.builtIn ? 'primary' : 'neutral'} size="sm">
            {tpl.builtIn ? t('templates.builtInBadge') : t('templates.customBadge')}
          </Pill>
        }
        trailing={
          tpl.builtIn ? (
            <ChevronRight size={18} className="as-muted" aria-hidden="true" />
          ) : (
            <div className="as-template-row-actions">
              <IconButton
                aria-label={`${t('templates.editAction')} ${tpl.name}`}
                size="sm"
                variant="ghost"
                onClick={() => navigate(`/templates/${tpl.id}/edit`)}
              >
                <Pencil size={17} strokeWidth={2} />
              </IconButton>
              <IconButton
                aria-label={`${t('templates.deleteAction')} ${tpl.name}`}
                size="sm"
                variant="ghost"
                onClick={() => setDeleteTarget(tpl)}
              >
                <Trash2 size={17} strokeWidth={2} />
              </IconButton>
            </div>
          )
        }
        onClick={() => handleSelectTemplate(tpl)}
      />
    );
  };

  return (
    <div className="as-page">
      <header className="as-page-header">
        <div className="as-templates-header-row">
          <div>
            <h1 className="as-heading">{t('templates.title')}</h1>
            <p className="as-page-header__subtitle">{t('templates.subtitle')}</p>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus size={16} strokeWidth={2.2} />}
            onClick={() => setCreateOpen(true)}
          >
            {t('templates.createButton')}
          </Button>
        </div>
      </header>

      {loading ? (
        <SkeletonCard rows={4} />
      ) : templates.length === 0 ? (
        <Card padding="sm">
          <EmptyState
            icon={<LayoutTemplate size={24} />}
            title={t('templates.emptyTitle')}
            description={t('templates.emptyDesc')}
          />
        </Card>
      ) : (
        <>
          <section className="as-section" aria-labelledby="templates-builtin-heading">
            <div className="as-section-head">
              <h2 id="templates-builtin-heading" className="as-section-head__title">
                {t('templates.builtInSection')}
              </h2>
              <Pill tone="primary" size="sm" className="tabular-nums">
                {builtInTemplates.length}
              </Pill>
            </div>

            <Card padding="none">
              {builtInTemplates.map((tpl, idx) =>
                renderTemplateRow(tpl, idx < builtInTemplates.length - 1)
              )}
            </Card>
          </section>

          <section className="as-section" aria-labelledby="templates-user-heading">
            <div className="as-section-head">
              <h2 id="templates-user-heading" className="as-section-head__title">
                {t('templates.userSection')}
              </h2>
              <Pill tone="neutral" size="sm" className="tabular-nums">
                {userTemplates.length}
              </Pill>
            </div>

            {userTemplates.length > 0 ? (
              <Card padding="none">
                {userTemplates.map((tpl, idx) =>
                  renderTemplateRow(tpl, idx < userTemplates.length - 1)
                )}
              </Card>
            ) : (
              <Card padding="sm">
                <EmptyState
                  icon={<BookmarkPlus size={24} />}
                  title={t('templates.emptyUserTitle')}
                  description={t('templates.emptyUserDesc')}
                />
              </Card>
            )}
          </section>
        </>
      )}

      <NewFromTemplateSheet
        template={selectedTemplate}
        onClose={() => setSelectedTemplate(null)}
        formId="templates-new-doc-form"
      />

      <CreateTemplateSheet
        open={createOpen}
        templates={templates}
        onClose={() => setCreateOpen(false)}
        onStartImportTemplate={(tplName) => {
          setImportTemplateName(tplName);
          setUploadOpen(true);
        }}
      />

      <UploadSheet
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        target="template"
        templateName={importTemplateName}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={t('templates.deleteConfirmTitle')}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t('templates.deleteAction')}
            </Button>
          </>
        }
      >
        <p className="as-modal-copy">
          {t('templates.deleteConfirmDesc', { name: deleteTarget?.name ?? '' })}
        </p>
      </Modal>
    </div>
  );
};

export default TemplatesPage;
