import { describe, expect, it } from 'vitest';
import { runDocumentChecks } from '../../src/lib/checks';
import { applyFieldUpdates } from '../../src/lib/detectFields';
import type { AgreementDoc, Field, TiptapJSON } from '../../src/model/types';
import { createSection7SampleDoc } from '../../src/templates/builtInTemplates';

function makeValidSection7Sample(): { content: TiptapJSON; fields: Field[] } {
  const sample = createSection7SampleDoc();
  const synced = applyFieldUpdates(
    sample.content,
    sample.fields,
    sample.fields.map((f) => f.id),
    'hi'
  );
  return { content: synced.content, fields: synced.fields };
}

function makeDoc(overrides?: Partial<AgreementDoc>): AgreementDoc {
  return {
    id: 'doc-1',
    title: 'किरायानामा – राहुल शर्मा',
    type: 'rent',
    lang: 'hi',
    status: 'draft',
    currentVersionId: 'ver-1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    pageSettings: {
      size: 'A4',
      marginMm: { top: 20, right: 18, bottom: 20, left: 18 },
      fontSizePt: 12,
      numbering: 'latin',
      footer: 'पृष्ठ {n} / {total}',
      stampPaperTopGapMm: 0,
    },
    ...overrides,
  };
}

function getRule(
  summary: ReturnType<typeof runDocumentChecks>,
  rule: ReturnType<typeof runDocumentChecks>['items'][number]['rule']
) {
  const item = summary.items.find((entry) => entry.rule === rule);
  if (!item) {
    throw new Error(`Missing rule ${rule}`);
  }
  return item;
}

describe('checks.ts (SPEC § 5.8 pre-PDF validation)', () => {
  it('passes all 7 checks on a complete, valid Section 7 sample agreement', () => {
    const sample = makeValidSection7Sample();
    const result = runDocumentChecks({
      doc: makeDoc(),
      content: sample.content,
      fields: sample.fields,
      pendingOcrCount: 0,
    });

    expect(result.items).toHaveLength(7);
    expect(result.errorCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.allPassed).toBe(true);

    for (const item of result.items) {
      expect(item.status).toBe('pass');
      expect(item.issues).toHaveLength(0);
    }

    const datesRule = getRule(result, 'dates_valid');
    expect(datesRule.summary).toContain('11 months');
    expect(datesRule.summary).toContain('11 माह');
  });

  it('flags inconsistent names in body field marks and conflicting party roles (names_consistent)', () => {
    const sample = makeValidSection7Sample();
    const contentCopy = JSON.parse(JSON.stringify(sample.content)) as TiptapJSON;
    // Corrupt the tenant name inside clause 2 field mark
    const clause2 = contentCopy.content?.find((n) => n.type === 'clause' && n.attrs?.id === 'c2');
    const para = clause2?.content?.[0];
    const tenantMarkNode = para?.content?.find((n) =>
      n.marks?.some((m) => m.type === 'field' && m.attrs?.fieldId === 'f_tenant')
    );
    if (tenantMarkNode) {
      tenantMarkNode.text = 'अमित वर्मा';
    }

    const result = runDocumentChecks({
      doc: makeDoc(),
      content: contentCopy,
      fields: sample.fields,
    });

    const rule = getRule(result, 'names_consistent');
    expect(rule.status).toBe('error');
    expect(rule.issues.length).toBeGreaterThanOrEqual(1);
    expect(rule.issues[0].targetTab).toBe('edit');
    expect(rule.issues[0].fieldId).toBe('f_tenant');
    expect(rule.issues[0].clauseId).toBe('c2');
    expect(rule.issues[0].clauseNumber).toBe(2);
    expect(result.errorCount).toBeGreaterThanOrEqual(1);
  });

  it('flags invalid calendar dates and end_date <= start_date (dates_valid)', () => {
    const sample = makeValidSection7Sample();
    const badFields: Field[] = sample.fields.map((f) => {
      if (f.role === 'agreement_date') return { ...f, value: '2027-02-30' };
      if (f.role === 'end_date') return { ...f, value: '2026-12-01' };
      return f;
    });

    const result = runDocumentChecks({
      doc: makeDoc(),
      content: sample.content,
      fields: badFields,
    });

    const rule = getRule(result, 'dates_valid');
    expect(rule.status).toBe('error');
    expect(rule.issues).toHaveLength(2);
    expect(rule.issues[0].targetTab).toBe('details');
    expect(rule.issues[0].fieldId).toBe('f_date');
    expect(rule.issues[1].targetTab).toBe('details');
    expect(rule.issues[1].fieldId).toBe('f_end');
  });

  it('flags amount-to-words mismatches in field marks and inline plain-text pairs (amounts_match_words)', () => {
    const sample = makeValidSection7Sample();
    // 1) Mismatch inside field words mark (rent is 15000 but words still say बारह हज़ार रुपये)
    const fields15k = sample.fields.map((f) =>
      f.id === 'f_rent' ? { ...f, value: '15000' } : f
    );
    const resFieldMismatch = runDocumentChecks({
      doc: makeDoc(),
      content: sample.content,
      fields: fields15k,
    });
    const rule1 = getRule(resFieldMismatch, 'amounts_match_words');
    expect(rule1.status).toBe('error');
    expect(rule1.issues.some((i) => i.fieldId === 'f_rent' && i.clauseId === 'c1')).toBe(true);

    // 2) Inline plain-text clause without field marks: ₹15,000/- (बारह हज़ार रुपये)
    const plainDoc: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'clause',
          attrs: { id: 'c1', number: 1 },
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'किरायेदार ₹15,000/- (बारह हज़ार रुपये) देगा।',
                },
              ],
            },
          ],
        },
      ],
    };
    const resInline = runDocumentChecks({
      doc: makeDoc(),
      content: plainDoc,
      fields: [],
    });
    const rule2 = getRule(resInline, 'amounts_match_words');
    expect(rule2.status).toBe('error');
    expect(rule2.issues[0].targetTab).toBe('edit');
    expect(rule2.issues[0].clauseId).toBe('c1');
    expect(rule2.issues[0].clauseNumber).toBe(1);
  });

  it('flags gaps, duplicates, or missing IDs in clause numbering (clause_numbering)', () => {
    const docContent: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'clause',
          attrs: { id: 'c1', number: 1 },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }],
        },
        {
          type: 'clause',
          attrs: { id: 'c2', number: 3 },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Gap' }] }],
        },
        {
          type: 'clause',
          attrs: { id: 'c2', number: 3 },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Dup' }] }],
        },
      ],
    };

    const result = runDocumentChecks({
      doc: makeDoc({ lang: 'en' }),
      content: docContent,
      fields: [],
    });

    const rule = getRule(result, 'clause_numbering');
    expect(rule.status).toBe('error');
    expect(rule.issues.length).toBeGreaterThanOrEqual(2);
    expect(rule.issues[0].targetTab).toBe('edit');
    expect(rule.issues[0].clauseId).toBe('c2');
  });

  it('flags blank fields and ____ / [ ] / XXXX placeholders while ignoring signatureBlock (blank_fields)', () => {
    const sample = makeValidSection7Sample();
    const contentCopy = JSON.parse(JSON.stringify(sample.content)) as TiptapJSON;
    const c4 = contentCopy.content?.find((n) => n.type === 'clause' && n.attrs?.id === 'c4');
    if (c4 && c4.content?.[0]?.content?.[0]) {
      c4.content[0].content[0].text = 'पता ____ और तारीख [ ] तथा XXXX दर्ज करें।';
    }

    const fieldsWithEmpty = sample.fields.map((f) =>
      f.id === 'f_notice' ? { ...f, value: '' } : f
    );

    const result = runDocumentChecks({
      doc: makeDoc(),
      content: contentCopy,
      fields: fieldsWithEmpty,
    });

    const rule = getRule(result, 'blank_fields');
    expect(rule.status).toBe('warning');
    expect(rule.issues.some((i) => i.targetTab === 'details' && i.fieldId === 'f_notice')).toBe(
      true
    );
    expect(
      rule.issues.filter((i) => i.targetTab === 'edit' && i.clauseId === 'c4')
    ).toHaveLength(3);
    expect(result.warningCount).toBe(1);
  });

  it('flags Hindi rendering defects, lone virama/matras, Kruti Dev artifacts, and unsupported scripts (hindi_rendering)', () => {
    const brokenCases: Array<{ label: string; text: string }> = [
      { label: 'replacement', text: 'किराया\uFFFDराशि' },
      { label: 'lone virama', text: '्किराया' },
      { label: 'virama + matra', text: 'क्ाया' },
      { label: 'lone matra', text: ' ाकिराया' },
      { label: 'krutidev artifact', text: 'किरायेदार fdjk;snkj और dk;kZy;' },
      { label: 'unsupported script', text: 'किराया 你好' },
    ];

    for (const entry of brokenCases) {
      const content: TiptapJSON = {
        type: 'doc',
        content: [
          {
            type: 'clause',
            attrs: { id: 'c1', number: 1 },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: entry.text }] }],
          },
        ],
      };
      const result = runDocumentChecks({
        doc: makeDoc(),
        content,
        fields: [],
      });
      const rule = getRule(result, 'hindi_rendering');
      expect(rule.status, `Expected hindi_rendering error for ${entry.label}`).toBe('error');
      expect(rule.issues[0].targetTab).toBe('edit');
      expect(rule.issues[0].clauseId).toBe('c1');
    }
  });

  it('flags unconfirmed OCR words when pendingOcrCount > 0 and clears when 0 (unconfirmed_ocr)', () => {
    const sample = makeValidSection7Sample();

    const warned = runDocumentChecks({
      doc: makeDoc({ pendingOcrCount: 3 }),
      content: sample.content,
      fields: sample.fields,
    });
    const ocrWarn = getRule(warned, 'unconfirmed_ocr');
    expect(ocrWarn.status).toBe('warning');
    expect(ocrWarn.issues[0].targetTab).toBe('edit');
    expect(warned.warningCount).toBe(1);
    expect(warned.allPassed).toBe(false);

    const cleared = runDocumentChecks({
      doc: makeDoc({ pendingOcrCount: 3 }),
      content: sample.content,
      fields: sample.fields,
      pendingOcrCount: 0,
    });
    const ocrPass = getRule(cleared, 'unconfirmed_ocr');
    expect(ocrPass.status).toBe('pass');
    expect(cleared.allPassed).toBe(true);
  });
});
