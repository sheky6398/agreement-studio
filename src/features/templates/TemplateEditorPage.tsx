import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Copy, FilePlus2, Plus, Save } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useNavigate, useParams } from 'react-router-dom';
import {
  duplicateTemplate,
  getTemplate,
  syncTemplateFieldsWithContent,
  updateUserTemplate,
} from '../../db';
import { AgreementEditor, type AgreementEditorHandle } from '../../editor';
import { useTranslation, type TranslationKey } from '../../i18n';
import { toNfc } from '../../lib';
import type {
  DocType,
  Field,
  FieldKind,
  FieldRole,
  Lang,
  Template,
  TiptapJSON,
} from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Modal,
  SkeletonCard,
  TextField,
} from '../../ui';
import { NewFromTemplateSheet } from './NewFromTemplateSheet';

const DOC_TYPES: Array<{ value: DocType; labelKey: TranslationKey }> = [
  { value: 'sale', labelKey: 'docType.sale' },
  { value: 'rent', labelKey: 'docType.rent' },
  { value: 'leave_licence', labelKey: 'docType.leave_licence' },
  { value: 'other', labelKey: 'docType.other' },
];

const DOC_LANGS: Array<{ value: Lang; labelKey: TranslationKey }> = [
  { value: 'en', labelKey: 'common.english' },
  { value: 'hi', labelKey: 'common.hindi' },
  { value: 'mixed', labelKey: 'common.mixed' },
];

const FIELD_KINDS: Array<{ value: FieldKind; role: FieldRole; labelKey: TranslationKey }> = [
  { value: 'text', role: 'custom', labelKey: 'templates.fieldTypeText' },
  { value: 'name', role: 'custom', labelKey: 'templates.fieldTypeName' },
  { value: 'address', role: 'property_address', labelKey: 'templates.fieldTypeAddress' },
  { value: 'amount', role: 'sale_price', labelKey: 'templates.fieldTypeAmount' },
  { value: 'date', role: 'agreement_date', labelKey: 'templates.fieldTypeDate' },
];

export const TemplateEditorPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const typingMode = useAppStore((state) => state.settings.typingMode);
  const numbering = useAppStore((state) => state.settings.numbering);
  const addToast = useAppStore((state) => state.addToast);

  const [template, setTemplate] = useState<Template | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [nameDraft, setNameDraft] = useState<string>('');
  const [docType, setDocType] = useState<DocType>('other');
  const [docLang, setDocLang] = useState<Lang>('en');
  const [fieldsDraft, setFieldsDraft] = useState<Field[]>([]);
  const [contentDraft, setContentDraft] = useState<TiptapJSON | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [useSheetOpen, setUseSheetOpen] = useState<boolean>(false);

  const [insertFieldOpen, setInsertFieldOpen] = useState<boolean>(false);
  const [newFieldLabel, setNewFieldLabel] = useState<string>('');
  const [newFieldKind, setNewFieldKind] = useState<FieldKind>('text');
  const [newFieldError, setNewFieldError] = useState<string>('');

  const editorApiRef = useRef<AgreementEditorHandle | null>(null);
  const templateRef = useRef<Template | null>(null);
  templateRef.current = template;
  const contentDraftRef = useRef<TiptapJSON | null>(null);
  contentDraftRef.current = contentDraft;
  const fieldsDraftRef = useRef<Field[]>([]);
  fieldsDraftRef.current = fieldsDraft;

  useEffect(() => {
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        if (!id) {
          if (active) {
            setTemplate(null);
          }
          return;
        }
        const loaded = await getTemplate(id);
        if (!active) {
          return;
        }
        if (loaded) {
          setTemplate(loaded);
          setNameDraft(loaded.name);
          setDocType(loaded.type);
          setDocLang(loaded.lang);
          setFieldsDraft(loaded.fields);
          setContentDraft(loaded.content);
        } else {
          setTemplate(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [id]);

  const persistTemplate = useCallback(
    async (opts?: { showToast?: boolean }): Promise<Template | null> => {
      const current = templateRef.current;
      if (!current || current.builtIn) {
        return null;
      }
      editorApiRef.current?.flush();
      const liveContent =
        editorApiRef.current?.getJSON() ?? contentDraftRef.current ?? current.content;
      const cleanedName = toNfc(nameDraft).trim() || current.name;

      setSaving(true);
      try {
        const updated = await updateUserTemplate(current.id, {
          name: cleanedName,
          type: docType,
          lang: docLang,
          content: liveContent,
          fields: fieldsDraftRef.current,
        });
        setTemplate(updated);
        setFieldsDraft(updated.fields);
        setContentDraft(updated.content);
        if (opts?.showToast) {
          addToast({ message: t('templates.savedToast'), tone: 'success' });
        }
        return updated;
      } catch {
        addToast({ message: t('common.error'), tone: 'danger' });
        return null;
      } finally {
        setSaving(false);
      }
    },
    [addToast, docLang, docType, nameDraft, t]
  );

  const handleContentChange = useCallback((nextContent: TiptapJSON) => {
    contentDraftRef.current = nextContent;
    setContentDraft(nextContent);
    setFieldsDraft((prev) => syncTemplateFieldsWithContent(nextContent, prev));
  }, []);

  const handleInsertExistingField = (field: Field): void => {
    const display = field.kind === 'date' ? 'date_long' : 'value';
    editorApiRef.current?.insertField(field.id, display, '________');
  };

  const handleCreateAndInsertField = (event: React.FormEvent): void => {
    event.preventDefault();
    const cleanedLabel = toNfc(newFieldLabel).trim();
    if (cleanedLabel.length === 0) {
      setNewFieldError(t('templates.fieldLabelPlaceholder'));
      return;
    }

    const kindSpec = FIELD_KINDS.find((item) => item.value === newFieldKind) ?? FIELD_KINDS[0]!;
    const newField: Field = {
      id: `f_${nanoid(6)}`,
      role: kindSpec.role,
      label: cleanedLabel,
      kind: newFieldKind,
      value: '',
      confirmed: false,
    };

    const nextFields = [...fieldsDraftRef.current, newField];
    fieldsDraftRef.current = nextFields;
    setFieldsDraft(nextFields);
    setInsertFieldOpen(false);
    setNewFieldLabel('');
    setNewFieldKind('text');
    setNewFieldError('');

    const display = newFieldKind === 'date' ? 'date_long' : 'value';
    editorApiRef.current?.insertField(newField.id, display, '________');
  };

  const handleCustomizeBuiltIn = async (): Promise<void> => {
    if (!template) {
      return;
    }
    const copy = await duplicateTemplate(template.id);
    navigate(`/templates/${copy.id}/edit`, { replace: true });
  };

  const handleUseTemplate = async (): Promise<void> => {
    const saved = await persistTemplate({ showToast: false });
    if (saved) {
      setUseSheetOpen(true);
    }
  };

  if (loading) {
    return (
      <div className="as-page">
        <SkeletonCard rows={5} />
      </div>
    );
  }

  if (!template) {
    return (
      <div className="as-page">
        <Card padding="md">
          <EmptyState
            icon={<FilePlus2 size={24} />}
            title={t('templates.emptyTitle')}
            description={t('templates.emptyDesc')}
            actionLabel={t('common.back')}
            onAction={() => navigate('/templates')}
          />
        </Card>
      </div>
    );
  }

  if (template.builtIn) {
    return (
      <div className="as-page">
        <header className="as-page-header">
          <div className="as-page-header__row">
            <IconButton aria-label={t('common.back')} onClick={() => navigate('/templates')}>
              <ArrowLeft size={20} strokeWidth={2} />
            </IconButton>
            <h1 className="as-heading">{template.name}</h1>
          </div>
        </header>
        <Card padding="md">
          <EmptyState
            icon={<Copy size={24} />}
            title={template.name}
            description={t('templates.builtInReadOnlyHint')}
            actionLabel={t('templates.customizeCopy')}
            onAction={() => void handleCustomizeBuiltIn()}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="as-doc-page as-doc-page--edit">
      <header className="as-doc-topbar">
        <IconButton
          aria-label={t('common.back')}
          size="sm"
          variant="ghost"
          onClick={async () => {
            await persistTemplate();
            navigate('/templates');
          }}
        >
          <ArrowLeft size={20} strokeWidth={2} />
        </IconButton>

        <div className="as-doc-topbar__titles">
          <p className="as-doc-topbar__subtitle">{t('templates.editorTitle')}</p>
          <p className="as-doc-topbar__title-text">{nameDraft || template.name}</p>
        </div>

        <div className="as-doc-topbar__actions">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Save size={15} />}
            loading={saving}
            onClick={() => void persistTemplate({ showToast: true })}
          >
            {t('templates.saveAction')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleUseTemplate()}
          >
            {t('templates.useAction')}
          </Button>
        </div>
      </header>

      <div className="as-template-editor-meta">
        <Card padding="sm">
          <div className="as-form-stack">
            <TextField
              label={t('templates.nameLabel')}
              value={nameDraft}
              onChange={setNameDraft}
              clearable
            />

            <div className="as-two-col-fields">
              <div className="as-field">
                <span className="as-field__label">{t('templates.categoryLabel')}</span>
                <select
                  aria-label={t('templates.categoryLabel')}
                  className="as-native-select"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as DocType)}
                >
                  {DOC_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {t(item.labelKey)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="as-field">
                <span className="as-field__label">{t('templates.languageLabel')}</span>
                <select
                  aria-label={t('templates.languageLabel')}
                  className="as-native-select"
                  value={docLang}
                  onChange={(e) => setDocLang(e.target.value as Lang)}
                >
                  {DOC_LANGS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {t(item.labelKey)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="as-template-fields-bar">
              <div className="as-template-fields-bar__head">
                <span className="as-field__label">{t('templates.fieldsBarTitle')}</span>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() => {
                    setNewFieldLabel('');
                    setNewFieldError('');
                    setInsertFieldOpen(true);
                  }}
                >
                  {t('templates.insertFieldAction')}
                </Button>
              </div>
              <p className="as-template-fields-bar__hint">{t('templates.insertFieldHint')}</p>
              {fieldsDraft.length > 0 ? (
                <div className="as-pill-choice-row">
                  {fieldsDraft.map((field) => (
                    <button
                      key={field.id}
                      type="button"
                      className="as-choice-pill"
                      onClick={() => handleInsertExistingField(field)}
                    >
                      + {field.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </Card>
      </div>

      {contentDraft ? (
        <AgreementEditor
          key={template.id}
          initialContent={contentDraft}
          fields={fieldsDraft}
          docLang={docLang}
          numbering={numbering}
          typingMode={typingMode}
          onContentChange={handleContentChange}
          onEditorReady={(api) => {
            editorApiRef.current = api;
          }}
        />
      ) : null}

      <Modal
        open={insertFieldOpen}
        onClose={() => setInsertFieldOpen(false)}
        title={t('templates.insertFieldModalTitle')}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setInsertFieldOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" size="sm" type="submit" form="insert-template-field-form">
              {t('templates.insertFieldSubmit')}
            </Button>
          </>
        }
      >
        <form
          id="insert-template-field-form"
          className="as-form-stack"
          onSubmit={handleCreateAndInsertField}
        >
          <TextField
            label={t('templates.fieldLabelInput')}
            placeholder={t('templates.fieldLabelPlaceholder')}
            value={newFieldLabel}
            onChange={(val) => {
              setNewFieldLabel(val);
              if (newFieldError) {
                setNewFieldError('');
              }
            }}
            error={newFieldError}
            required
            autoFocus
            clearable
          />
          <div className="as-field">
            <span className="as-field__label">{t('templates.fieldTypeInput')}</span>
            <div className="as-pill-choice-row">
              {FIELD_KINDS.map((kindItem) => (
                <button
                  key={kindItem.value}
                  type="button"
                  aria-pressed={newFieldKind === kindItem.value}
                  className={`as-choice-pill${newFieldKind === kindItem.value ? ' is-active' : ''}`}
                  onClick={() => setNewFieldKind(kindItem.value)}
                >
                  {t(kindItem.labelKey)}
                </button>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      <NewFromTemplateSheet
        template={useSheetOpen ? template : null}
        onClose={() => setUseSheetOpen(false)}
        formId="template-editor-new-doc-form"
      />
    </div>
  );
};

export default TemplateEditorPage;
