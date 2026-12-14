import { toNfc } from '../lib/normalize';
import type { OcrReviewWord } from '../model/types';
import { createOcrSession, recognizePageWithOcr } from './ocrClient';
import { buildTiptapFromBlocks, inferDocMeta, plainLinesToBlocks } from './structure';
import type { ParsedImportResult } from './types';

export const MAX_IMAGE_PAGES = 30;
const MAX_THUMBNAIL_WIDTH = 480;
const MAX_OCR_DIMENSION = 2400;

export interface ImportImagesOptions {
  filename?: string;
  onThumbnail?: (dataUrl: string) => void;
  onProgress?: (info: {
    currentPage: number;
    totalPages: number;
    pageProgress: number;
  }) => void;
  signal?: AbortSignal;
}

function createAbortError(message = 'Image import cancelled'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

async function loadImageDimensions(
  file: Blob
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => {
        ctx.drawImage(bitmap, 0, 0, w, h);
      },
      cleanup: () => {
        bitmap.close();
      },
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Could not decode selected image.'));
      element.src = objectUrl;
    });

    return {
      width: img.naturalWidth || img.width || 1,
      height: img.naturalHeight || img.height || 1,
      draw: (ctx, w, h) => {
        ctx.drawImage(img, 0, 0, w, h);
      },
      cleanup: () => {
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function createThumbnailDataUrl(sourceCanvas: HTMLCanvasElement): string {
  const scale =
    sourceCanvas.width > MAX_THUMBNAIL_WIDTH
      ? MAX_THUMBNAIL_WIDTH / sourceCanvas.width
      : 1;
  if (scale >= 1) {
    return sourceCanvas.toDataURL('image/png');
  }
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(sourceCanvas.width * scale));
  thumbCanvas.height = Math.max(1, Math.round(sourceCanvas.height * scale));
  const ctx = thumbCanvas.getContext('2d');
  if (!ctx) {
    return sourceCanvas.toDataURL('image/png');
  }
  ctx.drawImage(sourceCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  return thumbCanvas.toDataURL('image/png');
}

async function renderBlobToHighResCanvas(
  file: Blob
): Promise<{ canvas: HTMLCanvasElement; dataUrl: string } | null> {
  if (typeof document === 'undefined') {
    return null;
  }

  const loaded = await loadImageDimensions(file);
  try {
    const maxDim = Math.max(loaded.width, loaded.height, 1);
    const scale = maxDim > MAX_OCR_DIMENSION ? MAX_OCR_DIMENSION / maxDim : 1;
    const width = Math.max(1, Math.round(loaded.width * scale));
    const height = Math.max(1, Math.round(loaded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    loaded.draw(ctx, width, height);

    return {
      canvas,
      dataUrl: canvas.toDataURL('image/png'),
    };
  } finally {
    loaded.cleanup();
  }
}

/**
 * Imports one or more photographed/scanned page images via local `hin+eng` OCR,
 * returning structured Tiptap JSON, inferred metadata, and `< 80%` confidence words.
 */
export async function importImages(
  files: Array<File | Blob>,
  options: ImportImagesOptions = {}
): Promise<ParsedImportResult> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }
  if (files.length === 0) {
    throw new Error('Selected file is empty.');
  }
  if (files.length > MAX_IMAGE_PAGES) {
    throw new Error(`Document exceeds the ${MAX_IMAGE_PAGES}-page limit.`);
  }

  const totalPages = files.length;
  const allLines: string[] = [];
  const allOcrWords: OcrReviewWord[] = [];
  const textPages: string[] = [];
  const session = createOcrSession(options.signal);

  try {
    for (let index = 0; index < totalPages; index += 1) {
      if (options.signal?.aborted) {
        throw createAbortError();
      }
      const pageNumber = index + 1;
      const file = files[index];
      const rendered = await renderBlobToHighResCanvas(file);

      if (pageNumber === 1 && rendered && options.onThumbnail) {
        options.onThumbnail(createThumbnailDataUrl(rendered.canvas));
      }

      const ocrResult = await recognizePageWithOcr(
        rendered ? rendered.dataUrl : file,
        pageNumber,
        rendered?.canvas,
        (pageProgress) => {
          options.onProgress?.({
            currentPage: pageNumber,
            totalPages,
            pageProgress,
          });
        },
        options.signal,
        session
      );

      const pageLines = ocrResult.text
        .split(/\r?\n/)
        .map((line) => toNfc(line))
        .filter((line) => line.trim().length > 0);
      allLines.push(...pageLines);
      if (index < totalPages - 1) {
        allLines.push('');
      }
      allOcrWords.push(...ocrResult.ocrWords);
      textPages.push(toNfc(ocrResult.text));
    }
  } finally {
    await session.terminate();
  }

  const blocks = plainLinesToBlocks(allLines);
  const content = buildTiptapFromBlocks(blocks);
  const fullText = toNfc(textPages.join('\n\n'));
  const firstFile = files[0];
  const fallbackName =
    options.filename ?? (firstFile instanceof File ? firstFile.name : undefined);
  const meta = inferDocMeta(fullText, fallbackName);

  return {
    title: meta.title,
    type: meta.type,
    lang: meta.lang,
    content,
    fields: [],
    ocrWords: allOcrWords,
    usedOcr: true,
    usedKrutiDev: false,
    pageCount: totalPages,
  };
}
