import { describe, expect, it } from 'vitest';
import {
  countClauses,
  extractClausePreview,
  formatClauseNumber,
  recomputeClauseNumbers,
  toDevanagariDigits,
  toLatinDigits,
} from '../../src/lib/numbering';
import type { TiptapJSON } from '../../src/model/types';

function makeClause(id: string, number: number, text: string, locked?: boolean): TiptapJSON {
  return {
    type: 'clause',
    attrs: locked !== undefined ? { id, number, locked } : { id, number },
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      },
    ],
  };
}

describe('numbering utilities', () => {
  it('converts numbers and numeric strings to Devanagari digits', () => {
    expect(toDevanagariDigits(0)).toBe('०');
    expect(toDevanagariDigits(12)).toBe('१२');
    expect(toDevanagariDigits('12,000/-')).toBe('१२,०००/-');
    expect(toDevanagariDigits('01/01/2027')).toBe('०१/०१/२०२७');
  });

  it('converts Devanagari digits back to Latin digits', () => {
    expect(toLatinDigits('१२,०००/-')).toBe('12,000/-');
    expect(toLatinDigits('२८/१२/२०२६')).toBe('28/12/2026');
    expect(toLatinDigits('शर्त ९')).toBe('शर्त 9');
  });

  it('formats clause numbers in latin and devanagari styles', () => {
    expect(formatClauseNumber(1, 'latin')).toBe('1');
    expect(formatClauseNumber(9, 'latin')).toBe('9');
    expect(formatClauseNumber(1, 'devanagari')).toBe('१');
    expect(formatClauseNumber(12, 'devanagari')).toBe('१२');
  });

  it('recomputes clause numbers sequentially (1..N) without mutating input doc', () => {
    const doc: TiptapJSON = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'किरायानामा' }] },
        makeClause('c-a', 9, 'पहली शर्त', true),
        { type: 'paragraph', content: [{ type: 'text', text: 'अन्य अनुच्छेद' }] },
        makeClause('c-b', 4, 'दूसरी शर्त'),
        makeClause('c-c', 99, 'तीसरी शर्त'),
      ],
    };

    const updated = recomputeClauseNumbers(doc);

    expect(updated).not.toBe(doc);
    expect(updated.content?.[1].attrs?.number).toBe(1);
    expect(updated.content?.[1].attrs?.id).toBe('c-a');
    expect(updated.content?.[1].attrs?.locked).toBe(true);
    expect(updated.content?.[3].attrs?.number).toBe(2);
    expect(updated.content?.[4].attrs?.number).toBe(3);

    // Original doc remains untouched
    expect(doc.content?.[1].attrs?.number).toBe(9);
    expect(doc.content?.[3].attrs?.number).toBe(4);
    expect(doc.content?.[4].attrs?.number).toBe(99);
  });

  it('counts clauses across the document', () => {
    const emptyDoc: TiptapJSON = { type: 'doc', content: [] };
    expect(countClauses(emptyDoc)).toBe(0);

    const doc: TiptapJSON = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Header' }] },
        makeClause('c1', 1, 'Clause 1'),
        makeClause('c2', 2, 'Clause 2'),
        { type: 'signatureBlock', attrs: { parties: ['Owner', 'Tenant'] } },
      ],
    };
    expect(countClauses(doc)).toBe(2);
  });

  it('extracts trimmed, NFC clause previews with grapheme-safe truncation', () => {
    const clause: TiptapJSON = {
      type: 'clause',
      attrs: { id: 'c1', number: 1 },
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '  किरायेदार प्रत्येक माह की ' },
            {
              type: 'text',
              text: '5',
              marks: [{ type: 'field', attrs: { fieldId: 'f1', display: 'value' } }],
            },
            { type: 'text', text: ' तारीख तक मासिक किराया जमा करेगा।' },
          ],
        },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'अतिरिक्त विवरण।' }],
        },
      ],
    };

    const fullPreview = extractClausePreview(clause, 200);
    expect(fullPreview).toBe('किरायेदार प्रत्येक माह की 5 तारीख तक मासिक किराया जमा करेगा। अतिरिक्त विवरण।');
    expect(fullPreview).toBe(fullPreview.normalize('NFC'));

    const shortPreview = extractClausePreview(clause, 25);
    expect(shortPreview.length).toBeLessThanOrEqual(25);
    expect(shortPreview.endsWith('…')).toBe(true);

    // Ensure truncation does not leave a dangling virama or broken matra
    const conjunctClause = makeClause('c2', 2, 'क्षत्रश्रद्धकिर्क और अन्य शर्तें लागू होंगी');
    const cut = extractClausePreview(conjunctClause, 10);
    expect(cut.length).toBeLessThanOrEqual(10);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut).not.toMatch(/\u094D…$/);

    expect(extractClausePreview(clause, 0)).toBe('');
  });
});
