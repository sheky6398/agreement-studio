import { beforeEach, describe, expect, it } from 'vitest';
import {
  commitFindReplaceVersion,
  createDocFromTemplate,
  createTemplateFromDoc,
  db,
  ensureSeeded,
  FIND_REPLACE_LABEL,
  getDoc,
  getTemplate,
  getVersion,
  listVersions,
  restoreExactVersionSnapshot,
  updateDocPendingOcrCount,
} from '../../src/db';
import { applyFieldUpdates } from '../../src/lib/detectFields';
import { findMatchesInDoc, replaceMatchesInDoc } from '../../src/lib/findReplace';
import { toNfc } from '../../src/lib/normalize';
import { docToHtml } from '../../src/model/docToHtml';
import type { TiptapJSON } from '../../src/model/types';
import { createSection7SampleDoc } from '../../src/templates/builtInTemplates';

function extractWordsForField(node: TiptapJSON, fieldId: string): string[] {
  const out: string[] = [];
  if (node.type === 'text' && Array.isArray(node.marks)) {
    const match = node.marks.find(
      (m) => m.type === 'field' && m.attrs?.fieldId === fieldId && m.attrs?.display === 'words'
    );
    if (match && typeof node.text === 'string') {
      out.push(node.text);
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      out.push(...extractWordsForField(child, fieldId));
    }
  }
  return out;
}

describe('findReplace.ts (SPEC § 5.5)', () => {
  it('finds "15,000" in 2 places on Section 7 sample and updates both plus Hindi words on Replace all', () => {
    const sample = createSection7SampleDoc();
    const updatedTo15k = applyFieldUpdates(
      sample.content,
      sample.fields.map((f) => (f.id === 'f_rent' ? { ...f, value: '15000' } : f)),
      ['f_rent'],
      'hi'
    );

    const matches = findMatchesInDoc(updatedTo15k.content, updatedTo15k.fields, '15,000');
    expect(matches).toHaveLength(2);
    expect(matches[0].locationLabel).toBe('Table');
    expect(matches[0].fieldId).toBe('f_rent');
    expect(matches[0].fieldLabel).toBe('Monthly Rent');
    expect(matches[1].locationLabel).toBe('Clause 1');
    expect(matches[1].clauseNumber).toBe(1);
    expect(matches[1].clauseId).toBe('c1');
    expect(matches[1].fieldId).toBe('f_rent');
    expect(matches[1].context40).toContain('15,000');

    // Requires explicit confirmation when matches intersect a Field
    const guardResult = replaceMatchesInDoc(
      updatedTo15k.content,
      updatedTo15k.fields,
      matches.map((m) => m.id),
      '15,000',
      '18,000',
      {
        matchWholeWord: false,
        ignoreNukta: true,
        alsoUpdateAmountInWords: true,
        allowFieldUpdate: false,
      },
      'hi'
    );
    expect(guardResult.requiresFieldConfirm).toBe(true);
    expect(guardResult.affectedFieldLabels).toEqual(['Monthly Rent']);
    expect(guardResult.replacedCount).toBe(0);
    expect(guardResult.content).toEqual(updatedTo15k.content);

    // Replacing with allowFieldUpdate updates both occurrences and "पंद्रह हज़ार" -> "अठारह हज़ार"
    const replaced = replaceMatchesInDoc(
      updatedTo15k.content,
      updatedTo15k.fields,
      matches.map((m) => m.id),
      '15,000',
      '18,000',
      {
        matchWholeWord: false,
        ignoreNukta: true,
        alsoUpdateAmountInWords: true,
        allowFieldUpdate: true,
      },
      'hi'
    );

    expect(replaced.requiresFieldConfirm).toBe(false);
    expect(replaced.updatedFieldIds).toEqual(['f_rent']);
    expect(replaced.replacedCount).toBe(2);
    expect(replaced.fields.find((f) => f.id === 'f_rent')?.value).toBe('18000');
    expect(extractWordsForField(replaced.content, 'f_rent')).toEqual(['अठारह हज़ार रुपये']);

    const html = docToHtml(replaced.content, { fields: replaced.fields, docLang: 'hi' });
    expect(html).toContain('18,000');
    expect(html).toContain('अठारह हज़ार रुपये');
    expect(html).not.toContain('15,000');
    expect(html).not.toContain('पंद्रह हज़ार');
  });

  it('preserves existing words text when alsoUpdateAmountInWords is false', () => {
    const sample = createSection7SampleDoc();
    const updatedTo15k = applyFieldUpdates(
      sample.content,
      sample.fields.map((f) => (f.id === 'f_rent' ? { ...f, value: '15000' } : f)),
      ['f_rent'],
      'hi'
    );
    const matches = findMatchesInDoc(updatedTo15k.content, updatedTo15k.fields, '15,000');

    const replaced = replaceMatchesInDoc(
      updatedTo15k.content,
      updatedTo15k.fields,
      matches.map((m) => m.id),
      '15,000',
      '18,000',
      {
        matchWholeWord: false,
        ignoreNukta: true,
        alsoUpdateAmountInWords: false,
        allowFieldUpdate: true,
      },
      'hi'
    );

    expect(replaced.fields.find((f) => f.id === 'f_rent')?.value).toBe('18000');
    expect(extractWordsForField(replaced.content, 'f_rent')).toEqual(['पंद्रह हज़ार रुपये']);
  });

  it('updates inline plain-text numeric amount and trailing parenthesized words in Hindi and English', () => {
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
                  text: 'किरायेदार ₹15,000/- (पंद्रह हज़ार रुपये) प्रति माह देगा।',
                },
              ],
            },
          ],
        },
        {
          type: 'clause',
          attrs: { id: 'c2', number: 2 },
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Monthly rent is Rs. 15,000/- (Fifteen Thousand Rupees Only).',
                },
              ],
            },
          ],
        },
      ],
    };

    const matches = findMatchesInDoc(plainDoc, [], '15000');
    expect(matches).toHaveLength(2);
    expect(matches.every((m) => m.fieldId === undefined)).toBe(true);

    const replaced = replaceMatchesInDoc(
      plainDoc,
      [],
      matches.map((m) => m.id),
      '15000',
      '18000',
      {
        matchWholeWord: false,
        ignoreNukta: true,
        alsoUpdateAmountInWords: true,
      },
      'hi'
    );

    expect(replaced.requiresFieldConfirm).toBe(false);
    expect(replaced.replacedCount).toBe(2);
    const html = docToHtml(replaced.content, { docLang: 'hi' });
    expect(html).toContain('₹18,000/- (अठारह हज़ार रुपये)');
    expect(html).toContain('Rs. 18,000/- (Eighteen Thousand Rupees Only)');
  });
});

describe('templates, versions, and OCR count DB extensions (Phase 5)', () => {
  beforeEach(async () => {
    await db.transaction(
      'rw',
      [db.docs, db.versions, db.files, db.templates, db.settings],
      async () => {
        await db.docs.clear();
        await db.versions.clear();
        await db.files.clear();
        await db.templates.clear();
        await db.settings.clear();
      }
    );
  });

  it('createTemplateFromDoc strips all field values and marked text while preserving structure and NFC', async () => {
    await ensureSeeded();
    const baseTpl = await getTemplate('tpl-rent-hi');
    expect(baseTpl).toBeDefined();
    if (!baseTpl) return;

    const sample = createSection7SampleDoc();
    const doc = await createDocFromTemplate(baseTpl, 'किरायानामा – अमित वर्मा', {
      content: sample.content,
      fields: sample.fields,
    });

    const userTpl = await createTemplateFromDoc(doc.id, 'मेरा कस्टम किरायानामा');
    expect(userTpl.builtIn).toBe(false);
    expect(userTpl.name).toBe(toNfc('मेरा कस्टम किरायानामा'));
    expect(userTpl.lang).toBe('hi');
    expect(userTpl.type).toBe('rent');
    expect(userTpl.fields.length).toBe(sample.fields.length);
    for (const f of userTpl.fields) {
      expect(f.value).toBe('');
      expect(f.confirmed).toBe(false);
    }

    const tplHtml = docToHtml(userTpl.content, { fields: userTpl.fields, docLang: userTpl.lang });
    expect(tplHtml).not.toContain('सुरेश गुप्ता');
    expect(tplHtml).not.toContain('राहुल शर्मा');
    expect(tplHtml).not.toContain('12,000');
    expect(tplHtml).not.toContain('बारह हज़ार रुपये');
    expect(tplHtml).toContain('________');
    expect(tplHtml).toContain('किराया विवरण');
    expect(userTpl.content.content?.filter((n) => n.type === 'clause')).toHaveLength(9);

    // Original document remains intact
    const latest = await getVersion(doc.currentVersionId);
    expect(latest?.fields.find((f) => f.id === 'f_owner')?.value).toBe('सुरेश गुप्ता');
  });

  it('commits Find & Replace versions, restores snapshots, and updates pendingOcrCount', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    if (!tpl) return;

    const sample = createSection7SampleDoc();
    const doc = await createDocFromTemplate(tpl, 'Test Doc', {
      content: sample.content,
      fields: sample.fields,
    });

    const v2 = await commitFindReplaceVersion(doc.id, sample.content, sample.fields);
    expect(v2.version.number).toBe(2);
    expect(v2.version.label).toBe(FIND_REPLACE_LABEL);

    const v3 = await restoreExactVersionSnapshot(
      doc.id,
      'Restored from v1',
      tpl.content,
      tpl.fields
    );
    expect(v3.version.number).toBe(3);
    expect(v3.version.label).toBe('Restored from v1');
    expect(await listVersions(doc.id)).toHaveLength(3);

    const updated = await updateDocPendingOcrCount(doc.id, 4);
    expect(updated?.pendingOcrCount).toBe(4);
    expect((await getDoc(doc.id))?.pendingOcrCount).toBe(4);

    await updateDocPendingOcrCount(doc.id, 0);
    expect((await getDoc(doc.id))?.pendingOcrCount).toBe(0);
  });
});
