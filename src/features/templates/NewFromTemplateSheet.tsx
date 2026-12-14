import React, { useEffect, useMemo, useState } from 'react';
import { LayoutTemplate, Pencil } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { createDocFromTemplate, duplicateTemplate } from '../../db';
import { useTranslation, type TranslationKey } from '../../i18n';
import {
  applyFieldUpdates,
  formatAgreementDate,
  numberToIndianWords,
  parseAmountValue,
  toIsoDateString,
  toNfc,
} from '../../lib';
import type { DocType, Field, Lang, Template, TiptapJSON } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import { AmountField, Button, DateField, Pill, Sheet, TextField } from '../../ui';
import {
  collectDateStyleHints,
  getRomanToHindiNameSuggestions,
  groupFields,
  normalizeDraftValue,
  validateDetailDrafts,
  type DetailGroupKey,
} from '../details/fieldMeta';

export interface NewFromTemplateSheetProps {
  template: Template | null;
  onClose: () => void;
  formId?: string;
}

const GROUP_TITLE_KEYS: Record<DetailGroupKey, TranslationKey> = {
  parties: 'details.groupParties',
  property: 'details.groupProperty',
  payment: 'details.groupPayment',
  term: 'details.groupTerm',
  other: 'details.groupOther',
};

function getDocTypeLabel(type: DocType, t: (key: TranslationKey) => string): string {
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

function buildInitialDrafts(fields: Field[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const field of fields) {
    next[field.id] = toNfc(field.value);
  }
  return next;
}

export const NewFromTemplateSheet: React.FC<NewFromTemplateSheetProps> = ({
  template,
  onClose,
  formId = 'new-from-template-form',
}) => {
  const navigate = useNavigate();
  const { t, lang } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);
  const userWords = useAppStore((state) => state.settings.userWords);
  const learnUserWord = useAppStore((state) => state.learnUserWord);

  const [docTitle, setDocTitle] = useState<string>('');
  const [titleError, setTitleError] = useState<string>('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState<boolean>(false);

  useEffect(() => {
    if (template) {
      setDocTitle(toNfc(template.name));
      setTitleError('');
      setDrafts(buildInitialDrafts(template.fields));
      setCreating(false);
    } else {
      setDocTitle('');
      setTitleError('');
      setDrafts({});
      setCreating(false);
    }
  }, [template]);

  const grouped = useMemo(
    () => (template ? groupFields(template.fields) : []),
    [template]
  );

  const dateStyleHints = useMemo(
    () => (template ? collectDateStyleHints(template.content) : {}),
    [template]
  );

  const validation = useMemo(
    () =>
      template
        ? validateDetailDrafts(template.fields, drafts, template.lang, lang)
        : { valid: true, errors: {}, errorCodes: {}, dateRange: null },
    [template, drafts, lang]
  );

  const setFieldDraft = (fieldId: string, nextValue: string): void => {
    setDrafts((prev) => ({
      ...prev,
      [fieldId]: nextValue,
    }));
  };

  const handleSelectNameSuggestion = (
    fieldId: string,
    rawInput: string,
    suggestion: string
  ): void => {
    const cleanSuggestion = toNfc(suggestion).trim();
    setFieldDraft(fieldId, cleanSuggestion);

    const rawTokens = toNfc(rawInput).trim().split(/\s+/).filter(Boolean);
    const chosenTokens = cleanSuggestion.split(/\s+/).filter(Boolean);
    if (rawTokens.length > 0 && rawTokens.length === chosenTokens.length) {
      for (let i = 0; i < rawTokens.length; i += 1) {
        if (/^[A-Za-z]+$/.test(rawTokens[i])) {
          void learnUserWord(rawTokens[i], chosenTokens[i]);
        }
      }
    } else if (rawTokens.length === 1 && /^[A-Za-z]+$/.test(rawTokens[0])) {
      void learnUserWord(rawTokens[0], cleanSuggestion);
    }
  };

  const handleCreateDocument = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!template || creating) {
      return;
    }

    const cleanedTitle = toNfc(docTitle).trim();
    if (cleanedTitle.length === 0) {
      setTitleError(t('documents.renameRequired'));
      return;
    }

    if (!validation.valid) {
      return;
    }

    setCreating(true);
    try {
      const nextFields: Field[] = template.fields.map((field) => {
        const rawDraft = drafts[field.id] !== undefined ? drafts[field.id] : field.value;
        const normalized = normalizeDraftValue(field, rawDraft);
        return {
          ...field,
          value: normalized,
          confirmed: normalized.length > 0 ? true : field.confirmed,
        };
      });

      const filledFieldIds = nextFields
        .filter((field) => field.value.trim().length > 0)
        .map((field) => field.id);

      let finalContent = template.content;
      let finalFields = nextFields;

      if (filledFieldIds.length > 0) {
        const applied = applyFieldUpdates(
          template.content,
          nextFields,
          filledFieldIds,
          template.lang
        );
        finalContent = applied.content;
        finalFields = applied.fields;
      }

      const created = await createDocFromTemplate(template, cleanedTitle, {
        fields: finalFields,
        content: finalContent,
      });

      addToast({
        message: t('templates.createdToast'),
        tone: 'success',
      });
      onClose();
      navigate(`/doc/${created.id}?tab=edit`);
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setCreating(false);
    }
  };

  const durationBadgeText =
    validation.dateRange && validation.dateRange.valid
      ? lang === 'hi'
        ? validation.dateRange.durationLabelHi
        : validation.dateRange.durationLabelEn
      : '';

  return (
    <Sheet
      open={template !== null}
      onClose={() => {
        setTitleError('');
        onClose();
      }}
      title={t('templates.useTemplateTitle')}
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setTitleError('');
              onClose();
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form={formId}
            disabled={!validation.valid || creating}
            loading={creating}
          >
            {t('templates.createDocumentAction')}
          </Button>
        </>
      }
    >
      {template ? (
        <form
          id={formId}
          className="as-form-stack"
          onSubmit={(e) => void handleCreateDocument(e)}
        >
          <div className="as-banner as-banner--info">
            <span className="as-banner__icon" aria-hidden="true">
              <LayoutTemplate size={18} strokeWidth={2} />
            </span>
            <div className="as-banner__body">
              <p className="as-banner__title">{template.name}</p>
              <p className="as-banner__desc tabular-nums">
                {getDocTypeLabel(template.type, t)} · {getLangLabel(template.lang, t)} ·{' '}
                {t('templates.clausesCount', { count: countClauses(template.content) })} ·{' '}
                {t('templates.fieldsCount', { count: template.fields.length })}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Pencil size={14} />}
              onClick={async () => {
                if (template.builtIn) {
                  const copy = await duplicateTemplate(template.id);
                  onClose();
                  navigate(`/templates/${copy.id}/edit`);
                } else {
                  onClose();
                  navigate(`/templates/${template.id}/edit`);
                }
              }}
            >
              {template.builtIn ? t('templates.customizeCopy') : t('templates.editAction')}
            </Button>
          </div>

          <TextField
            label={t('templates.documentTitleLabel')}
            placeholder={t('templates.documentTitlePlaceholder')}
            value={docTitle}
            onChange={(val) => {
              setDocTitle(val);
              if (titleError) {
                setTitleError('');
              }
            }}
            error={titleError}
            clearable
            required
            autoFocus
          />

          {grouped.length > 0 ? (
            <div className="as-template-details-section">
              <div className="as-template-details-section__head">
                <h3 className="as-details-group-title">
                  {t('templates.detailsSectionHeading')}
                </h3>
                <p className="as-details-header__hint">
                  {t('templates.detailsSectionHint')}
                </p>
              </div>

              {grouped.map(({ group, fields: groupFieldList }) => (
                <section
                  key={group}
                  className="as-template-field-group"
                  aria-labelledby={`tpl-group-${group}`}
                >
                  <div className="as-section-head">
                    <h4 id={`tpl-group-${group}`} className="as-details-group-title">
                      {t(GROUP_TITLE_KEYS[group])}
                    </h4>
                    {group === 'term' && durationBadgeText ? (
                      <Pill tone="success" size="sm">
                        {durationBadgeText}
                      </Pill>
                    ) : null}
                  </div>

                  <div className="as-form-stack">
                    {groupFieldList.map((field) => {
                      const rawDraft =
                        drafts[field.id] !== undefined ? drafts[field.id] : field.value;
                      const fieldError = validation.errors[field.id];

                      if (field.kind === 'amount') {
                        const parsedAmt = parseAmountValue(rawDraft);
                        const amountWords =
                          parsedAmt !== null && parsedAmt > 0
                            ? numberToIndianWords(parsedAmt, template.lang, {
                                includeCurrency: true,
                              })
                            : '';

                        return (
                          <AmountField
                            key={field.id}
                            label={field.label}
                            value={rawDraft}
                            onChange={(val) => setFieldDraft(field.id, val)}
                            words={amountWords || undefined}
                            wordsValid={parsedAmt !== null && parsedAmt > 0}
                            placeholder={t('details.amountPlaceholder')}
                            error={fieldError}
                          />
                        );
                      }

                      if (field.kind === 'date') {
                        const isoDateVal = toIsoDateString(rawDraft);
                        const datePreview = isoDateVal
                          ? formatAgreementDate(
                              isoDateVal,
                              dateStyleHints[field.id] ?? 'dmy_slash',
                              template.lang
                            )
                          : undefined;

                        return (
                          <DateField
                            key={field.id}
                            label={field.label}
                            value={isoDateVal}
                            onChange={(val) => setFieldDraft(field.id, val)}
                            displayPreview={datePreview}
                            error={fieldError}
                          />
                        );
                      }

                      if (field.kind === 'percent') {
                        return (
                          <TextField
                            key={field.id}
                            label={field.label}
                            value={rawDraft}
                            onChange={(val) => setFieldDraft(field.id, val)}
                            placeholder={t('details.percentPlaceholder')}
                            inputProps={{ inputMode: 'decimal' }}
                            trailingAction={
                              <span className="as-input-prefix" aria-hidden="true">
                                %
                              </span>
                            }
                            error={fieldError}
                            clearable
                          />
                        );
                      }

                      if (field.role === 'rent_due_day') {
                        return (
                          <TextField
                            key={field.id}
                            label={field.label}
                            value={rawDraft}
                            onChange={(val) => setFieldDraft(field.id, val)}
                            placeholder={t('details.dueDayPlaceholder')}
                            inputProps={{ inputMode: 'numeric' }}
                            error={fieldError}
                            clearable
                          />
                        );
                      }

                      const nameSuggestions =
                        (field.kind === 'name' || field.kind === 'address') &&
                        template.lang !== 'en'
                          ? getRomanToHindiNameSuggestions(rawDraft, userWords)
                          : [];

                      return (
                        <TextField
                          key={field.id}
                          label={field.label}
                          lang={template.lang === 'en' ? 'en' : 'hi'}
                          value={rawDraft}
                          onChange={(val) => setFieldDraft(field.id, val)}
                          placeholder={t('details.textPlaceholder')}
                          helperText={
                            nameSuggestions.length > 0
                              ? t('details.romanSuggestionsHint')
                              : undefined
                          }
                          suggestions={nameSuggestions}
                          onSelectSuggestion={(suggestion) =>
                            handleSelectNameSuggestion(field.id, rawDraft, suggestion)
                          }
                          error={fieldError}
                          clearable
                        />
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : null}
        </form>
      ) : null}
    </Sheet>
  );
};

export default NewFromTemplateSheet;
