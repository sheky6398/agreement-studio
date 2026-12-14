import React, { useEffect, useState } from 'react';
import { Copy, FileUp, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { createBlankTemplate, duplicateTemplate } from '../../db';
import { useTranslation, type TranslationKey } from '../../i18n';
import { toNfc } from '../../lib';
import type { DocType, Lang, Template } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import { Button, Sheet, TextField } from '../../ui';

export type CreateTemplateMode = 'blank' | 'copy' | 'import';

export interface CreateTemplateSheetProps {
  open: boolean;
  templates: Template[];
  onClose: () => void;
  onStartImportTemplate: (templateName?: string) => void;
}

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

export const CreateTemplateSheet: React.FC<CreateTemplateSheetProps> = ({
  open,
  templates,
  onClose,
  onStartImportTemplate,
}) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);

  const [mode, setMode] = useState<CreateTemplateMode>('blank');
  const [name, setName] = useState<string>('');
  const [nameError, setNameError] = useState<string>('');
  const [docType, setDocType] = useState<DocType>('other');
  const [docLang, setDocLang] = useState<Lang>('en');
  const [partyOne, setPartyOne] = useState<string>('First Party Signature');
  const [partyTwo, setPartyTwo] = useState<string>('Second Party Signature');
  const [sourceId, setSourceId] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setMode('blank');
      setName('');
      setNameError('');
      setDocType('other');
      setDocLang('en');
      setPartyOne('First Party Signature');
      setPartyTwo('Second Party Signature');
      setSourceId(templates[0]?.id ?? '');
      setSubmitting(false);
    }
  }, [open, templates]);

  const handleLangChange = (nextLang: Lang): void => {
    setDocLang(nextLang);
    if (
      nextLang === 'hi' &&
      (partyOne === 'First Party Signature' || partyOne.trim().length === 0)
    ) {
      setPartyOne(toNfc('प्रथम पक्ष के हस्ताक्षर'));
      setPartyTwo(toNfc('द्वितीय पक्ष के हस्ताक्षर'));
    } else if (
      nextLang !== 'hi' &&
      (partyOne === toNfc('प्रथम पक्ष के हस्ताक्षर') || partyOne.trim().length === 0)
    ) {
      setPartyOne('First Party Signature');
      setPartyTwo('Second Party Signature');
    }
  };

  const handleSourceSelect = (nextId: string): void => {
    setSourceId(nextId);
    const chosen = templates.find((item) => item.id === nextId);
    if (chosen && name.trim().length === 0) {
      setName(`${chosen.name} (Custom)`);
      setNameError('');
    }
  };

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (submitting) {
      return;
    }

    if (mode === 'import') {
      const cleaned = toNfc(name).trim();
      onClose();
      onStartImportTemplate(cleaned.length > 0 ? cleaned : undefined);
      return;
    }

    const cleanedName = toNfc(name).trim();
    if (cleanedName.length === 0) {
      setNameError(t('templates.templateNameRequired'));
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'copy') {
        const chosenId = sourceId || templates[0]?.id;
        if (!chosenId) {
          setNameError(t('templates.emptyTitle'));
          return;
        }
        const created = await duplicateTemplate(chosenId, cleanedName);
        onClose();
        navigate(`/templates/${created.id}/edit`);
        return;
      }

      const created = await createBlankTemplate({
        name: cleanedName,
        type: docType,
        lang: docLang,
        partyLabels: [
          toNfc(partyOne).trim() || 'First Party Signature',
          toNfc(partyTwo).trim() || 'Second Party Signature',
        ],
      });
      onClose();
      navigate(`/templates/${created.id}/edit`);
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const submitLabel =
    mode === 'copy'
      ? t('templates.copySubmit')
      : mode === 'import'
        ? t('templates.importSubmit')
        : t('templates.createBlankSubmit');

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('templates.createSheetTitle')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="create-template-form"
            loading={submitting}
            leftIcon={
              mode === 'copy' ? (
                <Copy size={16} />
              ) : mode === 'import' ? (
                <FileUp size={16} />
              ) : (
                <Plus size={16} />
              )
            }
          >
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id="create-template-form"
        className="as-form-stack"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div
          className="as-segmented as-segmented--3"
          role="tablist"
          aria-label={t('templates.createSheetTitle')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'blank'}
            className={`as-segmented__btn${mode === 'blank' ? ' as-segmented__btn--active' : ''}`}
            onClick={() => {
              setMode('blank');
              setNameError('');
            }}
          >
            {t('templates.modeBlank')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'copy'}
            className={`as-segmented__btn${mode === 'copy' ? ' as-segmented__btn--active' : ''}`}
            onClick={() => {
              setMode('copy');
              setNameError('');
              if (!sourceId && templates[0]) {
                setSourceId(templates[0].id);
              }
            }}
          >
            {t('templates.modeCopy')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'import'}
            className={`as-segmented__btn${mode === 'import' ? ' as-segmented__btn--active' : ''}`}
            onClick={() => {
              setMode('import');
              setNameError('');
            }}
          >
            {t('templates.modeImport')}
          </button>
        </div>

        {mode === 'copy' && templates.length > 0 ? (
          <div className="as-field">
            <label htmlFor="copy-template-source" className="as-field__label">
              {t('templates.copySourceLabel')}
            </label>
            <select
              id="copy-template-source"
              className="as-native-select"
              value={sourceId || templates[0]?.id || ''}
              onChange={(e) => handleSourceSelect(e.target.value)}
            >
              {templates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <TextField
          label={t('templates.nameLabel')}
          placeholder={t('templates.namePlaceholder')}
          value={name}
          onChange={(val) => {
            setName(val);
            if (nameError) {
              setNameError('');
            }
          }}
          error={nameError}
          required={mode !== 'import'}
          clearable
        />

        {mode === 'blank' ? (
          <>
            <div className="as-field">
              <span className="as-field__label">{t('templates.categoryLabel')}</span>
              <div className="as-pill-choice-row">
                {DOC_TYPES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={docType === item.value}
                    className={`as-choice-pill${docType === item.value ? ' is-active' : ''}`}
                    onClick={() => setDocType(item.value)}
                  >
                    {t(item.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="as-field">
              <span className="as-field__label">{t('templates.languageLabel')}</span>
              <div className="as-segmented as-segmented--3">
                {DOC_LANGS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={docLang === item.value}
                    className={`as-segmented__btn${docLang === item.value ? ' as-segmented__btn--active' : ''}`}
                    onClick={() => handleLangChange(item.value)}
                  >
                    {t(item.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div className="as-two-col-fields">
              <TextField
                label={t('templates.partyOneLabel')}
                value={partyOne}
                onChange={setPartyOne}
                clearable
              />
              <TextField
                label={t('templates.partyTwoLabel')}
                value={partyTwo}
                onChange={setPartyTwo}
                clearable
              />
            </div>
          </>
        ) : null}

        {mode === 'import' ? (
          <div className="as-banner as-banner--info">
            <span className="as-banner__icon" aria-hidden="true">
              <FileUp size={18} strokeWidth={2} />
            </span>
            <p className="as-banner__desc">{t('templates.importHint')}</p>
          </div>
        ) : null}
      </form>
    </Sheet>
  );
};

export default CreateTemplateSheet;
