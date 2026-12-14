import type { Table } from 'dexie';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db, type SettingsRecord } from '../../db/dexie';
import { getFile } from '../../db/files';
import { DEFAULT_SETTINGS, getSettings } from '../../db/settings';
import { toNfc } from '../../lib/normalize';
import type {
  AgreementDoc,
  PageMarginsMm,
  Settings,
  StoredFile,
  StoredFileKind,
  Template,
  Version,
} from '../../model/types';

export const BACKUP_APP_NAME = 'Agreement Studio';
export const BACKUP_APP_VERSION = '0.1.0';
export const BACKUP_FORMAT_VERSION = 1 as const;
export const BACKUP_REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export interface BackupCounts {
  docs: number;
  versions: number;
  templates: number;
  files: number;
}

export interface BackupManifest {
  appName: string;
  appVersion: string;
  formatVersion: 1;
  createdAt: number;
  counts: BackupCounts;
}

export interface BackupFileMetadata {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: StoredFileKind;
  createdAt: number;
}

export interface ExportedBackupArchive {
  fileName: string;
  blob: Blob;
  bytes: Uint8Array;
  manifest: BackupManifest;
  sizeBytes: number;
}

export interface ParsedBackupFile {
  meta: BackupFileMetadata;
  bytes: Uint8Array;
}

export interface ParsedBackupArchive {
  manifest: BackupManifest;
  docs: AgreementDoc[];
  versions: Version[];
  templates: Template[];
  settings: Settings;
  files: ParsedBackupFile[];
}

export type BackupRestoreMode = 'merge' | 'replace';

export interface RestoreBackupResult {
  docsRestored: number;
  versionsRestored: number;
  templatesRestored: number;
  filesRestored: number;
  settings: Settings;
}

export type BackupShareOutcome = 'shared' | 'downloaded' | 'cancelled';

interface StoredFileWithFallback extends Omit<StoredFile, 'blob'> {
  blob?: Blob;
  blobBytes?: Uint8Array;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredFileKind(value: unknown): value is StoredFileKind {
  return value === 'original' || value === 'pdf' || value === 'image';
}

function isDataCloneError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'DataCloneError' || error.message.includes('structured cloning'))
  );
}

function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return true;
  }
  if (isRecord(error)) {
    return error.name === 'AbortError';
  }
  return false;
}

async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read Blob as ArrayBuffer'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('FileReader error'));
    };
    reader.readAsArrayBuffer(blob);
  });
}

async function toUint8Array(input: File | Blob | Uint8Array): Promise<Uint8Array> {
  if ('byteLength' in input) {
    return toFflateU8(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
  }
  return toFflateU8(await blobToBytes(input));
}

const FFLATE_U8_CTOR = strToU8('', true).constructor as new (length: number) => Uint8Array;

function toFflateU8(bytes: Uint8Array): Uint8Array {
  if (bytes.constructor === FFLATE_U8_CTOR) {
    return bytes;
  }
  const normalized = new FFLATE_U8_CTOR(bytes.byteLength);
  normalized.set(bytes);
  return normalized;
}

function encodeJsonU8(value: unknown): Uint8Array {
  return toFflateU8(strToU8(JSON.stringify(value)));
}

function formatBackupDate(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildBackupFileName(timestamp = Date.now()): string {
  return `AgreementStudio-backup-${formatBackupDate(timestamp)}.asbackup`;
}

function parseJsonEntry(
  entries: Record<string, Uint8Array>,
  entryName: string
): unknown {
  const rawBytes = entries[entryName];
  if (!rawBytes) {
    throw new Error(`Invalid backup archive: missing ${entryName}`);
  }
  try {
    const text = strFromU8(rawBytes);
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Invalid backup archive: corrupt JSON in ${entryName}`);
  }
}

function parseManifest(raw: unknown): BackupManifest {
  if (!isRecord(raw)) {
    throw new Error('Invalid backup archive: manifest.json must be an object');
  }
  if (raw.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new Error(
      `Unsupported backup format version: ${String(raw.formatVersion ?? 'unknown')}`
    );
  }
  if (typeof raw.appName !== 'string' || typeof raw.appVersion !== 'string') {
    throw new Error('Invalid backup archive: manifest.json is missing app metadata');
  }
  if (typeof raw.createdAt !== 'number' || !Number.isFinite(raw.createdAt)) {
    throw new Error('Invalid backup archive: manifest.json has invalid createdAt');
  }
  if (!isRecord(raw.counts)) {
    throw new Error('Invalid backup archive: manifest.json is missing counts');
  }
  const { docs, versions, templates, files } = raw.counts;
  if (
    typeof docs !== 'number' ||
    typeof versions !== 'number' ||
    typeof templates !== 'number' ||
    typeof files !== 'number'
  ) {
    throw new Error('Invalid backup archive: manifest.json has invalid counts');
  }
  return {
    appName: raw.appName,
    appVersion: raw.appVersion,
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: raw.createdAt,
    counts: { docs, versions, templates, files },
  };
}

function assertRecordArray<T extends { id: string }>(raw: unknown, label: string): T[] {
  if (!Array.isArray(raw)) {
    throw new Error(`Invalid backup archive: ${label} must be an array`);
  }
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id.length === 0) {
      throw new Error(`Invalid backup archive: ${label} contains an invalid entry`);
    }
  }
  return raw as T[];
}

function parsePageMargins(raw: unknown): PageMarginsMm | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const { top, right, bottom, left } = raw;
  if (
    typeof top === 'number' &&
    Number.isFinite(top) &&
    typeof right === 'number' &&
    Number.isFinite(right) &&
    typeof bottom === 'number' &&
    Number.isFinite(bottom) &&
    typeof left === 'number' &&
    Number.isFinite(left)
  ) {
    return { top, right, bottom, left };
  }
  return undefined;
}

function parseSettingsEntry(raw: unknown): Settings {
  if (!isRecord(raw)) {
    throw new Error('Invalid backup archive: settings.json must be an object');
  }
  const appLanguage =
    raw.appLanguage === 'hi' || raw.appLanguage === 'en'
      ? raw.appLanguage
      : DEFAULT_SETTINGS.appLanguage;
  const defaultDocLang =
    raw.defaultDocLang === 'hi' || raw.defaultDocLang === 'en' || raw.defaultDocLang === 'mixed'
      ? raw.defaultDocLang
      : DEFAULT_SETTINGS.defaultDocLang;
  const numbering =
    raw.numbering === 'devanagari' || raw.numbering === 'latin'
      ? raw.numbering
      : DEFAULT_SETTINGS.numbering;
  const typingMode =
    raw.typingMode === 'direct' || raw.typingMode === 'roman_to_hindi'
      ? raw.typingMode
      : DEFAULT_SETTINGS.typingMode;

  const userWords: Record<string, string> = {};
  if (isRecord(raw.userWords)) {
    for (const [key, val] of Object.entries(raw.userWords)) {
      if (typeof val === 'string') {
        userWords[key] = toNfc(val);
      }
    }
  }

  const parsedMargins = parsePageMargins(raw.defaultPageMarginsMm);
  const parsedFontSize =
    typeof raw.defaultFontSizePt === 'number' && Number.isFinite(raw.defaultFontSizePt)
      ? raw.defaultFontSizePt
      : undefined;
  const parsedStampGap =
    typeof raw.defaultStampPaperTopGapMm === 'number' &&
    Number.isFinite(raw.defaultStampPaperTopGapMm)
      ? raw.defaultStampPaperTopGapMm
      : undefined;
  const parsedLastBackupAt =
    typeof raw.lastBackupAt === 'number' && Number.isFinite(raw.lastBackupAt)
      ? raw.lastBackupAt
      : undefined;

  return {
    appLanguage,
    defaultDocLang,
    numbering,
    typingMode,
    ...(parsedLastBackupAt !== undefined ? { lastBackupAt: parsedLastBackupAt } : {}),
    ...(parsedMargins !== undefined ? { defaultPageMarginsMm: parsedMargins } : {}),
    ...(parsedFontSize !== undefined ? { defaultFontSizePt: parsedFontSize } : {}),
    ...(parsedStampGap !== undefined ? { defaultStampPaperTopGapMm: parsedStampGap } : {}),
    userWords,
  };
}

function parseFileMetadataArray(raw: unknown): BackupFileMetadata[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid backup archive: files.json must be an array');
  }
  const metas: BackupFileMetadata[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id.length === 0 ||
      typeof item.name !== 'string' ||
      typeof item.mime !== 'string' ||
      typeof item.size !== 'number' ||
      !isStoredFileKind(item.kind) ||
      typeof item.createdAt !== 'number'
    ) {
      throw new Error('Invalid backup archive: files.json contains invalid file metadata');
    }
    metas.push({
      id: item.id,
      name: item.name,
      mime: item.mime,
      size: item.size,
      kind: item.kind,
      createdAt: item.createdAt,
    });
  }
  return metas;
}

function downloadBackupBlob(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  if (typeof URL.createObjectURL !== 'function') {
    return;
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';

  try {
    document.body?.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

async function putRestoredFile(file: StoredFile, bytes: Uint8Array): Promise<void> {
  try {
    await db.files.put(file);
  } catch (error: unknown) {
    if (!isDataCloneError(error)) {
      throw error;
    }
    const table = db.files as unknown as Table<StoredFileWithFallback, string>;
    await table.put({
      id: file.id,
      name: file.name,
      mime: file.mime,
      size: file.size,
      kind: file.kind,
      createdAt: file.createdAt,
      blobBytes: bytes,
    });
  }
}

/**
 * Exports all IndexedDB tables (`docs`, `versions`, `templates`, `settings`, and `files`)
 * into a compressed `.asbackup` zip archive without mutating any stored records.
 */
export async function exportBackupArchive(): Promise<ExportedBackupArchive> {
  const [docs, versions, templates, settings, rawFileRecords] = await Promise.all([
    db.docs.toArray(),
    db.versions.toArray(),
    db.templates.toArray(),
    getSettings(),
    db.files.toArray(),
  ]);

  const fileMetas: BackupFileMetadata[] = [];
  const filePayloads: Array<{ id: string; bytes: Uint8Array }> = [];

  for (const record of rawFileRecords) {
    const hydrated = await getFile(record.id);
    if (!hydrated) {
      continue;
    }
    const bytes = await blobToBytes(hydrated.blob);
    fileMetas.push({
      id: hydrated.id,
      name: hydrated.name,
      mime: hydrated.mime,
      size: hydrated.size,
      kind: hydrated.kind,
      createdAt: hydrated.createdAt,
    });
    filePayloads.push({ id: hydrated.id, bytes });
  }

  const createdAt = Date.now();
  const manifest: BackupManifest = {
    appName: BACKUP_APP_NAME,
    appVersion: BACKUP_APP_VERSION,
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt,
    counts: {
      docs: docs.length,
      versions: versions.length,
      templates: templates.length,
      files: fileMetas.length,
    },
  };

  const zipEntries: Record<string, Uint8Array> = {
    'manifest.json': encodeJsonU8(manifest),
    'docs.json': encodeJsonU8(docs),
    'versions.json': encodeJsonU8(versions),
    'templates.json': encodeJsonU8(templates),
    'settings.json': encodeJsonU8(settings),
    'files.json': encodeJsonU8(fileMetas),
  };

  for (const payload of filePayloads) {
    zipEntries[`files/${payload.id}`] = toFflateU8(payload.bytes);
  }

  const bytes = zipSync(zipEntries);
  const blob = new Blob([bytes], { type: 'application/zip' });
  const fileName = buildBackupFileName(createdAt);

  return {
    fileName,
    blob,
    bytes,
    manifest,
    sizeBytes: bytes.byteLength,
  };
}

/**
 * Shares an exported `.asbackup` file using the Web Share API when file sharing
 * is supported, falling back cleanly to a local anchor download.
 */
export async function shareOrDownloadBackup(
  archive: Pick<ExportedBackupArchive, 'fileName' | 'blob'>,
  shareTitle: string,
  shareText: string
): Promise<BackupShareOutcome> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof File !== 'function'
  ) {
    downloadBackupBlob(archive.blob, archive.fileName);
    return 'downloaded';
  }

  const backupFile = new File([archive.blob], archive.fileName, {
    type: 'application/zip',
  });
  const shareData: ShareData = {
    files: [backupFile],
    title: toNfc(shareTitle),
    text: toNfc(shareText),
  };

  if (typeof navigator.canShare === 'function') {
    let canShareFiles = false;
    try {
      canShareFiles = navigator.canShare({ files: [backupFile] });
    } catch {
      canShareFiles = false;
    }
    if (!canShareFiles) {
      downloadBackupBlob(archive.blob, archive.fileName);
      return 'downloaded';
    }
  }

  try {
    await navigator.share(shareData);
    return 'shared';
  } catch (error: unknown) {
    if (isAbortError(error)) {
      return 'cancelled';
    }
    downloadBackupBlob(archive.blob, archive.fileName);
    return 'downloaded';
  }
}

/**
 * Unzips and validates a `.asbackup` archive, returning parsed tables and file payloads.
 * Throws a descriptive Error if the archive is corrupt or invalid.
 */
export async function parseBackupArchive(
  input: File | Blob | Uint8Array
): Promise<ParsedBackupArchive> {
  const bytes = await toUint8Array(input);
  if (bytes.byteLength === 0) {
    throw new Error('Invalid backup archive: file is empty');
  }

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('Invalid backup archive: unable to read zip archive');
  }

  const manifest = parseManifest(parseJsonEntry(entries, 'manifest.json'));
  const docs = assertRecordArray<AgreementDoc>(parseJsonEntry(entries, 'docs.json'), 'docs.json');
  const versions = assertRecordArray<Version>(
    parseJsonEntry(entries, 'versions.json'),
    'versions.json'
  );
  const templates = assertRecordArray<Template>(
    parseJsonEntry(entries, 'templates.json'),
    'templates.json'
  );
  const settings = parseSettingsEntry(parseJsonEntry(entries, 'settings.json'));
  const fileMetas = parseFileMetadataArray(parseJsonEntry(entries, 'files.json'));

  const files: ParsedBackupFile[] = fileMetas.map((meta) => {
    const payload = entries[`files/${meta.id}`];
    if (!payload) {
      throw new Error(`Invalid backup archive: missing binary entry files/${meta.id}`);
    }
    return {
      meta,
      bytes: payload,
    };
  });

  return {
    manifest,
    docs,
    versions,
    templates,
    settings,
    files,
  };
}

/**
 * Restores documents, versions, templates, files, and settings from a parsed backup archive.
 * - `'merge'`: keeps existing records by primary key, imports only new records, and merges `userWords`.
 * - `'replace'`: clears all document/template/file tables and replaces them with the archive contents.
 */
export async function restoreFromBackupArchive(
  archive: ParsedBackupArchive,
  mode: BackupRestoreMode
): Promise<RestoreBackupResult> {
  const preparedFiles: Array<{ file: StoredFile; bytes: Uint8Array }> = archive.files.map(
    ({ meta, bytes }) => ({
      file: {
        id: meta.id,
        name: meta.name,
        mime: meta.mime,
        size: meta.size,
        kind: meta.kind,
        createdAt: meta.createdAt,
        blob: new Blob([bytes], { type: meta.mime }),
      },
      bytes,
    })
  );

  return db.transaction(
    'rw',
    [db.docs, db.versions, db.templates, db.files, db.settings],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          db.docs.clear(),
          db.versions.clear(),
          db.templates.clear(),
          db.files.clear(),
        ]);

        if (archive.docs.length > 0) {
          await db.docs.bulkPut(archive.docs);
        }
        if (archive.versions.length > 0) {
          await db.versions.bulkPut(archive.versions);
        }
        if (archive.templates.length > 0) {
          await db.templates.bulkPut(archive.templates);
        }
        for (const item of preparedFiles) {
          await putRestoredFile(item.file, item.bytes);
        }

        const restoredSettings: Settings = {
          ...archive.settings,
          userWords: { ...archive.settings.userWords },
        };
        const settingsRecord: SettingsRecord = {
          id: 'app',
          ...restoredSettings,
        };
        await db.settings.put(settingsRecord);

        return {
          docsRestored: archive.docs.length,
          versionsRestored: archive.versions.length,
          templatesRestored: archive.templates.length,
          filesRestored: preparedFiles.length,
          settings: restoredSettings,
        };
      }

      // 'merge' mode: skip existing IDs, insert new ones, merge userWords
      const [existingDocKeys, existingVersionKeys, existingTemplateKeys, existingFileKeys, existingSettings] =
        await Promise.all([
          db.docs.toCollection().primaryKeys(),
          db.versions.toCollection().primaryKeys(),
          db.templates.toCollection().primaryKeys(),
          db.files.toCollection().primaryKeys(),
          db.settings.get('app'),
        ]);

      const docKeySet = new Set(existingDocKeys);
      const versionKeySet = new Set(existingVersionKeys);
      const templateKeySet = new Set(existingTemplateKeys);
      const fileKeySet = new Set(existingFileKeys);

      const newDocs = archive.docs.filter((doc) => !docKeySet.has(doc.id));
      const newVersions = archive.versions.filter((ver) => !versionKeySet.has(ver.id));
      const newTemplates = archive.templates.filter((tpl) => !templateKeySet.has(tpl.id));
      const newFiles = preparedFiles.filter((item) => !fileKeySet.has(item.file.id));

      if (newDocs.length > 0) {
        await db.docs.bulkPut(newDocs);
      }
      if (newVersions.length > 0) {
        await db.versions.bulkPut(newVersions);
      }
      if (newTemplates.length > 0) {
        await db.templates.bulkPut(newTemplates);
      }
      for (const item of newFiles) {
        await putRestoredFile(item.file, item.bytes);
      }

      const currentSettings: Settings = existingSettings
        ? {
            appLanguage: existingSettings.appLanguage,
            defaultDocLang: existingSettings.defaultDocLang,
            numbering: existingSettings.numbering,
            typingMode: existingSettings.typingMode,
            ...(existingSettings.lastBackupAt !== undefined
              ? { lastBackupAt: existingSettings.lastBackupAt }
              : {}),
            ...(existingSettings.defaultPageMarginsMm !== undefined
              ? { defaultPageMarginsMm: { ...existingSettings.defaultPageMarginsMm } }
              : {}),
            ...(existingSettings.defaultFontSizePt !== undefined
              ? { defaultFontSizePt: existingSettings.defaultFontSizePt }
              : {}),
            ...(existingSettings.defaultStampPaperTopGapMm !== undefined
              ? { defaultStampPaperTopGapMm: existingSettings.defaultStampPaperTopGapMm }
              : {}),
            userWords: { ...existingSettings.userWords },
          }
        : { ...DEFAULT_SETTINGS, userWords: {} };

      const mergedSettings: Settings = {
        ...currentSettings,
        userWords: {
          ...archive.settings.userWords,
          ...currentSettings.userWords,
        },
      };
      const nextSettingsRecord: SettingsRecord = {
        id: 'app',
        ...mergedSettings,
      };
      await db.settings.put(nextSettingsRecord);

      return {
        docsRestored: newDocs.length,
        versionsRestored: newVersions.length,
        templatesRestored: newTemplates.length,
        filesRestored: newFiles.length,
        settings: mergedSettings,
      };
    }
  );
}

/**
 * Returns `true` when the dashboard should show the 7-day backup reminder banner:
 * - at least one document exists,
 * - more than 7 days have elapsed since `lastBackupAt` (or since the earliest document's `createdAt`), and
 * - at least one document was updated after `lastBackupAt` (or no backup has ever been taken).
 */
export function shouldShowBackupReminder(
  docs: AgreementDoc[],
  settings: Settings,
  now = Date.now()
): boolean {
  if (docs.length === 0) {
    return false;
  }

  if (settings.lastBackupAt === undefined) {
    let earliestCreatedAt = docs[0].createdAt;
    for (let i = 1; i < docs.length; i += 1) {
      if (docs[i].createdAt < earliestCreatedAt) {
        earliestCreatedAt = docs[i].createdAt;
      }
    }
    return now - earliestCreatedAt > BACKUP_REMINDER_INTERVAL_MS;
  }

  const elapsedMs = now - settings.lastBackupAt;
  if (elapsedMs <= BACKUP_REMINDER_INTERVAL_MS) {
    return false;
  }

  const lastBackupAt = settings.lastBackupAt;
  return docs.some((doc) => doc.updatedAt > lastBackupAt);
}
