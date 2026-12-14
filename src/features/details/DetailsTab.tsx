import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  ScanSearch,
} from 'lucide-react';
import { useTranslation, type TranslationKey } from '../../i18n';
import { numberToIndianWords, parseAmountValue } from '../../lib/amountInWords';
import { formatAgreementDate, toIsoDateString } from '../../lib/dates';
import {
  countFieldOccurrences,
  type MarkSelectedTextInput,
} from '../../lib/detectFields';
import { toNfc } from '../../lib/normalize';
import type { AgreementDoc, Field, Version } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import {
  AmountField,
  Button,
  Card,
  DateField,
  EmptyState,
  Pill,
  TextField,
} from '../../ui';
import AddDetailSheet from './AddDetailSheet';
import {
  collectDateStyleHints,
  formatFieldRowPreview,
  getRomanToHindiNameSuggestions,
  groupFields,
  normalizeDraftValue,
  validateDetailDrafts,
  type DetailGroupKey,
} from './fieldMeta';

export interface DetailsTabProps {
  doc: AgreementDoc;
  version: Version;
  focusedFieldId?: string | null;
  onClearFocusedField?: () => void;
  onApplyUpdates: (
    nextFields: Field[],
    changedFieldIds: string[],
    valueEditCount: number
  ) => Promise<void>;
  onScanDetails: () => Promise<void>;
  onAddDetail: (input: MarkSelectedTextInput) => Promise<void>;
}

const GROUP_TITLE_KEYS: Record<DetailGroupKey, TranslationKey> = {
  parties: 'details.groupParties',
  property: 'details.groupProperty',
  payment: 'details.groupPayment',
  term: 'details.groupTerm',
  other: 'details.groupOther',
};

function buildInitialDrafts(fields: Field[]): Record<string, string> {
  const next: Record<string, string> = {};
  for (const field of fields) {
    next[field.id] = toNfc(field.value);
  }
  return next;
}

export const DetailsTab: React.FC<DetailsTabProps> = ({
  doc,
  version,
  focusedFieldId,
  onClearFocusedField,
  onApplyUpdates,
  onScanDetails,
  onAddDetail,
}) => {
  const { t, lang } = useTranslation();
  const userWords = useAppStore((state) => state.settings.userWords);
  const learnUserWord = useAppStore((state) => state.learnUserWord);

  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    buildInitialDrafts(version.fields)
  );
  const [confirmedOverrides, setConfirmedOverrides] = useState<Record<string, boolean>>({});
  const [expandedFieldId, setExpandedFieldId] = useState<string | null>(
    focusedFieldId ?? null
  );
  const [applying, setApplying] = useState<boolean>(false);
  const [scanning, setScanning] = useState<boolean>(false);
  const [addSheetOpen, setAddSheetOpen] = useState<boolean>(false);
  const [selectedPhrase, setSelectedPhrase] = useState<string>('');

  useEffect(() => {
    setDrafts(buildInitialDrafts(version.fields));
    setConfirmedOverrides({});
  }, [version.id, version.fields]);

  useEffect(() => {
    if (focusedFieldId) {
      setExpandedFieldId(focusedFieldId);
      onClearFocusedField?.();
    }
  }, [focusedFieldId, onClearFocusedField]);

  const occurrenceCounts = useMemo(
    () => countFieldOccurrences(version.content, version.fields),
    [version.content, version.fields]
  );

  const dateStyleHints = useMemo(
    () => collectDateStyleHints(version.content),
    [version.content]
  );

  const grouped = useMemo(() => groupFields(version.fields), [version.fields]);

  const validation = useMemo(
    () => validateDetailDrafts(version.fields, drafts, doc.lang, lang),
    [version.fields, drafts, doc.lang, lang]
  );

  const { editedIds, confirmOnlyIds, unconfirmedCount } = useMemo(() => {
    const edited: string[] = [];
    const confirmOnly: string[] = [];
    let unconfirmed = 0;

    for (const field of version.fields) {
      const rawDraft = drafts[field.id] !== undefined ? drafts[field.id] : field.value;
      const canonicalDraft = normalizeDraftValue(field, rawDraft);
      const canonicalSaved = normalizeDraftValue(field, field.value);
      const isEdited = canonicalDraft !== canonicalSaved;
      const isConfirmed =
        field.confirmed || Boolean(confirmedOverrides[field.id]) || isEdited;

      if (isEdited) {
        edited.push(field.id);
      } else if (!field.confirmed && confirmedOverrides[field.id]) {
        confirmOnly.push(field.id);
      }

      if (!isConfirmed) {
        unconfirmed += 1;
      }
    }

    return {
      editedIds: edited,
      confirmOnlyIds: confirmOnly,
      unconfirmedCount: unconfirmed,
    };
  }, [version.fields, drafts, confirmedOverrides]);

  const totalPendingChanges = editedIds.length + confirmOnlyIds.length;

  const setFieldDraft = (fieldId: string, nextValue: string): void => {
    setDrafts((prev) => ({
      ...prev,
      [fieldId]: nextValue,
    }));
  };

  const handleConfirmAll = (): void => {
    const nextOverrides: Record<string, boolean> = { ...confirmedOverrides };
    for (const field of version.fields) {
      if (!field.confirmed) {
        nextOverrides[field.id] = true;
      }
    }
    setConfirmedOverrides(nextOverrides);
  };

  const handleConfirmSingle = (fieldId: string): void => {
    setConfirmedOverrides((prev) => ({
      ...prev,
      [fieldId]: true,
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

  const handleOpenAddDetail = (): void => {
    let selectionText = '';
    if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      selectionText = window.getSelection()?.toString() ?? '';
    }
    setSelectedPhrase(toNfc(selectionText).trim());
    setAddSheetOpen(true);
  };

  const handleRunScan = async (): Promise<void> => {
    if (scanning) {
      return;
    }
    setScanning(true);
    try {
      await onScanDetails();
    } finally {
      setScanning(false);
    }
  };

  const handleApply = async (): Promise<void> => {
    if (totalPendingChanges === 0 || !validation.valid || applying) {
      return;
    }
    setApplying(true);
    try {
      const changedSet = new Set([...editedIds, ...confirmOnlyIds]);
      const nextFields: Field[] = version.fields.map((field) => {
        const rawDraft = drafts[field.id] !== undefined ? drafts[field.id] : field.value;
        const normalized = normalizeDraftValue(field, rawDraft);
        return {
          ...field,
          value: normalized,
          confirmed: changedSet.has(field.id) ? true : field.confirmed,
        };
      });
      await onApplyUpdates(nextFields, Array.from(changedSet), editedIds.length);
    } finally {
      setApplying(false);
    }
  };

  const ctaLabel =
    editedIds.length === 1
      ? t('details.applyOne')
      : editedIds.length > 1
        ? t('details.applyMany', { count: editedIds.length })
        : confirmOnlyIds.length === 1
          ? t('details.confirmActionOne')
          : confirmOnlyIds.length > 1
            ? t('details.confirmActionMany', { count: confirmOnlyIds.length })
            : t('details.applyZero');

  const durationBadgeText =
    validation.dateRange && validation.dateRange.valid
      ? lang === 'hi'
        ? validation.dateRange.durationLabelHi
        : validation.dateRange.durationLabelEn
      : '';

  return (
    <div className="as-details-tab">
      <div className="as-details-header">
        <div className="as-details-header__meta">
          <h2 id="doc-fields-heading" className="as-section-head__title tabular-nums">
            {t('docView.fieldsSummary', { count: version.fields.length })}
          </h2>
          <p className="as-details-header__hint">
            {unconfirmedCount > 0
              ? t('details.unconfirmedSummary', { count: unconfirmedCount })
              : t('details.tapToEditHint')}
          </p>
        </div>

        <div className="as-details-actions">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus size={16} strokeWidth={2.2} />}
            onClick={handleOpenAddDetail}
          >
            {t('details.addDetail')}
          </Button>

          <Button
            variant="outline"
            size="sm"
            leftIcon={
              version.fields.length === 0 ? (
                <ScanSearch size={16} strokeWidth={2} />
              ) : (
                <RefreshCw size={16} strokeWidth={2} />
              )
            }
            loading={scanning}
            onClick={() => void handleRunScan()}
          >
            {version.fields.length === 0
              ? t('details.scanDetails')
              : t('details.rescanDetails')}
          </Button>

          {unconfirmedCount > 0 ? (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<CheckCheck size={16} strokeWidth={2} />}
              onClick={handleConfirmAll}
            >
              {t('details.confirmAll')}
            </Button>
          ) : null}
        </div>
      </div>

      {version.fields.length === 0 ? (
        <Card padding="sm">
          <EmptyState
            icon={<ScanSearch size={24} strokeWidth={2} />}
            title={t('details.emptyTitle')}
            description={t('details.emptyDesc')}
            actionLabel={t('details.scanDetails')}
            onAction={() => void handleRunScan()}
            secondaryActionLabel={t('details.addDetail')}
            onSecondaryAction={handleOpenAddDetail}
          />
        </Card>
      ) : (
        <div className="as-details-groups">
          {grouped.map(({ group, fields: groupFieldList }) => (
            <section
              key={group}
              className="as-section"
              aria-labelledby={`details-group-${group}`}
            >
              <div className="as-section-head">
                <h3 id={`details-group-${group}`} className="as-details-group-title">
                  {t(GROUP_TITLE_KEYS[group])}
                </h3>
                {group === 'term' && durationBadgeText ? (
                  <Pill tone="success" size="sm">
                    {durationBadgeText}
                  </Pill>
                ) : null}
              </div>

              <Card padding="none">
                <div className="as-doc-fields-list">
                  {groupFieldList.map((field, idx) => {
                    const rawDraft =
                      drafts[field.id] !== undefined ? drafts[field.id] : field.value;
                    const isEdited =
                      normalizeDraftValue(field, rawDraft) !==
                      normalizeDraftValue(field, field.value);
                    const isConfirmed =
                      field.confirmed || Boolean(confirmedOverrides[field.id]) || isEdited;
                    const isExpanded = expandedFieldId === field.id;
                    const placesCount = occurrenceCounts[field.id] ?? 0;
                    const fieldError = validation.errors[field.id];
                    const previewValue = formatFieldRowPreview(
                      field,
                      rawDraft,
                      doc.lang,
                      dateStyleHints[field.id]
                    );

                    const parsedAmt =
                      field.kind === 'amount' ? parseAmountValue(rawDraft) : null;
                    const amountWords =
                      field.kind === 'amount' && parsedAmt !== null && parsedAmt > 0
                        ? numberToIndianWords(parsedAmt, doc.lang, {
                            includeCurrency: true,
                          })
                        : '';

                    const nameSuggestions =
                      (field.kind === 'name' || field.kind === 'address') &&
                      doc.lang !== 'en'
                        ? getRomanToHindiNameSuggestions(rawDraft, userWords)
                        : [];

                    const isoDateVal =
                      field.kind === 'date' ? toIsoDateString(rawDraft) : '';
                    const datePreview =
                      field.kind === 'date' && isoDateVal
                        ? formatAgreementDate(
                            isoDateVal,
                            dateStyleHints[field.id] ?? 'dmy_slash',
                            doc.lang
                          )
                        : undefined;

                    return (
                      <div
                        key={field.id}
                        className={`as-detail-row${
                          idx < groupFieldList.length - 1 ? ' as-detail-row--divider' : ''
                        }${isExpanded ? ' as-detail-row--expanded' : ''}`}
                      >
                        <button
                          type="button"
                          className="as-detail-row__trigger"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedFieldId((prev) =>
                              prev === field.id ? null : field.id
                            )
                          }
                        >
                          <div className="as-detail-row__main">
                            <span className="as-detail-row__label">{field.label}</span>
                            <div className="as-detail-row__pills">
                              <Pill tone="neutral" size="sm">
                                {placesCount === 1
                                  ? t('details.placesOne')
                                  : t('details.placesMany', { count: placesCount })}
                              </Pill>
                              {isEdited ? (
                                <Pill tone="warning" size="sm">
                                  {t('details.editedBadge')}
                                </Pill>
                              ) : null}
                              {!isConfirmed ? (
                                <Pill tone="primary" size="sm">
                                  {t('details.unconfirmedBadge')}
                                </Pill>
                              ) : null}
                            </div>
                          </div>

                          <div className="as-detail-row__end">
                            {previewValue ? (
                              <span
                                className="as-detail-row__value tabular-nums"
                                lang={doc.lang === 'en' ? 'en' : 'hi'}
                              >
                                {previewValue}
                              </span>
                            ) : (
                              <Pill tone="primary" size="sm">
                                {t('docView.emptyFieldValue')}
                              </Pill>
                            )}
                            <span className="as-detail-row__chevron" aria-hidden="true">
                              {isExpanded ? (
                                <ChevronUp size={18} strokeWidth={2} />
                              ) : (
                                <ChevronDown size={18} strokeWidth={2} />
                              )}
                            </span>
                          </div>
                        </button>

                        {!isExpanded && fieldError ? (
                          <p className="as-field-error as-detail-row__collapsed-err" role="alert">
                            {fieldError}
                          </p>
                        ) : null}

                        {isExpanded ? (
                          <div className="as-detail-row__editor">
                            {field.kind === 'amount' ? (
                              <AmountField
                                label={field.label}
                                value={rawDraft}
                                onChange={(val) => setFieldDraft(field.id, val)}
                                words={amountWords || undefined}
                                wordsValid={parsedAmt !== null && parsedAmt > 0}
                                placeholder={t('details.amountPlaceholder')}
                                error={fieldError}
                              />
                            ) : field.kind === 'date' ? (
                              <>
                                <DateField
                                  label={field.label}
                                  value={isoDateVal}
                                  onChange={(val) => setFieldDraft(field.id, val)}
                                  displayPreview={datePreview}
                                  error={fieldError}
                                />
                                {(field.role === 'start_date' || field.role === 'end_date') &&
                                durationBadgeText ? (
                                  <div className="as-detail-duration-row">
                                    <Pill tone="success" size="sm">
                                      {durationBadgeText}
                                    </Pill>
                                  </div>
                                ) : null}
                              </>
                            ) : field.kind === 'percent' ? (
                              <TextField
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
                              />
                            ) : field.role === 'rent_due_day' ? (
                              <TextField
                                label={field.label}
                                value={rawDraft}
                                onChange={(val) => setFieldDraft(field.id, val)}
                                placeholder={t('details.dueDayPlaceholder')}
                                inputProps={{ inputMode: 'numeric', pattern: '[0-9]*' }}
                                error={fieldError}
                              />
                            ) : (
                              <TextField
                                label={field.label}
                                value={rawDraft}
                                onChange={(val) => setFieldDraft(field.id, val)}
                                lang={doc.lang === 'en' ? 'en' : 'hi'}
                                clearable
                                placeholder={t('details.textPlaceholder')}
                                helperText={
                                  nameSuggestions.length > 0
                                    ? t('details.romanSuggestionsHint')
                                    : undefined
                                }
                                suggestions={
                                  nameSuggestions.length > 0 ? nameSuggestions : undefined
                                }
                                onSelectSuggestion={(suggestion) =>
                                  handleSelectNameSuggestion(field.id, rawDraft, suggestion)
                                }
                                error={fieldError}
                              />
                            )}

                            {!isConfirmed && !fieldError ? (
                              <div className="as-detail-row__confirm-bar">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  leftIcon={<CheckCheck size={16} strokeWidth={2} />}
                                  onClick={() => handleConfirmSingle(field.id)}
                                >
                                  {t('details.confirmField')}
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </Card>
            </section>
          ))}
        </div>
      )}

      {version.fields.length > 0 ? (
        <div className="as-details-sticky-bar">
          <Button
            variant={editedIds.length > 0 ? 'primary' : 'success'}
            size="md"
            fullWidth
            loading={applying}
            disabled={totalPendingChanges === 0 || !validation.valid || applying || scanning}
            onClick={() => void handleApply()}
          >
            {ctaLabel}
          </Button>
        </div>
      ) : null}

      <AddDetailSheet
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        content={version.content}
        fields={version.fields}
        docLang={doc.lang}
        initialPhrase={selectedPhrase}
        onSubmit={onAddDetail}
      />
    </div>
  );
};

export default DetailsTab;
