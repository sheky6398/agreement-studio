export {
  DEVANAGARI_UNICODE_RANGE,
  LATIN_UNICODE_RANGE,
  PDF_FONT_SPECS,
  clearFontEmbedCache,
  ensureDocumentFontsLoaded,
  getEmbeddedFontCount,
  getPdfFontEmbedCss,
  type PdfFontFaceSpec,
} from './fontEmbed';

export {
  A4_HEIGHT_PT,
  A4_HEIGHT_PX,
  A4_WIDTH_PT,
  A4_WIDTH_PX,
  FOOTER_RESERVE_PX,
  HEADER_RESERVE_PX,
  estimateBlockHeight,
  formatPageFooter,
  getContentWidthPx,
  getPageAvailableHeightPx,
  mmToPx,
  paginateBlocks,
  paginateBlocksInDom,
  type PaginatedPage,
} from './paginate';

export { PrintLayout, type PrintLayoutProps } from './PrintLayout';

export {
  generatePdfFromPages,
  type GeneratePdfOptions,
  type GeneratedPdfResult,
} from './generatePdf';

export {
  buildPdfFileName,
  clearCachedPdfThumbnails,
  downloadPdfBlob,
  getCachedPdfThumbnails,
  setCachedPdfThumbnails,
  sharePdfFile,
  type SharePdfResult,
} from './sharePdf';
