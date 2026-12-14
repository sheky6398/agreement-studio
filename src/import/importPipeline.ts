import { nanoid } from 'nanoid';
import { createDocFromImport } from '../db/documents';
import { saveFile } from '../db/files';
import { detectFieldsInDoc } from '../lib/detectFields';
import type {
  AgreementDoc,
  ImportStepProgress,
  ImportStepStatus,
  StoredFile,
  Version,
} from '../model/types';
import { importDocx } from './importDocx';
import { importImages } from './importImage';
import { importPdf } from './importPdf';
import type { ParsedImportResult } from './types';

export const MAX_IMPORT_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_IMPORT_PAGES = 30;

export type DetectedImportKind = 'docx' | 'pdf' | 'image';

export type ImportErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'TOO_MANY_PAGES'
  | 'UNSUPPORTED_FILE'
  | 'CANCELLED'
  | 'PARSE_FAILED';

export class ImportPipelineError extends Error {
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = code === 'CANCELLED' ? 'AbortError' : 'ImportPipelineError';
    this.code = code;
  }
}

export interface ImportPipelineProgress {
  steps: ImportStepProgress[];
  thumbnailUrl?: string;
  ocrProgress?: {
    current: number;
    total: number;
    pageProgress: number;
  };
}

export interface RunImportJobInput {
  jobId: string;
  files: File[];
  onProgress?: (progress: ImportPipelineProgress) => void;
  signal?: AbortSignal;
  disablePdfWorker?: boolean;
}

export interface RunImportJobOutput {
  doc: AgreementDoc;
  version: Version;
  result: ParsedImportResult;
  thumbnailUrl?: string;
}

export function createInitialImportSteps(): ImportStepProgress[] {
  return [
    { key: 'reading', label: 'Reading file', status: 'pending' },
    { key: 'language', label: 'Detecting language', status: 'pending' },
    { key: 'ocr', label: 'Reading scanned text (OCR)', status: 'pending' },
    { key: 'clauses', label: 'Finding clauses & signatures', status: 'pending' },
    { key: 'details', label: 'Preparing key details', status: 'pending' },
  ];
}

function cloneStepsWithUpdate(
  steps: ImportStepProgress[],
  key: ImportStepProgress['key'],
  status: ImportStepStatus,
  detail?: string
): ImportStepProgress[] {
  return steps.map((step) =>
    step.key === key
      ? {
          ...step,
          status,
          ...(detail !== undefined ? { detail } : {}),
        }
      : step
  );
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new ImportPipelineError('CANCELLED', 'Import cancelled.');
  }
}

function isAbortLikeError(error: unknown): boolean {
  return (
    (error instanceof ImportPipelineError && error.code === 'CANCELLED') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

export function detectFileKind(file: File): DetectedImportKind | null {
  const mime = (file.type || '').toLowerCase().trim();
  const name = (file.name || '').toLowerCase().trim();

  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.png')
  ) {
    return 'image';
  }
  return null;
}

function resolveMimeType(file: File, kind: DetectedImportKind): string {
  if (file.type && file.type.trim().length > 0) {
    return file.type;
  }
  if (kind === 'docx') {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (kind === 'pdf') {
    return 'application/pdf';
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  return 'image/jpeg';
}

function validateAndClassifyFiles(files: File[]): DetectedImportKind {
  if (files.length === 0) {
    throw new ImportPipelineError('EMPTY_FILE', 'Selected file is empty.');
  }

  const kinds: DetectedImportKind[] = [];
  for (const file of files) {
    if (file.size <= 0) {
      throw new ImportPipelineError('EMPTY_FILE', 'Selected file is empty.');
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      throw new ImportPipelineError('FILE_TOO_LARGE', 'File exceeds the 25 MB limit.');
    }
    const kind = detectFileKind(file);
    if (!kind) {
      throw new ImportPipelineError(
        'UNSUPPORTED_FILE',
        'Unsupported file type. Choose PDF, DOCX, JPG, or PNG.'
      );
    }
    kinds.push(kind);
  }

  if (files.length > 1) {
    const allImages = kinds.every((kind) => kind === 'image');
    if (!allImages) {
      throw new ImportPipelineError(
        'UNSUPPORTED_FILE',
        'Only multiple image pages can be imported together.'
      );
    }
    if (files.length > MAX_IMPORT_PAGES) {
      throw new ImportPipelineError(
        'TOO_MANY_PAGES',
        `Document exceeds the ${MAX_IMPORT_PAGES}-page limit.`
      );
    }
    return 'image';
  }

  return kinds[0];
}

function formatLanguageDetail(lang: ParsedImportResult['lang']): string {
  if (lang === 'hi') {
    return 'Hindi';
  }
  if (lang === 'en') {
    return 'English';
  }
  return 'Hindi + English';
}

function createOriginalStoredFile(file: File, kind: DetectedImportKind): StoredFile {
  return {
    id: nanoid(),
    name: file.name || `upload-${Date.now()}`,
    mime: resolveMimeType(file, kind),
    size: file.size,
    blob: file,
    kind: 'original',
    createdAt: Date.now(),
  };
}

/**
 * Executes the 5-step local document import pipeline (read -> language -> OCR if needed ->
 * clauses & signatures -> persist original + Version 1 in IndexedDB).
 */
export async function runImportJob(input: RunImportJobInput): Promise<RunImportJobOutput> {
  const { files, onProgress, signal } = input;
  let steps = createInitialImportSteps();
  let thumbnailUrl: string | undefined;

  const emit = (ocrProgress?: ImportPipelineProgress['ocrProgress']): void => {
    onProgress?.({
      steps,
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
      ...(ocrProgress ? { ocrProgress } : {}),
    });
  };

  try {
    assertNotAborted(signal);

    // Step 1: Reading & validating files
    steps = cloneStepsWithUpdate(steps, 'reading', 'active');
    emit();

    const kind = validateAndClassifyFiles(files);
    const primaryFile = files[0];
    const originalFile = createOriginalStoredFile(primaryFile, kind);

    // Store extra scanned pages if user captured multiple photos in one scan job
    if (kind === 'image' && files.length > 1) {
      for (let i = 1; i < files.length; i += 1) {
        assertNotAborted(signal);
        const pageFile = files[i];
        await saveFile({
          id: nanoid(),
          name: pageFile.name || `scan-page-${i + 1}.jpg`,
          mime: resolveMimeType(pageFile, 'image'),
          size: pageFile.size,
          blob: pageFile,
          kind: 'image',
          createdAt: Date.now(),
        });
      }
    }

    steps = cloneStepsWithUpdate(steps, 'reading', 'done', primaryFile.name);
    steps = cloneStepsWithUpdate(steps, 'language', 'active');
    emit();

    assertNotAborted(signal);

    let parsed: ParsedImportResult;
    if (kind === 'docx') {
      parsed = await importDocx(primaryFile, primaryFile.name);
      assertNotAborted(signal);
      steps = cloneStepsWithUpdate(steps, 'language', 'done', formatLanguageDetail(parsed.lang));
      steps = cloneStepsWithUpdate(steps, 'ocr', 'done', 'Text extracted directly');
      emit();
    } else if (kind === 'pdf') {
      parsed = await importPdf(primaryFile, {
        filename: primaryFile.name,
        disableWorker: input.disablePdfWorker,
        signal,
        onThumbnail: (dataUrl) => {
          thumbnailUrl = dataUrl;
          emit();
        },
        onPageProgress: (info) => {
          if (info.phase === 'ocr' && info.ocrCurrent && info.ocrTotal) {
            steps = cloneStepsWithUpdate(steps, 'language', 'done');
            steps = cloneStepsWithUpdate(
              steps,
              'ocr',
              'active',
              `OCR page ${info.ocrCurrent} of ${info.ocrTotal}`
            );
            emit({
              current: info.ocrCurrent,
              total: info.ocrTotal,
              pageProgress: info.pageProgress ?? 0,
            });
          }
        },
      });
      assertNotAborted(signal);
      steps = cloneStepsWithUpdate(steps, 'language', 'done', formatLanguageDetail(parsed.lang));
      steps = cloneStepsWithUpdate(
        steps,
        'ocr',
        'done',
        parsed.usedOcr ? `${parsed.pageCount} pages scanned` : 'Text extracted directly'
      );
      emit();
    } else {
      steps = cloneStepsWithUpdate(steps, 'language', 'done');
      steps = cloneStepsWithUpdate(
        steps,
        'ocr',
        'active',
        `OCR page 1 of ${files.length}`
      );
      emit({ current: 1, total: files.length, pageProgress: 0 });

      parsed = await importImages(files, {
        filename: primaryFile.name,
        signal,
        onThumbnail: (dataUrl) => {
          thumbnailUrl = dataUrl;
          emit();
        },
        onProgress: (info) => {
          steps = cloneStepsWithUpdate(
            steps,
            'ocr',
            'active',
            `OCR page ${info.currentPage} of ${info.totalPages}`
          );
          emit({
            current: info.currentPage,
            total: info.totalPages,
            pageProgress: info.pageProgress,
          });
        },
      });
      assertNotAborted(signal);
      steps = cloneStepsWithUpdate(steps, 'language', 'done', formatLanguageDetail(parsed.lang));
      steps = cloneStepsWithUpdate(steps, 'ocr', 'done', `${parsed.pageCount} pages scanned`);
      emit();
    }

    assertNotAborted(signal);

    // Step 4: Clauses & signatures (built during parser/structure pass)
    steps = cloneStepsWithUpdate(steps, 'clauses', 'active');
    emit();
    steps = cloneStepsWithUpdate(steps, 'clauses', 'done');
    steps = cloneStepsWithUpdate(steps, 'details', 'active');
    emit();

    assertNotAborted(signal);

    // Step 5: Detect key details if none exist yet, then save original untouched + Version 1 ("Original upload")
    let finalContent = parsed.content;
    let finalFields = parsed.fields;
    if (finalFields.length === 0) {
      const detected = detectFieldsInDoc(parsed.content, { docLang: parsed.lang });
      finalContent = detected.content;
      finalFields = detected.fields;
    }

    const { doc, version } = await createDocFromImport({
      title: parsed.title,
      type: parsed.type,
      lang: parsed.lang,
      content: finalContent,
      fields: finalFields,
      originalFile,
      pendingOcrCount: parsed.ocrWords.length,
    });

    steps = cloneStepsWithUpdate(steps, 'details', 'done');
    emit();

    return {
      doc,
      version,
      result: {
        ...parsed,
        content: finalContent,
        fields: finalFields,
      },
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
    };
  } catch (error) {
    if (isAbortLikeError(error)) {
      throw new ImportPipelineError('CANCELLED', 'Import cancelled.');
    }
    if (error instanceof ImportPipelineError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('30-page limit')) {
      throw new ImportPipelineError('TOO_MANY_PAGES', message);
    }
    if (message.includes('25 MB limit')) {
      throw new ImportPipelineError('FILE_TOO_LARGE', message);
    }
    if (message.includes('empty')) {
      throw new ImportPipelineError('EMPTY_FILE', message);
    }
    throw new ImportPipelineError('PARSE_FAILED', message || 'Could not import document.');
  }
}
