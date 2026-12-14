import { nanoid } from 'nanoid';
import { toNfc } from '../lib/normalize';
import type {
  AgreementDoc,
  DocStatus,
  DocType,
  DocumentFilter,
  Field,
  Lang,
  PageSettings,
  Settings,
  StoredFile,
  Template,
  TiptapJSON,
  Version,
} from '../model/types';
import { db } from './dexie';
import { saveFile } from './files';
import { getSettings, resolveDefaultPageSettings } from './settings';

export interface DocCounts {
  total: number;
  drafts: number;
  completed: number;
  templates: number;
}

export interface CreateDocFromTemplateOptions {
  content?: TiptapJSON;
  fields?: Field[];
  pageSettings?: Partial<PageSettings>;
}

export interface CreateDocFromImportInput {
  title: string;
  type: DocType;
  lang: Lang;
  content: TiptapJSON;
  fields: Field[];
  originalFile: StoredFile;
  pageSettings?: Partial<PageSettings>;
  pendingOcrCount?: number;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeTiptapJson(node: TiptapJSON): TiptapJSON {
  const cloned = deepClone(node);
  const visit = (current: TiptapJSON): void => {
    if (typeof current.text === 'string') {
      current.text = toNfc(current.text);
    }
    if (Array.isArray(current.content)) {
      for (const child of current.content) {
        visit(child);
      }
    }
  };
  visit(cloned);
  return cloned;
}

function normalizeFields(fields: Field[]): Field[] {
  return deepClone(fields).map((field) => ({
    ...field,
    label: toNfc(field.label),
    value: toNfc(field.value),
  }));
}

function resolvePageSettings(
  lang: Lang,
  settings: Settings,
  override?: Partial<PageSettings>
): PageSettings {
  const base = resolveDefaultPageSettings(settings, lang);
  return {
    size: 'A4',
    marginMm: {
      ...base.marginMm,
      ...override?.marginMm,
    },
    fontSizePt: override?.fontSizePt ?? base.fontSizePt,
    numbering: override?.numbering ?? base.numbering,
    footer: override?.footer ?? base.footer,
    stampPaperTopGapMm: override?.stampPaperTopGapMm ?? base.stampPaperTopGapMm,
    ...(override?.header !== undefined ? { header: override.header } : {}),
  };
}

/**
 * Lists documents sorted by most recently updated, optionally filtered.
 */
export async function listDocs(filter?: DocumentFilter): Promise<AgreementDoc[]> {
  const docs = await db.docs.orderBy('updatedAt').reverse().toArray();
  if (!filter) {
    return docs;
  }

  const query = toNfc(filter.query ?? '').trim().toLowerCase();
  const filtered = docs.filter((doc) => {
    if (filter.status !== 'all' && doc.status !== filter.status) {
      return false;
    }
    if (filter.type !== 'all' && doc.type !== filter.type) {
      return false;
    }
    return true;
  });

  if (query.length === 0) {
    return filtered;
  }

  const matching: AgreementDoc[] = [];
  for (const doc of filtered) {
    if (toNfc(doc.title).toLowerCase().includes(query)) {
      matching.push(doc);
      continue;
    }
    const version = await db.versions.get(doc.currentVersionId);
    const hasFieldMatch =
      version?.fields.some((f) => toNfc(f.value).toLowerCase().includes(query)) ?? false;
    if (hasFieldMatch) {
      matching.push(doc);
    }
  }
  return matching;
}

/**
 * Retrieves a single document by ID.
 */
export async function getDoc(id: string): Promise<AgreementDoc | undefined> {
  return db.docs.get(id);
}

/**
 * Creates a new draft AgreementDoc and Version 1 from a template without mutating the template.
 */
export async function createDocFromTemplate(
  template: Template,
  customTitle?: string,
  options?: CreateDocFromTemplateOptions
): Promise<AgreementDoc> {
  const settings = await getSettings();
  const now = Date.now();
  const docId = nanoid();
  const versionId = nanoid();

  const resolvedTitle = toNfc((customTitle ?? template.name).trim() || template.name);
  const pageSettings = resolvePageSettings(
    template.lang,
    settings,
    options?.pageSettings
  );

  const doc: AgreementDoc = {
    id: docId,
    title: resolvedTitle,
    type: template.type,
    lang: template.lang,
    status: 'draft',
    templateId: template.id,
    currentVersionId: versionId,
    createdAt: now,
    updatedAt: now,
    pageSettings,
  };

  const version: Version = {
    id: versionId,
    docId,
    number: 1,
    label: 'Created from template',
    content: options?.content
      ? normalizeTiptapJson(options.content)
      : deepClone(template.content),
    fields: options?.fields ? normalizeFields(options.fields) : deepClone(template.fields),
    createdAt: now,
  };

  await db.transaction('rw', db.docs, db.versions, async () => {
    await db.docs.put(doc);
    await db.versions.put(version);
  });

  return doc;
}

/**
 * Saves an imported original file untouched and creates an AgreementDoc with Version 1 ("Original upload").
 */
export async function createDocFromImport(
  input: CreateDocFromImportInput
): Promise<{ doc: AgreementDoc; version: Version }> {
  const originalFileToSave: StoredFile =
    input.originalFile.kind === 'original'
      ? input.originalFile
      : { ...input.originalFile, kind: 'original' };
  const savedOriginal = await saveFile(originalFileToSave);

  const settings = await getSettings();
  const now = Date.now();
  const docId = nanoid();
  const versionId = nanoid();

  const resolvedTitle =
    toNfc(input.title).trim() || toNfc(savedOriginal.name).trim() || 'Agreement';
  const pageSettings = resolvePageSettings(
    input.lang,
    settings,
    input.pageSettings
  );

  const doc: AgreementDoc = {
    id: docId,
    title: resolvedTitle,
    type: input.type,
    lang: input.lang,
    status: 'draft',
    originalFileId: savedOriginal.id,
    currentVersionId: versionId,
    createdAt: now,
    updatedAt: now,
    pageSettings,
    ...(input.pendingOcrCount !== undefined
      ? { pendingOcrCount: Math.max(0, Math.trunc(input.pendingOcrCount)) }
      : {}),
  };

  const version: Version = {
    id: versionId,
    docId,
    number: 1,
    label: 'Original upload',
    content: normalizeTiptapJson(input.content),
    fields: normalizeFields(input.fields),
    createdAt: now,
  };

  await db.transaction('rw', db.docs, db.versions, async () => {
    await db.docs.put(doc);
    await db.versions.put(version);
  });

  return { doc, version };
}

/**
 * Renames a document title (normalized to NFC) and updates `updatedAt`.
 */
export async function renameDoc(id: string, title: string): Promise<AgreementDoc | undefined> {
  const existing = await db.docs.get(id);
  if (!existing) {
    return undefined;
  }
  const normalized = toNfc(title).trim();
  if (normalized.length === 0) {
    return existing;
  }
  const updated: AgreementDoc = {
    ...existing,
    title: normalized,
    updatedAt: Date.now(),
  };
  await db.docs.put(updated);
  return updated;
}

/**
 * Duplicates a document and its latest content as a new draft with Version 1.
 */
export async function duplicateDoc(id: string): Promise<AgreementDoc> {
  return db.transaction('rw', db.docs, db.versions, async () => {
    const source = await db.docs.get(id);
    if (!source) {
      throw new Error(`Document not found: ${id}`);
    }

    let sourceVersion = await db.versions.get(source.currentVersionId);
    if (!sourceVersion) {
      const versions = await db.versions.where('docId').equals(id).sortBy('number');
      sourceVersion = versions[versions.length - 1];
    }

    const now = Date.now();
    const newDocId = nanoid();
    const newVersionId = nanoid();

    const copyDoc: AgreementDoc = {
      ...deepClone(source),
      id: newDocId,
      title: toNfc(`${source.title} (Copy)`),
      status: 'draft',
      currentVersionId: newVersionId,
      createdAt: now,
      updatedAt: now,
    };

    const copyVersion: Version = {
      id: newVersionId,
      docId: newDocId,
      number: 1,
      label: 'Duplicated',
      content: sourceVersion
        ? deepClone(sourceVersion.content)
        : { type: 'doc', content: [{ type: 'paragraph' }] },
      fields: sourceVersion ? deepClone(sourceVersion.fields) : [],
      createdAt: now,
    };

    await db.docs.put(copyDoc);
    await db.versions.put(copyVersion);
    return copyDoc;
  });
}

/**
 * Deletes a document, its versions, and any orphaned files not referenced elsewhere.
 */
export async function deleteDoc(id: string): Promise<void> {
  await db.transaction('rw', db.docs, db.versions, db.files, async () => {
    const doc = await db.docs.get(id);
    if (!doc) {
      return;
    }

    const docVersions = await db.versions.where('docId').equals(id).toArray();
    const candidateFileIds = new Set<string>();
    if (doc.originalFileId) {
      candidateFileIds.add(doc.originalFileId);
    }
    for (const version of docVersions) {
      if (version.pdfFileId) {
        candidateFileIds.add(version.pdfFileId);
      }
    }

    await db.versions.where('docId').equals(id).delete();
    await db.docs.delete(id);

    if (candidateFileIds.size > 0) {
      const remainingDocs = await db.docs.toArray();
      for (const remaining of remainingDocs) {
        if (remaining.originalFileId) {
          candidateFileIds.delete(remaining.originalFileId);
        }
      }
      const remainingVersions = await db.versions.toArray();
      for (const remainingVer of remainingVersions) {
        if (remainingVer.pdfFileId) {
          candidateFileIds.delete(remainingVer.pdfFileId);
        }
      }
      for (const fileId of candidateFileIds) {
        await db.files.delete(fileId);
      }
    }
  });
}

/**
 * Updates a document's draft/completed status.
 */
export async function updateDocStatus(
  id: string,
  status: DocStatus
): Promise<AgreementDoc | undefined> {
  const existing = await db.docs.get(id);
  if (!existing) {
    return undefined;
  }
  const updated: AgreementDoc = {
    ...existing,
    status,
    updatedAt: Date.now(),
  };
  await db.docs.put(updated);
  return updated;
}

/**
 * Updates a document's A4 page settings cleanly.
 */
export async function updateDocPageSettings(
  id: string,
  patch: Partial<PageSettings>
): Promise<AgreementDoc | undefined> {
  const existing = await db.docs.get(id);
  if (!existing) {
    return undefined;
  }
  const updatedPageSettings: PageSettings = {
    ...existing.pageSettings,
    ...patch,
    marginMm: {
      ...existing.pageSettings.marginMm,
      ...patch.marginMm,
    },
  };
  const updated: AgreementDoc = {
    ...existing,
    pageSettings: updatedPageSettings,
    updatedAt: Date.now(),
  };
  await db.docs.put(updated);
  return updated;
}

/**
 * Updates a document's pending OCR review word count cleanly.
 */
export async function updateDocPendingOcrCount(
  docId: string,
  count: number
): Promise<AgreementDoc | undefined> {
  const existing = await db.docs.get(docId);
  if (!existing) {
    return undefined;
  }
  const normalizedCount = Math.max(0, Math.trunc(count));
  const updated: AgreementDoc = {
    ...existing,
    pendingOcrCount: normalizedCount,
    updatedAt: Date.now(),
  };
  await db.docs.put(updated);
  return updated;
}

/**
 * Returns dashboard document and template counts.
 */
export async function getDocCounts(): Promise<DocCounts> {
  const [total, drafts, completed, templates] = await Promise.all([
    db.docs.count(),
    db.docs.where('status').equals('draft').count(),
    db.docs.where('status').equals('completed').count(),
    db.templates.count(),
  ]);

  return { total, drafts, completed, templates };
}
