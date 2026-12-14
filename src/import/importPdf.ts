import * as pdfjsLib from 'pdfjs-dist';
import type {
  DocumentInitParameters,
  PDFDocumentProxy,
  PDFPageProxy,
  TextItem,
  TextMarkedContent,
  TextStyle,
} from 'pdfjs-dist/types/src/display/api';
import { toNfc } from '../lib/normalize';
import type { OcrReviewWord } from '../model/types';
import {
  convertKrutiDevToUnicode,
  estimateKrutiDevConfidence,
  isLikelyKrutiDev,
} from './krutidev';
import { createOcrSession, recognizePageWithOcr, type OcrWorkerSession } from './ocrClient';
import {
  buildTiptapFromBlocks,
  inferDocMeta,
  isClauseStart,
  isSignatureLine,
  plainLinesToBlocks,
} from './structure';
import type { ImportedBlockInput, ImportedTableRow, ParsedImportResult } from './types';

export const MAX_PDF_PAGES = 30;

const PDF_OCR_DPI = 300;
const PDF_POINTS_PER_INCH = 72;
const PDF_OCR_SCALE = PDF_OCR_DPI / PDF_POINTS_PER_INCH;
const PDF_THUMBNAIL_SCALE = 0.7;
const KRUTI_DEV_MIN_CONFIDENCE = 0.72;
const MIN_TEXT_CHARS_PER_PAGE = 20;

const DEVA_CHAR_RE = /[\u0900-\u097F]/;
const DEVA_DEP_START_RE = /^[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963]/;

export interface ImportPdfOptions {
  filename?: string;
  disableWorker?: boolean;
  onThumbnail?: (dataUrl: string) => void;
  onPageProgress?: (info: {
    phase: 'reading' | 'ocr';
    currentPage: number;
    totalPages: number;
    ocrCurrent?: number;
    ocrTotal?: number;
    pageProgress?: number;
  }) => void;
  signal?: AbortSignal;
}

interface PdfLineSegment {
  x: number;
  endX: number;
  text: string;
}

interface PdfReconstructedLine {
  y: number;
  x: number;
  endX: number;
  fontSize: number;
  isBold: boolean;
  segments: PdfLineSegment[];
  text: string;
}

interface PdfPageExtraction {
  pageNumber: number;
  pageWidth: number;
  lines: PdfReconstructedLine[];
  medianFontSize: number;
  plainText: string;
  usedKrutiDev: boolean;
  needsOcr: boolean;
}

function createAbortError(message = 'PDF import cancelled'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function configurePdfWorker(disableWorker: boolean): void {
  if (disableWorker) {
    return;
  }
  if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js';
    }
  }
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read PDF bytes'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read PDF bytes'));
    };
    reader.readAsArrayBuffer(blob);
  });
}

function isTextItem(item: TextItem | TextMarkedContent): item is TextItem {
  return 'str' in item && Array.isArray(item.transform);
}

function getNumericTransform(item: TextItem): { x: number; y: number; scaleY: number } {
  const raw = item.transform as number[];
  const x = typeof raw[4] === 'number' ? raw[4] : 0;
  const y = typeof raw[5] === 'number' ? raw[5] : 0;
  const scaleY = typeof raw[3] === 'number' ? Math.abs(raw[3]) : 0;
  return { x, y, scaleY };
}

function normalizeDevanagariPdfArtifacts(text: string): string {
  // Normalize visually split Devanagari matra pairs (e.g. ा + े -> ो, ा + ै -> ौ)
  // and word-final PDF CMap ई artifacts (इर् -> ई at word boundaries) into Unicode NFC
  return toNfc(
    text
      .replace(/\u093E\u0947/g, '\u094B')
      .replace(/\u093E\u0948/g, '\u094C')
      .replace(/\u0907\u0930\u094D(?=$|[\s।,.;:!?"')\]])/gu, '\u0908')
  );
}

function computeMedian(values: number[], fallback: number): number {
  if (values.length === 0) {
    return fallback;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? fallback;
}

/**
 * Reconstructs clean segment strings from raw pdfjs TextItems on a single horizontal line,
 * stripping synthetic `' '` artifacts emitted around zero-width `\p{Mn}` / halant Devanagari glyphs.
 */
function buildLineSegments(items: TextItem[], fallbackFontSize: number): PdfLineSegment[] {
  const nonEmpty = items.filter((item) => item.str.length > 0);
  if (nonEmpty.length === 0) {
    return [];
  }

  const segments: PdfLineSegment[] = [];
  let currentText = '';
  let currentStartX = getNumericTransform(nonEmpty[0]).x;
  let currentEndX = currentStartX + Math.max(0, nonEmpty[0].width);
  let lastNonSpaceEndX = currentStartX;
  let prevNonSpace: TextItem | null = null;
  let prevNonSpaceX = currentStartX;
  let lastFontSize = Math.max(nonEmpty[0].height || 0, fallbackFontSize);

  const flushSegment = (): void => {
    const cleaned = normalizeDevanagariPdfArtifacts(currentText).trim();
    if (cleaned.length > 0) {
      segments.push({
        x: currentStartX,
        endX: Math.max(currentEndX, currentStartX),
        text: cleaned,
      });
    }
    currentText = '';
    prevNonSpace = null;
  };

  for (let idx = 0; idx < nonEmpty.length; idx += 1) {
    const cur = nonEmpty[idx];
    const { x, scaleY } = getNumericTransform(cur);
    const fontSize = cur.height > 0 ? cur.height : scaleY > 0 ? scaleY : lastFontSize;
    lastFontSize = fontSize;
    const width = Math.max(0, cur.width);
    const tabThreshold = Math.max(fontSize * 2.5, 22);

    if (/^\s+$/.test(cur.str)) {
      const prev = idx > 0 ? nonEmpty[idx - 1] : undefined;
      const next = idx + 1 < nonEmpty.length ? nonEmpty[idx + 1] : undefined;
      const next2 = idx + 2 < nonEmpty.length ? nonEmpty[idx + 2] : undefined;

      if (!prev || !next) {
        continue;
      }

      const nextX = getNumericTransform(next).x;
      const prevPos = getNumericTransform(prev);
      const prevRight = prevPos.x + Math.max(0, prev.width);
      const effectiveNextLeft =
        next2 && next2.str.startsWith('\u093F')
          ? Math.min(nextX, getNumericTransform(next2).x)
          : nextX;
      const visualGap = effectiveNextLeft - prevRight;

      if (width > tabThreshold || visualGap > tabThreshold) {
        flushSegment();
        currentStartX = effectiveNextLeft;
        currentEndX = effectiveNextLeft;
        continue;
      }

      const isDevaRephEnd = prev.str.endsWith('\u0930\u094D');
      const isSynthZeroWidth =
        prev.width === 0 && DEVA_CHAR_RE.test(prev.str) && !isDevaRephEnd;
      const isHalantJoin =
        !isDevaRephEnd &&
        DEVA_CHAR_RE.test(next.str) &&
        (prev.str.endsWith('\u094D') ||
          (prev.str.includes('\u094D') && visualGap < fontSize * 0.72));
      const isDependentMarkNext = DEVA_DEP_START_RE.test(next.str);
      const isPreBaseI =
        next2 !== undefined &&
        next2.str.startsWith('\u093F') &&
        getNumericTransform(next2).x - prevRight < 1.8;

      if (isSynthZeroWidth || isHalantJoin || isDependentMarkNext || isPreBaseI) {
        continue;
      }

      if (currentText.length > 0 && !currentText.endsWith(' ')) {
        currentText += ' ';
      }
      currentEndX = Math.max(currentEndX, x + width);
      continue;
    }

    // Standalone Devanagari reph (`र्`) is positioned visually over the following syllable
    if (cur.str === '\u0930\u094D' && currentText.length > 0) {
      const gapToReph = x - lastNonSpaceEndX;
      if (gapToReph > tabThreshold) {
        flushSegment();
        currentStartX = x;
        currentEndX = x + width;
      }
      currentText += cur.str;
      prevNonSpace = cur;
      prevNonSpaceX = x;
      continue;
    }

    const nextItem = idx + 1 < nonEmpty.length ? nonEmpty[idx + 1] : undefined;
    const effectiveCurLeft =
      nextItem && nextItem.str.startsWith('\u093F')
        ? Math.min(x, getNumericTransform(nextItem).x)
        : x;

    if (currentText.length === 0) {
      currentStartX = effectiveCurLeft;
      currentEndX = Math.max(effectiveCurLeft, x + width);
      lastNonSpaceEndX = x + width;
    } else {
      const gap = effectiveCurLeft - lastNonSpaceEndX;
      if (gap > tabThreshold || x < lastNonSpaceEndX - fontSize * 3) {
        flushSegment();
        currentStartX = effectiveCurLeft;
        currentEndX = Math.max(effectiveCurLeft, x + width);
        lastNonSpaceEndX = x + width;
      } else {
        const prevIsRephEnd = prevNonSpace?.str.endsWith('\u0930\u094D') ?? false;
        const prevEndsHalant =
          prevNonSpace !== null &&
          !prevIsRephEnd &&
          prevNonSpace.str.endsWith('\u094D') &&
          DEVA_CHAR_RE.test(cur.str);

        let effectivePrevEnd = lastNonSpaceEndX;
        if (
          prevNonSpace !== null &&
          !prevIsRephEnd &&
          DEVA_CHAR_RE.test(prevNonSpace.str) &&
          DEVA_CHAR_RE.test(cur.str)
        ) {
          if (prevNonSpace.width === 0) {
            effectivePrevEnd = Math.max(
              lastNonSpaceEndX,
              prevNonSpaceX + fontSize * 0.65
            );
          } else if (prevNonSpace.str.includes('\u094D')) {
            effectivePrevEnd = Math.max(
              lastNonSpaceEndX,
              lastNonSpaceEndX + fontSize * 0.52
            );
          }
        }

        const adjustedGap = effectiveCurLeft - effectivePrevEnd;
        if (
          !prevEndsHalant &&
          adjustedGap > fontSize * 0.28 &&
          !currentText.endsWith(' ') &&
          !DEVA_DEP_START_RE.test(cur.str) &&
          !cur.str.startsWith(' ')
        ) {
          currentText += ' ';
        }
      }
    }

    currentText += cur.str;
    lastNonSpaceEndX =
      width === 0 ? Math.max(lastNonSpaceEndX, x) : Math.max(lastNonSpaceEndX, x + width);
    currentEndX = Math.max(currentEndX, lastNonSpaceEndX);
    prevNonSpace = cur;
    prevNonSpaceX = x;
  }

  flushSegment();
  return segments;
}

function isFontBold(style: TextStyle | undefined, fontName: string): boolean {
  const combined = `${style?.fontFamily ?? ''} ${fontName}`.toLowerCase();
  return combined.includes('bold') || combined.includes('black') || combined.includes('heavy');
}

function extractLinesFromTextContent(
  items: Array<TextItem | TextMarkedContent>,
  styles: Record<string, TextStyle>
): { lines: PdfReconstructedLine[]; medianFontSize: number; fontNames: string[] } {
  const textItems = items.filter(isTextItem);
  const fontSizes: number[] = [];
  const fontNameSet = new Set<string>();

  for (const item of textItems) {
    const { scaleY } = getNumericTransform(item);
    const size = item.height > 0 ? item.height : scaleY;
    if (size > 0 && item.str.trim().length > 0) {
      fontSizes.push(size);
    }
    if (item.fontName) {
      fontNameSet.add(item.fontName);
      const style = styles[item.fontName];
      if (style?.fontFamily) {
        fontNameSet.add(style.fontFamily);
      }
    }
  }

  const medianFontSize = computeMedian(fontSizes, 12);

  interface RawLineGroup {
    y: number;
    items: TextItem[];
  }

  const groups: RawLineGroup[] = [];
  for (const item of textItems) {
    if (item.str.length === 0) {
      continue;
    }
    const { y } = getNumericTransform(item);
    let target = groups.find((group) => Math.abs(group.y - y) <= 2);
    if (!target) {
      target = { y, items: [] };
      groups.push(target);
    }
    target.items.push(item);
  }

  // Top-to-bottom in PDF coordinate space (higher Y first)
  groups.sort((a, b) => b.y - a.y);

  const lines: PdfReconstructedLine[] = [];
  for (const group of groups) {
    const segments = buildLineSegments(group.items, medianFontSize);
    if (segments.length === 0) {
      continue;
    }

    const segmentJoiner = segments.some((seg) => isSignatureLine(seg.text)) ? '  ' : ' ';
    const lineText = normalizeDevanagariPdfArtifacts(
      segments.map((seg) => seg.text).join(segmentJoiner)
    ).trim();
    if (lineText.length === 0) {
      continue;
    }

    const itemSizes: number[] = [];
    let boldCount = 0;
    let nonSpaceCount = 0;
    for (const item of group.items) {
      if (item.str.trim().length === 0) {
        continue;
      }
      nonSpaceCount += 1;
      const { scaleY } = getNumericTransform(item);
      const size = item.height > 0 ? item.height : scaleY;
      if (size > 0) {
        itemSizes.push(size);
      }
      if (isFontBold(styles[item.fontName], item.fontName)) {
        boldCount += 1;
      }
    }

    const lineFontSize = computeMedian(itemSizes, medianFontSize);
    const firstSeg = segments[0];
    const lastSeg = segments[segments.length - 1];

    lines.push({
      y: group.y,
      x: firstSeg.x,
      endX: lastSeg.endX,
      fontSize: lineFontSize,
      isBold: nonSpaceCount > 0 && boldCount >= Math.ceil(nonSpaceCount / 2),
      segments,
      text: lineText,
    });
  }

  return {
    lines,
    medianFontSize,
    fontNames: Array.from(fontNameSet),
  };
}

function isAlignedTableRowPair(a: PdfReconstructedLine, b: PdfReconstructedLine): boolean {
  if (a.segments.length < 2 || b.segments.length < 2) {
    return false;
  }
  if (a.segments.length !== b.segments.length) {
    return false;
  }
  if (isSignatureLine(a.text) || isSignatureLine(b.text)) {
    return false;
  }
  if (isClauseStart(a.text).isClause || isClauseStart(b.text).isClause) {
    return false;
  }
  for (let col = 1; col < a.segments.length; col += 1) {
    if (Math.abs(a.segments[col].x - b.segments[col].x) > 16) {
      return false;
    }
  }
  return true;
}

function detectAlignment(
  line: PdfReconstructedLine,
  pageWidth: number,
  leftMarginX: number
): 'left' | 'center' | 'right' | 'justify' {
  if (pageWidth <= 0) {
    return 'left';
  }
  const lineMid = (line.x + line.endX) / 2;
  const pageMid = pageWidth / 2;
  if (
    Math.abs(lineMid - pageMid) <= pageWidth * 0.08 &&
    line.x > leftMarginX + pageWidth * 0.08
  ) {
    return 'center';
  }
  return 'left';
}

function isHeadingLine(
  line: PdfReconstructedLine,
  medianFontSize: number,
  align: 'left' | 'center' | 'right' | 'justify'
): boolean {
  if (line.segments.length > 1) {
    return false;
  }
  if (isClauseStart(line.text).isClause || isSignatureLine(line.text)) {
    return false;
  }
  if (line.fontSize >= medianFontSize * 1.18 && line.text.length <= 120) {
    return true;
  }
  if (line.isBold && line.text.length <= 80 && !line.text.endsWith('।') && !line.text.endsWith('.')) {
    return true;
  }
  if (
    align === 'center' &&
    line.text.length <= 60 &&
    !line.text.endsWith('।') &&
    !line.text.endsWith('.')
  ) {
    return true;
  }
  return false;
}

function pageLinesToBlocks(
  lines: PdfReconstructedLine[],
  pageWidth: number,
  medianFontSize: number
): ImportedBlockInput[] {
  if (lines.length === 0) {
    return [];
  }

  const leftMarginX = lines.reduce(
    (min, line) => Math.min(min, line.x),
    lines[0]?.x ?? 0
  );
  const blocks: ImportedBlockInput[] = [];
  let paragraphLines: string[] = [];
  let prevLine: PdfReconstructedLine | null = null;

  const flushParagraph = (): void => {
    if (paragraphLines.length === 0) {
      return;
    }
    blocks.push({
      kind: 'paragraph',
      text: toNfc(paragraphLines.join(' ').replace(/\s+/g, ' ').trim()),
    });
    paragraphLines = [];
  };

  let idx = 0;
  while (idx < lines.length) {
    const line = lines[idx];

    // Check if this line starts an aligned multi-row table (>= 2 consecutive aligned rows)
    if (idx + 1 < lines.length && isAlignedTableRowPair(line, lines[idx + 1])) {
      flushParagraph();
      const tableRows: ImportedTableRow[] = [];
      let endIdx = idx;
      while (endIdx < lines.length) {
        const cur = lines[endIdx];
        if (endIdx === idx || isAlignedTableRowPair(lines[idx], cur)) {
          tableRows.push({
            cells: cur.segments.map((seg) => toNfc(seg.text)),
          });
          endIdx += 1;
        } else {
          break;
        }
      }
      blocks.push({
        kind: 'table',
        rows: tableRows,
      });
      prevLine = lines[endIdx - 1];
      idx = endIdx;
      continue;
    }

    const align = detectAlignment(line, pageWidth, leftMarginX);
    if (isHeadingLine(line, medianFontSize, align)) {
      flushParagraph();
      blocks.push({
        kind: 'heading',
        level: line.fontSize >= medianFontSize * 1.4 ? 1 : 2,
        align,
        text: toNfc(line.text),
      });
      prevLine = line;
      idx += 1;
      continue;
    }

    const clauseCheck = isClauseStart(line.text);
    const sigLine = isSignatureLine(line.text);
    if (sigLine) {
      flushParagraph();
      blocks.push({
        kind: 'paragraph',
        text: toNfc(line.text.trim()),
      });
      prevLine = line;
      idx += 1;
      continue;
    }

    let startNewParagraph = paragraphLines.length === 0 || clauseCheck.isClause;

    if (!startNewParagraph && prevLine) {
      const yGap = prevLine.y - line.y;
      const expectedLineHeight = Math.max(prevLine.fontSize, medianFontSize) * 1.5;
      const indentDelta = Math.abs(line.x - prevLine.x);
      if (yGap > expectedLineHeight * 1.4 || indentDelta > medianFontSize * 1.5) {
        startNewParagraph = true;
      } else if (isSignatureLine(prevLine.text)) {
        startNewParagraph = true;
      }
    }

    if (startNewParagraph) {
      flushParagraph();
    }

    paragraphLines.push(line.text);
    prevLine = line;
    idx += 1;
  }

  flushParagraph();
  return blocks;
}

async function renderPdfPageToCanvas(
  page: PDFPageProxy,
  scale: number
): Promise<{ canvas: HTMLCanvasElement; dataUrl: string } | null> {
  if (typeof document === 'undefined') {
    return null;
  }
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }

  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: context,
    viewport,
  }).promise;

  return {
    canvas,
    dataUrl: canvas.toDataURL('image/png'),
  };
}

/**
 * Imports a text or scanned PDF (max 30 pages) into structured Tiptap JSON.
 * Reconstructs Devanagari glyphs cleanly, converts Kruti Dev legacy text, and falls back
 * to 300 DPI local `hin+eng` OCR for scanned or low-confidence pages.
 */
export async function importPdf(
  file: File | Blob,
  options: ImportPdfOptions = {}
): Promise<ParsedImportResult> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const disableWorker = options.disableWorker ?? typeof Worker === 'undefined';
  configurePdfWorker(disableWorker);

  const bytes = await readBlobBytes(file);
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const initParams: DocumentInitParameters & { disableWorker?: boolean } = {
    data: bytes,
    verbosity: 0,
    useWorkerFetch: false,
    ...(disableWorker ? { disableWorker: true } : {}),
  };

  const loadingTask = pdfjsLib.getDocument(initParams);
  const pdfDoc: PDFDocumentProxy = await loadingTask.promise;

  try {
    if (pdfDoc.numPages > MAX_PDF_PAGES) {
      throw new Error(`Document exceeds the ${MAX_PDF_PAGES}-page limit.`);
    }

    const totalPages = pdfDoc.numPages;
    const pageExtractions: PdfPageExtraction[] = [];

    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      if (options.signal?.aborted) {
        throw createAbortError();
      }
      options.onPageProgress?.({
        phase: 'reading',
        currentPage: pageNumber,
        totalPages,
      });

      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });

      if (pageNumber === 1 && options.onThumbnail) {
        const thumb = await renderPdfPageToCanvas(page, PDF_THUMBNAIL_SCALE);
        if (thumb) {
          options.onThumbnail(thumb.dataUrl);
        }
      }

      const textContent = await page.getTextContent();
      const { lines, medianFontSize, fontNames } = extractLinesFromTextContent(
        textContent.items,
        textContent.styles
      );

      let workingLines = lines;
      let plainText = workingLines.map((line) => line.text).join('\n');
      let usedKrutiDev = false;

      if (isLikelyKrutiDev(plainText, fontNames)) {
        usedKrutiDev = true;
        workingLines = workingLines.map((line) => {
          const convertedSegments = line.segments.map((seg) => ({
            ...seg,
            text: toNfc(convertKrutiDevToUnicode(seg.text)),
          }));
          return {
            ...line,
            segments: convertedSegments,
            text: toNfc(convertedSegments.map((seg) => seg.text).join(' ')),
          };
        });
        plainText = workingLines.map((line) => line.text).join('\n');
      }

      const nonWhitespaceCount = plainText.replace(/\s+/g, '').length;
      const krutiLowConfidence =
        usedKrutiDev && estimateKrutiDevConfidence(plainText) < KRUTI_DEV_MIN_CONFIDENCE;
      const needsOcr = nonWhitespaceCount < MIN_TEXT_CHARS_PER_PAGE || krutiLowConfidence;

      pageExtractions.push({
        pageNumber,
        pageWidth: viewport.width,
        lines: workingLines,
        medianFontSize,
        plainText,
        usedKrutiDev,
        needsOcr,
      });
    }

    const ocrPages = pageExtractions.filter((page) => page.needsOcr);
    const allBlocks: ImportedBlockInput[] = [];
    const allOcrWords: OcrReviewWord[] = [];
    const plainTextPages: string[] = [];
    let usedOcr = false;
    let usedKrutiDev = false;
    let ocrSession: OcrWorkerSession | null = null;

    if (ocrPages.length > 0) {
      ocrSession = createOcrSession(options.signal);
    }

    try {
      let ocrIndex = 0;
      for (const extraction of pageExtractions) {
        if (options.signal?.aborted) {
          throw createAbortError();
        }

        if (extraction.needsOcr) {
          usedOcr = true;
          ocrIndex += 1;
          const page = await pdfDoc.getPage(extraction.pageNumber);
          const rendered = await renderPdfPageToCanvas(page, PDF_OCR_SCALE);
          if (!rendered) {
            throw new Error('Canvas rendering is unavailable for scanned PDF OCR.');
          }

          const currentOcrIndex = ocrIndex;
          const ocrResult = await recognizePageWithOcr(
            rendered.dataUrl,
            extraction.pageNumber,
            rendered.canvas,
            (progress) => {
              options.onPageProgress?.({
                phase: 'ocr',
                currentPage: extraction.pageNumber,
                totalPages,
                ocrCurrent: currentOcrIndex,
                ocrTotal: ocrPages.length,
                pageProgress: progress,
              });
            },
            options.signal,
            ocrSession ?? undefined
          );

          const pageOcrLines = ocrResult.text
            .split(/\r?\n/)
            .map((line) => toNfc(line))
            .filter((line) => line.trim().length > 0);
          allBlocks.push(...plainLinesToBlocks(pageOcrLines));
          allOcrWords.push(...ocrResult.ocrWords);
          plainTextPages.push(toNfc(ocrResult.text));
        } else {
          if (extraction.usedKrutiDev) {
            usedKrutiDev = true;
          }
          allBlocks.push(
            ...pageLinesToBlocks(
              extraction.lines,
              extraction.pageWidth,
              extraction.medianFontSize
            )
          );
          plainTextPages.push(toNfc(extraction.plainText));
        }
      }
    } finally {
      if (ocrSession) {
        await ocrSession.terminate();
      }
    }

    const fullText = toNfc(plainTextPages.join('\n\n'));
    const content = buildTiptapFromBlocks(allBlocks);
    const meta = inferDocMeta(fullText, options.filename);

    return {
      title: meta.title,
      type: meta.type,
      lang: meta.lang,
      content,
      fields: [],
      ocrWords: allOcrWords,
      usedOcr,
      usedKrutiDev,
      pageCount: totalPages,
    };
  } finally {
    await pdfDoc.destroy();
  }
}
