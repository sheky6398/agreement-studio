import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importDocx } from '../../src/import/importDocx';
import {
  buildTiptapFromBlocks,
  detectClausesAndSignatures,
  inferDocMeta,
  isClauseStart,
  isSignatureLine,
  plainLinesToBlocks,
} from '../../src/import/structure';
import type { TiptapJSON } from '../../src/model/types';

describe('isClauseStart', () => {
  it('matches and strips all supported Latin, Devanagari, and keyword clause prefixes', () => {
    const cases: Array<[string, string]> = [
      ['1. किरायेदार किराया देगा।', 'किरायेदार किराया देगा।'],
      ['1) Tenant shall pay rent.', 'Tenant shall pay rent.'],
      ['(1) Security deposit is refundable.', 'Security deposit is refundable.'],
      ['१. मकान मालिक चाबी देगा।', 'मकान मालिक चाबी देगा।'],
      ['१) किरायेदार समय पर भुगतान करेगा।', 'किरायेदार समय पर भुगतान करेगा।'],
      ['(१) - दोनों पक्ष सहमत हैं।', 'दोनों पक्ष सहमत हैं।'],
      ['क्रमांक 1: यह समझौता ग्यारह माह का है।', 'यह समझौता ग्यारह माह का है।'],
      ['शर्त 2 - बिजली का बिल अलग से देय होगा।', 'बिजली का बिल अलग से देय होगा।'],
      ['Clause 3. Notice period is one month.', 'Notice period is one month.'],
      ['clause 4: No pets allowed.', 'No pets allowed.'],
    ];

    for (const [input, expected] of cases) {
      const result = isClauseStart(input);
      expect(result.isClause).toBe(true);
      expect(result.strippedText).toBe(expected);
    }
  });

  it('does not falsely match decimals, dates, or parenthesized names', () => {
    expect(isClauseStart('1.5% annual increase').isClause).toBe(false);
    expect(isClauseStart('28/12/2026 को निष्पादित').isClause).toBe(false);
    expect(isClauseStart('(सुरेश गुप्ता)').isClause).toBe(false);
    expect(isClauseStart('किराया विवरण').isClause).toBe(false);
  });
});

describe('isSignatureLine', () => {
  it('matches Hindi and English signature and witness keywords case-insensitively', () => {
    expect(isSignatureLine('मकान मालिक के हस्ताक्षर')).toBe(true);
    expect(isSignatureLine('Tenant Signature')).toBe(true);
    expect(isSignatureLine('SIGNATURE OF LANDLORD')).toBe(true);
    expect(isSignatureLine('साक्षी 1: ________________')).toBe(true);
    expect(isSignatureLine('Witness 2: ________')).toBe(true);
    expect(isSignatureLine('यह एक सामान्य अनुच्छेद है।')).toBe(false);
  });
});

describe('detectClausesAndSignatures', () => {
  it('converts clause paragraphs with sequential numbers, groups signatures, and preserves headings and tables', () => {
    const rawDoc: TiptapJSON = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'किरायानामा' }] },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'किराया' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '₹12,000/-' }] }] },
              ],
            },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: '5. पहली शर्त का पाठ।' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Clause 9: दूसरी शर्त का पाठ।' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'शर्त 12 - तीसरी शर्त का पाठ।' }] },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Landlord Signature    Tenant Signature' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'Witness 1: ________' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Witness 2: ________' }] },
      ],
    };

    const result = detectClausesAndSignatures(rawDoc);
    const nodes = result.content ?? [];

    expect(nodes[0]?.type).toBe('heading');
    expect(nodes[1]?.type).toBe('table');

    const clauses = nodes.filter((n) => n.type === 'clause');
    expect(clauses).toHaveLength(3);
    expect(clauses.map((c) => c.attrs?.number)).toEqual([1, 2, 3]);
    expect(clauses[0]?.content?.[0]?.content?.[0]?.text).toBe('पहली शर्त का पाठ।');
    expect(clauses[1]?.content?.[0]?.content?.[0]?.text).toBe('दूसरी शर्त का पाठ।');
    expect(clauses[2]?.content?.[0]?.content?.[0]?.text).toBe('तीसरी शर्त का पाठ।');

    const sigBlocks = nodes.filter((n) => n.type === 'signatureBlock');
    expect(sigBlocks).toHaveLength(1);
    expect(sigBlocks[0]?.attrs?.parties).toEqual(['Landlord Signature', 'Tenant Signature']);
  });

  it('parses tests/fixtures/sample-rent-hi.txt into 9 clauses, 1 rent table, and 1 signatureBlock', () => {
    const fixturePath = resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.txt');
    const txt = readFileSync(fixturePath, 'utf8');
    const blocks = plainLinesToBlocks(txt.split(/\r?\n/));
    const doc = buildTiptapFromBlocks(blocks);
    const nodes = doc.content ?? [];

    const clauses = nodes.filter((n) => n.type === 'clause');
    const tables = nodes.filter((n) => n.type === 'table');
    const signatures = nodes.filter((n) => n.type === 'signatureBlock');

    expect(clauses).toHaveLength(9);
    expect(clauses.map((c) => c.attrs?.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(tables).toHaveLength(1);
    expect(tables[0]?.content).toHaveLength(4);
    expect(signatures).toHaveLength(1);
    expect(signatures[0]?.attrs?.parties).toEqual([
      'मकान मालिक के हस्ताक्षर',
      'किरायेदार के हस्ताक्षर',
    ]);
  });

  it('imports tests/fixtures/sample-rent-hi.docx with 9 clauses, rent table, and signatureBlock', async () => {
    const fixturePath = resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx');
    const buf = readFileSync(fixturePath);
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    const outcome = await importDocx(blob, 'sample-rent-hi.docx');
    const nodes = outcome.content.content ?? [];

    expect(outcome.lang).toBe('hi');
    expect(outcome.type).toBe('rent');
    expect(outcome.title).toBe('किरायानामा');
    expect(outcome.usedOcr).toBe(false);
    expect(outcome.usedKrutiDev).toBe(false);
    expect(nodes.filter((n) => n.type === 'clause')).toHaveLength(9);
    expect(nodes.filter((n) => n.type === 'table')).toHaveLength(1);
    expect(nodes.filter((n) => n.type === 'signatureBlock')).toHaveLength(1);
  });
});

describe('inferDocMeta', () => {
  it('detects hi, en, and mixed languages and infers document type and NFC title', () => {
    const hiMeta = inferDocMeta(
      'किरायानामा\nयह किरायानामा मकान मालिक और किरायेदार के बीच मासिक किराया ₹12,000/- के लिए है।'
    );
    expect(hiMeta.lang).toBe('hi');
    expect(hiMeta.type).toBe('rent');
    expect(hiMeta.title).toBe('किरायानामा');

    const enMeta = inferDocMeta(
      'LEAVE AND LICENCE AGREEMENT\nThis Leave and Licence Agreement is executed between Licensor and Licensee.'
    );
    expect(enMeta.lang).toBe('en');
    expect(enMeta.type).toBe('leave_licence');
    expect(enMeta.title).toBe('LEAVE AND LICENCE AGREEMENT');

    const saleMixed = inferDocMeta(
      'Agreement to Sell\nयह विक्रय अनुबंध Seller और Buyer के बीच total sale consideration ₹50,00,000/- के लिए है।'
    );
    expect(saleMixed.lang).toBe('mixed');
    expect(saleMixed.type).toBe('sale');
    expect(saleMixed.title).toBe('Agreement to Sell');

    const fallbackTitle = inferDocMeta(
      'This agreement sets out terms for general mutual cooperation between both sides.',
      'custom_contract-v2.docx'
    );
    expect(fallbackTitle.type).toBe('other');
    expect(fallbackTitle.lang).toBe('en');
    expect(fallbackTitle.title).toBe('custom contract v2');

    const headingTitle = inferDocMeta(
      'Mutual Cooperation Memorandum\nBoth parties agree to cooperate.',
      'custom_contract-v2.docx'
    );
    expect(headingTitle.type).toBe('other');
    expect(headingTitle.lang).toBe('en');
    expect(headingTitle.title).toBe('Mutual Cooperation Memorandum');

    const filenameFallback = inferDocMeta('WHEREAS the parties agree to cooperate.', 'my_custom-doc.pdf');
    expect(filenameFallback.title).toBe('my custom doc');
  });
});
