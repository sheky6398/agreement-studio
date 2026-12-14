import type { Table } from 'dexie';
import type { StoredFile } from '../model/types';
import { db } from './dexie';

interface StoredFileWithFallback extends Omit<StoredFile, 'blob'> {
  blob?: Blob;
  blobBytes?: Uint8Array;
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

function hydrateStoredFile(record: StoredFileWithFallback): StoredFile {
  if (record.blob instanceof Blob) {
    return {
      id: record.id,
      name: record.name,
      mime: record.mime,
      size: record.size,
      blob: record.blob,
      kind: record.kind,
      createdAt: record.createdAt,
    };
  }
  const bytes = record.blobBytes ?? new Uint8Array(0);
  return {
    id: record.id,
    name: record.name,
    mime: record.mime,
    size: record.size,
    blob: new Blob([bytes], { type: record.mime }),
    kind: record.kind,
    createdAt: record.createdAt,
  };
}

function isDataCloneError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'DataCloneError' || error.message.includes('structured cloning'))
  );
}

/**
 * Retrieves a stored file (original upload, generated PDF, or image) by ID.
 */
export async function getFile(id: string): Promise<StoredFile | undefined> {
  const table = db.files as unknown as Table<StoredFileWithFallback, string>;
  const record = await table.get(id);
  if (!record) {
    return undefined;
  }
  return hydrateStoredFile(record);
}

/**
 * Saves a stored file. Existing 'original' files are immutable and never overwritten.
 */
export async function saveFile(file: StoredFile): Promise<StoredFile> {
  const existing = await getFile(file.id);
  if (existing && existing.kind === 'original') {
    return existing;
  }

  try {
    await db.files.put(file);
    return file;
  } catch (error) {
    if (!isDataCloneError(error)) {
      throw error;
    }
    const blobBytes = await blobToBytes(file.blob);
    const table = db.files as unknown as Table<StoredFileWithFallback, string>;
    await table.put({
      id: file.id,
      name: file.name,
      mime: file.mime,
      size: file.size,
      kind: file.kind,
      createdAt: file.createdAt,
      blobBytes,
    });
    return file;
  }
}
