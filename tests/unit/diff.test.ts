import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  computeWordDiff,
  extractVersionPlainText,
} from '../../src/lib/diff';
import { toNfc } from '../../src/lib/normalize';
import type { Field, TiptapJSON, Version } from '../../src/model/types';
import { BUILT_IN_TEMPLATES } from '../../src/templates/builtInTemplates';

describe('word-level diff engine', () => {
  it('returns isIdentical true for identical English and Hindi texts', () => {
    const text = toNfc('किरायेदार श्री राहुल शर्मा ने ₹12,000/- प्रति माह किराया तय किया।');
    const result = computeWordDiff(text, text);

    expect(result.isIdentical).toBe(true);
    expect(result.addedWords).toBe(0);
    expect(result.removedWords).toBe(0);
    expect(result.unchangedWords).toBeGreaterThan(0);
    expect(result.parts).toEqual([{ type: 'equal', value: text }]);
  });

  it('normalizes decomposed Devanagari (NFD) to Unicode NFC before diffing', () => {
    const nfc = toNfc('फ़्लैट नं. B-204, ज़िला लखनऊ');
    const nfd = nfc.normalize('NFD');

    const result = computeWordDiff(nfd, nfc);
    expect(result.isIdentical).toBe(true);
    expect(result.addedWords).toBe(0);
    expect(result.removedWords).toBe(0);
    expect(result.parts.every((p) => p.value === p.value.normalize('NFC'))).toBe(true);
  });

  it('detects added and removed Devanagari words and numbers accurately while preserving NFC', () => {
    const oldText = toNfc('किरायेदार श्री राहुल शर्मा ने ₹12,000/- जमा किया।');
    const newText = toNfc('किरायेदार श्री अमित कुमार वर्मा ने ₹18,000/- जमा किया।');

    const result = computeWordDiff(oldText, newText);

    expect(result.isIdentical).toBe(false);
    expect(result.removedWords).toBe(3); // राहुल, शर्मा, 12,000
    expect(result.addedWords).toBe(4); // अमित, कुमार, वर्मा, 18,000

    const reconstructedOld = result.parts
      .filter((p) => p.type !== 'added')
      .map((p) => p.value)
      .join('');
    const reconstructedNew = result.parts
      .filter((p) => p.type !== 'removed')
      .map((p) => p.value)
      .join('');

    expect(reconstructedOld).toBe(oldText);
    expect(reconstructedNew).toBe(newText);

    for (const part of result.parts) {
      expect(part.value).toBe(part.value.normalize('NFC'));
    }
    for (let i = 1; i < result.parts.length; i += 1) {
      expect(result.parts[i].type).not.toBe(result.parts[i - 1].type);
    }
  });

  it('handles empty strings and pure additions/removals', () => {
    const added = computeWordDiff('', 'नया अनुबंध 2027');
    expect(added.isIdentical).toBe(false);
    expect(added.addedWords).toBe(3);
    expect(added.removedWords).toBe(0);

    const removed = computeWordDiff('Agreement closed', '');
    expect(removed.isIdentical).toBe(false);
    expect(removed.removedWords).toBe(2);
    expect(removed.addedWords).toBe(0);

    const bothEmpty = computeWordDiff('', '');
    expect(bothEmpty.isIdentical).toBe(true);
    expect(bothEmpty.parts).toEqual([]);
  });

  it('extracts readable NFC lines from Tiptap JSON including headings, clauses, tables, and signatures', () => {
    const tpl = BUILT_IN_TEMPLATES.find((t) => t.id === 'tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const fields: Field[] = tpl.fields.map((f) => {
      if (f.role === 'owner') return { ...f, value: 'सुरेश गुप्ता', confirmed: true };
      if (f.role === 'tenant') return { ...f, value: 'राहुल शर्मा', confirmed: true };
      if (f.role === 'monthly_rent') return { ...f, value: '12000', confirmed: true };
      return f;
    });

    const latinText = extractVersionPlainText(tpl.content, fields, 'hi', 'latin');
    expect(latinText).toBe(latinText.normalize('NFC'));
    expect(latinText).toContain('किरायानामा');
    expect(latinText).toContain('1. ');
    expect(latinText).toContain('सुरेश गुप्ता');
    expect(latinText).toContain('राहुल शर्मा');
    expect(latinText).toContain('12,000');
    expect(latinText).toContain('साक्षी 1:');

    const devanagariText = extractVersionPlainText(tpl.content, fields, 'hi', 'devanagari');
    expect(devanagariText).toContain('१. ');
  });

  it('compares two document versions accurately with compareVersions', () => {
    const baseContent: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: toNfc('किरायानामा') }],
        },
        {
          type: 'clause',
          attrs: { id: 'c1', number: 1 },
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: toNfc('किरायेदार ') },
                {
                  type: 'text',
                  text: toNfc('राहुल शर्मा'),
                  marks: [{ type: 'field', attrs: { fieldId: 'f_tenant', display: 'value' } }],
                },
                { type: 'text', text: toNfc(' मासिक किराया ₹') },
                {
                  type: 'text',
                  text: '12,000',
                  marks: [{ type: 'field', attrs: { fieldId: 'f_rent', display: 'value' } }],
                },
                { type: 'text', text: toNfc(' देगा।') },
              ],
            },
          ],
        },
      ],
    };

    const baseFields: Field[] = [
      {
        id: 'f_tenant',
        role: 'tenant',
        label: 'Tenant Name',
        kind: 'name',
        value: toNfc('राहुल शर्मा'),
        confirmed: true,
      },
      {
        id: 'f_rent',
        role: 'monthly_rent',
        label: 'Monthly Rent',
        kind: 'amount',
        value: '12000',
        confirmed: true,
      },
    ];

    const v1: Version = {
      id: 'v1',
      docId: 'doc-1',
      number: 1,
      label: 'Original upload',
      content: baseContent,
      fields: baseFields,
      createdAt: 1000,
    };

    const v2: Version = {
      id: 'v2',
      docId: 'doc-1',
      number: 2,
      label: 'Details updated',
      content: {
        ...baseContent,
        content: [
          ...(baseContent.content ?? []),
          {
            type: 'clause',
            attrs: { id: 'c2', number: 2 },
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: toNfc('पानी का बिल अलग होगा।') }],
              },
            ],
          },
        ],
      },
      fields: [
        { ...baseFields[0], value: toNfc('अमित वर्मा') },
        { ...baseFields[1], value: '18000' },
      ],
      createdAt: 2000,
    };

    const selfDiff = compareVersions(v1, v1, 'hi', 'latin');
    expect(selfDiff.isIdentical).toBe(true);
    expect(selfDiff.addedWords).toBe(0);
    expect(selfDiff.removedWords).toBe(0);

    const diff = compareVersions(v1, v2, 'hi', 'latin');
    expect(diff.isIdentical).toBe(false);
    expect(diff.removedWords).toBe(3); // राहुल, शर्मा, 12,000
    expect(diff.addedWords).toBe(9); // अमित, वर्मा, 18,000 + "2" + 5 Hindi words in clause 2
    const addedJoined = diff.parts
      .filter((p) => p.type === 'added')
      .map((p) => p.value)
      .join(' ');
    expect(addedJoined).toContain('अमित');
    expect(addedJoined).toContain('18,000');
    expect(addedJoined).toContain('पानी');
  });
});
