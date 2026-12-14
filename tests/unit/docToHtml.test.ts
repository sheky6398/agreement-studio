import { describe, expect, it } from 'vitest';
import { docToBlocks, docToHtml, escapeHtml } from '../../src/model/docToHtml';
import { htmlToDoc, plainTextToDoc } from '../../src/model/htmlToDoc';
import type { Field, TiptapJSON } from '../../src/model/types';

describe('docToHtml and htmlToDoc', () => {
  it('escapes HTML special characters safely', () => {
    expect(escapeHtml('<script>"a & b\'</script>')).toBe(
      '&lt;script&gt;&quot;a &amp; b&#39;&lt;/script&gt;'
    );
  });

  it('recomputes clause numbers sequentially in latin and devanagari styles', () => {
    const doc: TiptapJSON = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'शर्तें' }] },
        {
          type: 'clause',
          attrs: { id: 'c-first', number: 99 },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'पहली शर्त।' }] }],
        },
        {
          type: 'clause',
          attrs: { id: 'c-second', number: 42 },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'दूसरी शर्त।' }] }],
        },
      ],
    };

    const latinBlocks = docToBlocks(doc, { numbering: 'latin', docLang: 'hi' });
    expect(latinBlocks).toHaveLength(3);
    expect(latinBlocks[0].kind).toBe('heading');
    expect(latinBlocks[0].keepWithNext).toBe(true);
    expect(latinBlocks[0].html).toContain('text-align: center');
    expect(latinBlocks[1].kind).toBe('clause');
    expect(latinBlocks[1].html).toContain('data-clause-number="1"');
    expect(latinBlocks[1].html).toContain('>1.</span>');
    expect(latinBlocks[2].html).toContain('>2.</span>');

    const devaHtml = docToHtml(doc, { numbering: 'devanagari', docLang: 'hi' });
    expect(devaHtml).toContain('data-clause-number="१"');
    expect(devaHtml).toContain('>१.</span>');
    expect(devaHtml).toContain('>२.</span>');
  });

  it('resolves field marks for value, words, date_long, blanks, and underlines', () => {
    const fields: Field[] = [
      { id: 'f_rent', role: 'monthly_rent', label: 'Rent', kind: 'amount', value: '15000', confirmed: true },
      { id: 'f_date', role: 'agreement_date', label: 'Date', kind: 'date', value: '2026-12-28', confirmed: true },
      { id: 'f_empty', role: 'tenant', label: 'Tenant', kind: 'name', value: '', confirmed: false },
    ];

    const doc: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Rent ₹' },
            { type: 'text', text: 'x', marks: [{ type: 'field', attrs: { fieldId: 'f_rent', display: 'value' } }] },
            { type: 'text', text: ' (' },
            { type: 'text', text: 'x', marks: [{ type: 'field', attrs: { fieldId: 'f_rent', display: 'words' } }] },
            { type: 'text', text: ') on ' },
            { type: 'text', text: 'x', marks: [{ type: 'field', attrs: { fieldId: 'f_date', display: 'date_long' } }] },
            { type: 'text', text: ' for ' },
            { type: 'text', text: 'x', marks: [{ type: 'field', attrs: { fieldId: 'f_empty', display: 'value' } }] },
          ],
        },
      ],
    };

    const html = docToHtml(doc, {
      fields,
      showFieldUnderlines: true,
      docLang: 'hi',
    });

    expect(html).toContain('15,000');
    expect(html).toContain('पंद्रह हज़ार रुपये');
    expect(html).toContain('28 दिसंबर 2026');
    expect(html).toContain('________');
    expect(html).toContain('class="as-field as-field-underlined"');
    expect(html).toContain('data-field-id="f_rent"');
    expect(html).toContain('data-field-id="f_empty"');
  });

  it('renders marks, lists, tables, and signature blocks cleanly', () => {
    const fields: Field[] = [
      { id: 'f1', role: 'owner', label: 'Owner', kind: 'name', value: 'सुरेश गुप्ता', confirmed: true },
      { id: 'f2', role: 'tenant', label: 'Tenant', kind: 'name', value: 'राहुल शर्मा', confirmed: true },
    ];

    const doc: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'Italic', marks: [{ type: 'italic' }] },
            { type: 'text', text: 'Under', marks: [{ type: 'underline' }] },
          ],
        },
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] }] }],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'मासिक किराया' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '₹12,000/-' }] }] },
              ],
            },
          ],
        },
        {
          type: 'signatureBlock',
          attrs: { parties: ['मकान मालिक के हस्ताक्षर', 'किरायेदार के हस्ताक्षर'] },
        },
      ],
    };

    const blocks = docToBlocks(doc, { fields, docLang: 'hi' });
    expect(blocks[0].html).toContain('<strong>Bold</strong><em>Italic</em><u>Under</u>');
    expect(blocks[1].html).toContain('<ul class="as-list"');
    expect(blocks[2].kind).toBe('table');
    expect(blocks[2].unbreakable).toBe(true);
    expect(blocks[2].html).toContain('<th>मासिक किराया</th><td>₹12,000/-</td>');
    expect(blocks[3].kind).toBe('signatureBlock');
    expect(blocks[3].unbreakable).toBe(true);
    expect(blocks[3].html).toContain('(सुरेश गुप्ता)');
    expect(blocks[3].html).toContain('(राहुल शर्मा)');
    expect(blocks[3].html).toContain('साक्षी 1:');
    expect(blocks[3].html).toContain('साक्षी 2:');
  });

  it('round-trips basic HTML and plain text via htmlToDoc and plainTextToDoc', () => {
    const parsedHtml = htmlToDoc(
      '<h1 style="text-align: center;">किरायानामा</h1><p><strong>प्रथम पक्ष</strong> <span data-field-id="f_owner" data-field-display="value">सुरेश</span></p>'
    );
    expect(parsedHtml.type).toBe('doc');
    expect(parsedHtml.content?.[0].type).toBe('heading');
    expect(parsedHtml.content?.[0].attrs?.textAlign).toBe('center');
    expect(parsedHtml.content?.[1].type).toBe('paragraph');

    const parsedText = plainTextToDoc('Line 1\n\nLine 2');
    expect(parsedText.content).toHaveLength(2);
    expect(parsedText.content?.[0].content?.[0].text).toBe('Line 1');
  });
});
