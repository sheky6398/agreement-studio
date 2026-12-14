import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SETTINGS } from '../../src/db/settings';
import { docToBlocks, type RenderedBlock } from '../../src/model/docToHtml';
import type { PageSettings } from '../../src/model/types';
import { toNfc } from '../../src/lib/normalize';
import {
  A4_HEIGHT_PX,
  A4_WIDTH_PX,
  estimateBlockHeight,
  formatPageFooter,
  getContentWidthPx,
  getPageAvailableHeightPx,
  mmToPx,
  paginateBlocks,
  paginateBlocksInDom,
} from '../../src/pdf/paginate';
import { createSection7SampleDoc } from '../../src/templates/builtInTemplates';

const SETTINGS: PageSettings = {
  ...DEFAULT_PAGE_SETTINGS,
  marginMm: { top: 20, right: 18, bottom: 20, left: 18 },
  fontSizePt: 12,
  numbering: 'latin',
  stampPaperTopGapMm: 0,
};

describe('paginate utilities', () => {
  it('uses exact A4 pixel dimensions and converts mm to px accurately', () => {
    expect(A4_WIDTH_PX).toBe(794);
    expect(A4_HEIGHT_PX).toBe(1123);
    expect(mmToPx(0)).toBe(0);
    expect(mmToPx(25.4)).toBeCloseTo(96, 4);
    expect(mmToPx(210)).toBeCloseTo(793.7, 1);
  });

  it('formats Latin and Devanagari page footers cleanly', () => {
    expect(formatPageFooter(undefined, 1, 2, 'latin')).toBe('Page 1 of 2');
    expect(formatPageFooter(undefined, 1, 2, 'devanagari')).toBe('पृष्ठ १ / २');
    expect(formatPageFooter('पृष्ठ {n} में से {total}', 3, 10, 'devanagari')).toBe(
      'पृष्ठ ३ में से १०'
    );
  });

  it('returns 1 page for empty blocks and never emits blank pages for non-empty blocks', () => {
    const emptyPages = paginateBlocks([], SETTINGS);
    expect(emptyPages).toHaveLength(1);
    expect(emptyPages[0].pageNumber).toBe(1);
    expect(emptyPages[0].totalPages).toBe(1);
    expect(emptyPages[0].blocks).toEqual([]);

    const blocks: RenderedBlock[] = [
      { id: 'b1', kind: 'paragraph', html: '<p>पहला पैराग्राफ</p>' },
      { id: 'b2', kind: 'paragraph', html: '<p>दूसरा पैराग्राफ</p>' },
    ];
    const pages = paginateBlocks(blocks, SETTINGS);
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.every((page) => page.blocks.length > 0)).toBe(true);
  });

  it('moves keepWithNext headings together with the following block instead of orphaning them', () => {
    const available = getPageAvailableHeightPx(SETTINGS, 0);
    const blocks: RenderedBlock[] = [
      { id: 'p1', kind: 'paragraph', html: '<p>Intro block</p>' },
      { id: 'h1', kind: 'heading', html: '<h2>शर्तें</h2>', keepWithNext: true },
      { id: 'c1', kind: 'clause', html: '<p>1. किरायेदार समय पर किराया देगा।</p>' },
    ];

    const measured = new Map<string, number>([
      ['p1', available - 70],
      ['h1', 45], // fits alone in remaining 70px, but heading + 2 lines (~107px) overflows!
      ['c1', 120],
    ]);

    const pages = paginateBlocks(blocks, SETTINGS, measured);
    expect(pages).toHaveLength(2);
    expect(pages[0].blocks.map((b) => b.id)).toEqual(['p1']);
    expect(pages[1].blocks.map((b) => b.id)).toEqual(['h1', 'c1']);
  });

  it('keeps signature blocks unbreakable on the next page when remaining space is insufficient', () => {
    const available = getPageAvailableHeightPx(SETTINGS, 0);
    const blocks: RenderedBlock[] = [
      { id: 'p1', kind: 'paragraph', html: '<p>Body</p>' },
      {
        id: 'sig',
        kind: 'signatureBlock',
        html: '<div class="as-signature-block">हस्ताक्षर</div>',
        unbreakable: true,
      },
    ];

    const measured = new Map<string, number>([
      ['p1', available - 80],
      ['sig', 150],
    ]);

    const pages = paginateBlocks(blocks, SETTINGS, measured);
    expect(pages).toHaveLength(2);
    expect(pages[0].blocks.map((b) => b.id)).toEqual(['p1']);
    expect(pages[1].blocks.map((b) => b.id)).toEqual(['sig']);
  });

  it('applies stampPaperTopGapMm strictly to page 1 only', () => {
    const withStampGap: PageSettings = {
      ...SETTINGS,
      stampPaperTopGapMm: 80,
    };

    const p1Avail = getPageAvailableHeightPx(withStampGap, 0);
    const p2Avail = getPageAvailableHeightPx(withStampGap, 1);

    expect(p2Avail - p1Avail).toBeCloseTo(mmToPx(80), 2);

    const blocks: RenderedBlock[] = [
      { id: 'b1', kind: 'paragraph', html: '<p>First</p>' },
      { id: 'b2', kind: 'paragraph', html: '<p>Second</p>' },
    ];
    const measured = new Map<string, number>([
      ['b1', p1Avail - 20],
      ['b2', 120],
    ]);

    const pages = paginateBlocks(blocks, withStampGap, measured);
    expect(pages).toHaveLength(2);
    expect(pages[0].stampPaperGapPx).toBeCloseTo(mmToPx(80), 2);
    expect(pages[1].stampPaperGapPx).toBe(0);
  });

  it('splits oversized tables cleanly between table rows without losing rows', () => {
    const rowHtml = Array.from({ length: 28 }, (_, idx) => {
      return `<tr><td>मद ${idx + 1}</td><td>₹${(idx + 1) * 1000}/-</td></tr>`;
    }).join('');
    const bigTable: RenderedBlock = {
      id: 'big-table',
      kind: 'table',
      html: `<table><tbody>${rowHtml}</tbody></table>`,
    };

    const pages = paginateBlocks([bigTable], SETTINGS);
    expect(pages.length).toBeGreaterThan(1);

    const combinedHtml = pages
      .flatMap((page) => page.blocks.map((block) => block.html))
      .join('');
    const rowMatches = combinedHtml.match(/<tr\b/gi);
    expect(rowMatches).toHaveLength(28);
  });

  it('paginates the Section 7 Hindi Rent Agreement sample into 2 non-empty pages', () => {
    const { content, fields } = createSection7SampleDoc();
    const blocks = docToBlocks(content, {
      fields,
      numbering: 'latin',
      docLang: 'hi',
    });

    const pages = paginateBlocksInDom(blocks, SETTINGS);
    expect(pages).toHaveLength(2);
    expect(pages[0].pageNumber).toBe(1);
    expect(pages[1].pageNumber).toBe(2);
    expect(pages[0].totalPages).toBe(2);
    expect(pages[1].totalPages).toBe(2);
    expect(pages[0].blocks.length).toBeGreaterThan(0);
    expect(pages[1].blocks.length).toBeGreaterThan(0);
    expect(document.querySelector('.as-a4-measure-host')).toBeNull();
  });

  it('estimates larger heights for multi-line clauses and signature blocks', () => {
    const shortHeight = estimateBlockHeight(
      { id: 's', kind: 'paragraph', html: '<p>छोटा वाक्य</p>' },
      650,
      12
    );
    const longHeight = estimateBlockHeight(
      {
        id: 'l',
        kind: 'clause',
        html: `<p>${'किरायेदार संपत्ति का उपयोग केवल आवासीय प्रयोजन हेतु करेगा। '.repeat(8)}</p>`,
      },
      650,
      12
    );
    expect(longHeight).toBeGreaterThan(shortHeight * 2);
  });

  it('increases page count with stampPaperTopGapMm: 45 and applies gap only on page 1', () => {
    const baseAvailable = getPageAvailableHeightPx(SETTINGS, 0);
    const blocks: RenderedBlock[] = [
      { id: 'p1', kind: 'paragraph', html: toNfc('<p>प्रथम अनुच्छेद</p>') },
      { id: 'p2', kind: 'paragraph', html: toNfc('<p>द्वितीय अनुच्छेद</p>') },
    ];
    // Total height fits on 1 page without stamp-paper gap, but overflows with 45mm gap
    const halfMinusMargin = Math.floor((baseAvailable - 40) / 2);
    const measured = new Map<string, number>([
      ['p1', halfMinusMargin],
      ['p2', halfMinusMargin],
    ]);

    const withoutGap = paginateBlocks(blocks, SETTINGS, measured);
    expect(withoutGap).toHaveLength(1);
    expect(withoutGap[0].stampPaperGapPx).toBe(0);

    const with45mmGapSettings: PageSettings = {
      ...SETTINGS,
      stampPaperTopGapMm: 45,
    };
    const withGap = paginateBlocks(blocks, with45mmGapSettings, measured);
    expect(withGap.length).toBeGreaterThan(withoutGap.length);
    expect(withGap[0].stampPaperGapPx).toBeCloseTo(mmToPx(45), 2);
    expect(withGap[0].stampPaperGapPx).toBeGreaterThan(0);
    expect(withGap[1].stampPaperGapPx).toBe(0);
  });

  it('respects custom page margins and custom footer template with {n} and {total}', () => {
    const narrowMargins: PageSettings = {
      ...SETTINGS,
      marginMm: { top: 32, right: 26, bottom: 32, left: 26 },
      footer: toNfc('पृष्ठ {n} / {total}'),
    };

    expect(getContentWidthPx(narrowMargins)).toBeLessThan(getContentWidthPx(SETTINGS));
    expect(getPageAvailableHeightPx(narrowMargins, 0)).toBeLessThan(
      getPageAvailableHeightPx(SETTINGS, 0)
    );

    const blocks: RenderedBlock[] = Array.from({ length: 6 }, (_, i) => ({
      id: `b-${i}`,
      kind: 'paragraph',
      html: toNfc(`<p>${'अनुबंध की शर्तें एवं नियम विस्तार से लागू होंगे। '.repeat(4)}</p>`),
    }));

    const defaultPages = paginateBlocks(blocks, SETTINGS);
    const narrowPages = paginateBlocks(blocks, narrowMargins);
    expect(narrowPages.length).toBeGreaterThanOrEqual(defaultPages.length);

    expect(formatPageFooter(narrowMargins.footer, 1, 3, 'latin')).toBe(toNfc('पृष्ठ 1 / 3'));
    expect(formatPageFooter(narrowMargins.footer, 2, 3, 'devanagari')).toBe(
      toNfc('पृष्ठ २ / ३')
    );
  });
});
