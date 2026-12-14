import Tesseract, { createWorker, OEM } from 'tesseract.js';
import { toNfc } from '../lib/normalize';

export interface OcrBbox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface RawOcrWord {
  text: string;
  confidence: number;
  bbox: OcrBbox;
}

export type OcrWorkerRequest = {
  type: 'recognize';
  id: string;
  imageDataUrl?: string;
  blob?: Blob;
};

export type OcrWorkerResponse =
  | {
      type: 'progress';
      id: string;
      progress: number;
    }
  | {
      type: 'result';
      id: string;
      text: string;
      words: RawOcrWord[];
    }
  | {
      type: 'error';
      id: string;
      message: string;
    };

interface WorkerScopeLike {
  postMessage: (message: OcrWorkerResponse) => void;
  onmessage: ((event: MessageEvent<OcrWorkerRequest>) => void) | null;
  location?: { origin?: string };
}

function isDedicatedWorkerScope(): boolean {
  return (
    typeof self !== 'undefined' &&
    typeof self.postMessage === 'function' &&
    !('HTMLElement' in globalThis)
  );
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

async function createLocalTesseractWorker(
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

// Pure dedicated Web Worker entrypoint
if (isDedicatedWorkerScope()) {
  const workerScope = self as unknown as WorkerScopeLike;
  let activeJobId: string | null = null;
  let progressCallback: ((progress: number) => void) | null = null;
  let cachedWorkerPromise: Promise<Tesseract.Worker> | null = null;

  const getWorker = (): Promise<Tesseract.Worker> => {
    if (!cachedWorkerPromise) {
      cachedWorkerPromise = createLocalTesseractWorker((progress) => {
        progressCallback?.(progress);
      }).catch((err) => {
        cachedWorkerPromise = null;
        throw err;
      });
    }
    return cachedWorkerPromise;
  };

  workerScope.onmessage = (event: MessageEvent<OcrWorkerRequest>) => {
    const payload = event.data;
    if (!payload || payload.type !== 'recognize') {
      return;
    }

    const input: string | Blob | undefined = payload.imageDataUrl ?? payload.blob;
    if (!input) {
      workerScope.postMessage({
        type: 'error',
        id: payload.id,
        message: 'No image data provided for OCR.',
      });
      return;
    }

    activeJobId = payload.id;
    progressCallback = (progress: number) => {
      if (activeJobId === payload.id) {
        workerScope.postMessage({ type: 'progress', id: payload.id, progress });
      }
    };

    void (async () => {
      try {
        const tessWorker = await getWorker();
        const result = await tessWorker.recognize(input);
        const text = toNfc(result.data.text ?? '');
        const words = extractRawWords(result.data.words);
        workerScope.postMessage({
          type: 'result',
          id: payload.id,
          text,
          words,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        workerScope.postMessage({
          type: 'error',
          id: payload.id,
          message,
        });
      } finally {
        if (activeJobId === payload.id) {
          activeJobId = null;
          progressCallback = null;
        }
      }
    })();
  };
}
