import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Info,
  MessageCircle,
  Printer,
  Share2,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { getDoc, getFile, listVersions, updateDocStatus } from '../../db';
import { useTranslation } from '../../i18n';
import { formatBytes } from '../../lib';
import { docToBlocks } from '../../model/docToHtml';
import type { AgreementDoc, DocStatus, StoredFile, Version } from '../../model/types';
import {
  PrintLayout,
  buildPdfFileName,
  downloadPdfBlob,
  ensureDocumentFontsLoaded,
  getCachedPdfThumbnails,
  paginateBlocksInDom,
  sharePdfFile,
} from '../../pdf';
import { useAppStore } from '../../store/useAppStore';
import { Button, Card, EmptyState, IconButton, Pill, SkeletonCard } from '../../ui';

const MAX_WHATSAPP_BYTES = 1.5 * 1024 * 1024;

export const PdfReadyPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);

  const [doc, setDoc] = useState<AgreementDoc | null>(null);
  const [pdfVersion, setPdfVersion] = useState<Version | null>(null);
  const [storedFile, setStoredFile] = useState<StoredFile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [fontsLoadedTick, setFontsLoadedTick] = useState<number>(0);
  const [sharing, setSharing] = useState<boolean>(false);
  const [shareFallbackVisible, setShareFallbackVisible] = useState<boolean>(false);
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    void ensureDocumentFontsLoaded().then(() => {
      if (active) {
        setFontsLoadedTick((prev) => prev + 1);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setShareFallbackVisible(false);

    void (async () => {
      try {
        if (!id) {
          if (active) {
            setDoc(null);
            setPdfVersion(null);
            setStoredFile(null);
          }
          return;
        }
        const foundDoc = await getDoc(id);
        if (!foundDoc) {
          if (active) {
            setDoc(null);
            setPdfVersion(null);
            setStoredFile(null);
          }
          return;
        }

        const versions = await listVersions(foundDoc.id);
        const foundPdfVersion =
          [...versions].reverse().find((ver) => Boolean(ver.pdfFileId)) ?? null;
        const file = foundPdfVersion?.pdfFileId
          ? await getFile(foundPdfVersion.pdfFileId)
          : undefined;

        if (active) {
          setDoc(foundDoc);
          setPdfVersion(foundPdfVersion);
          setStoredFile(file ?? null);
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

  const blocks = useMemo(() => {
    if (!doc || !pdfVersion) {
      return [];
    }
    return docToBlocks(pdfVersion.content, {
      fields: pdfVersion.fields,
      numbering: doc.pageSettings.numbering,
      showFieldUnderlines: false,
      docLang: doc.lang,
    });
  }, [doc, pdfVersion]);

  const pages = useMemo(() => {
    if (!doc || blocks.length === 0) {
      return [];
    }
    void fontsLoadedTick;
    return paginateBlocksInDom(blocks, doc.pageSettings);
  }, [blocks, doc, fontsLoadedTick]);

  const cachedThumbnails = useMemo(() => {
    if (!pdfVersion) {
      return undefined;
    }
    return getCachedPdfThumbnails(pdfVersion.id);
  }, [pdfVersion]);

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
            {t('pdfReady.title')}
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

  if (!pdfVersion || !storedFile) {
    return (
      <div className="as-page as-page--no-nav">
        <header className="as-page-header__row">
          <IconButton
            aria-label={t('common.back')}
            variant="surface"
            size="md"
            icon={<ArrowLeft size={20} />}
            onClick={() => navigate(`/doc/${doc.id}?tab=preview`)}
          />
          <h1 className="as-title" style={{ flex: 1 }}>
            {doc.title}
          </h1>
        </header>
        <Card padding="sm">
          <EmptyState
            icon={<FileText size={24} />}
            title={t('pdfReady.notFoundTitle')}
            description={t('pdfReady.notFoundDesc')}
            actionLabel={t('pdfReady.backToPreview')}
            onAction={() => navigate(`/doc/${doc.id}?tab=preview`)}
          />
        </Card>
      </div>
    );
  }

  const fileName =
    storedFile.name || buildPdfFileName(doc, pdfVersion.fields, pdfVersion.number);
  const sizeBytes = storedFile.size > 0 ? storedFile.size : storedFile.blob.size;
  const sizeLabel = formatBytes(sizeBytes);
  const underLimit = sizeBytes < MAX_WHATSAPP_BYTES;
  const pageCount =
    cachedThumbnails && cachedThumbnails.length > 0
      ? cachedThumbnails.length
      : Math.max(1, pages.length);
  const pagesLabel =
    pageCount === 1
      ? t('common.page')
      : t('common.pages', { count: pageCount });
  const subtitle = t('pdfReady.subtitle', {
    version: pdfVersion.number,
    pages: pagesLabel,
    size: sizeLabel,
  });

  const handleDownload = (): void => {
    downloadPdfBlob(storedFile.blob, fileName);
    addToast({
      id: 'pdf-downloaded',
      message: t('pdfReady.downloadedToast', { fileName }),
      tone: 'success',
    });
  };

  const handleShare = async (): Promise<void> => {
    if (sharing) {
      return;
    }
    setSharing(true);
    try {
      const result = await sharePdfFile(storedFile.blob, fileName, doc.title, fileName);
      if (result.status === 'shared') {
        setShareFallbackVisible(false);
        addToast({
          id: 'pdf-shared',
          message: t('pdfReady.sharedToast'),
          tone: 'success',
        });
      } else if (result.status === 'fallback') {
        setShareFallbackVisible(true);
        addToast({
          id: 'pdf-share-fallback',
          message: t('pdfReady.whatsappFallback'),
          tone: 'info',
        });
      }
    } finally {
      setSharing(false);
    }
  };

  const handlePrint = (): void => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const handleToggleCompleted = async (): Promise<void> => {
    if (updatingStatus) {
      return;
    }
    setUpdatingStatus(true);
    try {
      const nextStatus: DocStatus =
        doc.status === 'completed' ? 'draft' : 'completed';
      const updated = await updateDocStatus(doc.id, nextStatus);
      if (updated) {
        setDoc(updated);
        addToast({
          id: 'doc-status-updated',
          message: t('docView.statusUpdatedToast'),
          tone: 'success',
        });
      }
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="as-page as-page--no-nav as-pdf-ready-page">
      <header className="as-pdf-ready-header no-print">
        <IconButton
          aria-label={t('common.back')}
          variant="surface"
          size="md"
          icon={<ArrowLeft size={20} />}
          onClick={() => navigate(`/doc/${doc.id}?tab=preview`)}
        />
        <div className="as-pdf-ready-header__text">
          <h1 className="as-pdf-ready-header__title">{doc.title}</h1>
          <p className="as-pdf-ready-header__subtitle tabular-nums">{subtitle}</p>
        </div>
        <Pill
          tone={doc.status === 'completed' ? 'success' : 'warning'}
          size="sm"
          dot
        >
          {doc.status === 'completed' ? t('common.completed') : t('common.draft')}
        </Pill>
      </header>

      <Card className="no-print" padding="md">
        <div className="as-pdf-ready-summary">
          <div className="as-pdf-ready-file-row">
            <div className="as-pdf-ready-file-meta">
              <span className="as-pdf-ready-file-label">{t('pdfReady.fileNameLabel')}</span>
              <strong className="as-pdf-ready-file-name">{fileName}</strong>
            </div>
            <Pill tone={underLimit ? 'success' : 'warning'} size="sm">
              {underLimit
                ? t('pdfReady.sizeOkBadge')
                : t('pdfReady.sizeLargeBadge', { size: sizeLabel })}
            </Pill>
          </div>

          {shareFallbackVisible ? (
            <div className="as-banner as-banner--info" role="status">
              <span className="as-banner__icon" aria-hidden="true">
                <Info size={18} strokeWidth={2} />
              </span>
              <div className="as-banner__body">
                <p className="as-banner__title">{t('pdfReady.whatsappFallback')}</p>
              </div>
            </div>
          ) : null}

          <button
            type="button"
            className="as-btn as-btn--whatsapp as-btn--md as-btn--full"
            disabled={sharing}
            onClick={() => void handleShare()}
          >
            <span className="as-btn__icon" aria-hidden="true">
              <MessageCircle size={20} strokeWidth={2.2} />
            </span>
            <span>{t('pdfReady.shareWhatsapp')}</span>
          </button>

          <div className="as-pdf-ready-actions-grid">
            <Button
              variant="outline"
              size="md"
              leftIcon={<Download size={18} />}
              onClick={handleDownload}
            >
              {t('pdfReady.downloadPdf')}
            </Button>
            <Button
              variant="outline"
              size="md"
              leftIcon={<Share2 size={18} />}
              loading={sharing}
              onClick={() => void handleShare()}
            >
              {t('pdfReady.sharePdf')}
            </Button>
            <Button
              variant="outline"
              size="md"
              leftIcon={<Printer size={18} />}
              onClick={handlePrint}
            >
              {t('pdfReady.print')}
            </Button>
            <Button
              variant={doc.status === 'completed' ? 'outline' : 'success'}
              size="md"
              leftIcon={<CheckCircle2 size={18} />}
              loading={updatingStatus}
              onClick={() => void handleToggleCompleted()}
            >
              {doc.status === 'completed'
                ? t('docView.markDraft')
                : t('pdfReady.markCompleted')}
            </Button>
          </div>
        </div>
      </Card>

      <section className="as-pdf-ready-thumbs no-print" aria-label={t('pdfReady.pagesHeading', { count: pageCount })}>
        <div className="as-section-head">
          <h2 className="as-section-head__title tabular-nums">
            {t('pdfReady.pagesHeading', { count: pageCount })}
          </h2>
        </div>

        <div className="as-pdf-ready-thumb-grid">
          {cachedThumbnails && cachedThumbnails.length > 0
            ? cachedThumbnails.map((dataUrl, idx) => (
                <Card key={`thumb-${idx + 1}`} padding="sm" className="as-pdf-ready-thumb-card">
                  <div className="as-pdf-ready-thumb-label tabular-nums">
                    {t('pdfReady.pageLabel', { num: idx + 1 })}
                  </div>
                  <img
                    src={dataUrl}
                    alt={t('pdfReady.pageLabel', { num: idx + 1 })}
                    className="as-pdf-ready-thumb-img"
                  />
                </Card>
              ))
            : pages.map((page) => (
                <Card
                  key={`thumb-page-${page.pageNumber}`}
                  padding="sm"
                  className="as-pdf-ready-thumb-card"
                >
                  <div className="as-pdf-ready-thumb-label tabular-nums">
                    {t('pdfReady.pageLabel', { num: page.pageNumber })}
                  </div>
                  <div className="as-pdf-ready-thumb-dom">
                    <PrintLayout
                      pages={[page]}
                      settings={doc.pageSettings}
                      mode="preview"
                      scale={0.28}
                      lang={doc.lang}
                    />
                  </div>
                </Card>
              ))}
        </div>
      </section>

      <div className="as-print-only" aria-hidden="true">
        <PrintLayout
          pages={pages}
          settings={doc.pageSettings}
          mode="preview"
          scale={1}
          lang={doc.lang}
        />
      </div>
    </div>
  );
};

export default PdfReadyPage;
