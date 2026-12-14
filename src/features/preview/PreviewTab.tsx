import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  Maximize2,
  PencilLine,
  SlidersHorizontal,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { commitFinalPdfVersion, listVersions } from '../../db';
import { useTranslation } from '../../i18n';
import { formatClauseNumber, toNfc, type DocumentChecksSummary } from '../../lib';
import { docToBlocks } from '../../model/docToHtml';
import type { AgreementDoc, Version } from '../../model/types';
import {
  A4_WIDTH_PX,
  PrintLayout,
  buildPdfFileName,
  ensureDocumentFontsLoaded,
  generatePdfFromPages,
  paginateBlocksInDom,
  setCachedPdfThumbnails,
} from '../../pdf';
import { useAppStore } from '../../store/useAppStore';
import { Button, IconButton, Sheet } from '../../ui';
import {
  resolvePreviewBlockInfo,
  type PreviewBlockInfo,
} from './blockEdit';

export interface PreviewTabHandle {
  generatePdf: (bypassChecks?: boolean) => Promise<void>;
}

export interface PreviewTabProps {
  doc: AgreementDoc;
  version: Version;
  checksSummary: DocumentChecksSummary | null;
  highlightedFieldIds: string[];
  onOpenChecks: (options?: { forGenerate?: boolean }) => void;
  onOpenPageSettings: () => void;
  onJumpToEdit: (target?: { clauseId?: string; clauseNumber?: number }) => void;
  onJumpToDetails: (fieldId?: string) => void;
  onSaveInlineBlockEdit: (blockId: string, nextText: string) => Promise<void>;
  onPdfGenerated: (doc: AgreementDoc, version: Version) => void;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 1.5;
const ZOOM_STEP = 0.15;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value * 100) / 100));
}

function getTouchDistance(touches: React.TouchList): number {
  if (touches.length < 2) {
    return 0;
  }
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

function computeInitialFitScale(): number {
  if (typeof window === 'undefined') {
    return 0.42;
  }
  const available = Math.max(220, Math.min(window.innerWidth, 560) - 64);
  return clampScale(Math.min(1, available / A4_WIDTH_PX));
}

export const PreviewTab = forwardRef<PreviewTabHandle, PreviewTabProps>(function PreviewTab(
  {
    doc,
    version,
    checksSummary,
    highlightedFieldIds,
    onOpenChecks,
    onOpenPageSettings,
    onJumpToEdit,
    onJumpToDetails,
    onSaveInlineBlockEdit,
    onPdfGenerated,
  },
  ref
) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const addToast = useAppStore((state) => state.addToast);

  const viewportRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLDivElement>(null);
  const pinchStartRef = useRef<{ distance: number; scale: number } | null>(null);
  const generatingRef = useRef<boolean>(false);

  const [fontsLoadedTick, setFontsLoadedTick] = useState<number>(0);
  const [fitScale, setFitScale] = useState<number>(computeInitialFitScale);
  const [customScale, setCustomScale] = useState<number | null>(null);
  const [generating, setGenerating] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const [selectedBlock, setSelectedBlock] = useState<PreviewBlockInfo | null>(null);
  const [inlineDraft, setInlineDraft] = useState<string>('');
  const [savingInline, setSavingInline] = useState<boolean>(false);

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
    const viewportEl = viewportRef.current;
    if (!viewportEl) {
      return;
    }

    const updateFitScale = (): void => {
      const innerWidth = viewportEl.clientWidth - 32;
      if (innerWidth > 0) {
        setFitScale(clampScale(Math.min(1, innerWidth / A4_WIDTH_PX)));
      } else {
        setFitScale(computeInitialFitScale());
      }
    };

    updateFitScale();
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(updateFitScale) : null;
    observer?.observe(viewportEl);
    window.addEventListener('resize', updateFitScale);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateFitScale);
    };
  }, []);

  const previewBlocks = useMemo(
    () =>
      docToBlocks(version.content, {
        fields: version.fields,
        numbering: doc.pageSettings.numbering,
        showFieldUnderlines: true,
        docLang: doc.lang,
        highlightedFieldIds,
      }),
    [version.content, version.fields, doc.pageSettings.numbering, doc.lang, highlightedFieldIds]
  );

  const captureBlocks = useMemo(
    () =>
      docToBlocks(version.content, {
        fields: version.fields,
        numbering: doc.pageSettings.numbering,
        showFieldUnderlines: false,
        docLang: doc.lang,
      }),
    [version.content, version.fields, doc.pageSettings.numbering, doc.lang]
  );

  const previewPages = useMemo(() => {
    void fontsLoadedTick;
    return paginateBlocksInDom(previewBlocks, doc.pageSettings);
  }, [previewBlocks, doc.pageSettings, fontsLoadedTick]);

  const capturePages = useMemo(() => {
    void fontsLoadedTick;
    return paginateBlocksInDom(captureBlocks, doc.pageSettings);
  }, [captureBlocks, doc.pageSettings, fontsLoadedTick]);

  const effectiveScale = customScale ?? fitScale;
  const zoomPercent = Math.round(effectiveScale * 100);

  const handleZoomOut = (): void => {
    setCustomScale(clampScale(effectiveScale - ZOOM_STEP));
  };

  const handleZoomIn = (): void => {
    setCustomScale(clampScale(effectiveScale + ZOOM_STEP));
  };

  const handleFitWidth = (): void => {
    setCustomScale(null);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>): void => {
    if (event.touches.length === 2) {
      const distance = getTouchDistance(event.touches);
      if (distance > 0) {
        pinchStartRef.current = { distance, scale: effectiveScale };
      }
    }
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>): void => {
    if (event.touches.length === 2 && pinchStartRef.current) {
      const currentDistance = getTouchDistance(event.touches);
      if (currentDistance > 0) {
        const ratio = currentDistance / pinchStartRef.current.distance;
        setCustomScale(clampScale(pinchStartRef.current.scale * ratio));
      }
    }
  };

  const handleTouchEnd = (): void => {
    if (pinchStartRef.current) {
      pinchStartRef.current = null;
    }
  };

  const handleArticleClick = (event: React.MouseEvent<HTMLElement>): void => {
    if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
      const selected = window.getSelection()?.toString() ?? '';
      if (selected.trim().length > 0) {
        return;
      }
    }

    const targetEl = event.target as HTMLElement | null;
    const fieldEl = targetEl?.closest<HTMLElement>('.as-field[data-field-id]');
    const fieldId = fieldEl?.getAttribute('data-field-id');
    if (fieldId && version.fields.some((f) => f.id === fieldId)) {
      onJumpToDetails(fieldId);
      return;
    }

    const blockEl = targetEl?.closest<HTMLElement>('.as-doc-block[data-block-id]');
    const blockId = blockEl?.getAttribute('data-block-id');
    if (!blockId) {
      return;
    }

    const info = resolvePreviewBlockInfo(version.content, blockId, version.fields);
    if (info) {
      setSelectedBlock(info);
      setInlineDraft(info.plainText);
    }
  };

  const handleSaveTapToEdit = async (): Promise<void> => {
    if (!selectedBlock || !selectedBlock.canInlineEdit || savingInline) {
      return;
    }
    const trimmedNext = toNfc(inlineDraft).trim();
    if (trimmedNext === selectedBlock.plainText) {
      setSelectedBlock(null);
      return;
    }
    setSavingInline(true);
    try {
      await onSaveInlineBlockEdit(selectedBlock.blockId, trimmedNext);
      setSelectedBlock(null);
    } finally {
      setSavingInline(false);
    }
  };

  const generatePdf = useCallback(
    async (bypassChecks = false): Promise<void> => {
      if (generatingRef.current) {
        return;
      }
      if (!bypassChecks && checksSummary && checksSummary.errorCount > 0) {
        onOpenChecks({ forGenerate: true });
        return;
      }

      const captureContainer = captureRef.current;
      if (!captureContainer) {
        addToast({ message: t('preview.generateErrorToast'), tone: 'danger' });
        return;
      }

      const pageElements = Array.from(
        captureContainer.querySelectorAll<HTMLElement>('.as-a4-page')
      );
      if (pageElements.length === 0) {
        addToast({ message: t('preview.generateErrorToast'), tone: 'danger' });
        return;
      }

      generatingRef.current = true;
      setGenerating(true);
      setProgress({ done: 0, total: pageElements.length });

      try {
        const result = await generatePdfFromPages(pageElements, {
          title: doc.title,
          author: 'Agreement Studio',
          onProgress: (done, total) => setProgress({ done, total }),
        });

        const existingVersions = await listVersions(doc.id);
        const maxVersionNum = existingVersions.reduce(
          (max, item) => Math.max(max, item.number),
          version.number
        );
        const fileName = buildPdfFileName(doc, version.fields, maxVersionNum + 1);
        const committed = await commitFinalPdfVersion(
          doc.id,
          version.content,
          version.fields,
          result.blob,
          fileName
        );
        setCachedPdfThumbnails(committed.version.id, result.pageDataUrls);
        onPdfGenerated(committed.doc, committed.version);
        addToast({
          id: 'pdf-generated',
          message: t('preview.pdfGeneratedToast', {
            version: committed.version.number,
          }),
          tone: 'success',
        });
        navigate(`/doc/${doc.id}/pdf`);
      } catch {
        addToast({
          message: t('preview.generateErrorToast'),
          tone: 'danger',
        });
      } finally {
        generatingRef.current = false;
        setGenerating(false);
        setProgress(null);
      }
    },
    [
      addToast,
      checksSummary,
      doc,
      navigate,
      onOpenChecks,
      onPdfGenerated,
      t,
      version.content,
      version.fields,
      version.number,
    ]
  );

  useImperativeHandle(
    ref,
    () => ({
      generatePdf,
    }),
    [generatePdf]
  );

  const selectedBlockTitle =
    selectedBlock?.kind === 'clause' && selectedBlock.clauseNumber !== undefined
      ? t('preview.tapToEditClauseTitle', {
          num: formatClauseNumber(selectedBlock.clauseNumber, doc.pageSettings.numbering),
        })
      : t('preview.tapToEditTitle');

  return (
    <div className="as-preview-tab">
      <div className="as-preview-controls no-print">
        <div className="as-preview-controls__row">
          {checksSummary ? (
            <button
              type="button"
              className={`as-checks-chip ${
                checksSummary.allPassed
                  ? 'as-chip--success'
                  : checksSummary.errorCount > 0
                    ? 'as-chip--danger'
                    : 'as-chip--warning'
              }`}
              onClick={() => onOpenChecks({ forGenerate: false })}
            >
              {checksSummary.allPassed ? (
                <CheckCircle2 size={16} strokeWidth={2.2} aria-hidden="true" />
              ) : checksSummary.errorCount > 0 ? (
                <XCircle size={16} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <AlertTriangle size={16} strokeWidth={2.2} aria-hidden="true" />
              )}
              <span className="tabular-nums">
                {checksSummary.allPassed
                  ? t('checks.allPassedChip')
                  : checksSummary.errorCount + checksSummary.warningCount === 1
                    ? t('checks.issueOneChip')
                    : t('checks.issuesManyChip', {
                        count: checksSummary.errorCount + checksSummary.warningCount,
                      })}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            className="as-preview-settings-btn"
            onClick={onOpenPageSettings}
          >
            <SlidersHorizontal size={16} strokeWidth={2} aria-hidden="true" />
            <span>{t('preview.pageSettings')}</span>
          </button>
        </div>

        <div className="as-preview-zoom-bar">
          <IconButton
            aria-label={t('preview.zoomOut')}
            variant="surface"
            size="sm"
            icon={<ZoomOut size={18} strokeWidth={2} />}
            disabled={effectiveScale <= MIN_SCALE}
            onClick={handleZoomOut}
          />
          <button
            type="button"
            className="as-preview-fit-btn tabular-nums"
            aria-label={t('preview.fitWidth')}
            onClick={handleFitWidth}
          >
            <Maximize2 size={15} strokeWidth={2} aria-hidden="true" />
            <span>
              {customScale === null
                ? `${t('preview.fitWidth')} (${t('preview.zoomPercent', { percent: zoomPercent })})`
                : t('preview.zoomPercent', { percent: zoomPercent })}
            </span>
          </button>
          <IconButton
            aria-label={t('preview.zoomIn')}
            variant="surface"
            size="sm"
            icon={<ZoomIn size={18} strokeWidth={2} />}
            disabled={effectiveScale >= MAX_SCALE}
            onClick={handleZoomIn}
          />
        </div>
      </div>

      {generating && progress ? (
        <div className="as-banner as-banner--primary no-print" role="status">
          <span className="as-spinner" aria-hidden="true" />
          <div className="as-banner__body">
            <p className="as-banner__title tabular-nums">
              {t('preview.generatingProgress', {
                done: progress.done,
                total: progress.total,
              })}
            </p>
          </div>
        </div>
      ) : null}

      <div
        ref={viewportRef}
        className="as-preview-viewport"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <article
          aria-label={doc.title}
          className="as-preview-article"
          lang={doc.lang === 'en' ? 'en' : 'hi'}
          onClick={handleArticleClick}
        >
          <PrintLayout
            pages={previewPages}
            settings={doc.pageSettings}
            mode="preview"
            scale={effectiveScale}
            lang={doc.lang}
          />
        </article>
      </div>

      <PrintLayout
        pages={capturePages}
        settings={doc.pageSettings}
        mode="capture"
        containerRef={captureRef}
        lang={doc.lang}
      />

      <div className="as-preview-bottom-bar no-print">
        <Button
          variant="outline"
          size="md"
          leftIcon={<PencilLine size={18} />}
          disabled={generating}
          onClick={() => onJumpToEdit()}
        >
          {t('preview.editTab')}
        </Button>
        <Button
          variant="primary"
          size="md"
          leftIcon={<FileDown size={18} />}
          loading={generating}
          onClick={() => void generatePdf(false)}
        >
          {generating && progress
            ? t('preview.generatingProgress', {
                done: progress.done,
                total: progress.total,
              })
            : t('preview.generatePdf')}
        </Button>
      </div>

      <Sheet
        open={selectedBlock !== null}
        onClose={() => setSelectedBlock(null)}
        title={selectedBlockTitle}
      >
        {selectedBlock ? (
          <div className="as-preview-tap-sheet">
            {selectedBlock.canInlineEdit ? (
              <div className="as-field-group">
                <label htmlFor="as-preview-inline-edit" className="as-field-label">
                  {t('preview.tapToEditLabel')}
                </label>
                <textarea
                  id="as-preview-inline-edit"
                  className="as-textarea as-preview-inline-textarea"
                  rows={4}
                  lang={doc.lang === 'en' ? 'en' : 'hi'}
                  placeholder={t('preview.tapToEditPlaceholder')}
                  value={inlineDraft}
                  onChange={(e) => setInlineDraft(e.target.value)}
                />
              </div>
            ) : (
              <p className="as-preview-tap-snippet" lang={doc.lang === 'en' ? 'en' : 'hi'}>
                {selectedBlock.plainText}
              </p>
            )}

            <div className="as-preview-tap-actions">
              {selectedBlock.canInlineEdit ? (
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  loading={savingInline}
                  onClick={() => void handleSaveTapToEdit()}
                >
                  {t('preview.saveBlockEdit')}
                </Button>
              ) : null}

              <div className="as-preview-tap-jumps">
                <Button
                  variant="outline"
                  size="md"
                  leftIcon={<PencilLine size={18} />}
                  onClick={() => {
                    const target =
                      selectedBlock.clauseId || selectedBlock.clauseNumber !== undefined
                        ? {
                            clauseId: selectedBlock.clauseId,
                            clauseNumber: selectedBlock.clauseNumber,
                          }
                        : undefined;
                    setSelectedBlock(null);
                    onJumpToEdit(target);
                  }}
                >
                  {t('preview.openInEdit')}
                </Button>

                {selectedBlock.fieldIds.length > 0 ? (
                  <Button
                    variant="outline"
                    size="md"
                    leftIcon={<SlidersHorizontal size={18} />}
                    onClick={() => {
                      const firstFieldId = selectedBlock.fieldIds[0];
                      setSelectedBlock(null);
                      onJumpToDetails(firstFieldId);
                    }}
                  >
                    {t('preview.editInDetails')}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  );
});

export default PreviewTab;
