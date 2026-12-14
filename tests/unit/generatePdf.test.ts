import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import * as htmlToImage from 'html-to-image';
import { PdfTestPage } from '../../src/features/pdf/PdfTestPage';
import {
  clearFontEmbedCache,
  getEmbeddedFontCount,
  getPdfFontEmbedCss,
} from '../../src/pdf/fontEmbed';
import { generatePdfFromPages } from '../../src/pdf/generatePdf';
import { A4_HEIGHT_PT, A4_HEIGHT_PX, A4_WIDTH_PT, A4_WIDTH_PX } from '../../src/pdf/paginate';

// Valid 2x2 white JFIF baseline JPEG so pdf-lib's embedJpg parses real SOF headers
const TINY_VALID_JPEG_DATA_URL =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';

vi.mock('html-to-image', () => ({
  toJpeg: vi.fn(),
}));

describe('generatePdfFromPages and fontEmbed', () => {
  beforeEach(() => {
    clearFontEmbedCache();
    vi.restoreAllMocks();
    vi.mocked(htmlToImage.toJpeg).mockReset();
    vi.mocked(htmlToImage.toJpeg).mockResolvedValue(TINY_VALID_JPEG_DATA_URL);
  });

  it('caches fetched woff2 @font-face CSS across calls and falls back safely on fetch error', async () => {
    const fetchMock = vi.fn<
      [input: RequestInfo | URL, init?: RequestInit],
      Promise<Pick<Response, 'ok' | 'arrayBuffer'>>
    >().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([0, 1, 2, 3]).buffer,
    });
    vi.stubGlobal('fetch', fetchMock);

    const firstCss = await getPdfFontEmbedCss();
    expect(firstCss).toContain("font-family: 'Noto Sans Devanagari'");
    expect(firstCss).toContain("font-family: 'Noto Sans'");
    expect(firstCss).toContain('data:font/woff2;base64,');
    expect(getEmbeddedFontCount()).toBe(9);
    expect(fetchMock).toHaveBeenCalledTimes(9);

    const secondCss = await getPdfFontEmbedCss();
    expect(secondCss).toBe(firstCss);
    expect(fetchMock).toHaveBeenCalledTimes(9);

    clearFontEmbedCache();
    fetchMock.mockRejectedValue(new Error('Network unavailable'));
    const fallbackCss = await getPdfFontEmbedCss();
    expect(fallbackCss).toBe('');
    expect(getEmbeddedFontCount()).toBe(0);

    vi.unstubAllGlobals();
  });

  it('rejects cleanly when no page elements are provided', async () => {
    await expect(generatePdfFromPages([])).rejects.toThrow(/at least one page element/i);
  });

  it('embeds rasterized A4 JPEG pages into a valid pdf-lib PDFDocument with metadata and progress', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('No network in unit test'))
    );

    const page1 = document.createElement('section');
    const page2 = document.createElement('section');
    const progressCalls: Array<[number, number]> = [];

    const result = await generatePdfFromPages([page1, page2], {
      title: 'किरायानामा - Test',
      author: 'Agreement Studio',
      onProgress: (done, total) => progressCalls.push([done, total]),
    });

    expect(vi.mocked(htmlToImage.toJpeg)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(htmlToImage.toJpeg)).toHaveBeenNthCalledWith(
      1,
      page1,
      expect.objectContaining({
        pixelRatio: 2.5,
        quality: 0.9,
        backgroundColor: '#FFFFFF',
        width: A4_WIDTH_PX,
        height: A4_HEIGHT_PX,
        skipAutoScale: true,
        style: { transform: 'none', margin: '0' },
      })
    );

    expect(progressCalls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);

    expect(result.pageCount).toBe(2);
    expect(result.pageDataUrls).toHaveLength(2);
    expect(result.blob.type).toBe('application/pdf');
    expect(result.sizeBytes).toBe(result.bytes.byteLength);
    expect(result.bytes.byteLength).toBeGreaterThan(200);

    const loaded = await PDFDocument.load(result.bytes);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getTitle()).toBe('किरायानामा - Test');
    expect(loaded.getAuthor()).toBe('Agreement Studio');

    const loadedPage1 = loaded.getPage(0);
    const { width, height } = loadedPage1.getSize();
    expect(width).toBeCloseTo(A4_WIDTH_PT, 2);
    expect(height).toBeCloseTo(A4_HEIGHT_PT, 2);

    vi.unstubAllGlobals();
  });

  it('renders PdfTestPage with Section 7 Hindi sample, conjuncts, numbering toggle, and generates PDF', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('No network in unit test'))
    );

    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/dev/pdf-test'] },
        React.createElement(PdfTestPage)
      )
    );

    expect(screen.getByText(/Hindi A4 PDF Engine Test/i)).toBeInTheDocument();
    expect(screen.getAllByText(/किरायानामा/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/सुरक्षा/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ब्राह्मण/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Page 1 of 2')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /Devanagari/i }));
    expect(screen.getAllByText('पृष्ठ १ / २')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: /Generate Test PDF/i }));

    await waitFor(() => {
      expect(screen.getByText(/Generated PDF Diagnostics/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Under 1\.5 MB/i)).toBeInTheDocument();
    expect(screen.getByAltText('Captured PDF Page 1')).toBeInTheDocument();
    expect(screen.getByAltText('Captured PDF Page 2')).toBeInTheDocument();
    expect(vi.mocked(htmlToImage.toJpeg)).toHaveBeenCalledTimes(2);

    vi.unstubAllGlobals();
  });
});
