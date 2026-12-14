import { toDevanagariDigits } from '../lib/numbering';
import type { RenderedBlock } from '../model/docToHtml';
import type { NumberingStyle, PageSettings } from '../model/types';

export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;
export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

const PX_PER_INCH = 96;
const MM_PER_INCH = 25.4;
const PT_TO_PX = PX_PER_INCH / 72;

export const HEADER_RESERVE_PX = 30;
export const FOOTER_RESERVE_PX = 34;

export interface PaginatedPage {
  pageNumber: number;
  totalPages: number;
  blocks: RenderedBlock[];
  contentHeightPx: number;
  availableHeightPx: number;
  stampPaperGapPx: number;
}

export function mmToPx(mm: number): number {
  return (mm * PX_PER_INCH) / MM_PER_INCH;
}

export function getContentWidthPx(settings: PageSettings): number {
  const leftPx = mmToPx(settings.marginMm.left);
  const rightPx = mmToPx(settings.marginMm.right);
  return Math.max(120, A4_WIDTH_PX - leftPx - rightPx);
}

export function getPageAvailableHeightPx(settings: PageSettings, pageIndex: number): number {
  const topPx = mmToPx(settings.marginMm.top);
  const bottomPx = mmToPx(settings.marginMm.bottom);
  const headerPx = settings.header && settings.header.trim().length > 0 ? HEADER_RESERVE_PX : 0;
  const stampGapPx = pageIndex === 0 ? mmToPx(Math.max(0, settings.stampPaperTopGapMm ?? 0)) : 0;
  return Math.max(80, A4_HEIGHT_PX - topPx - bottomPx - headerPx - FOOTER_RESERVE_PX - stampGapPx);
}

export function formatPageFooter(
  template: string | undefined,
  pageNum: number,
  totalPages: number,
  numbering: NumberingStyle
): string {
  const effectiveTemplate =
    template && template.trim().length > 0
      ? template
      : numbering === 'devanagari'
        ? 'पृष्ठ {n} / {total}'
        : 'Page {n} of {total}';

  const pageStr = numbering === 'devanagari' ? toDevanagariDigits(pageNum) : String(pageNum);
  const totalStr = numbering === 'devanagari' ? toDevanagariDigits(totalPages) : String(totalPages);

  return effectiveTemplate.replace(/\{n\}/g, pageStr).replace(/\{total\}/g, totalStr);
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function estimateLinesForText(text: string, widthPx: number, fontSizePx: number, avgCharRatio = 0.54): number {
  const charsPerLine = Math.max(14, Math.floor(widthPx / (fontSizePx * avgCharRatio)));
  const rawSegments = text
    .split('\n')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  if (rawSegments.length === 0) {
    return 1;
  }

  let totalLines = 0;
  for (const segment of rawSegments) {
    totalLines += Math.max(1, Math.ceil(segment.length / charsPerLine));
  }
  return totalLines;
}

/**
 * Pure-JS fallback height estimator used in non-layout environments (e.g. jsdom unit tests)
 * when real DOM bounding-rect measurement returns 0.
 */
export function estimateBlockHeight(
  block: RenderedBlock,
  contentWidthPx: number,
  fontSizePt: number
): number {
  const baseFontPx = Math.max(10, fontSizePt) * PT_TO_PX;
  const lineHeightPx = baseFontPx * 1.7;

  if (block.kind === 'heading') {
    const isH1 = /<h1\b/i.test(block.html);
    const isH2 = /<h2\b/i.test(block.html);
    const scale = isH1 ? 1.38 : isH2 ? 1.12 : 1.04;
    const headingFontPx = baseFontPx * scale;
    const text = stripHtmlToText(block.html);
    const lines = estimateLinesForText(text, contentWidthPx, headingFontPx, 0.58);
    return Math.ceil(lines * headingFontPx * 1.48 + 10);
  }

  if (block.kind === 'table') {
    const rowMatches = block.html.match(/<tr\b[\s\S]*?<\/tr>/gi);
    const rows = rowMatches && rowMatches.length > 0 ? rowMatches : [block.html];
    let tableHeight = 14;
    for (const rowHtml of rows) {
      const cellMatches = rowHtml.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi);
      const cells = cellMatches && cellMatches.length > 0 ? cellMatches : [rowHtml];
      const cellWidthPx = Math.max(80, contentWidthPx / cells.length - 20);
      let maxLines = 1;
      for (const cellHtml of cells) {
        const cellText = stripHtmlToText(cellHtml);
        const cellLines = estimateLinesForText(cellText, cellWidthPx, baseFontPx * 0.96, 0.56);
        if (cellLines > maxLines) {
          maxLines = cellLines;
        }
      }
      tableHeight += Math.ceil(maxLines * baseFontPx * 0.96 * 1.55 + 15);
    }
    return tableHeight;
  }

  if (block.kind === 'signatureBlock') {
    const witnessMatches = block.html.match(/साक्षी|witness/gi);
    const witnessCount = Math.max(2, witnessMatches ? witnessMatches.length : 2);
    return 18 + 64 + 24 + witnessCount * Math.ceil(baseFontPx * 1.6 + 10) + 12;
  }

  const text = stripHtmlToText(block.html);
  const effectiveWidth =
    block.kind === 'clause' ? Math.max(100, contentWidthPx - 32) : contentWidthPx;
  const lines = estimateLinesForText(text, effectiveWidth, baseFontPx, 0.54);
  return Math.ceil(lines * lineHeightPx + 8);
}

function splitTableBlockByRows(
  block: RenderedBlock,
  maxFirstPageHeightPx: number,
  maxFullPageHeightPx: number,
  contentWidthPx: number,
  fontSizePt: number
): RenderedBlock[] {
  const trMatches = block.html.match(/<tr\b[\s\S]*?<\/tr>/gi);
  if (!trMatches || trMatches.length <= 1) {
    return [block];
  }

  const tableStartMatch = block.html.match(/^[\s\S]*?<table\b[^>]*>(?:\s*<tbody\b[^>]*>)?/i);
  const tableEndMatch = block.html.match(/(?:<\/tbody>\s*)?<\/table>[\s\S]*$/i);
  const prefix = tableStartMatch ? tableStartMatch[0] : '<table><tbody>';
  const suffix = tableEndMatch ? tableEndMatch[0] : '</tbody></table>';

  const rowHeights = trMatches.map((rowHtml) =>
    estimateBlockHeight(
      { id: `${block.id}-row`, kind: 'table', html: `${prefix}${rowHtml}${suffix}` },
      contentWidthPx,
      fontSizePt
    )
  );

  const chunks: RenderedBlock[] = [];
  let currentRows: string[] = [];
  let currentHeight = 14;
  let limit = maxFirstPageHeightPx;

  for (let i = 0; i < trMatches.length; i++) {
    const rowHtml = trMatches[i];
    const rowHeight = Math.max(24, (rowHeights[i] ?? 40) - 14);
    if (currentRows.length > 0 && currentHeight + rowHeight > limit) {
      chunks.push({
        id: `${block.id}__part_${chunks.length + 1}`,
        kind: 'table',
        html: `${prefix}${currentRows.join('')}${suffix}`,
      });
      currentRows = [rowHtml];
      currentHeight = 14 + rowHeight;
      limit = maxFullPageHeightPx;
    } else {
      currentRows.push(rowHtml);
      currentHeight += rowHeight;
    }
  }

  if (currentRows.length > 0) {
    chunks.push({
      id: chunks.length === 0 ? block.id : `${block.id}__part_${chunks.length + 1}`,
      kind: 'table',
      html: `${prefix}${currentRows.join('')}${suffix}`,
    });
  }

  return chunks;
}

function createEmptyPage(settings: PageSettings, pageIndex: number): PaginatedPage {
  return {
    pageNumber: pageIndex + 1,
    totalPages: 1,
    blocks: [],
    contentHeightPx: 0,
    availableHeightPx: getPageAvailableHeightPx(settings, pageIndex),
    stampPaperGapPx: pageIndex === 0 ? mmToPx(Math.max(0, settings.stampPaperTopGapMm ?? 0)) : 0,
  };
}

/**
 * Paginates rendered blocks into A4 pages using provided DOM measurements when available
 * or `estimateBlockHeight` fallback otherwise.
 * - Never emits blank pages for non-empty documents
 * - Keeps headings (`keepWithNext`) together with the next block / at least 2 lines
 * - Never splits signature blocks (`unbreakable` or `signatureBlock`) or table rows
 * - Respects `stampPaperTopGapMm` on page 1 only
 */
export function paginateBlocks(
  blocks: RenderedBlock[],
  settings: PageSettings,
  measuredHeights?: ReadonlyMap<string, number>
): PaginatedPage[] {
  if (blocks.length === 0) {
    return [createEmptyPage(settings, 0)];
  }

  const contentWidthPx = getContentWidthPx(settings);
  const baseFontPx = Math.max(10, settings.fontSizePt) * PT_TO_PX;
  const twoLinesMinPx = Math.ceil(baseFontPx * 1.7 * 2 + 8);
  const fullPageHeightPx = getPageAvailableHeightPx(settings, 1);

  const getHeight = (block: RenderedBlock): number => {
    const measured = measuredHeights?.get(block.id);
    if (measured !== undefined && measured > 0) {
      return measured;
    }
    return estimateBlockHeight(block, contentWidthPx, settings.fontSizePt);
  };

  const pages: PaginatedPage[] = [];
  let currentPage = createEmptyPage(settings, 0);

  const pushCurrentPage = (): void => {
    if (currentPage.blocks.length > 0) {
      pages.push(currentPage);
      currentPage = createEmptyPage(settings, pages.length);
    }
  };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const blockHeight = getHeight(block);
    const isUnbreakable = Boolean(block.unbreakable) || block.kind === 'signatureBlock';
    const nextBlock = i + 1 < blocks.length ? blocks[i + 1] : undefined;

    if (block.keepWithNext && nextBlock && currentPage.blocks.length > 0) {
      const nextHeight = getHeight(nextBlock);
      const requiredWithNext = blockHeight + Math.min(nextHeight, twoLinesMinPx);
      const combinedFitsNextPage = blockHeight + Math.min(nextHeight, twoLinesMinPx) <= fullPageHeightPx;
      if (
        currentPage.contentHeightPx + requiredWithNext > currentPage.availableHeightPx &&
        combinedFitsNextPage
      ) {
        pushCurrentPage();
      }
    }

    const remainingHeight = currentPage.availableHeightPx - currentPage.contentHeightPx;

    if (
      block.kind === 'table' &&
      !isUnbreakable &&
      blockHeight > currentPage.availableHeightPx
    ) {
      const targetHeight =
        currentPage.blocks.length === 0 || remainingHeight >= 90 ? remainingHeight : fullPageHeightPx;
      if (currentPage.blocks.length > 0 && remainingHeight < 90) {
        pushCurrentPage();
      }
      const chunks = splitTableBlockByRows(
        block,
        targetHeight,
        fullPageHeightPx,
        contentWidthPx,
        settings.fontSizePt
      );
      for (const chunk of chunks) {
        const chunkHeight = estimateBlockHeight(chunk, contentWidthPx, settings.fontSizePt);
        if (
          currentPage.blocks.length > 0 &&
          currentPage.contentHeightPx + chunkHeight > currentPage.availableHeightPx
        ) {
          pushCurrentPage();
        }
        currentPage.blocks.push(chunk);
        currentPage.contentHeightPx += chunkHeight;
      }
      continue;
    }

    if (currentPage.blocks.length > 0 && currentPage.contentHeightPx + blockHeight > currentPage.availableHeightPx) {
      pushCurrentPage();
    }

    currentPage.blocks.push(block);
    currentPage.contentHeightPx += blockHeight;
  }

  if (currentPage.blocks.length > 0) {
    pages.push(currentPage);
  }

  const totalPages = pages.length;
  for (let idx = 0; idx < totalPages; idx++) {
    pages[idx].pageNumber = idx + 1;
    pages[idx].totalPages = totalPages;
  }

  return pages;
}

/**
 * Measures each block's exact rendered pixel height inside a hidden off-screen
 * container at exact A4 content width (`794px - leftMargin - rightMargin`) with
 * identical typography CSS, then paginates without clipping or splitting lines.
 */
export function paginateBlocksInDom(blocks: RenderedBlock[], settings: PageSettings): PaginatedPage[] {
  if (typeof document === 'undefined' || !document.body || blocks.length === 0) {
    return paginateBlocks(blocks, settings);
  }

  const contentWidthPx = getContentWidthPx(settings);
  const host = document.createElement('div');
  host.className = 'as-a4-measure-host';
  host.style.width = `${contentWidthPx}px`;
  host.style.setProperty('--doc-font-size-pt', String(settings.fontSizePt));

  const body = document.createElement('div');
  body.className = 'as-a4-measure-body';
  host.appendChild(body);

  const elementByBlockId: Array<{ id: string; el: HTMLDivElement }> = [];
  for (const block of blocks) {
    const blockEl = document.createElement('div');
    blockEl.className = `as-doc-block as-doc-block--${block.kind}`;
    blockEl.setAttribute('data-block-id', block.id);
    blockEl.setAttribute('data-block-kind', block.kind);
    blockEl.innerHTML = block.html;
    body.appendChild(blockEl);
    elementByBlockId.push({ id: block.id, el: blockEl });
  }

  const measuredHeights = new Map<string, number>();
  document.body.appendChild(host);
  try {
    for (const item of elementByBlockId) {
      const rect = item.el.getBoundingClientRect();
      const measured = rect.height > 0 ? rect.height : item.el.offsetHeight;
      if (measured > 0) {
        measuredHeights.set(item.id, Math.ceil(measured));
      }
    }
  } finally {
    host.remove();
  }

  return paginateBlocks(blocks, settings, measuredHeights);
}
