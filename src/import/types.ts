import type {
  AgreementDoc,
  DocType,
  Field,
  Lang,
  OcrReviewWord,
  TiptapJSON,
} from '../model/types';

export interface ImportedTableRow {
  cells: string[];
  isHeader?: boolean;
}

export interface ImportedBlockInput {
  kind: 'heading' | 'paragraph' | 'table';
  level?: number;
  align?: 'left' | 'center' | 'right' | 'justify';
  text?: string;
  rows?: ImportedTableRow[];
}

export interface ParsedImportResult {
  title: string;
  type: DocType;
  lang: Lang;
  content: TiptapJSON;
  fields: Field[];
  ocrWords: OcrReviewWord[];
  usedOcr: boolean;
  usedKrutiDev: boolean;
  pageCount: number;
}

export type ImportJobPhase =
  | 'queued'
  | 'running'
  | 'ocr_review'
  | 'done'
  | 'cancelled'
  | 'error';

export interface ImportDocOutcome {
  doc: AgreementDoc;
  result: ParsedImportResult;
}
