import { nanoid } from 'nanoid';
import { toNfc } from '../lib/normalize';
import type { AgreementDoc, Field, StoredFile, TiptapJSON, Version } from '../model/types';
import { db } from './dexie';
import { saveFile } from './files';

export const WORKING_DRAFT_LABEL = 'Editing draft';
export const CLAUSES_EDITED_LABEL = 'Clauses edited';
export const DETAILS_UPDATED_LABEL = 'Details updated';
export const FIND_REPLACE_LABEL = 'Find & Replace';
export const FINAL_PDF_LABEL = 'Final PDF';

const FINALIZED_SNAPSHOT_LABELS = new Set<string>([
  'Original upload',
  'Created from template',
  'OCR review corrections',
  DETAILS_UPDATED_LABEL,
  CLAUSES_EDITED_LABEL,
  FIND_REPLACE_LABEL,
  FINAL_PDF_LABEL,
]);

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isProtectedSnapshot(version: Version): boolean {
  if (version.number === 1) {
    return true;
  }
  if (version.pdfFileId) {
    return true;
  }
  if (FINALIZED_SNAPSHOT_LABELS.has(version.label)) {
    return true;
  }
  if (version.label.startsWith('Restored')) {
    return true;
  }
  return false;
}

function canUpdateDraftInPlace(version: Version | undefined): version is Version {
  if (!version) {
    return false;
  }
  if (isProtectedSnapshot(version)) {
    return false;
  }
  return version.label === WORKING_DRAFT_LABEL && version.number > 1 && !version.pdfFileId;
}

/**
 * Lists all versions for a document ordered ascending by version number (v1 -> vN).
 */
export async function listVersions(docId: string): Promise<Version[]> {
  return db.versions.where('docId').equals(docId).sortBy('number');
}

/**
 * Retrieves a version by ID.
 */
export async function getVersion(id: string): Promise<Version | undefined> {
  return db.versions.get(id);
}

/**
 * Retrieves the latest (highest-numbered) version for a document.
 */
export async function getLatestVersion(docId: string): Promise<Version | undefined> {
  const versions = await listVersions(docId);
  return versions.length > 0 ? versions[versions.length - 1] : undefined;
}

/**
 * Autosaves the active editing state into an existing 'Editing draft' version
 * (never mutating v1, PDF-linked versions, or finalized snapshots) or creates a new draft version.
 */
export async function autosaveWorkingVersion(
  docId: string,
  content: TiptapJSON,
  fields: Field[]
): Promise<{ doc: AgreementDoc; version: Version }> {
  return db.transaction('rw', db.docs, db.versions, async () => {
    const doc = await db.docs.get(docId);
    if (!doc) {
      throw new Error(`Document not found: ${docId}`);
    }

    const versions = await db.versions.where('docId').equals(docId).sortBy('number');
    const currentVersion =
      versions.find((v) => v.id === doc.currentVersionId) ??
      (versions.length > 0 ? versions[versions.length - 1] : undefined);
    const maxNumber = versions.reduce((max, v) => Math.max(max, v.number), 0);
    const now = Date.now();

    if (canUpdateDraftInPlace(currentVersion)) {
      const updatedVersion: Version = {
        ...currentVersion,
        content: deepClone(content),
        fields: deepClone(fields),
        createdAt: now,
      };
      const updatedDoc: AgreementDoc = {
        ...doc,
        currentVersionId: updatedVersion.id,
        updatedAt: now,
      };
      await db.versions.put(updatedVersion);
      await db.docs.put(updatedDoc);
      return { doc: updatedDoc, version: updatedVersion };
    }

    const newVersion: Version = {
      id: nanoid(),
      docId,
      number: maxNumber + 1,
      label: WORKING_DRAFT_LABEL,
      content: deepClone(content),
      fields: deepClone(fields),
      createdAt: now,
    };
    const updatedDoc: AgreementDoc = {
      ...doc,
      currentVersionId: newVersion.id,
      updatedAt: now,
    };
    await db.versions.put(newVersion);
    await db.docs.put(updatedDoc);
    return { doc: updatedDoc, version: newVersion };
  });
}

/**
 * Commits an edit session snapshot. Promotes an active 'Editing draft' version in place
 * (never mutating v1 or finalized snapshots) or creates a new numbered version.
 */
export async function commitEditSessionVersion(
  docId: string,
  content: TiptapJSON,
  fields: Field[],
  label = CLAUSES_EDITED_LABEL
): Promise<{ doc: AgreementDoc; version: Version }> {
  return db.transaction('rw', db.docs, db.versions, async () => {
    const doc = await db.docs.get(docId);
    if (!doc) {
      throw new Error(`Document not found: ${docId}`);
    }

    const versions = await db.versions.where('docId').equals(docId).sortBy('number');
    const currentVersion =
      versions.find((v) => v.id === doc.currentVersionId) ??
      (versions.length > 0 ? versions[versions.length - 1] : undefined);
    const maxNumber = versions.reduce((max, v) => Math.max(max, v.number), 0);
    const now = Date.now();

    if (canUpdateDraftInPlace(currentVersion)) {
      const promotedVersion: Version = {
        ...currentVersion,
        label,
        content: deepClone(content),
        fields: deepClone(fields),
        createdAt: now,
      };
      const updatedDoc: AgreementDoc = {
        ...doc,
        currentVersionId: promotedVersion.id,
        updatedAt: now,
      };
      await db.versions.put(promotedVersion);
      await db.docs.put(updatedDoc);
      return { doc: updatedDoc, version: promotedVersion };
    }

    const newVersion: Version = {
      id: nanoid(),
      docId,
      number: maxNumber + 1,
      label,
      content: deepClone(content),
      fields: deepClone(fields),
      createdAt: now,
    };
    const updatedDoc: AgreementDoc = {
      ...doc,
      currentVersionId: newVersion.id,
      updatedAt: now,
    };
    await db.versions.put(newVersion);
    await db.docs.put(updatedDoc);
    return { doc: updatedDoc, version: newVersion };
  });
}

/**
 * Always creates a new numbered version v(maxNumber + 1) with the given label.
 */
export async function createNamedVersion(
  docId: string,
  label: string,
  content: TiptapJSON,
  fields: Field[]
): Promise<{ doc: AgreementDoc; version: Version }> {
  return db.transaction('rw', db.docs, db.versions, async () => {
    const doc = await db.docs.get(docId);
    if (!doc) {
      throw new Error(`Document not found: ${docId}`);
    }

    const versions = await db.versions.where('docId').equals(docId).sortBy('number');
    const maxNumber = versions.reduce((max, v) => Math.max(max, v.number), 0);
    const now = Date.now();

    const newVersion: Version = {
      id: nanoid(),
      docId,
      number: maxNumber + 1,
      label,
      content: deepClone(content),
      fields: deepClone(fields),
      createdAt: now,
    };
    const updatedDoc: AgreementDoc = {
      ...doc,
      currentVersionId: newVersion.id,
      updatedAt: now,
    };
    await db.versions.put(newVersion);
    await db.docs.put(updatedDoc);
    return { doc: updatedDoc, version: newVersion };
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceWordsInText(
  text: string,
  replacements: ReadonlyArray<{ original: string; corrected: string }>
): { text: string; changed: boolean } {
  const initial = toNfc(text);
  let current = initial;

  for (const { original, corrected } of replacements) {
    const startsWithWordChar = /^[\p{L}\p{N}\p{M}]/u.test(original);
    const endsWithWordChar = /[\p{L}\p{N}\p{M}]$/u.test(original);
    const prefix = startsWithWordChar ? '(^|[^\\p{L}\\p{N}\\p{M}])' : '()';
    const suffix = endsWithWordChar ? '(?=$|[^\\p{L}\\p{N}\\p{M}])' : '';
    const pattern = new RegExp(`${prefix}${escapeRegExp(original)}${suffix}`, 'gu');
    current = current.replace(pattern, (_match, lead: string) => `${lead}${corrected}`);
  }

  return { text: current, changed: current !== initial };
}

/**
 * Applies OCR word replacements across TiptapJSON text nodes cleanly (NFC-normalized)
 * and commits a new version without mutating v1 ("Original upload").
 */
export async function applyOcrCorrections(
  docId: string,
  replacements: Array<{ original: string; corrected: string }>
): Promise<{ doc: AgreementDoc; version: Version } | null> {
  const normalizedReplacements = replacements
    .map((entry) => ({
      original: toNfc(entry.original),
      corrected: toNfc(entry.corrected),
    }))
    .filter((entry) => entry.original.trim().length > 0 && entry.original !== entry.corrected);

  if (normalizedReplacements.length === 0) {
    return null;
  }

  const doc = await db.docs.get(docId);
  if (!doc) {
    return null;
  }

  const latestVersion = await getLatestVersion(docId);
  if (!latestVersion) {
    return null;
  }

  const nextContent = deepClone(latestVersion.content);
  let anyChanged = false;

  const visit = (node: TiptapJSON): void => {
    if (typeof node.text === 'string') {
      const replaced = replaceWordsInText(node.text, normalizedReplacements);
      if (replaced.changed) {
        anyChanged = true;
      }
      node.text = replaced.text;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        visit(child);
      }
    }
  };
  visit(nextContent);

  if (!anyChanged) {
    return null;
  }

  return createNamedVersion(
    docId,
    'OCR review corrections',
    nextContent,
    latestVersion.fields
  );
}

/**
 * Commits Key Details updates as a new numbered version ("Details updated"),
 * preserving v1 and all prior snapshots intact.
 */
export async function commitDetailsVersion(
  docId: string,
  content: TiptapJSON,
  fields: Field[]
): Promise<{ doc: AgreementDoc; version: Version }> {
  return createNamedVersion(docId, DETAILS_UPDATED_LABEL, content, fields);
}

/**
 * Commits Find & Replace edits as a new numbered version ("Find & Replace"),
 * preserving v1 and all prior snapshots intact.
 */
export async function commitFindReplaceVersion(
  docId: string,
  content: TiptapJSON,
  fields: Field[]
): Promise<{ doc: AgreementDoc; version: Version }> {
  return createNamedVersion(docId, FIND_REPLACE_LABEL, content, fields);
}

/**
 * Creates a new numbered version restoring an exact snapshot of content and fields
 * with the provided label (e.g. "Restored from v2"), never mutating prior versions.
 */
export async function restoreExactVersionSnapshot(
  docId: string,
  label: string,
  content: TiptapJSON,
  fields: Field[]
): Promise<{ doc: AgreementDoc; version: Version }> {
  const normalizedLabel = toNfc(label).trim() || 'Restored';
  return createNamedVersion(docId, normalizedLabel, content, fields);
}

/**
 * Persists a generated PDF Blob as a StoredFile (`kind: 'pdf'`) and creates a new
 * numbered "Final PDF" version linked via `pdfFileId`, keeping v1 and prior versions intact.
 */
export async function commitFinalPdfVersion(
  docId: string,
  content: TiptapJSON,
  fields: Field[],
  pdfBlob: Blob,
  fileName: string
): Promise<{ doc: AgreementDoc; version: Version; file: StoredFile }> {
  const existingDoc = await db.docs.get(docId);
  if (!existingDoc) {
    throw new Error(`Document not found: ${docId}`);
  }

  const now = Date.now();
  const pdfFile: StoredFile = {
    id: nanoid(),
    kind: 'pdf',
    mime: 'application/pdf',
    name: toNfc(fileName),
    size: pdfBlob.size,
    blob: pdfBlob,
    createdAt: now,
  };
  const savedFile = await saveFile(pdfFile);

  try {
    return await db.transaction('rw', db.docs, db.versions, async () => {
      const doc = await db.docs.get(docId);
      if (!doc) {
        throw new Error(`Document not found: ${docId}`);
      }

      const versions = await db.versions.where('docId').equals(docId).sortBy('number');
      const maxNumber = versions.reduce((max, v) => Math.max(max, v.number), 0);
      const versionNow = Date.now();

      const newVersion: Version = {
        id: nanoid(),
        docId,
        number: maxNumber + 1,
        label: FINAL_PDF_LABEL,
        content: deepClone(content),
        fields: deepClone(fields),
        createdAt: versionNow,
        pdfFileId: savedFile.id,
      };
      const updatedDoc: AgreementDoc = {
        ...doc,
        currentVersionId: newVersion.id,
        updatedAt: versionNow,
      };
      await db.versions.put(newVersion);
      await db.docs.put(updatedDoc);
      return { doc: updatedDoc, version: newVersion, file: savedFile };
    });
  } catch (error) {
    await db.files.delete(savedFile.id).catch(() => undefined);
    throw error;
  }
}
