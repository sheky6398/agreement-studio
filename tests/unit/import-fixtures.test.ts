import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { deserialize, serialize } from 'node:v8';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyOcrCorrections,
  db,
  getDoc,
  getFile,
  getLatestVersion,
  listVersions,
} from '../../src/db';
import {
  importDocx,
  importPdf,
  ImportPipelineError,
  MAX_IMPORT_FILE_BYTES,
  runImportJob,
  type ImportPipelineProgress,
} from '../../src/import';
import { toNfc } from '../../src/lib/normalize';
import { docToHtml } from '../../src/model/docToHtml';
import type { OcrReviewWord, TiptapJSON } from '../../src/model/types';
import { useImportStore } from '../../src/store/useImportStore';

function containsBlob(value: unknown, seen = new Set<unknown>()): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return true;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => containsBlob(item, seen));
  }
  if (
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer ||
    value instanceof Date ||
    value instanceof RegExp
  ) {
    return false;
  }
  for (const val of Object.values(value as Record<string, unknown>)) {
    if (containsBlob(val, seen)) {
      return true;
    }
  }
  return false;
}

// Node 16 lacks global ReadableStream and structuredClone, which pdfjs-dist requires in-process.
if (typeof globalThis.ReadableStream !== 'function') {
  globalThis.ReadableStream = NodeReadableStream as unknown as typeof globalThis.ReadableStream;
}
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (<T>(value: T): T => {
    if (containsBlob(value)) {
      const err = new Error('Blob is not supported by structured cloning');
      err.name = 'DataCloneError';
      throw err;
    }
    return deserialize(serialize(value)) as T;
  }) as typeof globalThis.structuredClone;
}

function readFixtureBytes(filename: string): Uint8Array {
  const fixturePath = resolve(process.cwd(), 'tests/fixtures', filename);
  return new Uint8Array(readFileSync(fixturePath));
}

function createFixtureFile(filename: string, mime: string): { file: File; bytes: Uint8Array } {
  const bytes = readFixtureBytes(filename);
  const file = new File([bytes], filename, { type: mime });
  return { file, bytes };
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((res, rej) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        res(new Uint8Array(reader.result));
      } else {
        rej(new Error('Failed to read Blob as ArrayBuffer'));
      }
    };
    reader.onerror = () => rej(reader.error ?? new Error('FileReader error'));
    reader.readAsArrayBuffer(blob);
  });
}

function extractNodeText(node: TiptapJSON): string {
  if (typeof node.text === 'string') {
    return node.text;
  }
  if (node.type === 'signatureBlock') {
    const parties = node.attrs?.parties;
    return Array.isArray(parties) ? parties.map((p) => String(p)).join(' ') : '';
  }
  if (!Array.isArray(node.content)) {
    return '';
  }
  return node.content.map((child) => extractNodeText(child)).join(' ');
}

function assertAllStringsNfcAndClean(node: TiptapJSON): void {
  if (typeof node.text === 'string') {
    expect(node.text).toBe(toNfc(node.text));
    expect(node.text).not.toContain('\u0000');
  }
  if (node.attrs) {
    for (const value of Object.values(node.attrs)) {
      if (typeof value === 'string') {
        expect(value).toBe(toNfc(value));
        expect(value).not.toContain('\u0000');
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string') {
            expect(item).toBe(toNfc(item));
            expect(item).not.toContain('\u0000');
          }
        }
      }
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      assertAllStringsNfcAndClean(child);
    }
  }
}

function getTableRowsText(tableNode: TiptapJSON): string[][] {
  const rows = tableNode.content ?? [];
  return rows.map((row) =>
    (row.content ?? []).map((cell) => extractNodeText(cell).replace(/\s+/g, ' ').trim())
  );
}

async function clearDatabase(): Promise<void> {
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
}

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF_MIME = 'application/pdf';

describe('Phase 3 Section 5.1 import fixtures & persistence', () => {
  beforeEach(async () => {
    await clearDatabase();
    useImportStore.setState({ jobs: {} });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. importDocx on tests/fixtures/sample-rent-hi.docx', () => {
    it('imports 9 sequential clauses, 4-row rent table, signatureBlock, metadata, and 100% NFC Hindi text', async () => {
      const { file } = createFixtureFile('sample-rent-hi.docx', DOCX_MIME);
      const result = await importDocx(file, 'sample-rent-hi.docx');

      expect(result.lang).toBe('hi');
      expect(result.type).toBe('rent');
      expect(result.title).toBe(toNfc(result.title));
      expect(result.title).toContain('किरायानामा');
      expect(result.usedOcr).toBe(false);
      expect(result.usedKrutiDev).toBe(false);
      expect(result.ocrWords).toEqual([]);

      assertAllStringsNfcAndClean(result.content);

      const topNodes = result.content.content ?? [];
      const clauses = topNodes.filter((n) => n.type === 'clause');
      expect(clauses).toHaveLength(9);
      expect(clauses.map((c) => c.attrs?.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      for (const clause of clauses) {
        expect(typeof clause.attrs?.id).toBe('string');
        expect((clause.attrs?.id as string).length).toBeGreaterThan(0);
        expect(extractNodeText(clause).trim().length).toBeGreaterThan(10);
      }

      const tables = topNodes.filter((n) => n.type === 'table');
      expect(tables).toHaveLength(1);
      const rows = getTableRowsText(tables[0]);
      expect(rows).toHaveLength(4);
      expect(rows[0][0]).toContain('मासिक किराया');
      expect(rows[0][1]).toContain('12,000');
      expect(rows[1][0]).toContain('सुरक्षा राशि');
      expect(rows[1][1]).toContain('40,000');
      expect(rows[2][0]).toContain('अवधि');
      expect(rows[2][1]).toContain('01/01/2027');
      expect(rows[3][0]).toContain('नोटिस अवधि');
      expect(rows[3][1]).toContain('एक माह');

      const sigBlocks = topNodes.filter((n) => n.type === 'signatureBlock');
      expect(sigBlocks).toHaveLength(1);
      const parties = sigBlocks[0].attrs?.parties;
      expect(Array.isArray(parties)).toBe(true);
      const joinedParties = (parties as string[]).join(' | ');
      expect(joinedParties).toContain('मकान मालिक');
      expect(joinedParties).toContain('किरायेदार');

      const strayWitnessParas = topNodes.filter(
        (n) => n.type === 'paragraph' && extractNodeText(n).includes('साक्षी')
      );
      expect(strayWitnessParas).toHaveLength(0);
      const renderedHtml = docToHtml(result.content, {
        fields: result.fields,
        docLang: result.lang,
      });
      expect(renderedHtml).toContain('मकान मालिक');
      expect(renderedHtml).toContain('किरायेदार');
      expect(renderedHtml).toContain('साक्षी 1');
      expect(renderedHtml).toContain('साक्षी 2');
    });
  });

  describe('2. importPdf on tests/fixtures/sample-rent-hi.pdf', () => {
    it('extracts 2 pages, 9 sequential clauses, 4-row rent table, signatureBlock, usedOcr=false, and clean NFC Hindi', async () => {
      const { file } = createFixtureFile('sample-rent-hi.pdf', PDF_MIME);
      const progressEvents: Array<{ phase: 'reading' | 'ocr'; currentPage: number; totalPages: number }> = [];

      const result = await importPdf(file, {
        filename: 'sample-rent-hi.pdf',
        disableWorker: true,
        onPageProgress: (info) => {
          progressEvents.push({
            phase: info.phase,
            currentPage: info.currentPage,
            totalPages: info.totalPages,
          });
        },
      });

      expect(result.pageCount).toBe(2);
      expect(result.usedOcr).toBe(false);
      expect(result.usedKrutiDev).toBe(false);
      expect(result.ocrWords).toEqual([]);
      expect(result.lang).toBe('hi');
      expect(result.type).toBe('rent');
      expect(result.title).toBe(toNfc(result.title));
      expect(result.title).toContain('किरायानामा');
      expect(progressEvents).toEqual([
        { phase: 'reading', currentPage: 1, totalPages: 2 },
        { phase: 'reading', currentPage: 2, totalPages: 2 },
      ]);

      assertAllStringsNfcAndClean(result.content);

      const topNodes = result.content.content ?? [];
      const fullText = extractNodeText(result.content);
      expect(fullText).not.toContain('\u0000');
      // Verify Hindi words have no broken internal spaces around matras/halants
      expect(fullText).toContain('किरायानामा');
      expect(fullText).toContain('सुरेश गुप्ता');
      expect(fullText).toContain('राहुल शर्मा');
      expect(fullText).toContain('मासिक किराया');
      expect(fullText).toContain('निरीक्षण');

      const clauses = topNodes.filter((n) => n.type === 'clause');
      expect(clauses).toHaveLength(9);
      expect(clauses.map((c) => c.attrs?.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

      const tables = topNodes.filter((n) => n.type === 'table');
      expect(tables).toHaveLength(1);
      const rows = getTableRowsText(tables[0]);
      expect(rows).toHaveLength(4);
      expect(rows[0][0]).toContain('मासिक किराया');
      expect(rows[1][0]).toContain('सुरक्षा राशि');
      expect(rows[2][0]).toContain('अवधि');
      expect(rows[3][0]).toContain('नोटिस अवधि');

      const sigBlocks = topNodes.filter((n) => n.type === 'signatureBlock');
      expect(sigBlocks).toHaveLength(1);
      const parties = sigBlocks[0].attrs?.parties;
      expect(Array.isArray(parties)).toBe(true);
      const joinedParties = (parties as string[]).join(' | ');
      expect(joinedParties).toContain('मकान मालिक');
      expect(joinedParties).toContain('किरायेदार');

      const strayWitnessParas = topNodes.filter(
        (n) => n.type === 'paragraph' && extractNodeText(n).includes('साक्षी')
      );
      expect(strayWitnessParas).toHaveLength(0);
      const renderedHtml = docToHtml(result.content, {
        fields: result.fields,
        docLang: result.lang,
      });
      expect(renderedHtml).toContain('मकान मालिक');
      expect(renderedHtml).toContain('किरायेदार');
      expect(renderedHtml).toContain('साक्षी 1');
      expect(renderedHtml).toContain('साक्षी 2');
    });
  });

  describe('3. runImportJob end-to-end persistence (DOCX + PDF) and size guard', () => {
    it('persists DOCX original file unchanged + AgreementDoc + Version 1 ("Original upload")', async () => {
      const { file, bytes } = createFixtureFile('sample-rent-hi.docx', DOCX_MIME);
      const progressSnapshots: ImportPipelineProgress[] = [];

      const outcome = await runImportJob({
        jobId: 'job-docx-1',
        files: [file],
        onProgress: (p) => progressSnapshots.push(p),
      });

      expect(outcome.doc.type).toBe('rent');
      expect(outcome.doc.lang).toBe('hi');
      expect(outcome.doc.status).toBe('draft');
      expect(outcome.doc.originalFileId).toBeTruthy();
      expect(outcome.doc.currentVersionId).toBe(outcome.version.id);

      expect(outcome.version.number).toBe(1);
      expect(outcome.version.label).toBe('Original upload');
      expect((outcome.version.content.content ?? []).filter((n) => n.type === 'clause')).toHaveLength(9);

      const persistedDoc = await getDoc(outcome.doc.id);
      expect(persistedDoc).toEqual(outcome.doc);

      const versions = await listVersions(outcome.doc.id);
      expect(versions).toHaveLength(1);
      expect(versions[0].number).toBe(1);
      expect(versions[0].label).toBe('Original upload');

      const storedOriginal = await getFile(outcome.doc.originalFileId as string);
      expect(storedOriginal).toBeDefined();
      expect(storedOriginal?.kind).toBe('original');
      expect(storedOriginal?.name).toBe('sample-rent-hi.docx');
      expect(storedOriginal?.mime).toBe(DOCX_MIME);
      expect(storedOriginal?.size).toBe(bytes.byteLength);

      const storedBytes = await readBlobBytes(storedOriginal!.blob);
      expect(storedBytes.byteLength).toBe(bytes.byteLength);
      expect(storedBytes).toEqual(bytes);

      const lastSteps = progressSnapshots[progressSnapshots.length - 1]?.steps ?? [];
      expect(lastSteps.every((s) => s.status === 'done')).toBe(true);
    });

    it('persists PDF original file unchanged + AgreementDoc + Version 1 ("Original upload")', async () => {
      const { file, bytes } = createFixtureFile('sample-rent-hi.pdf', PDF_MIME);

      const outcome = await runImportJob({
        jobId: 'job-pdf-1',
        files: [file],
        disablePdfWorker: true,
      });

      expect(outcome.doc.type).toBe('rent');
      expect(outcome.doc.lang).toBe('hi');
      expect(outcome.doc.originalFileId).toBeTruthy();
      expect(outcome.version.number).toBe(1);
      expect(outcome.version.label).toBe('Original upload');
      expect(outcome.result.pageCount).toBe(2);
      expect(outcome.result.usedOcr).toBe(false);

      const storedOriginal = await getFile(outcome.doc.originalFileId as string);
      expect(storedOriginal).toBeDefined();
      expect(storedOriginal?.kind).toBe('original');
      expect(storedOriginal?.name).toBe('sample-rent-hi.pdf');
      expect(storedOriginal?.mime).toBe(PDF_MIME);
      expect(storedOriginal?.size).toBe(bytes.byteLength);

      const storedBytes = await readBlobBytes(storedOriginal!.blob);
      expect(storedBytes.byteLength).toBe(bytes.byteLength);
      expect(storedBytes).toEqual(bytes);
    });

    it('rejects files larger than 25 MB with ImportPipelineError(FILE_TOO_LARGE)', async () => {
      const oversizedBytes = new Uint8Array(MAX_IMPORT_FILE_BYTES + 1);
      const oversizedFile = new File([oversizedBytes], 'oversized.pdf', { type: PDF_MIME });

      let caught: unknown;
      try {
        await runImportJob({
          jobId: 'job-too-large',
          files: [oversizedFile],
          disablePdfWorker: true,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ImportPipelineError);
      expect((caught as ImportPipelineError).code).toBe('FILE_TOO_LARGE');
      expect(await db.docs.count()).toBe(0);
      expect(await db.files.count()).toBe(0);
    });
  });

  describe('4. applyOcrCorrections + useImportStore OCR review flow', () => {
    it('creates v2 ("OCR review corrections") while preserving v1 ("Original upload") and StoredFile(kind: "original") untouched', async () => {
      const { file, bytes } = createFixtureFile('sample-rent-hi.docx', DOCX_MIME);
      const outcome = await runImportJob({
        jobId: 'job-ocr-direct',
        files: [file],
      });

      const originalFileId = outcome.doc.originalFileId as string;
      const v1Before = (await listVersions(outcome.doc.id))[0];
      expect(v1Before.number).toBe(1);
      expect(v1Before.label).toBe('Original upload');

      const v2Result = await applyOcrCorrections(outcome.doc.id, [
        { original: 'सुरेश', corrected: 'सुदेश' },
        { original: 'लखनऊ', corrected: 'कानपुर' },
      ]);

      expect(v2Result).not.toBeNull();
      expect(v2Result?.version.number).toBe(2);
      expect(v2Result?.version.label).toBe('OCR review corrections');
      expect(v2Result?.doc.currentVersionId).toBe(v2Result?.version.id);

      const versions = await listVersions(outcome.doc.id);
      expect(versions).toHaveLength(2);

      // v1 remains completely unchanged
      expect(versions[0].id).toBe(v1Before.id);
      expect(versions[0].number).toBe(1);
      expect(versions[0].label).toBe('Original upload');
      expect(versions[0].content).toEqual(v1Before.content);
      expect(extractNodeText(versions[0].content)).toContain('सुरेश');
      expect(extractNodeText(versions[0].content)).toContain('लखनऊ');

      // v2 has corrected NFC text
      expect(versions[1].number).toBe(2);
      expect(versions[1].label).toBe('OCR review corrections');
      const v2Text = extractNodeText(versions[1].content);
      expect(v2Text).toContain('सुदेश');
      expect(v2Text).toContain('कानपुर');
      expect(v2Text).not.toContain('सुरेश');
      expect(v2Text).not.toContain('लखनऊ');
      assertAllStringsNfcAndClean(versions[1].content);

      // Original file in db.files remains untouched
      const storedOriginal = await getFile(originalFileId);
      expect(storedOriginal?.kind).toBe('original');
      expect(storedOriginal?.size).toBe(bytes.byteLength);
      expect(await readBlobBytes(storedOriginal!.blob)).toEqual(bytes);
    });

    it('resolves low-confidence OCR words through useImportStore, commits v2, and keeps v1 + original intact', async () => {
      const { file, bytes } = createFixtureFile('sample-rent-hi.pdf', PDF_MIME);
      const outcome = await runImportJob({
        jobId: 'job-store-seed',
        files: [file],
        disablePdfWorker: true,
      });

      const ocrWords: OcrReviewWord[] = [
        {
          id: 'w-1',
          text: 'राहुल',
          confidence: 62,
          page: 1,
          bbox: { x: 10, y: 20, width: 60, height: 22 },
          cropDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          resolved: false,
        },
        {
          id: 'w-2',
          text: 'गोमती',
          confidence: 74,
          page: 1,
          bbox: { x: 80, y: 20, width: 55, height: 22 },
          cropDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          resolved: false,
        },
      ];

      const storeJobId = 'job-ocr-review-flow';
      useImportStore.setState({
        jobs: {
          [storeJobId]: {
            jobId: storeJobId,
            files: [file],
            phase: 'ocr_review',
            steps: [
              { key: 'reading', label: 'Reading file', status: 'done' },
              { key: 'language', label: 'Detecting language', status: 'done' },
              { key: 'ocr', label: 'Reading scanned text (OCR)', status: 'done' },
              { key: 'clauses', label: 'Finding clauses & signatures', status: 'done' },
              { key: 'details', label: 'Preparing key details', status: 'done' },
            ],
            docId: outcome.doc.id,
            result: {
              ...outcome.result,
              usedOcr: true,
              ocrWords,
            },
            ocrWords,
            showOriginalSafe: false,
            abortController: new AbortController(),
          },
        },
      });

      const appliedCount = await useImportStore.getState().resolveOcrWords(storeJobId, [
        { wordId: 'w-1', original: 'राहुल', corrected: 'रोहित' },
        { wordId: 'w-2', original: 'गोमती' }, // accepted as-is ("Looks right")
      ]);

      expect(appliedCount).toBe(1);

      const updatedJob = useImportStore.getState().jobs[storeJobId];
      expect(updatedJob?.phase).toBe('done');
      expect(updatedJob?.showOriginalSafe).toBe(true);
      expect(updatedJob?.ocrWords.every((w) => w.resolved)).toBe(true);
      expect(updatedJob?.ocrWords[0].text).toBe('रोहित');
      expect(updatedJob?.ocrWords[1].text).toBe('गोमती');

      const versions = await listVersions(outcome.doc.id);
      expect(versions).toHaveLength(2);
      expect(versions[0].number).toBe(1);
      expect(versions[0].label).toBe('Original upload');
      expect(extractNodeText(versions[0].content)).toContain('राहुल');

      const latest = await getLatestVersion(outcome.doc.id);
      expect(latest?.number).toBe(2);
      expect(latest?.label).toBe('OCR review corrections');
      expect(extractNodeText(latest!.content)).toContain('रोहित');
      expect(extractNodeText(latest!.content)).toContain('गोमती');

      const storedOriginal = await getFile(outcome.doc.originalFileId as string);
      expect(storedOriginal?.kind).toBe('original');
      expect(await readBlobBytes(storedOriginal!.blob)).toEqual(bytes);

      useImportStore.getState().dismissOriginalSafe(storeJobId);
      expect(useImportStore.getState().jobs[storeJobId]?.showOriginalSafe).toBe(false);
    });
  });
});
