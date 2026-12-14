import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eye,
  FileText,
  GitCompareArrows,
  History,
  Lock,
  RotateCcw,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  getDoc,
  getFile,
  listVersions,
  restoreExactVersionSnapshot,
} from '../../db';
import { useTranslation } from '../../i18n';
import {
  compareVersions,
  extractVersionPlainText,
  formatBytes,
  formatShortDate,
  toNfc,
  type WordDiffResult,
} from '../../lib';
import { docToHtml } from '../../model/docToHtml';
import type { AgreementDoc, StoredFile, Version } from '../../model/types';
import { downloadPdfBlob } from '../../pdf';
import { useAppStore } from '../../store/useAppStore';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Modal,
  Pill,
  SkeletonCard,
} from '../../ui';

interface VersionDeltaSummary {
  addedWords: number;
  removedWords: number;
}

function formatTimeOfDay(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

export const VersionsPage: React.FC = () => {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { t, lang } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);

  const [doc, setDoc] = useState<AgreementDoc | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [originalFile, setOriginalFile] = useState<StoredFile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [viewVersion, setViewVersion] = useState<Version | null>(null);
  const [compareTarget, setCompareTarget] = useState<Version | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const loadData = useCallback(async (): Promise<void> => {
    if (!id) {
      setDoc(null);
      setVersions([]);
      setOriginalFile(null);
      return;
    }
    const foundDoc = await getDoc(id);
    if (!foundDoc) {
      setDoc(null);
      setVersions([]);
      setOriginalFile(null);
      return;
    }
    const [foundVersions, foundOriginal] = await Promise.all([
      listVersions(foundDoc.id),
      foundDoc.originalFileId ? getFile(foundDoc.originalFileId) : Promise.resolve(undefined),
    ]);
    setDoc(foundDoc);
    setVersions(foundVersions);
    setOriginalFile(foundOriginal ?? null);
  }, [id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        await loadData();
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadData]);

  const currentVersion = useMemo(() => {
    if (!doc || versions.length === 0) {
      return null;
    }
    return (
      versions.find((v) => v.id === doc.currentVersionId) ??
      versions[versions.length - 1]
    );
  }, [doc, versions]);

  const deltaByVersionId = useMemo<Record<string, VersionDeltaSummary>>(() => {
    if (!doc) {
      return {};
    }
    const result: Record<string, VersionDeltaSummary> = {};
    for (let i = 0; i < versions.length; i += 1) {
      const curr = versions[i];
      if (i === 0) {
        result[curr.id] = { addedWords: 0, removedWords: 0 };
        continue;
      }
      const prev = versions[i - 1];
      const diff = compareVersions(prev, curr, doc.lang, doc.pageSettings.numbering);
      result[curr.id] = {
        addedWords: diff.addedWords,
        removedWords: diff.removedWords,
      };
    }
    return result;
  }, [doc, versions]);

  const compareDiff = useMemo<WordDiffResult | null>(() => {
    if (!doc || !compareTarget || !currentVersion) {
      return null;
    }
    const selectedText = extractVersionPlainText(
      compareTarget.content,
      compareTarget.fields,
      doc.lang,
      doc.pageSettings.numbering
    );
    const currentText = extractVersionPlainText(
      currentVersion.content,
      currentVersion.fields,
      doc.lang,
      doc.pageSettings.numbering
    );
    return compareVersions(
      { ...compareTarget, content: compareTarget.content },
      { ...currentVersion, content: currentVersion.content },
      doc.lang,
      doc.pageSettings.numbering
    ) ?? {
      parts: [{ type: 'equal', value: selectedText || currentText }],
      addedWords: 0,
      removedWords: 0,
      unchangedWords: 0,
      isIdentical: true,
    };
  }, [doc, compareTarget, currentVersion]);

  const viewHtml = useMemo(() => {
    if (!doc || !viewVersion) {
      return '';
    }
    return docToHtml(viewVersion.content, {
      fields: viewVersion.fields,
      numbering: doc.pageSettings.numbering,
      showFieldUnderlines: false,
      docLang: doc.lang,
    });
  }, [doc, viewVersion]);

  const handleRestoreVersion = async (target: Version): Promise<void> => {
    if (!doc || restoringId) {
      return;
    }
    setRestoringId(target.id);
    try {
      const restoredLabel = `Restored from v${target.number}`;
      const committed = await restoreExactVersionSnapshot(
        doc.id,
        restoredLabel,
        target.content,
        target.fields
      );
      await loadData();
      setViewVersion(null);
      addToast({
        id: 'version-restored',
        message: t('versions.restoredToast', {
          from: target.number,
          to: committed.version.number,
        }),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setRestoringId(null);
    }
  };

  const handleDownloadOriginal = (): void => {
    if (!originalFile) {
      return;
    }
    downloadPdfBlob(originalFile.blob, originalFile.name);
  };

  if (loading) {
    return (
      <div className="as-page as-page--no-nav">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={5} />
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="as-page as-page--no-nav">
        <header className="as-page-header__row">
          <IconButton
            aria-label={t('common.back')}
            variant="surface"
            size="md"
            icon={<ArrowLeft size={20} />}
            onClick={() => navigate('/documents')}
          />
          <h1 className="as-title" style={{ flex: 1 }}>
            {t('versions.title')}
          </h1>
        </header>

        <Card padding="sm">
          <EmptyState
            icon={<FileText size={24} />}
            title={t('docView.notFoundTitle')}
            description={t('docView.notFoundDesc')}
            actionLabel={t('docView.backToDocuments')}
            onAction={() => navigate('/documents')}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="as-page as-page--no-nav">
      <header className="as-page-header__row">
        <IconButton
          aria-label={t('common.back')}
          variant="surface"
          size="md"
          icon={<ArrowLeft size={20} strokeWidth={2} />}
          onClick={() => navigate(`/doc/${doc.id}`)}
        />
        <div className="as-pdf-ready-titles">
          <h1 className="as-title">{t('versions.title')}</h1>
          <p className="as-page-header__subtitle tabular-nums">
            {doc.title} · {versions.length} {t('versions.versionsCount')}
          </p>
        </div>
        <History size={20} className="as-muted" aria-hidden="true" />
      </header>

      <div className="as-banner as-banner--info" role="note">
        <span className="as-banner__icon" aria-hidden="true">
          <Lock size={18} strokeWidth={2} />
        </span>
        <div className="as-banner__body">
          <p className="as-banner__desc">{t('versions.v1LockedHint')}</p>
        </div>
      </div>

      <section className="as-versions-timeline" aria-label={t('versions.timelineLabel')}>
        {versions.map((ver) => {
          const isV1 = ver.number === 1;
          const isCurrent = currentVersion?.id === ver.id;
          const delta = deltaByVersionId[ver.id];
          const deltaText = isV1
            ? t('versions.baselineSummary')
            : delta && (delta.addedWords > 0 || delta.removedWords > 0)
              ? t('versions.deltaSummary', {
                  added: delta.addedWords,
                  removed: delta.removedWords,
                })
              : t('versions.metadataChangeSummary');

          return (
            <Card key={ver.id} padding="md" className="as-version-card">
              <div className="as-version-card__head">
                <div className="as-version-card__badges">
                  <Pill tone={isCurrent ? 'primary' : 'neutral'} size="sm" className="tabular-nums">
                    v{ver.number}
                  </Pill>
                  {isV1 ? (
                    <Pill tone="warning" size="sm">
                      <Lock size={12} strokeWidth={2.2} aria-hidden="true" />
                      <span>{t('versions.lockedBadge')}</span>
                    </Pill>
                  ) : null}
                  {isCurrent ? (
                    <Pill tone="success" size="sm">
                      {t('versions.currentBadge')}
                    </Pill>
                  ) : null}
                  {ver.pdfFileId ? (
                    <Pill tone="primary" size="sm">
                      PDF
                    </Pill>
                  ) : null}
                </div>
                <span className="as-version-card__time tabular-nums">
                  {formatShortDate(ver.createdAt, lang)} · {formatTimeOfDay(ver.createdAt)}
                </span>
              </div>

              <p className="as-version-card__label">{toNfc(ver.label)}</p>
              <p className="as-version-card__summary tabular-nums">{deltaText}</p>

              <div className="as-version-card__actions">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Eye size={16} />}
                  onClick={() => setViewVersion(ver)}
                >
                  {t('versions.viewAction')}
                </Button>

                {!isCurrent ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      leftIcon={<GitCompareArrows size={16} />}
                      onClick={() => setCompareTarget(ver)}
                    >
                      {t('versions.compareAction')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<RotateCcw size={16} />}
                      loading={restoringId === ver.id}
                      onClick={() => void handleRestoreVersion(ver)}
                    >
                      {t('versions.restoreAction')}
                    </Button>
                  </>
                ) : null}
              </div>
            </Card>
          );
        })}
      </section>

      <Modal
        open={viewVersion !== null}
        onClose={() => setViewVersion(null)}
        title={
          viewVersion
            ? t('versions.readOnlyModalTitle', {
                version: viewVersion.number,
                label: viewVersion.label,
              })
            : ''
        }
        footer={
          viewVersion ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setViewVersion(null)}>
                {t('common.close')}
              </Button>
              {currentVersion && viewVersion.id !== currentVersion.id ? (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<RotateCcw size={16} />}
                  loading={restoringId === viewVersion.id}
                  onClick={() => void handleRestoreVersion(viewVersion)}
                >
                  {t('versions.restoreAction')}
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {viewVersion ? (
          <div className="as-version-readonly-wrap">
            {viewVersion.number === 1 && originalFile ? (
              <div className="as-version-original-box">
                <div className="as-version-original-box__info">
                  <Lock size={16} strokeWidth={2} aria-hidden="true" />
                  <span className="tabular-nums">
                    {originalFile.name} ({formatBytes(originalFile.size)})
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Download size={15} />}
                  onClick={handleDownloadOriginal}
                >
                  {t('versions.downloadOriginal')}
                </Button>
              </div>
            ) : null}

            <article
              className="as-doc-paper as-doc-paper--readonly"
              lang={doc.lang === 'en' ? 'en' : 'hi'}
              aria-label={`v${viewVersion.number} read-only`}
              dangerouslySetInnerHTML={{ __html: viewHtml }}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={compareTarget !== null && currentVersion !== null}
        onClose={() => setCompareTarget(null)}
        title={
          compareTarget && currentVersion
            ? t('versions.compareModalTitle', {
                from: compareTarget.number,
                to: currentVersion.number,
              })
            : ''
        }
        footer={
          <Button variant="primary" size="sm" onClick={() => setCompareTarget(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {compareDiff ? (
          <div className="as-diff-view">
            <div className="as-diff-legend tabular-nums">
              <Pill tone="success" size="sm">
                +{compareDiff.addedWords} {t('versions.addedLabel')}
              </Pill>
              <Pill tone="danger" size="sm">
                -{compareDiff.removedWords} {t('versions.removedLabel')}
              </Pill>
            </div>

            {compareDiff.isIdentical ? (
              <p className="as-muted">{t('versions.noTextChanges')}</p>
            ) : (
              <div
                className="as-diff-body"
                lang={doc.lang === 'en' ? 'en' : 'hi'}
                aria-label={t('versions.compareAction')}
              >
                {compareDiff.parts.map((part, idx) => {
                  if (part.type === 'added') {
                    return (
                      <ins key={idx} className="as-diff-added">
                        {part.value}
                      </ins>
                    );
                  }
                  if (part.type === 'removed') {
                    return (
                      <del key={idx} className="as-diff-removed">
                        {part.value}
                      </del>
                    );
                  }
                  return <span key={idx}>{part.value}</span>;
                })}
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
};

export default VersionsPage;
