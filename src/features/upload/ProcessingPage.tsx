import React, { useEffect, useMemo } from 'react';
import { AlertCircle, ArrowLeft, FileText } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import type { ImportErrorCode } from '../../import/importPipeline';
import type { ImportStepProgress } from '../../model/types';
import { useImportStore, type ImportJobState } from '../../store/useImportStore';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  ProgressSteps,
  type ProgressStepItem,
} from '../../ui';
import { OcrReviewSheet } from './OcrReviewSheet';
import { OriginalSafeModal } from './OriginalSafeModal';

function resolveLocalizedError(
  job: ImportJobState | undefined,
  t: ReturnType<typeof useTranslation>['t']
): string {
  if (!job) {
    return t('docView.notFoundDesc');
  }
  const code: ImportErrorCode | undefined = job.errorCode;
  switch (code) {
    case 'EMPTY_FILE':
      return t('upload.emptyFile');
    case 'FILE_TOO_LARGE':
      return t('upload.fileTooLarge');
    case 'TOO_MANY_PAGES':
      return t('upload.tooManyPages');
    case 'UNSUPPORTED_FILE':
      return t('upload.unsupportedFile');
    default:
      return job.error && job.error.trim().length > 0 ? job.error : t('common.error');
  }
}

function getLocalizedStepLabel(
  step: ImportStepProgress,
  job: ImportJobState,
  t: ReturnType<typeof useTranslation>['t']
): string {
  switch (step.key) {
    case 'reading':
      return t('processing.stepReading');
    case 'language':
      return t('processing.stepLanguage');
    case 'ocr':
      if (job.ocrProgress && step.status === 'active') {
        return t('processing.stepOcrPage', {
          current: job.ocrProgress.current,
          total: job.ocrProgress.total,
        });
      }
      return t('processing.stepOcr');
    case 'clauses':
      return t('processing.stepClauses');
    case 'details':
      return t('processing.stepDetails');
  }
}

function getLocalizedStepDetail(
  step: ImportStepProgress,
  t: ReturnType<typeof useTranslation>['t']
): string | undefined {
  if (!step.detail) {
    return undefined;
  }
  if (step.key === 'ocr' && step.detail === 'Text extracted directly') {
    return t('processing.stepOcrSkipped');
  }
  return step.detail;
}

export const ProcessingPage: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const job = useImportStore((state) => (jobId ? state.jobs[jobId] : undefined));
  const cancelImportJob = useImportStore((state) => state.cancelImportJob);
  const clearJob = useImportStore((state) => state.clearJob);

  const progressSteps: ProgressStepItem[] = useMemo(() => {
    if (!job) {
      return [];
    }
    return job.steps.map((step) => ({
      key: step.key,
      label: getLocalizedStepLabel(step, job, t),
      status: step.status,
      detail: getLocalizedStepDetail(step, t),
    }));
  }, [job, t]);

  const handleBackToDashboard = (): void => {
    const returnPath = job?.target === 'template' ? '/templates' : '/';
    if (jobId) {
      clearJob(jobId);
    }
    navigate(returnPath);
  };

  const handleCancel = (): void => {
    const returnPath = job?.target === 'template' ? '/templates' : '/';
    if (jobId) {
      cancelImportJob(jobId);
    }
    navigate(returnPath);
  };

  useEffect(() => {
    if (job?.phase === 'done' && job.target === 'template' && job.templateId) {
      navigate(`/templates/${job.templateId}/edit`, { replace: true });
    }
  }, [job?.phase, job?.target, job?.templateId, navigate]);

  if (!jobId || !job || job.phase === 'error' || job.phase === 'cancelled') {
    const errorMessage = resolveLocalizedError(job, t);
    return (
      <div className="as-page">
        <header className="as-page-header">
          <div className="as-page-header__row">
            <IconButton
              aria-label={t('common.back')}
              size="sm"
              variant="ghost"
              onClick={handleBackToDashboard}
            >
              <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
            </IconButton>
            <h1 className="as-heading" style={{ flex: 1 }}>
              {t('processing.failedTitle')}
            </h1>
          </div>
        </header>

        <Card padding="md">
          <EmptyState
            icon={<AlertCircle size={26} strokeWidth={2} />}
            title={t('processing.failedTitle')}
            description={errorMessage}
            actionLabel={t('processing.tryAgain')}
            onAction={handleBackToDashboard}
          />
        </Card>
      </div>
    );
  }

  const primaryFileName = job.files[0]?.name;
  const isWorking = job.phase === 'running' || job.phase === 'queued';

  return (
    <div className="as-page">
      <header className="as-page-header">
        <div className="as-page-header__row">
          <IconButton
            aria-label={t('common.back')}
            size="sm"
            variant="ghost"
            onClick={isWorking ? handleCancel : handleBackToDashboard}
          >
            <ArrowLeft size={20} strokeWidth={2} aria-hidden="true" />
          </IconButton>
          <div className="as-processing-header-text">
            <h1 className="as-heading">{t('processing.title')}</h1>
            <p className="as-page-header__subtitle">{t('processing.subtitle')}</p>
          </div>
        </div>
      </header>

      <Card padding="md" className="as-processing-thumb-card">
        <div className="as-processing-thumb">
          {job.thumbnailUrl ? (
            <img
              src={job.thumbnailUrl}
              alt={primaryFileName ?? t('processing.title')}
              className="as-processing-thumb__img"
            />
          ) : (
            <div className="as-processing-thumb__placeholder" aria-hidden="true">
              <FileText size={40} strokeWidth={1.6} />
            </div>
          )}
        </div>
        {primaryFileName ? (
          <p className="as-processing-filename">{primaryFileName}</p>
        ) : null}
      </Card>

      <Card padding="md">
        <ProgressSteps steps={progressSteps} />
      </Card>

      {isWorking ? (
        <Button variant="outline" size="md" fullWidth onClick={handleCancel}>
          {t('common.cancel')}
        </Button>
      ) : job.phase === 'done' && job.target === 'template' && job.templateId ? (
        <Button
          variant="primary"
          size="md"
          fullWidth
          onClick={() => navigate(`/templates/${job.templateId}/edit`)}
        >
          {t('templates.openTemplateEditor')}
        </Button>
      ) : job.phase === 'done' && !job.showOriginalSafe && job.docId ? (
        <Button
          variant="primary"
          size="md"
          fullWidth
          onClick={() => navigate(`/doc/${job.docId}?tab=edit`)}
        >
          {t('originalSafe.openEditor')}
        </Button>
      ) : null}

      <OcrReviewSheet
        open={job.phase === 'ocr_review' && job.ocrWords.length > 0}
        jobId={job.jobId}
        words={job.ocrWords}
      />

      {job.docId ? (
        <OriginalSafeModal
          open={Boolean(job.showOriginalSafe && job.docId)}
          jobId={job.jobId}
          docId={job.docId}
        />
      ) : null}
    </div>
  );
};

export default ProcessingPage;
