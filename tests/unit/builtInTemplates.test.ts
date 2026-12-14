import { describe, expect, it } from 'vitest';
import { docToBlocks, docToHtml } from '../../src/model/docToHtml';
import {
  BUILT_IN_TEMPLATES,
  createSection7SampleDoc,
} from '../../src/templates/builtInTemplates';

describe('built-in templates and Section 7 sample', () => {
  it('ships all 13 built-in templates including English Agreement to Sell and property formats with empty fields', () => {
    expect(BUILT_IN_TEMPLATES).toHaveLength(13);
    const ids = BUILT_IN_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual([
      'tpl-rent-hi',
      'tpl-rent-en',
      'tpl-sale-en',
      'tpl-sale-hi',
      'tpl-leave-licence-en',
      'tpl-transfer-noc-en',
      'tpl-seller-indemnity-en',
      'tpl-buyer-indemnity-en',
      'tpl-transfer-checklist-en',
      'tpl-bayana-receipt-en',
      'tpl-possession-letter-en',
      'tpl-landlord-noc-en',
      'tpl-property-affidavit-en',
    ]);

    for (const tpl of BUILT_IN_TEMPLATES) {
      expect(tpl.builtIn).toBe(true);
      expect(tpl.fields.length).toBeGreaterThan(0);
      for (const field of tpl.fields) {
        expect(field.value).toBe('');
        expect(field.confirmed).toBe(false);
      }
      const rendered = docToHtml(tpl.content, { fields: tpl.fields, docLang: tpl.lang });
      expect(rendered).toBe(rendered.normalize('NFC'));
    }
  });

  it('builds English Agreement to Sell (tpl-sale-en) with 15 clauses, payment table, and SELLER/BUYER signatures', () => {
    const tpl = BUILT_IN_TEMPLATES.find((t) => t.id === 'tpl-sale-en');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    expect(tpl.name).toBe('Agreement to Sell (English)');
    expect(tpl.lang).toBe('en');
    expect(tpl.type).toBe('sale');

    const nodes = tpl.content.content ?? [];
    expect(nodes.filter((n) => n.type === 'clause')).toHaveLength(15);
    expect(nodes.filter((n) => n.type === 'table')).toHaveLength(1);
    expect(nodes.filter((n) => n.type === 'signatureBlock')).toHaveLength(1);

    const html = docToHtml(tpl.content, { fields: tpl.fields, docLang: tpl.lang });
    expect(html).toContain('AGREEMENT TO SELL');
    expect(html).toContain('MODE OF PAYMENT');
    expect(html).toContain('SELLER SIGNATURE');
    expect(html).toContain('BUYER SIGNATURE');
  });

  it('builds tpl-rent-hi with 9 clauses, 4-row table, signatureBlock, and 11 roles', () => {
    const tpl = BUILT_IN_TEMPLATES.find((t) => t.id === 'tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const nodes = tpl.content.content ?? [];
    const clauses = nodes.filter((n) => n.type === 'clause');
    const tables = nodes.filter((n) => n.type === 'table');
    const sigs = nodes.filter((n) => n.type === 'signatureBlock');

    expect(clauses).toHaveLength(9);
    expect(tables).toHaveLength(1);
    expect(tables[0].content).toHaveLength(4);
    expect(sigs).toHaveLength(1);

    const roles = tpl.fields.map((f) => f.role);
    expect(roles).toEqual([
      'owner',
      'tenant',
      'property_address',
      'monthly_rent',
      'security_deposit',
      'start_date',
      'end_date',
      'rent_due_day',
      'notice_period',
      'annual_increment',
      'agreement_date',
    ]);

    const blankHtml = docToHtml(tpl.content, { fields: tpl.fields, docLang: tpl.lang });
    expect(blankHtml).toContain('________');
    expect(blankHtml).toContain('किराया विवरण');
    expect(blankHtml).toContain('साक्षी 1:');
  });

  it('renders Section 7 sample document faithfully in Unicode NFC', () => {
    const { content, fields } = createSection7SampleDoc();
    const blocks = docToBlocks(content, { fields, docLang: 'hi', numbering: 'latin' });
    const html = blocks.map((b) => b.html).join('\n');

    expect(html).toBe(html.normalize('NFC'));
    expect(blocks.filter((b) => b.kind === 'clause')).toHaveLength(9);

    const expectedSnippets = [
      'किरायानामा',
      '(रेंट एग्रीमेंट)',
      '28/12/2026',
      'सुरेश गुप्ता',
      'रामप्रसाद गुप्ता',
      'राहुल शर्मा',
      'मकान नं. 45, विकास नगर, लखनऊ',
      'किराया विवरण',
      '₹<span class="as-field" data-field-id="f_rent" data-field-display="value" lang="en">12,000</span>/-',
      '₹<span class="as-field" data-field-id="f_deposit" data-field-display="value" lang="en">40,000</span>/-',
      'बारह हज़ार रुपये',
      'चालीस हज़ार रुपये',
      '01/01/2027',
      '30/11/2027',
      '5</span> तारीख',
      '5</span>%',
      'एक माह',
      'साक्षी 1:',
      'साक्षी 2:',
    ];

    for (const snippet of expectedSnippets) {
      expect(html).toContain(snippet);
    }
  });
});
