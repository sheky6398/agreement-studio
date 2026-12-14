import React, { useEffect, useMemo, useState } from 'react';
import { Replace, Search } from 'lucide-react';
import { useTranslation } from '../../i18n';
import {
  findMatchesInDoc,
  replaceMatchesInDoc,
  toNfc,
  type FindMatch,
  type FindReplaceOptions,
} from '../../lib';
import type { AgreementDoc, Field, TiptapJSON, Version } from '../../model/types';
import { Button, Card, EmptyState, Modal, Pill, TextField } from '../../ui';

export interface FindReplaceSnapshot {
  versionNumber: number;
  label: string;
  content: TiptapJSON;
  fields: Field[];
  replacedCount: number;
}

export interface FindTabProps {
  doc: AgreementDoc;
  version: Version;
  onReplaceApplied: (
    nextContent: TiptapJSON,
    nextFields: Field[],
    updatedFieldIds: string[],
    preReplaceSnapshot: FindReplaceSnapshot
  ) => Promise<void>;
}

interface PendingFieldConfirm {
  matchIds: string[];
  affectedFieldLabels: string[];
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const FindTab: React.FC<FindTabProps> = ({ doc, version, onReplaceApplied }) => {
  const { t } = useTranslation();

  const [findQuery, setFindQuery] = useState<string>('');
  const [replaceQuery, setReplaceQuery] = useState<string>('');
  const [matchWholeWord, setMatchWholeWord] = useState<boolean>(false);
  const [ignoreNukta, setIgnoreNukta] = useState<boolean>(true);
  const [alsoUpdateAmountInWords, setAlsoUpdateAmountInWords] = useState<boolean>(true);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pendingConfirm, setPendingConfirm] = useState<PendingFieldConfirm | null>(null);
  const [replacing, setReplacing] = useState<boolean>(false);

  const findOptions = useMemo<FindReplaceOptions>(
    () => ({
      matchWholeWord,
      ignoreNukta,
      alsoUpdateAmountInWords,
    }),
    [matchWholeWord, ignoreNukta, alsoUpdateAmountInWords]
  );

  const matches = useMemo<FindMatch[]>(() => {
    if (findQuery.length === 0) {
      return [];
    }
    return findMatchesInDoc(version.content, version.fields, findQuery, findOptions);
  }, [version.content, version.fields, findQuery, findOptions]);

  useEffect(() => {
    setSelectedIds(new Set(matches.map((m) => m.id)));
  }, [matches]);

  const selectedMatchIds = useMemo(
    () => matches.filter((m) => selectedIds.has(m.id)).map((m) => m.id),
    [matches, selectedIds]
  );

  const allSelected = matches.length > 0 && selectedMatchIds.length === matches.length;

  const toggleSelectAll = (): void => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(matches.map((m) => m.id)));
    }
  };

  const toggleMatch = (matchId: string): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(matchId)) {
        next.delete(matchId);
      } else {
        next.add(matchId);
      }
      return next;
    });
  };

  const executeReplace = async (
    targetMatchIds: string[],
    allowFieldUpdate: boolean
  ): Promise<void> => {
    if (targetMatchIds.length === 0 || findQuery.length === 0 || replacing) {
      return;
    }

    const result = replaceMatchesInDoc(
      version.content,
      version.fields,
      targetMatchIds,
      findQuery,
      toNfc(replaceQuery),
      {
        ...findOptions,
        allowFieldUpdate,
      },
      doc.lang
    );

    if (result.requiresFieldConfirm && !allowFieldUpdate) {
      setPendingConfirm({
        matchIds: targetMatchIds,
        affectedFieldLabels: result.affectedFieldLabels,
      });
      return;
    }

    setPendingConfirm(null);
    if (result.replacedCount <= 0) {
      return;
    }

    const preReplaceSnapshot: FindReplaceSnapshot = {
      versionNumber: version.number,
      label: version.label,
      content: deepClone(version.content),
      fields: deepClone(version.fields),
      replacedCount: result.replacedCount,
    };

    setReplacing(true);
    try {
      await onReplaceApplied(
        result.content,
        result.fields,
        result.updatedFieldIds,
        preReplaceSnapshot
      );
    } finally {
      setReplacing(false);
    }
  };

  const matchCountLabel =
    matches.length === 0
      ? t('find.matchesZero')
      : matches.length === 1
        ? t('find.matchesOne')
        : t('find.matchesMany', { count: matches.length });

  const docTextLang = doc.lang === 'en' ? 'en' : 'hi';

  return (
    <div className="as-find-tab">
      <Card padding="md" className="as-find-form-card">
        <div className="as-form-stack">
          <TextField
            label={t('find.findLabel')}
            placeholder={t('find.findPlaceholder')}
            type="search"
            lang={docTextLang}
            value={findQuery}
            onChange={setFindQuery}
            leadingIcon={<Search size={18} strokeWidth={2} />}
            clearable
          />

          <TextField
            label={t('find.replaceLabel')}
            placeholder={t('find.replacePlaceholder')}
            lang={docTextLang}
            value={replaceQuery}
            onChange={setReplaceQuery}
            leadingIcon={<Replace size={18} strokeWidth={2} />}
            clearable
          />

          <div className="as-find-options">
            <label className="as-checkbox-row">
              <input
                type="checkbox"
                checked={matchWholeWord}
                onChange={(e) => setMatchWholeWord(e.target.checked)}
              />
              <span>{t('find.matchWholeWord')}</span>
            </label>

            <label className="as-checkbox-row">
              <input
                type="checkbox"
                checked={ignoreNukta}
                onChange={(e) => setIgnoreNukta(e.target.checked)}
              />
              <span>{t('find.ignoreNukta')}</span>
            </label>

            <label className="as-checkbox-row">
              <input
                type="checkbox"
                checked={alsoUpdateAmountInWords}
                onChange={(e) => setAlsoUpdateAmountInWords(e.target.checked)}
              />
              <span>{t('find.alsoUpdateAmountInWords')}</span>
            </label>
          </div>
        </div>
      </Card>

      {findQuery.length > 0 ? (
        <div className="as-find-results-header">
          <Pill tone={matches.length > 0 ? 'primary' : 'neutral'} size="md" className="tabular-nums">
            {matchCountLabel}
          </Pill>

          <Button
            variant="outline"
            size="sm"
            disabled={matches.length === 0}
            onClick={toggleSelectAll}
          >
            {allSelected ? t('find.deselectAll') : t('find.selectAll')}
          </Button>
        </div>
      ) : null}

      {findQuery.length === 0 ? (
        <Card padding="sm">
          <p className="as-find-hint">{t('find.promptHint')}</p>
        </Card>
      ) : matches.length === 0 ? (
        <Card padding="sm">
          <EmptyState
            icon={<Search size={24} strokeWidth={2} />}
            title={t('find.noMatchesTitle')}
            description={t('find.noMatchesDesc')}
          />
        </Card>
      ) : (
        <div className="as-find-results" role="list" aria-label={matchCountLabel}>
          {matches.map((match) => {
            const isChecked = selectedIds.has(match.id);
            return (
              <div key={match.id} role="listitem" className="as-find-match-card">
                <label className="as-find-match-card__label">
                  <input
                    type="checkbox"
                    className="as-find-match-card__checkbox"
                    aria-label={t('find.selectMatchAria', { location: match.locationLabel })}
                    checked={isChecked}
                    onChange={() => toggleMatch(match.id)}
                  />
                  <div className="as-find-match-card__body">
                    <div className="as-find-match-card__meta">
                      <Pill tone="neutral" size="sm">
                        {match.locationLabel}
                      </Pill>
                      {match.fieldLabel ? (
                        <Pill tone="primary" size="sm">
                          {t('find.fieldBadge', { label: match.fieldLabel })}
                        </Pill>
                      ) : null}
                    </div>
                    <p className="as-find-match-card__context" lang={docTextLang}>
                      <span>{match.contextBefore}</span>
                      <mark className="as-find-highlight">{match.matchText}</mark>
                      <span>{match.contextAfter}</span>
                    </p>
                  </div>
                </label>
              </div>
            );
          })}
        </div>
      )}

      <div className="as-find-actions">
        <Button
          variant="outline"
          size="md"
          disabled={selectedMatchIds.length === 0 || replacing}
          loading={replacing}
          onClick={() => void executeReplace(selectedMatchIds, false)}
        >
          {t('find.replaceSelected')}
        </Button>

        <Button
          variant="primary"
          size="md"
          disabled={matches.length === 0 || replacing}
          loading={replacing}
          onClick={() =>
            void executeReplace(
              matches.map((m) => m.id),
              false
            )
          }
        >
          {t('find.replaceAll')}
        </Button>
      </div>

      <Modal
        open={pendingConfirm !== null}
        onClose={() => setPendingConfirm(null)}
        title={t('find.confirmFieldTitle')}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPendingConfirm(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={replacing}
              onClick={() => {
                if (pendingConfirm) {
                  void executeReplace(pendingConfirm.matchIds, true);
                }
              }}
            >
              {t('find.confirmFieldAction')}
            </Button>
          </>
        }
      >
        {pendingConfirm ? (
          <p className="as-modal-copy">
            {t('find.confirmFieldBody', {
              fields: pendingConfirm.affectedFieldLabels.join(', '),
            })}
          </p>
        ) : null}
      </Modal>
    </div>
  );
};

export default FindTab;
