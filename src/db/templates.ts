import { nanoid } from 'nanoid';
import { toNfc } from '../lib/normalize';
import type { DocType, Field, Lang, Template, TiptapJSON } from '../model/types';
import { db } from './dexie';
import { getLatestVersion, getVersion } from './versions';

const BUILT_IN_ORDER = new Map<string, number>([
  ['tpl-rent-hi', 0],
  ['tpl-rent-en', 1],
  ['tpl-sale-en', 2],
  ['tpl-sale-hi', 3],
  ['tpl-leave-licence-en', 4],
  ['tpl-transfer-noc-en', 5],
  ['tpl-seller-indemnity-en', 6],
  ['tpl-buyer-indemnity-en', 7],
  ['tpl-transfer-checklist-en', 8],
  ['tpl-bayana-receipt-en', 9],
  ['tpl-possession-letter-en', 10],
  ['tpl-landlord-noc-en', 11],
  ['tpl-property-affidavit-en', 12],
]);

const FIELD_BLANK_PLACEHOLDER = '________';

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stripFieldValuesInContent(node: TiptapJSON): TiptapJSON {
  const cloned: TiptapJSON = { type: node.type };
  if (node.attrs) {
    const nextAttrs = { ...node.attrs };
    if (Array.isArray(nextAttrs.parties)) {
      nextAttrs.parties = nextAttrs.parties.map((p) => toNfc(String(p)));
    }
    cloned.attrs = nextAttrs;
  }

  if (Array.isArray(node.marks)) {
    cloned.marks = node.marks.map((m) => ({
      ...m,
      ...(m.attrs ? { attrs: { ...m.attrs } } : {}),
    }));
  }

  if (typeof node.text === 'string') {
    const fieldMark = Array.isArray(node.marks)
      ? node.marks.find((m) => m.type === 'field')
      : undefined;
    const display = fieldMark?.attrs?.display;
    const isClearableFieldMark =
      Boolean(fieldMark) &&
      (display === undefined ||
        display === 'value' ||
        display === 'words' ||
        display === 'date_long');
    cloned.text = isClearableFieldMark ? FIELD_BLANK_PLACEHOLDER : toNfc(node.text);
  }

  if (Array.isArray(node.content)) {
    cloned.content = node.content.map((child) => stripFieldValuesInContent(child));
  }

  return cloned;
}

/**
 * Lists all templates with built-in templates first in canonical order.
 */
export async function listTemplates(): Promise<Template[]> {
  const all = await db.templates.toArray();
  return all.sort((a, b) => {
    if (a.builtIn !== b.builtIn) {
      return a.builtIn ? -1 : 1;
    }
    if (a.builtIn && b.builtIn) {
      const idxA = BUILT_IN_ORDER.get(a.id) ?? 999;
      const idxB = BUILT_IN_ORDER.get(b.id) ?? 999;
      if (idxA !== idxB) {
        return idxA - idxB;
      }
    }
    return a.name.localeCompare(b.name);
  });
}

/**
 * Retrieves a single template by ID.
 */
export async function getTemplate(id: string): Promise<Template | undefined> {
  return db.templates.get(id);
}

/**
 * Saves or updates a user template.
 */
export async function saveTemplate(template: Template): Promise<Template> {
  await db.templates.put(template);
  return template;
}

/**
 * Deletes a user-created template (built-in templates cannot be deleted).
 */
export async function deleteTemplate(id: string): Promise<void> {
  const existing = await db.templates.get(id);
  if (!existing || existing.builtIn) {
    return;
  }
  await db.templates.delete(id);
}

/**
 * Creates and persists a reusable user template (`builtIn: false`) from an existing document.
 * Clears every field's `value` and `confirmed` flag, resets `field`-marked text
 * (`value` / `words` / `date_long`) to `'________'`, preserves document structure, and
 * normalizes all strings to Unicode NFC.
 */
export async function createTemplateFromDoc(
  docId: string,
  name?: string,
  overrideContent?: TiptapJSON,
  overrideFields?: Field[]
): Promise<Template> {
  const doc = await db.docs.get(docId);
  if (!doc) {
    throw new Error(`Document not found: ${docId}`);
  }

  let sourceContent = overrideContent;
  let sourceFields = overrideFields;

  if (!sourceContent || !sourceFields) {
    const currentVersion =
      (await getVersion(doc.currentVersionId)) ?? (await getLatestVersion(docId));
    if (!sourceContent) {
      sourceContent = currentVersion?.content ?? {
        type: 'doc',
        content: [{ type: 'paragraph' }],
      };
    }
    if (!sourceFields) {
      sourceFields = currentVersion?.fields ?? [];
    }
  }

  const clearedFields: Field[] = deepClone(sourceFields).map((field) => ({
    ...field,
    label: toNfc(field.label),
    value: '',
    confirmed: false,
  }));

  const strippedContent = stripFieldValuesInContent(deepClone(sourceContent));
  const resolvedName = toNfc((name ?? doc.title).trim() || doc.title);

  const template: Template = {
    id: `tpl-user-${nanoid(8)}`,
    name: resolvedName,
    lang: doc.lang,
    type: doc.type,
    content: strippedContent,
    fields: clearedFields,
    builtIn: false,
  };

  return saveTemplate(template);
}

export interface CreateBlankTemplateInput {
  name: string;
  type: DocType;
  lang: Lang;
  heading?: string;
  partyLabels?: [string, string];
  clauseCount?: number;
}

function collectReferencedFieldIds(node: TiptapJSON, out: string[], seen: Set<string>): void {
  if (Array.isArray(node.marks)) {
    for (const mark of node.marks) {
      if (mark.type === 'field' && typeof mark.attrs?.fieldId === 'string') {
        const fid = mark.attrs.fieldId;
        if (fid && !seen.has(fid)) {
          seen.add(fid);
          out.push(fid);
        }
      }
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectReferencedFieldIds(child, out, seen);
    }
  }
}

/**
 * Syncs `template.fields` against `field` marks referenced in `content`, preserving
 * field metadata for existing marks and resetting values for reusable templates.
 */
export function syncTemplateFieldsWithContent(
  content: TiptapJSON,
  existingFields: Field[]
): Field[] {
  const orderedIds: string[] = [];
  collectReferencedFieldIds(content, orderedIds, new Set<string>());
  const byId = new Map(existingFields.map((f) => [f.id, f]));

  return orderedIds.map((id, idx) => {
    const prev = byId.get(id);
    if (prev) {
      return {
        ...prev,
        label: toNfc(prev.label),
        value: '',
        confirmed: false,
      };
    }
    return {
      id,
      role: 'custom',
      label: `Field ${idx + 1}`,
      kind: 'text',
      value: '',
      confirmed: false,
    };
  });
}

/**
 * Creates a brand-new user template (`builtIn: false`) with editable heading,
 * starter clauses, default party & date fields, and customizable signature labels.
 */
export async function createBlankTemplate(input: CreateBlankTemplateInput): Promise<Template> {
  const cleanName = toNfc(input.name.trim()) || 'Custom Template';
  const cleanHeading = toNfc((input.heading ?? cleanName).trim() || cleanName).toUpperCase();
  const isHindi = input.lang === 'hi';

  const defaultParties: [string, string] = isHindi
    ? ['प्रथम पक्ष के हस्ताक्षर', 'द्वितीय पक्ष के हस्ताक्षर']
    : ['First Party Signature', 'Second Party Signature'];

  const party1 = toNfc((input.partyLabels?.[0] ?? '').trim()) || defaultParties[0];
  const party2 = toNfc((input.partyLabels?.[1] ?? '').trim()) || defaultParties[1];
  const clausesTotal = Math.max(1, Math.min(10, input.clauseCount ?? 3));

  const fields: Field[] = [
    {
      id: 'f_date',
      role: 'agreement_date',
      label: 'Date',
      kind: 'date',
      value: '',
      confirmed: false,
    },
    {
      id: 'f_party1',
      role: 'seller',
      label: 'First Party Name',
      kind: 'name',
      value: '',
      confirmed: false,
    },
    {
      id: 'f_party2',
      role: 'buyer',
      label: 'Second Party Name',
      kind: 'name',
      value: '',
      confirmed: false,
    },
    {
      id: 'f_property',
      role: 'property_address',
      label: 'Property / Unit Details',
      kind: 'address',
      value: '',
      confirmed: false,
    },
  ];

  const introContent: TiptapJSON[] = isHindi
    ? [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: toNfc('यह दस्तावेज़ आज दिनांक ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_date', display: 'value' } }],
            },
            { type: 'text', text: toNfc(' को प्रथम पक्ष ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_party1', display: 'value' } }],
            },
            { type: 'text', text: toNfc(' एवं द्वितीय पक्ष ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_party2', display: 'value' } }],
            },
            { type: 'text', text: toNfc(' के मध्य संपत्ति ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_property', display: 'value' } }],
            },
            { type: 'text', text: toNfc(' के संबंध में निष्पादित किया गया।') },
          ],
        },
      ]
    : [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: toNfc('This document is executed on ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_date', display: 'date_long' } }],
            },
            { type: 'text', text: toNfc(' between ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_party1', display: 'value' } }],
            },
            { type: 'text', text: toNfc(' (First Party) and ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_party2', display: 'value' } }],
            },
            { type: 'text', text: toNfc(' (Second Party) in respect of Property ') },
            {
              type: 'text',
              text: FIELD_BLANK_PLACEHOLDER,
              marks: [{ type: 'field', attrs: { fieldId: 'f_property', display: 'value' } }],
            },
            { type: 'text', text: toNfc('.') },
          ],
        },
      ];

  const starterClauses: TiptapJSON[] = Array.from({ length: clausesTotal }, (_, index) => ({
    type: 'clause',
    attrs: { id: `c${index + 1}`, number: index + 1 },
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: isHindi
              ? toNfc(`शर्त ${index + 1}: यहाँ अपनी शर्त लिखें।`)
              : `Enter clause ${index + 1} terms here.`,
          },
        ],
      },
    ],
  }));

  const template: Template = {
    id: `tpl-user-${nanoid(8)}`,
    name: cleanName,
    lang: input.lang,
    type: input.type,
    builtIn: false,
    fields,
    content: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1, textAlign: 'center' },
          content: [{ type: 'text', text: cleanHeading }],
        },
        ...introContent,
        ...starterClauses,
        {
          type: 'signatureBlock',
          attrs: { parties: [party1, party2] },
        },
      ],
    },
  };

  return saveTemplate(template);
}

/**
 * Duplicates any existing template into a new editable user template (`builtIn: false`).
 */
export async function duplicateTemplate(sourceId: string, customName?: string): Promise<Template> {
  const source = await db.templates.get(sourceId);
  if (!source) {
    throw new Error(`Template not found: ${sourceId}`);
  }

  const resolvedName = toNfc(
    (customName ?? `${source.name} (Copy)`).trim() || `${source.name} (Copy)`
  );

  const duplicate: Template = {
    id: `tpl-user-${nanoid(8)}`,
    name: resolvedName,
    lang: source.lang,
    type: source.type,
    builtIn: false,
    content: deepClone(source.content),
    fields: deepClone(source.fields).map((f) => ({
      ...f,
      label: toNfc(f.label),
      value: '',
      confirmed: false,
    })),
  };

  return saveTemplate(duplicate);
}

/**
 * Updates an existing user-created template (`builtIn: false`).
 */
export async function updateUserTemplate(
  id: string,
  updates: Partial<Pick<Template, 'name' | 'lang' | 'type' | 'content' | 'fields'>>
): Promise<Template> {
  const existing = await db.templates.get(id);
  if (!existing) {
    throw new Error(`Template not found: ${id}`);
  }
  if (existing.builtIn) {
    throw new Error('Built-in templates cannot be overwritten directly.');
  }

  const nextContent = updates.content ? deepClone(updates.content) : existing.content;
  const candidateFields = updates.fields ? deepClone(updates.fields) : existing.fields;
  const next: Template = {
    ...existing,
    name: updates.name !== undefined ? toNfc(updates.name.trim()) || existing.name : existing.name,
    lang: updates.lang ?? existing.lang,
    type: updates.type ?? existing.type,
    content: nextContent,
    fields: syncTemplateFieldsWithContent(nextContent, candidateFields),
    builtIn: false,
  };

  return saveTemplate(next);
}
