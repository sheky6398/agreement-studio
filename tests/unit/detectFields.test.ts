import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { deserialize, serialize } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { importDocx } from '../../src/import/importDocx';
import { importPdf } from '../../src/import/importPdf';
import { buildTiptapFromBlocks, plainLinesToBlocks } from '../../src/import/structure';
import {
  applyFieldUpdates,
  countFieldOccurrences,
  detectFieldsInDoc,
  markSelectedTextAsField,
} from '../../src/lib/detectFields';
import { toNfc } from '../../src/lib/normalize';
import { docToHtml } from '../../src/model/docToHtml';
import type { Field, FieldRole, TiptapJSON } from '../../src/model/types';
import { createSection7SampleDoc } from '../../src/templates/builtInTemplates';

if (typeof globalThis.ReadableStream !== 'function') {
  globalThis.ReadableStream = NodeReadableStream as unknown as typeof globalThis.ReadableStream;
}
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (<T>(value: T): T =>
    deserialize(serialize(value)) as T) as typeof globalThis.structuredClone;
}

function getByRole(fields: Field[], role: FieldRole): Field {
  const found = fields.find((f) => f.role === role);
  if (!found) {
    throw new Error(`Expected field with role ${role}`);
  }
  return found;
}

function collectWordsMarks(node: TiptapJSON, fieldId: string): string[] {
  const results: string[] = [];
  if (node.type === 'text' && Array.isArray(node.marks)) {
    const match = node.marks.find(
      (m) =>
        m.type === 'field' &&
        m.attrs?.fieldId === fieldId &&
        m.attrs?.display === 'words'
    );
    if (match && typeof node.text === 'string') {
      results.push(node.text);
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      results.push(...collectWordsMarks(child, fieldId));
    }
  }
  return results;
}

function assertSection7Acceptance(
  content: TiptapJSON,
  docLang: 'hi' | 'en' | 'mixed'
): void {
  const detected = detectFieldsInDoc(content, { docLang });

  const owner = getByRole(detected.fields, 'owner');
  const tenant = getByRole(detected.fields, 'tenant');
  const address = getByRole(detected.fields, 'property_address');
  const rent = getByRole(detected.fields, 'monthly_rent');
  const deposit = getByRole(detected.fields, 'security_deposit');
  const start = getByRole(detected.fields, 'start_date');
  const end = getByRole(detected.fields, 'end_date');
  const notice = getByRole(detected.fields, 'notice_period');
  const increment = getByRole(detected.fields, 'annual_increment');
  const dueDay = getByRole(detected.fields, 'rent_due_day');
  const agreementDate = getByRole(detected.fields, 'agreement_date');

  expect(owner.value).toBe('सुरेश गुप्ता');
  expect(tenant.value).toBe('राहुल शर्मा');
  expect(address.value).toBe('मकान नं. 45, विकास नगर, लखनऊ');
  expect(rent.value).toBe('12000');
  expect(deposit.value).toBe('40000');
  expect(start.value).toBe('2027-01-01');
  expect(end.value).toBe('2027-11-30');
  expect(notice.value).toBe('एक माह');
  expect(increment.value).toBe('5');
  expect(dueDay.value).toBe('5');
  expect(agreementDate.value).toBe('2026-12-28');

  for (const field of detected.fields) {
    expect(field.confirmed).toBe(false);
    expect(field.value).toBe(toNfc(field.value));
  }

  expect(detected.countsByFieldId[owner.id]).toBe(3);
  expect(detected.countsByFieldId[tenant.id]).toBe(3);
  expect(detected.countsByFieldId[address.id]).toBe(1);
  expect(detected.countsByFieldId[rent.id]).toBe(2);
  expect(detected.countsByFieldId[deposit.id]).toBe(2);
  expect(detected.countsByFieldId[start.id]).toBe(2);
  expect(detected.countsByFieldId[end.id]).toBe(2);
  expect(detected.countsByFieldId[notice.id]).toBe(2);
  expect(detected.countsByFieldId[increment.id]).toBe(1);
  expect(detected.countsByFieldId[dueDay.id]).toBe(1);
  expect(detected.countsByFieldId[agreementDate.id]).toBe(1);

  expect(collectWordsMarks(detected.content, rent.id)).toEqual(['बारह हज़ार रुपये']);
  expect(collectWordsMarks(detected.content, deposit.id)).toEqual(['चालीस हज़ार रुपये']);
}

describe('detectFields.ts (SPEC § 5.2 & § 5.3)', () => {
  it('detects all Section 7 fields and exact counts from sample-rent-hi.txt', () => {
    const txt = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.txt'),
      'utf8'
    );
    const doc = buildTiptapFromBlocks(plainLinesToBlocks(txt.split(/\r?\n/)));
    assertSection7Acceptance(doc, 'hi');
  });

  it('detects all Section 7 fields and exact counts from sample-rent-hi.docx via importDocx', async () => {
    const buf = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx')
    );
    const file = new File([buf], 'sample-rent-hi.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const parsed = await importDocx(file, 'sample-rent-hi.docx');
    assertSection7Acceptance(parsed.content, parsed.lang);
  });

  it('detects all Section 7 fields and exact counts from sample-rent-hi.pdf via importPdf', async () => {
    const buf = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.pdf')
    );
    const file = new File([buf], 'sample-rent-hi.pdf', {
      type: 'application/pdf',
    });
    const parsed = await importPdf(file, {
      filename: 'sample-rent-hi.pdf',
      disableWorker: true,
    });
    assertSection7Acceptance(parsed.content, parsed.lang);
  });

  it('updates rent 12000 -> 15000 across table, clause 1, and words (2 places) without duplicate ₹', async () => {
    const buf = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx')
    );
    const parsed = await importDocx(
      new File([buf], 'sample-rent-hi.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
    );
    const detected = detectFieldsInDoc(parsed.content, { docLang: parsed.lang });
    const rentField = getByRole(detected.fields, 'monthly_rent');

    const nextFields = detected.fields.map((f) =>
      f.id === rentField.id ? { ...f, value: '15000' } : f
    );

    const updated = applyFieldUpdates(
      detected.content,
      nextFields,
      [rentField.id],
      'hi'
    );

    expect(updated.updatedPlaces).toBe(2);
    const updatedRent = getByRole(updated.fields, 'monthly_rent');
    expect(updatedRent.value).toBe('15000');
    expect(updatedRent.confirmed).toBe(true);
    expect(collectWordsMarks(updated.content, rentField.id)).toEqual(['पंद्रह हज़ार रुपये']);

    const html = docToHtml(updated.content, {
      fields: updated.fields,
      docLang: 'hi',
      showFieldUnderlines: true,
      highlightedFieldIds: [rentField.id],
    });
    expect(html).toContain('₹<span class="as-field as-field-underlined as-highlight-changed"');
    expect(html).toContain('15,000');
    expect(html).toContain('पंद्रह हज़ार रुपये');
    expect(html).not.toContain('₹₹');
    expect(html).not.toContain('12,000');
  });

  it('updates owner across all 3 places including signatureBlock and applies highlight classes', () => {
    const txt = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.txt'),
      'utf8'
    );
    const doc = buildTiptapFromBlocks(plainLinesToBlocks(txt.split(/\r?\n/)));
    const detected = detectFieldsInDoc(doc, { docLang: 'hi' });
    const ownerField = getByRole(detected.fields, 'owner');

    const nextFields = detected.fields.map((f) =>
      f.id === ownerField.id ? { ...f, value: 'सुरेश कुमार गुप्ता' } : f
    );

    const updated = applyFieldUpdates(
      detected.content,
      nextFields,
      [ownerField.id],
      'hi'
    );

    expect(updated.updatedPlaces).toBe(3);
    expect(getByRole(updated.fields, 'owner').confirmed).toBe(true);

    const html = docToHtml(updated.content, {
      fields: updated.fields,
      docLang: 'hi',
      showFieldUnderlines: true,
      highlightedFieldIds: [ownerField.id],
    });
    expect(html).toContain('(सुरेश कुमार गुप्ता)');
    expect(html).toContain(`class="as-sig-name as-field as-field-underlined as-highlight-changed" data-field-id="${ownerField.id}"`);
  });

  it('preserves existing template field marks and counts occurrences accurately', () => {
    const sample = createSection7SampleDoc();
    const res = detectFieldsInDoc(sample.content, {
      docLang: 'hi',
      existingFields: sample.fields,
    });
    expect(res.fields).toHaveLength(sample.fields.length);
    const owner = getByRole(res.fields, 'owner');
    const tenant = getByRole(res.fields, 'tenant');
    const rent = getByRole(res.fields, 'monthly_rent');
    expect(res.countsByFieldId[owner.id]).toBe(3);
    expect(res.countsByFieldId[tenant.id]).toBe(3);
    expect(res.countsByFieldId[rent.id]).toBe(2);
    expect(countFieldOccurrences(res.content, res.fields)).toEqual(res.countsByFieldId);
  });

  it('marks selected phrase as a custom or named field via markSelectedTextAsField', () => {
    const doc: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'यह अनुबंध लखनऊ शहर में लागू होगा। लखनऊ के न्यायालय क्षेत्र में।' }],
        },
      ],
    };

    const result = markSelectedTextAsField(doc, [], {
      phrase: 'लखनऊ',
      role: 'custom',
      label: 'City',
      kind: 'text',
      markAllOccurrences: true,
    });

    expect(result.placesMarked).toBe(2);
    expect(result.fields).toHaveLength(1);
    expect(result.field.value).toBe('लखनऊ');
    expect(result.field.confirmed).toBe(true);
    const counts = countFieldOccurrences(result.content, result.fields);
    expect(counts[result.field.id]).toBe(2);
  });

  it('detects English rent agreement fields and preserves English style on update', () => {
    const enText = [
      'RENT AGREEMENT',
      '',
      'This Rent Agreement is executed on 1st January 2027 between:',
      'First Party (Landlord): Mr. Rajendra Verma, S/o Late Mohan Verma.',
      'Second Party (Tenant): Mr. Amit Kapoor.',
      'The Landlord Mr. Rajendra Verma lets out residential premises situated at Flat No. 12, Gomti Nagar, Lucknow (hereinafter called Premises).',
      '1. The Tenant shall pay monthly rent of Rs. 20,000/- (Twenty Thousand Rupees Only) on or before the 5th day of every calendar month.',
      '2. The Tenant Mr. Amit Kapoor paid security deposit of Rs. 50,000/- (Fifty Thousand Rupees) from 01-01-2027 to 30-11-2027.',
      '3. Rent shall have 10% annual escalation and either party may give 1 month prior written notice.',
      '',
      'Landlord Signature    Tenant Signature',
    ].join('\n');

    const doc = buildTiptapFromBlocks(plainLinesToBlocks(enText.split('\n')));
    const detected = detectFieldsInDoc(doc, { docLang: 'en' });

    expect(getByRole(detected.fields, 'owner').value).toBe('Rajendra Verma');
    expect(getByRole(detected.fields, 'tenant').value).toBe('Amit Kapoor');
    expect(getByRole(detected.fields, 'property_address').value).toBe('Flat No. 12, Gomti Nagar, Lucknow');
    expect(getByRole(detected.fields, 'monthly_rent').value).toBe('20000');
    expect(getByRole(detected.fields, 'security_deposit').value).toBe('50000');
    expect(getByRole(detected.fields, 'agreement_date').value).toBe('2027-01-01');
    expect(getByRole(detected.fields, 'start_date').value).toBe('2027-01-01');
    expect(getByRole(detected.fields, 'end_date').value).toBe('2027-11-30');
    expect(getByRole(detected.fields, 'rent_due_day').value).toBe('5');
    expect(getByRole(detected.fields, 'annual_increment').value).toBe('10');
    expect(getByRole(detected.fields, 'notice_period').value).toBe('1 month');

    const depositField = getByRole(detected.fields, 'security_deposit');
    const updated = applyFieldUpdates(
      detected.content,
      detected.fields.map((f) => (f.id === depositField.id ? { ...f, value: '60000' } : f)),
      [depositField.id],
      'en'
    );
    // Original deposit words had no "Only" ("Fifty Thousand Rupees"), so style is preserved
    expect(collectWordsMarks(updated.content, depositField.id)).toEqual(['Sixty Thousand Rupees']);
  });
});
