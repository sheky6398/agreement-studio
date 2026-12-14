import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation, type TranslationKey } from '../../i18n';
import { markSelectedTextAsField, type MarkSelectedTextInput } from '../../lib/detectFields';
import { toNfc } from '../../lib/normalize';
import type { Field, FieldKind, FieldRole, Lang, TiptapJSON } from '../../model/types';
import { Button, Sheet, TextField } from '../../ui';
import { extractUnmarkedCandidatePhrases, ROLE_OPTIONS } from './fieldMeta';

export interface AddDetailSheetProps {
  open: boolean;
  onClose: () => void;
  content: TiptapJSON;
  fields: Field[];
  docLang: Lang;
  initialPhrase?: string;
  onSubmit: (input: MarkSelectedTextInput) => Promise<void> | void;
}

const KIND_LABEL_KEYS: Record<FieldKind, TranslationKey> = {
  name: 'details.kindName',
  address: 'details.kindAddress',
  amount: 'details.kindAmount',
  date: 'details.kindDate',
  duration: 'details.kindDuration',
  percent: 'details.kindPercent',
  text: 'details.kindText',
};

const ALL_KINDS: readonly FieldKind[] = [
  'text',
  'name',
  'address',
  'amount',
  'date',
  'duration',
  'percent',
];

export const AddDetailSheet: React.FC<AddDetailSheetProps> = ({
  open,
  onClose,
  content,
  fields,
  docLang,
  initialPhrase = '',
  onSubmit,
}) => {
  const { t } = useTranslation();

  const [phrase, setPhrase] = useState<string>('');
  const [role, setRole] = useState<FieldRole>('custom');
  const [label, setLabel] = useState<string>('');
  const [kind, setKind] = useState<FieldKind>('text');
  const [markAll, setMarkAll] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    const cleanInitial = toNfc(initialPhrase).trim();
    setPhrase(cleanInitial);
    setRole('custom');
    setLabel('');
    setKind('text');
    setMarkAll(true);
    setSubmitting(false);
  }, [open, initialPhrase]);

  const candidateChips = useMemo(
    () => (open ? extractUnmarkedCandidatePhrases(content, 10) : []),
    [open, content]
  );

  const matchPreviewCount = useMemo(() => {
    const trimmed = toNfc(phrase).trim();
    if (!open || trimmed.length === 0) {
      return 0;
    }
    const preview = markSelectedTextAsField(content, fields, {
      phrase: trimmed,
      role,
      label: toNfc(label).trim() || 'Detail',
      kind,
      markAllOccurrences: markAll,
    });
    return preview.placesMarked;
  }, [open, phrase, content, fields, role, label, kind, markAll]);

  const handleRoleChange = (nextRole: FieldRole): void => {
    setRole(nextRole);
    const meta = ROLE_OPTIONS.find((item) => item.role === nextRole);
    if (meta) {
      setKind(meta.defaultKind);
      if (nextRole !== 'custom') {
        setLabel(meta.defaultLabel);
      } else if (
        ROLE_OPTIONS.some((item) => item.role !== 'custom' && item.defaultLabel === label.trim())
      ) {
        setLabel('');
      }
    }
  };

  const trimmedPhrase = toNfc(phrase).trim();
  const trimmedLabel = toNfc(label).trim();
  const canSubmit = trimmedPhrase.length > 0 && trimmedLabel.length > 0 && !submitting;

  const handleFormSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        phrase: trimmedPhrase,
        role,
        label: trimmedLabel,
        kind,
        markAllOccurrences: markAll,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const matchText =
    trimmedPhrase.length === 0
      ? null
      : matchPreviewCount === 0
        ? t('details.addMatchesPreviewZero')
        : matchPreviewCount === 1
          ? t('details.addMatchesPreviewOne')
          : t('details.addMatchesPreviewMany', { count: matchPreviewCount });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('details.addSheetTitle')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="as-add-detail-form"
            loading={submitting}
            disabled={!canSubmit}
          >
            {t('details.addSubmit')}
          </Button>
        </>
      }
    >
      <form
        id="as-add-detail-form"
        className="as-form-stack"
        onSubmit={(e) => void handleFormSubmit(e)}
      >
        <TextField
          label={t('details.addPhraseLabel')}
          placeholder={t('details.addPhrasePlaceholder')}
          value={phrase}
          onChange={setPhrase}
          lang={docLang === 'en' ? 'en' : 'hi'}
          clearable
          required
          helperText={matchText ?? undefined}
        />

        {candidateChips.length > 0 ? (
          <div className="as-add-detail-chips">
            <span className="as-field-label">{t('details.addPickedChipsLabel')}</span>
            <div className="as-suggestions" role="group" aria-label={t('details.addPickedChipsLabel')}>
              {candidateChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className={`as-suggestion-chip${phrase.trim() === chip ? ' as-suggestion-chip--active' : ''}`}
                  onClick={() => setPhrase(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="as-field-group">
          <label className="as-field-label" htmlFor="as-add-detail-role">
            {t('details.addRoleLabel')}
          </label>
          <div className="as-input-wrap">
            <select
              id="as-add-detail-role"
              className="as-input"
              value={role}
              onChange={(e) => handleRoleChange(e.target.value as FieldRole)}
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.role} value={opt.role}>
                  {opt.defaultLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        <TextField
          label={t('details.addLabelField')}
          placeholder={t('details.addLabelPlaceholder')}
          value={label}
          onChange={setLabel}
          clearable
          required
        />

        <div className="as-field-group">
          <label className="as-field-label" htmlFor="as-add-detail-kind">
            {t('details.addKindLabel')}
          </label>
          <div className="as-input-wrap">
            <select
              id="as-add-detail-kind"
              className="as-input"
              value={kind}
              onChange={(e) => setKind(e.target.value as FieldKind)}
            >
              {ALL_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(KIND_LABEL_KEYS[k])}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="as-checkbox-row">
          <input
            type="checkbox"
            checked={markAll}
            onChange={(e) => setMarkAll(e.target.checked)}
          />
          <span>{t('details.addMarkAllLabel')}</span>
        </label>
      </form>
    </Sheet>
  );
};

export default AddDetailSheet;
