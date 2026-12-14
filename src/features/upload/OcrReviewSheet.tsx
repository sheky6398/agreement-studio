import React, { useEffect, useState } from 'react';
import { Check, CheckCircle2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { toNfc } from '../../lib';
import type { OcrReviewWord } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import { useImportStore, type OcrWordCorrectionInput } from '../../store/useImportStore';
import { Button, Pill, Sheet, TextField } from '../../ui';

export interface OcrReviewSheetProps {
  open: boolean;
  jobId: string;
  words: OcrReviewWord[];
}

export const OcrReviewSheet: React.FC<OcrReviewSheetProps> = ({
  open,
  jobId,
  words,
}) => {
  const { t } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);
  const resolveOcrWords = useImportStore((state) => state.resolveOcrWords);
  const skipOcrReview = useImportStore((state) => state.skipOcrReview);

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [draftValue, setDraftValue] = useState<string>('');
  const [corrections, setCorrections] = useState<OcrWordCorrectionInput[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setCurrentIndex(0);
      setCorrections([]);
      setDraftValue(toNfc(words[0]?.text ?? ''));
      setSubmitting(false);
    }
  }, [open, jobId, words]);

  const currentWord = words[currentIndex];
  const total = words.length;

  useEffect(() => {
    if (currentWord) {
      setDraftValue(toNfc(currentWord.text));
    }
  }, [currentWord]);

  if (!open || total === 0 || !currentWord) {
    return null;
  }

  const advanceOrFinish = async (entry: OcrWordCorrectionInput): Promise<void> => {
    const nextCorrections = [...corrections, entry];
    const nextIndex = currentIndex + 1;

    if (nextIndex < total) {
      setCorrections(nextCorrections);
      setCurrentIndex(nextIndex);
      return;
    }

    setSubmitting(true);
    try {
      const appliedCount = await resolveOcrWords(jobId, nextCorrections);
      if (appliedCount > 0) {
        addToast({
          message: t('ocrReview.appliedToast', { count: appliedCount }),
          tone: 'success',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLooksRight = (): void => {
    if (submitting) {
      return;
    }
    void advanceOrFinish({
      wordId: currentWord.id,
      original: currentWord.text,
    });
  };

  const handleSaveCorrection = (event: React.FormEvent): void => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const cleaned = toNfc(draftValue).trim();
    if (cleaned.length === 0) {
      return;
    }
    void advanceOrFinish({
      wordId: currentWord.id,
      original: currentWord.text,
      corrected: cleaned,
    });
  };

  const handleReviewLater = (): void => {
    if (submitting) {
      return;
    }
    skipOcrReview(jobId);
  };

  const confidencePercent = Math.round(currentWord.confidence);

  return (
    <Sheet
      open={open}
      onClose={handleReviewLater}
      closeOnBackdrop={false}
      title={t('ocrReview.title', { current: currentIndex + 1, total })}
      footer={
        <Button
          variant="ghost"
          size="sm"
          fullWidth
          disabled={submitting}
          onClick={handleReviewLater}
        >
          {t('ocrReview.reviewLater')}
        </Button>
      }
    >
      <div className="as-ocr-review">
        <div className="as-ocr-review__meta">
          <p className="as-ocr-review__subtitle">{t('ocrReview.subtitle')}</p>
          <Pill tone="warning" size="sm" className="tabular-nums">
            {confidencePercent}%
          </Pill>
        </div>

        {currentWord.cropDataUrl ? (
          <div className="as-ocr-crop-box">
            <img
              src={currentWord.cropDataUrl}
              alt={currentWord.text || t('ocrReview.recognizedLabel')}
              className="as-ocr-crop-img"
            />
          </div>
        ) : null}

        <div className="as-ocr-recognized">
          <span className="as-ocr-recognized__label">{t('ocrReview.recognizedLabel')}</span>
          <div className="as-ocr-recognized__value" lang="hi">
            {toNfc(currentWord.text)}
          </div>
        </div>

        <form className="as-form-stack" onSubmit={handleSaveCorrection}>
          <TextField
            label={t('ocrReview.correctPlaceholder')}
            placeholder={t('ocrReview.correctPlaceholder')}
            value={draftValue}
            onChange={setDraftValue}
            clearable
            className="as-ocr-input"
            inputProps={{
              'aria-label': t('ocrReview.correctPlaceholder'),
            }}
          />

          <div className="as-button-row">
            <Button
              type="button"
              variant="outline"
              size="md"
              leftIcon={<CheckCircle2 size={18} strokeWidth={2} />}
              disabled={submitting}
              onClick={handleLooksRight}
            >
              {t('ocrReview.looksRight')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              leftIcon={<Check size={18} strokeWidth={2} />}
              loading={submitting}
              disabled={submitting || draftValue.trim().length === 0}
            >
              {t('ocrReview.correctIt')}
            </Button>
          </div>
        </form>
      </div>
    </Sheet>
  );
};

export default OcrReviewSheet;
