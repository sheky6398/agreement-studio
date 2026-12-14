import * as htmlToImage from 'html-to-image';
import { PDFDocument } from 'pdf-lib';
import { ensureDocumentFontsLoaded, getPdfFontEmbedCss } from './fontEmbed';
import { A4_HEIGHT_PT, A4_HEIGHT_PX, A4_WIDTH_PT, A4_WIDTH_PX } from './paginate';

export interface GeneratePdfOptions {
  title?: string;
  author?: string;
  subject?: string;
  onProgress?: (done: number, total: number) => void;
  pixelRatio?: number;
  quality?: number;
}

export interface GeneratedPdfResult {
  blob: Blob;
  bytes: Uint8Array;
  pageCount: number;
  pageDataUrls: string[];
  durationMs: number;
  sizeBytes: number;
}

const DEFAULT_PIXEL_RATIO = 2.5;
const DEFAULT_JPEG_QUALITY = 0.9;

function waitForAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Rasterizes each A4 `.as-a4-page` DOM element at 2.5x using `html-to-image`
 * (preserving browser Devanagari OpenType shaping with pre-embedded Noto fonts)
 * and combines them into a standard A4 PDF via `pdf-lib`.
 */
export async function generatePdfFromPages(
  pageElements: HTMLElement[],
  options: GeneratePdfOptions = {}
): Promise<GeneratedPdfResult> {
  if (pageElements.length === 0) {
    throw new Error('Cannot generate PDF without at least one page element.');
  }

  const startTime = nowMs();
  const pixelRatio = options.pixelRatio ?? DEFAULT_PIXEL_RATIO;
  const quality = options.quality ?? DEFAULT_JPEG_QUALITY;
  const total = pageElements.length;

  await ensureDocumentFontsLoaded();
  const fontEmbedCSS = await getPdfFontEmbedCss();
  await waitForAnimationFrame();

  const pdfDoc = await PDFDocument.create();
  if (options.title) {
    pdfDoc.setTitle(options.title);
  }
  pdfDoc.setAuthor(options.author ?? 'Agreement Studio');
  pdfDoc.setCreator('Agreement Studio');
  pdfDoc.setProducer('Agreement Studio');
  if (options.subject) {
    pdfDoc.setSubject(options.subject);
  }

  const pageDataUrls: string[] = [];
  options.onProgress?.(0, total);

  for (let i = 0; i < total; i++) {
    const pageEl = pageElements[i];
    const dataUrl = await htmlToImage.toJpeg(pageEl, {
      pixelRatio,
      quality,
      backgroundColor: '#FFFFFF',
      width: A4_WIDTH_PX,
      height: A4_HEIGHT_PX,
      fontEmbedCSS: fontEmbedCSS.length > 0 ? fontEmbedCSS : undefined,
      skipAutoScale: true,
      style: {
        transform: 'none',
        margin: '0',
      },
    });

    pageDataUrls.push(dataUrl);
    const embeddedImage = await pdfDoc.embedJpg(dataUrl);
    const pdfPage = pdfDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    pdfPage.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: A4_WIDTH_PT,
      height: A4_HEIGHT_PT,
    });

    options.onProgress?.(i + 1, total);
  }

  const savedBytes = await pdfDoc.save();
  const bytes = new Uint8Array(savedBytes);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const durationMs = Math.max(0, Math.round(nowMs() - startTime));

  return {
    blob,
    bytes,
    pageCount: total,
    pageDataUrls,
    durationMs,
    sizeBytes: bytes.byteLength,
  };
}
