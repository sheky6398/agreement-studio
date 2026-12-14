import { nanoid } from 'nanoid';
import Tesseract, { createWorker, OEM } from 'tesseract.js';
import { toNfc } from '../lib/normalize';
import type { OcrReviewWord } from '../model/types';
import type {
  OcrBbox,
  OcrWorkerRequest,
  OcrWorkerResponse,
  RawOcrWord,
} from './ocr.worker';

export type { OcrBbox, OcrWorkerRequest, OcrWorkerResponse, RawOcrWord };

export const OCR_LOW_CONFIDENCE_THRESHOLD = 80;

export interface OcrRecognitionOutput {
  text: string;
  words: RawOcrWord[];
  ocrWords: OcrReviewWord[];
}

export interface OcrWorkerSession {
  recognize: (
    image: string | Blob,
    onProgress?: (progress: number) => void,
    signal?: AbortSignal
  ) => Promise<{ text: string; words: RawOcrWord[] }>;
  terminate: () => Promise<void>;
}

function resolveLocalAsset(path: string): string {
  const origin =
    typeof globalThis !== 'undefined' &&
    'location' in globalThis &&
    typeof globalThis.location?.origin === 'string' &&
    globalThis.location.origin !== 'null'
      ? globalThis.location.origin
      : '';
  return origin ? `${origin}${path}` : path;
}

function createAbortError(message = 'OCR cancelled'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function extractRawWords(words: Tesseract.Word[] | undefined): RawOcrWord[] {
  if (!Array.isArray(words)) {
    return [];
  }
  const result: RawOcrWord[] = [];
  for (const word of words) {
    const text = toNfc((word.text ?? '').trim());
    if (!text) {
      continue;
    }
    result.push({
      text,
      confidence: typeof word.confidence === 'number' ? word.confidence : 0,
      bbox: {
        x0: word.bbox?.x0 ?? 0,
        y0: word.bbox?.y0 ?? 0,
        x1: word.bbox?.x1 ?? 0,
        y1: word.bbox?.y1 ?? 0,
      },
    });
  }
  return result;
}

async function createFallbackTesseractWorker(
  onProgress?: (progress: number) => void
): Promise<Tesseract.Worker> {
  return createWorker('hin+eng', OEM.LSTM_ONLY, {
    langPath: resolveLocalAsset('/tessdata'),
    workerPath: resolveLocalAsset('/tesseract/worker.min.js'),
    corePath: resolveLocalAsset('/tesseract'),
    workerBlobURL: false,
    gzip: true,
    logger: (message: Tesseract.LoggerMessage) => {
      if (message.status === 'recognizing text' && typeof message.progress === 'number') {
        onProgress?.(Math.min(1, Math.max(0, message.progress)));
      }
    },
  });
}

/**
 * Crops a single OCR word bounding box from a rendered page canvas as a PNG data URL.
 */
export function cropWordFromCanvas(
  canvas: HTMLCanvasElement | null | undefined,
  bbox: OcrBbox
): string | undefined {
  if (!canvas || typeof document === 'undefined') {
    return undefined;
  }
  const sourceWidth = canvas.width;
  const sourceHeight = canvas.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    return undefined;
  }

  const pad = 6;
  const x = Math.max(0, Math.floor(bbox.x0) - pad);
  const y = Math.max(0, Math.floor(bbox.y0) - pad);
  const right = Math.min(sourceWidth, Math.ceil(bbox.x1) + pad);
  const bottom = Math.min(sourceHeight, Math.ceil(bbox.y1) + pad);
  const width = right - x;
  const height = bottom - y;

  if (width <= 0 || height <= 0) {
    return undefined;
  }

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = width;
  cropCanvas.height = height;
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) {
    return undefined;
  }

  ctx.drawImage(canvas, x, y, width, height, 0, 0, width, height);
  return cropCanvas.toDataURL('image/png');
}

/**
 * Filters raw OCR words below `OCR_LOW_CONFIDENCE_THRESHOLD` (80%) and attaches
 * cropped word thumbnails for the OCR review sheet.
 */
export function collectLowConfidenceWords(
  words: RawOcrWord[],
  pageNum: number,
  canvas?: HTMLCanvasElement | null
): OcrReviewWord[] {
  const reviewWords: OcrReviewWord[] = [];
  for (const word of words) {
    if (word.confidence >= OCR_LOW_CONFIDENCE_THRESHOLD) {
      continue;
    }
    const text = toNfc(word.text.trim());
    if (!text) {
      continue;
    }
    const width = Math.max(1, Math.round(word.bbox.x1 - word.bbox.x0));
    const height = Math.max(1, Math.round(word.bbox.y1 - word.bbox.y0));
    reviewWords.push({
      id: nanoid(),
      text,
      confidence: Math.round(word.confidence),
      page: pageNum,
      bbox: {
        x: Math.round(word.bbox.x0),
        y: Math.round(word.bbox.y0),
        width,
        height,
      },
      cropDataUrl: cropWordFromCanvas(canvas, word.bbox),
      resolved: false,
    });
  }
  return reviewWords;
}

async function runDirectTesseractRecognize(
  image: string | Blob,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<{ text: string; words: RawOcrWord[] }> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  let worker: Tesseract.Worker | null = null;
  let aborted = false;

  const onAbort = (): void => {
    aborted = true;
    if (worker) {
      void worker.terminate();
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    worker = await createFallbackTesseractWorker(onProgress);
    if (aborted || signal?.aborted) {
      throw createAbortError();
    }
    const result = await worker.recognize(image);
    if (aborted || signal?.aborted) {
      throw createAbortError();
    }
    return {
      text: toNfc(result.data.text ?? ''),
      words: extractRawWords(result.data.words),
    };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (worker) {
      await worker.terminate();
    }
  }
}

/**
 * Creates a reusable OCR worker session so multi-page PDF/camera imports initialize
 * Tesseract (`hin+eng`) once and tear it down cleanly on completion or cancellation.
 */
export function createOcrSession(signal?: AbortSignal): OcrWorkerSession {
  let dedicatedWorker: Worker | null = null;
  let directWorker: Tesseract.Worker | null = null;
  let terminated = false;
  let currentReject: ((err: Error) => void) | null = null;

  const terminate = async (): Promise<void> => {
    terminated = true;
    if (dedicatedWorker) {
      dedicatedWorker.terminate();
      dedicatedWorker = null;
    }
    if (directWorker) {
      const target = directWorker;
      directWorker = null;
      await target.terminate();
    }
  };

  const onAbort = (): void => {
    void terminate();
    currentReject?.(createAbortError());
  };

  signal?.addEventListener('abort', onAbort, { once: true });

  const recognize = async (
    image: string | Blob,
    onProgress?: (progress: number) => void,
    callSignal?: AbortSignal
  ): Promise<{ text: string; words: RawOcrWord[] }> => {
    if (terminated || signal?.aborted || callSignal?.aborted) {
      throw createAbortError();
    }

    if (typeof Worker !== 'undefined') {
      try {
        if (!dedicatedWorker) {
          dedicatedWorker = new Worker(new URL('./ocr.worker.ts', import.meta.url), {
            type: 'module',
          });
        }
        const worker = dedicatedWorker;
        return await new Promise<{ text: string; words: RawOcrWord[] }>((resolve, reject) => {
          const jobId = nanoid();
          currentReject = reject;

          const cleanup = (): void => {
            worker.removeEventListener('message', handleMessage);
            worker.removeEventListener('error', handleError);
            callSignal?.removeEventListener('abort', handleCallAbort);
            if (currentReject === reject) {
              currentReject = null;
            }
          };

          const handleCallAbort = (): void => {
            cleanup();
            void terminate();
            reject(createAbortError());
          };

          const handleError = (event: ErrorEvent): void => {
            cleanup();
            reject(new Error(event.message || 'OCR worker failed'));
          };

          const handleMessage = (event: MessageEvent<OcrWorkerResponse>): void => {
            const msg = event.data;
            if (!msg || msg.id !== jobId) {
              return;
            }
            if (msg.type === 'progress') {
              onProgress?.(msg.progress);
              return;
            }
            if (msg.type === 'result') {
              cleanup();
              resolve({ text: toNfc(msg.text), words: msg.words });
              return;
            }
            if (msg.type === 'error') {
              cleanup();
              reject(new Error(msg.message));
            }
          };

          callSignal?.addEventListener('abort', handleCallAbort, { once: true });
          worker.addEventListener('message', handleMessage);
          worker.addEventListener('error', handleError);

          const request: OcrWorkerRequest =
            typeof image === 'string'
              ? { type: 'recognize', id: jobId, imageDataUrl: image }
              : { type: 'recognize', id: jobId, blob: image };
          worker.postMessage(request);
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }
        // Fallback when nested Web Workers are unavailable (e.g. restricted mobile WebViews)
        if (dedicatedWorker) {
          dedicatedWorker.terminate();
          dedicatedWorker = null;
        }
      }
    }

    let progressHandler: ((progress: number) => void) | null = onProgress ?? null;
    if (!directWorker) {
      directWorker = await createFallbackTesseractWorker((progress) => {
        progressHandler?.(progress);
      });
    }
    if (terminated || signal?.aborted || callSignal?.aborted) {
      throw createAbortError();
    }
    const result = await directWorker.recognize(image);
    progressHandler = null;
    return {
      text: toNfc(result.data.text ?? ''),
      words: extractRawWords(result.data.words),
    };
  };

  return {
    recognize,
    terminate: async () => {
      signal?.removeEventListener('abort', onAbort);
      await terminate();
    },
  };
}

/**
 * Recognizes a single rendered page image with local `hin+eng` Tesseract OCR
 * and crops every word below 80% confidence into `OcrReviewWord` entries.
 */
export async function recognizePageWithOcr(
  imageBlobOrUrl: string | Blob,
  pageNum: number,
  canvas?: HTMLCanvasElement | null,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
  session?: OcrWorkerSession
): Promise<OcrRecognitionOutput> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  if (session) {
    const res = await session.recognize(imageBlobOrUrl, onProgress, signal);
    return {
      text: res.text,
      words: res.words,
      ocrWords: collectLowConfidenceWords(res.words, pageNum, canvas),
    };
  }

  const ownSession = createOcrSession(signal);
  try {
    const res = await ownSession.recognize(imageBlobOrUrl, onProgress, signal);
    return {
      text: res.text,
      words: res.words,
      ocrWords: collectLowConfidenceWords(res.words, pageNum, canvas),
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const fallback = await runDirectTesseractRecognize(imageBlobOrUrl, onProgress, signal);
    return {
      text: fallback.text,
      words: fallback.words,
      ocrWords: collectLowConfidenceWords(fallback.words, pageNum, canvas),
    };
  } finally {
    await ownSession.terminate();
  }
}
