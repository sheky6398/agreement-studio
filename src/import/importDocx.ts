import mammoth from 'mammoth';
import { toNfc } from '../lib/normalize';
import { htmlToDoc } from '../model/htmlToDoc';
import type { TiptapJSON } from '../model/types';
import { convertKrutiDevToUnicode, isLikelyKrutiDev } from './krutidev';
import {
  detectClausesAndSignatures,
  extractPlainTextFromDoc,
  inferDocMeta,
} from './structure';
import type { ParsedImportResult } from './types';

function readBlobWithFileReader(blob: Blob): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read DOCX file as ArrayBuffer'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('FileReader error reading DOCX'));
    };
    reader.readAsArrayBuffer(blob);
  });
}

async function readBlobAsArrayBuffer(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return readBlobWithFileReader(file);
}

function convertDocTextNodesFromKrutiDev(node: TiptapJSON): TiptapJSON {
  const next: TiptapJSON = { type: node.type };
  if (node.attrs) {
    next.attrs = { ...node.attrs };
  }
  if (typeof node.text === 'string') {
    next.text = toNfc(convertKrutiDevToUnicode(node.text));
  }
  if (Array.isArray(node.marks)) {
    next.marks = node.marks.map((mark) => ({ ...mark }));
  }
  if (Array.isArray(node.content)) {
    next.content = node.content.map((child) => convertDocTextNodesFromKrutiDev(child));
  }
  return next;
}

async function convertDocxArrayBufferToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  try {
    const { value } = await mammoth.convertToHtml({ arrayBuffer });
    return value;
  } catch (err) {
    // In Node/Vitest CJS resolution, mammoth/lib/unzip.js expects `{ buffer }` rather than `{ arrayBuffer }`.
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Could not find file in options')) {
      const nodeInput = {
        buffer: new Uint8Array(arrayBuffer),
      } as unknown as Parameters<typeof mammoth.convertToHtml>[0];
      const { value } = await mammoth.convertToHtml(nodeInput);
      return value;
    }
    throw err;
  }
}

/**
 * Imports a DOCX `File` or `Blob` via mammoth -> HTML -> Tiptap JSON,
 * converts any legacy Kruti Dev / DevLys text if detected, detects clauses and
 * signature blocks, and infers document metadata in Unicode NFC.
 */
export async function importDocx(
  file: File | Blob,
  filename?: string
): Promise<ParsedImportResult> {
  const arrayBuffer = await readBlobAsArrayBuffer(file);
  const resolvedName =
    filename ?? ('name' in file && typeof file.name === 'string' ? file.name : undefined);

  const html = await convertDocxArrayBufferToHtml(arrayBuffer);
  let doc = htmlToDoc(html);

  const rawText = extractPlainTextFromDoc(doc);
  let usedKrutiDev = false;
  if (isLikelyKrutiDev(rawText)) {
    doc = convertDocTextNodesFromKrutiDev(doc);
    usedKrutiDev = true;
  }

  const structuredContent = detectClausesAndSignatures(doc);
  const finalText = extractPlainTextFromDoc(structuredContent);
  const meta = inferDocMeta(finalText, resolvedName);

  return {
    title: meta.title,
    type: meta.type,
    lang: meta.lang,
    content: structuredContent,
    fields: [],
    ocrWords: [],
    usedOcr: false,
    usedKrutiDev,
    pageCount: 1,
  };
}
