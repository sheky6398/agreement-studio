// src/model/types.ts

export type Lang = 'hi' | 'en' | 'mixed';
export type DocStatus = 'draft' | 'completed';
export type DocType = 'rent' | 'sale' | 'leave_licence' | 'other';
export type NumberingStyle = 'latin' | 'devanagari';
export type AppLanguage = 'en' | 'hi';
export type TypingMode = 'roman_to_hindi' | 'direct';
export type StoredFileKind = 'original' | 'pdf' | 'image';

export type TiptapAttrPrimitive = string | number | boolean | null;
export type TiptapAttrValue =
  | TiptapAttrPrimitive
  | readonly string[]
  | readonly number[]
  | { readonly [key: string]: TiptapAttrPrimitive }
  | undefined;

export type TiptapAttrs = Record<string, TiptapAttrValue>;

export type FieldDisplay = 'value' | 'words' | 'date_long';

export type FieldMarkAttrs = {
  fieldId: string;
  display: FieldDisplay;
};

export type ClauseNodeAttrs = {
  id: string;
  number: number;
  locked?: boolean;
};

export type SignatureBlockNodeAttrs = {
  parties: string[];
};

export interface TiptapMark {
  type: string;
  attrs?: TiptapAttrs;
}

export interface FieldMark extends TiptapMark {
  type: 'field';
  attrs: FieldMarkAttrs;
}

export interface TiptapJSON {
  type: string;
  attrs?: TiptapAttrs;
  content?: TiptapJSON[];
  marks?: TiptapMark[];
  text?: string;
}

export interface ClauseNode extends TiptapJSON {
  type: 'clause';
  attrs: ClauseNodeAttrs;
  content: TiptapJSON[];
}

export interface SignatureBlockNode extends TiptapJSON {
  type: 'signatureBlock';
  attrs: SignatureBlockNodeAttrs;
}

export interface PageMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PageSettings {
  size: 'A4';
  marginMm: PageMarginsMm; // default 20/18/20/18
  fontSizePt: number; // default 12
  numbering: NumberingStyle; // 1,2,3 or १,२,३
  header?: string;
  footer?: string; // default "Page {n} of {total}" / "पृष्ठ {n} / {total}"
  stampPaperTopGapMm?: number; // blank space on page 1 for stamp paper, default 0
}

export interface AgreementDoc {
  id: string; // nanoid
  title: string; // e.g. "किरायानामा – Amit Verma"
  type: DocType;
  lang: Lang;
  status: DocStatus;
  originalFileId?: string; // StoredFile, read-only, absent if created from template
  templateId?: string;
  currentVersionId: string;
  createdAt: number;
  updatedAt: number;
  pageSettings: PageSettings;
  pendingOcrCount?: number;
}

export type FieldKind =
  | 'name'
  | 'address'
  | 'amount'
  | 'date'
  | 'duration'
  | 'percent'
  | 'text';

export type FieldRole =
  | 'owner'
  | 'tenant'
  | 'buyer'
  | 'seller'
  | 'witness1'
  | 'witness2'
  | 'property_address'
  | 'monthly_rent'
  | 'security_deposit'
  | 'sale_price'
  | 'advance'
  | 'start_date'
  | 'end_date'
  | 'agreement_date'
  | 'rent_due_day'
  | 'notice_period'
  | 'annual_increment'
  | 'custom';

export interface Field {
  id: string;
  role: FieldRole;
  label: string; // shown in Details tab (English)
  kind: FieldKind;
  value: string; // canonical value, e.g. "18000", "2027-01-01", "अमित वर्मा"
  wordsFieldId?: string; // linked "amount in words" occurrence style
  confirmed: boolean; // user confirmed detection
}

export interface Version {
  id: string;
  docId: string;
  number: number; // 1 = original import
  label: string; // "Original upload", "Details updated", "Clauses edited", "Final PDF"
  content: TiptapJSON; // full document content
  fields: Field[];
  createdAt: number;
  pdfFileId?: string; // when a PDF was generated from this version
}

export interface StoredFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  blob: Blob; // originals are never modified
  kind: StoredFileKind;
  createdAt: number;
}

export interface Template {
  id: string;
  name: string;
  lang: Lang;
  type: AgreementDoc['type'];
  content: TiptapJSON;
  fields: Field[]; // values empty
  builtIn: boolean;
}

export interface Settings {
  appLanguage: AppLanguage;
  defaultDocLang: Lang;
  numbering: NumberingStyle;
  typingMode: TypingMode;
  lastBackupAt?: number;
  defaultPageMarginsMm?: PageMarginsMm;
  defaultFontSizePt?: number;
  defaultStampPaperTopGapMm?: number;
  userWords: Record<string, string>; // learned Roman -> Hindi choices
}

// Helper UI and domain types

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface AppToast {
  id: string;
  message: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface DocumentFilter {
  query: string;
  status: DocStatus | 'all';
  type: DocType | 'all';
}

export type FieldGroup = 'parties' | 'property' | 'payment' | 'term' | 'other';

export type CheckSeverity = 'error' | 'warning';
export type CheckStatus = 'pass' | 'warning' | 'error';

export interface CheckResult {
  id: string;
  code:
    | 'names_consistent'
    | 'dates_valid'
    | 'amounts_match_words'
    | 'clause_numbering'
    | 'blank_fields'
    | 'hindi_rendering'
    | 'unconfirmed_ocr';
  label: string;
  status: CheckStatus;
  severity?: CheckSeverity;
  message: string;
  fieldId?: string;
  clauseId?: string;
}

export type DocEditorTab = 'details' | 'edit' | 'find' | 'preview';

export interface OcrReviewWord {
  id: string;
  text: string;
  confidence: number;
  page: number;
  bbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  cropDataUrl?: string;
  resolved: boolean;
}

export type ImportStepStatus = 'pending' | 'active' | 'done' | 'error';

export interface ImportStepProgress {
  key: 'reading' | 'language' | 'ocr' | 'clauses' | 'details';
  label: string;
  status: ImportStepStatus;
  detail?: string;
}
