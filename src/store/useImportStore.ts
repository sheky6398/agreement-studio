import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { deleteDoc, updateDocPendingOcrCount } from '../db/documents';
import { createTemplateFromDoc } from '../db/templates';
import { applyOcrCorrections } from '../db/versions';
import {
  createInitialImportSteps,
  ImportPipelineError,
  runImportJob,
  type ImportErrorCode,
  type ImportPipelineProgress,
} from '../import/importPipeline';
import type { ImportJobPhase, ParsedImportResult } from '../import/types';
import { toNfc } from '../lib/normalize';
import type { ImportStepProgress, OcrReviewWord } from '../model/types';

export interface OcrWordCorrectionInput {
  wordId: string;
  original: string;
  corrected?: string;
}

export type ImportTarget = 'document' | 'template';

export interface StartImportOptions {
  target?: ImportTarget;
  templateName?: string;
}

export interface ImportJobState {
  jobId: string;
  files: File[];
  target?: ImportTarget;
  templateName?: string;
  templateId?: string;
  phase: ImportJobPhase;
  steps: ImportStepProgress[];
  thumbnailUrl?: string;
  ocrProgress?: ImportPipelineProgress['ocrProgress'];
  docId?: string;
  result?: ParsedImportResult;
  ocrWords: OcrReviewWord[];
  showOriginalSafe: boolean;
  error?: string;
  errorCode?: ImportErrorCode;
  abortController: AbortController;
}

export interface ImportStoreState {
  jobs: Record<string, ImportJobState>;
  startImportJob: (
    files: File[],
    navigate?: (path: string) => void,
    options?: StartImportOptions
  ) => string;
  cancelImportJob: (jobId: string) => void;
  resolveOcrWords: (jobId: string, corrections: OcrWordCorrectionInput[]) => Promise<number>;
  skipOcrReview: (jobId: string) => Promise<void>;
  dismissOriginalSafe: (jobId: string) => void;
  clearJob: (jobId: string) => void;
}

function markActiveStepAsError(steps: ImportStepProgress[]): ImportStepProgress[] {
  let marked = false;
  return steps.map((step) => {
    if (!marked && step.status === 'active') {
      marked = true;
      return { ...step, status: 'error' };
    }
    return step;
  });
}

export const useImportStore = create<ImportStoreState>((set, get) => ({
  jobs: {},

  startImportJob: (
    files: File[],
    navigate?: (path: string) => void,
    options?: StartImportOptions
  ): string => {
    const jobId = nanoid();
    const abortController = new AbortController();
    const target: ImportTarget = options?.target ?? 'document';
    const initialJob: ImportJobState = {
      jobId,
      files,
      target,
      ...(options?.templateName ? { templateName: options.templateName } : {}),
      phase: 'running',
      steps: createInitialImportSteps(),
      ocrWords: [],
      showOriginalSafe: false,
      abortController,
    };

    set((state) => ({
      jobs: {
        ...state.jobs,
        [jobId]: initialJob,
      },
    }));

    if (navigate) {
      navigate(`/import/${jobId}`);
    }

    void (async () => {
      try {
        const outcome = await runImportJob({
          jobId,
          files,
          signal: abortController.signal,
          onProgress: (progress) => {
            set((state) => {
              const existing = state.jobs[jobId];
              if (!existing || existing.phase === 'cancelled') {
                return state;
              }
              return {
                jobs: {
                  ...state.jobs,
                  [jobId]: {
                    ...existing,
                    steps: progress.steps,
                    ...(progress.thumbnailUrl !== undefined
                      ? { thumbnailUrl: progress.thumbnailUrl }
                      : {}),
                    ...(progress.ocrProgress !== undefined
                      ? { ocrProgress: progress.ocrProgress }
                      : {}),
                  },
                },
              };
            });
          },
        });

        if (abortController.signal.aborted) {
          return;
        }

        const needsOcrReview = outcome.result.ocrWords.length > 0;
        let createdTemplateId: string | undefined;
        let createdDocId: string | undefined = outcome.doc.id;
        if (target === 'template' && !needsOcrReview) {
          const tpl = await createTemplateFromDoc(outcome.doc.id, options?.templateName);
          createdTemplateId = tpl.id;
          await deleteDoc(outcome.doc.id);
          createdDocId = undefined;
        }

        set((state) => {
          const existing = state.jobs[jobId];
          if (!existing || existing.phase === 'cancelled') {
            return state;
          }
          return {
            jobs: {
              ...state.jobs,
              [jobId]: {
                ...existing,
                phase: needsOcrReview ? 'ocr_review' : 'done',
                ...(createdDocId !== undefined ? { docId: createdDocId } : { docId: undefined }),
                ...(createdTemplateId !== undefined ? { templateId: createdTemplateId } : {}),
                result: outcome.result,
                ocrWords: outcome.result.ocrWords,
                showOriginalSafe: !needsOcrReview && target === 'document',
                ...(outcome.thumbnailUrl !== undefined
                  ? { thumbnailUrl: outcome.thumbnailUrl }
                  : {}),
              },
            },
          };
        });
      } catch (err) {
        const isCancelled =
          abortController.signal.aborted ||
          (err instanceof ImportPipelineError && err.code === 'CANCELLED') ||
          (err instanceof Error && err.name === 'AbortError');
        const message = err instanceof Error ? err.message : String(err);
        const errorCode: ImportErrorCode =
          err instanceof ImportPipelineError
            ? err.code
            : isCancelled
              ? 'CANCELLED'
              : 'PARSE_FAILED';

        set((state) => {
          const existing = state.jobs[jobId];
          if (!existing) {
            return state;
          }
          return {
            jobs: {
              ...state.jobs,
              [jobId]: {
                ...existing,
                phase: isCancelled ? 'cancelled' : 'error',
                steps: isCancelled ? existing.steps : markActiveStepAsError(existing.steps),
                error: isCancelled ? undefined : message,
                errorCode,
              },
            },
          };
        });
      }
    })();

    return jobId;
  },

  cancelImportJob: (jobId: string): void => {
    const job = get().jobs[jobId];
    if (!job) {
      return;
    }
    job.abortController.abort();
    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) {
        return state;
      }
      return {
        jobs: {
          ...state.jobs,
          [jobId]: {
            ...existing,
            phase: 'cancelled',
            errorCode: 'CANCELLED',
          },
        },
      };
    });
  },

  resolveOcrWords: async (
    jobId: string,
    corrections: OcrWordCorrectionInput[]
  ): Promise<number> => {
    const job = get().jobs[jobId];
    if (!job) {
      return 0;
    }

    const byId = new Map<string, OcrWordCorrectionInput>();
    const replacements: Array<{ original: string; corrected: string }> = [];

    for (const item of corrections) {
      byId.set(item.wordId, item);
      const original = toNfc(item.original.trim());
      const corrected = item.corrected !== undefined ? toNfc(item.corrected.trim()) : '';
      if (original.length > 0 && corrected.length > 0 && corrected !== original) {
        replacements.push({ original, corrected });
      }
    }

    let createdTemplateId: string | undefined;
    let keepDocId: string | undefined = job.docId;

    if (job.docId) {
      if (replacements.length > 0) {
        await applyOcrCorrections(job.docId, replacements);
      }
      await updateDocPendingOcrCount(job.docId, 0);
      if (job.target === 'template') {
        const tpl = await createTemplateFromDoc(job.docId, job.templateName);
        createdTemplateId = tpl.id;
        await deleteDoc(job.docId);
        keepDocId = undefined;
      }
    }

    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) {
        return state;
      }
      const nextWords = existing.ocrWords.map((word) => {
        const entry = byId.get(word.id);
        if (!entry) {
          return { ...word, resolved: true };
        }
        const nextText =
          entry.corrected !== undefined && entry.corrected.trim().length > 0
            ? toNfc(entry.corrected.trim())
            : word.text;
        return {
          ...word,
          text: nextText,
          resolved: true,
        };
      });

      return {
        jobs: {
          ...state.jobs,
          [jobId]: {
            ...existing,
            ocrWords: nextWords,
            phase: 'done',
            ...(keepDocId !== undefined ? { docId: keepDocId } : { docId: undefined }),
            ...(createdTemplateId !== undefined ? { templateId: createdTemplateId } : {}),
            showOriginalSafe: existing.target !== 'template',
          },
        },
      };
    });

    return replacements.length;
  },

  skipOcrReview: async (jobId: string): Promise<void> => {
    const job = get().jobs[jobId];
    let createdTemplateId: string | undefined;
    let keepDocId: string | undefined = job?.docId;

    if (job?.target === 'template' && job.docId) {
      const tpl = await createTemplateFromDoc(job.docId, job.templateName);
      createdTemplateId = tpl.id;
      await deleteDoc(job.docId);
      keepDocId = undefined;
    }

    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) {
        return state;
      }
      return {
        jobs: {
          ...state.jobs,
          [jobId]: {
            ...existing,
            phase: 'done',
            ...(keepDocId !== undefined ? { docId: keepDocId } : { docId: undefined }),
            ...(createdTemplateId !== undefined ? { templateId: createdTemplateId } : {}),
            showOriginalSafe: existing.target !== 'template',
          },
        },
      };
    });
  },

  dismissOriginalSafe: (jobId: string): void => {
    set((state) => {
      const existing = state.jobs[jobId];
      if (!existing) {
        return state;
      }
      return {
        jobs: {
          ...state.jobs,
          [jobId]: {
            ...existing,
            showOriginalSafe: false,
          },
        },
      };
    });
  },

  clearJob: (jobId: string): void => {
    set((state) => {
      const nextJobs = { ...state.jobs };
      delete nextJobs[jobId];
      return { jobs: nextJobs };
    });
  },
}));
