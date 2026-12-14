import { isLikelyKrutiDev } from '../import/krutidev';
import type { AgreementDoc, CheckSeverity, Field, Lang, TiptapJSON } from '../model/types';
import {
  formatAmountWordsWithStyle,
  numberToIndianWords,
  parseAmountValue,
} from './amountInWords';
import { parseAgreementDate, validateDateRange } from './dates';
import { findTextMatches, normalizeWhitespace, toNfc } from './normalize';

export type CheckRuleId =
  | 'names_consistent'
  | 'dates_valid'
  | 'amounts_match_words'
  | 'clause_numbering'
  | 'blank_fields'
  | 'hindi_rendering'
  | 'unconfirmed_ocr';

export type { CheckSeverity };

export interface CheckIssue {
  id: string;
  rule: CheckRuleId;
  severity: CheckSeverity;
  message: string;
  targetTab: 'details' | 'edit';
  fieldId?: string;
  clauseId?: string;
  clauseNumber?: number;
  snippet?: string;
}

export interface CheckItemResult {
  rule: CheckRuleId;
  severity: CheckSeverity;
  status: 'pass' | 'warning' | 'error';
  titleKey: string;
  summary: string;
  issues: CheckIssue[];
}

export interface DocumentChecksSummary {
  items: CheckItemResult[];
  errorCount: number;
  warningCount: number;
  allPassed: boolean;
}

export interface RunDocumentChecksInput {
  doc: AgreementDoc;
  content: TiptapJSON;
  fields: Field[];
  pendingOcrCount?: number;
}

interface LeafTextBlock {
  fullText: string;
  clauseId?: string;
  clauseNumber?: number;
  nodes: Array<{
    text: string;
    fieldId?: string;
    display?: string;
  }>;
}

const AMOUNT_WORDS_HINT_RE =
  /(?:रुपये|रुपए|रुपया|हज़ार|हजार|लाख|करोड़|सौ|मात्र|केवल|rupees?|hundred|thousand|lakh|crore|only)/iu;

const INLINE_AMOUNT_WORDS_RE =
  /(?:₹|Rs\.?|INR|रु\.?)\s*([0-9\u0966-\u096F][0-9\u0966-\u096F,]*(?:\.[0-9\u0966-\u096F]+)?)(?:\s*\/-)?\s*\(([^)]+)\)/giu;

const BLANK_PLACEHOLDER_RE = /(?:_{3,}|\[\s*\]|XXXX+)/gu;

const DEVANAGARI_CONSONANT_RE = /^[\u0915-\u0939\u0958-\u095F\u0978-\u097F]$/u;
const DEVANAGARI_BASE_LETTER_RE = /^[\u0904-\u0939\u0958-\u0961\u0972-\u097F]$/u;
const DEVANAGARI_VOWEL_MATRA_RE = /^[\u093E-\u094C\u094E\u094F\u0962\u0963]$/u;
const DEVANAGARI_DEPENDENT_MARK_RE =
  /^[\u0900-\u0903\u093A-\u094C\u094E\u094F\u0951-\u0957\u0962\u0963]$/u;
const COMBINING_MARK_RE = /^\p{M}$/u;
const LETTER_OR_MARK_RE = /^[\p{L}\p{M}]$/u;

const KRUTI_TOKEN_ARTIFACT_RE =
  /(?:[A-Za-z][;~\[{][A-Za-z]|^(?:\{k|"k|'k|\[k|\.k|\/k|\?k|vk[Ss]|bZ|fd[A-Za-z]|Hkk|Fkk|n~))/;
const KRUTI_PAIR_RE =
  /(?:fd|fu|fo|fy|fj|fi|fn|f\}|dk|jk|ek|rk|nk|lk|Hk|'k|"k|\[k|\.k|\/k|\?k|\{k|vk|ds|us|ls|es|rs|dh|jh|lh|uh|qj|lq|iw|kZ|rZ|eZ|jZ|nZ|iz|dz)/g;

const PARTY_ROLES = new Set(['owner', 'tenant', 'seller', 'buyer', 'witness1', 'witness2']);

function collectLeafTextBlocks(root: TiptapJSON): LeafTextBlock[] {
  const blocks: LeafTextBlock[] = [];
  let clauseCounter = 0;

  const extractLeaf = (
    node: TiptapJSON,
    clauseId?: string,
    clauseNumber?: number
  ): LeafTextBlock => {
    const nodes: LeafTextBlock['nodes'] = [];
    let fullText = '';

    const visitInline = (child: TiptapJSON): void => {
      if (child.type === 'hardBreak') {
        fullText += '\n';
        nodes.push({ text: '\n' });
        return;
      }
      if (typeof child.text === 'string') {
        const fieldMark = Array.isArray(child.marks)
          ? child.marks.find((m) => m.type === 'field')
          : undefined;
        const fieldId =
          fieldMark && typeof fieldMark.attrs?.fieldId === 'string'
            ? fieldMark.attrs.fieldId
            : undefined;
        const display =
          fieldMark && typeof fieldMark.attrs?.display === 'string'
            ? fieldMark.attrs.display
            : fieldMark
              ? 'value'
              : undefined;
        fullText += child.text;
        nodes.push({
          text: child.text,
          ...(fieldId ? { fieldId, display } : {}),
        });
        return;
      }
      if (Array.isArray(child.content)) {
        for (const nested of child.content) {
          visitInline(nested);
        }
      }
    };

    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        visitInline(child);
      }
    }

    return {
      fullText,
      ...(clauseId !== undefined ? { clauseId } : {}),
      ...(clauseNumber !== undefined ? { clauseNumber } : {}),
      nodes,
    };
  };

  const walk = (node: TiptapJSON, clauseId?: string, clauseNumber?: number): void => {
    if (node.type === 'signatureBlock') {
      return;
    }
    if (node.type === 'clause') {
      clauseCounter += 1;
      const cid =
        typeof node.attrs?.id === 'string' && node.attrs.id.trim().length > 0
          ? node.attrs.id
          : undefined;
      if (Array.isArray(node.content)) {
        for (const child of node.content) {
          walk(child, cid, clauseCounter);
        }
      }
      return;
    }
    if (node.type === 'paragraph' || node.type === 'heading') {
      blocks.push(extractLeaf(node, clauseId, clauseNumber));
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child, clauseId, clauseNumber);
      }
    }
  };

  walk(root);
  return blocks;
}

function wordsMatchAmount(wordsText: string, amount: number, docLang: Lang): boolean {
  const normalized = normalizeWhitespace(wordsText);
  if (normalized.length === 0 || /^_{3,}$/.test(normalized)) {
    return true;
  }
  if (!AMOUNT_WORDS_HINT_RE.test(normalized)) {
    return false;
  }

  const styled = formatAmountWordsWithStyle(amount, normalized, docLang);
  if (styled) {
    const exactHits = findTextMatches(normalized, styled, {
      ignoreNukta: true,
      matchWholeWord: false,
    });
    if (
      exactHits.length === 1 &&
      exactHits[0].start === 0 &&
      exactHits[0].end === normalized.length
    ) {
      return true;
    }
  }

  // Fallback: check bare words match cleanly at start of phrase
  for (const lang of ['hi', 'en'] as const) {
    const bare = numberToIndianWords(amount, lang, { includeCurrency: false, onlySuffix: false });
    if (!bare) continue;
    const hits = findTextMatches(normalized, bare, {
      ignoreNukta: true,
      matchWholeWord: true,
    });
    if (hits.some((h) => h.start === 0)) {
      return true;
    }
  }

  return false;
}

function checkNamesConsistent(
  content: TiptapJSON,
  fields: Field[],
  blocks: LeafTextBlock[]
): CheckItemResult {
  const issues: CheckIssue[] = [];
  const nameFields = fields.filter((f) => f.kind === 'name');
  const fieldMap = new Map<string, Field>(nameFields.map((f) => [f.id, f]));

  // Check duplicate party roles with conflicting non-empty values
  const valueByRole = new Map<string, Field>();
  for (const field of nameFields) {
    const val = normalizeWhitespace(field.value);
    if (!val || !PARTY_ROLES.has(field.role)) {
      continue;
    }
    const existing = valueByRole.get(field.role);
    if (existing && normalizeWhitespace(existing.value) !== val) {
      issues.push({
        id: `names_consistent:role:${field.id}`,
        rule: 'names_consistent',
        severity: 'error',
        message: `Conflicting values for "${field.label}": "${existing.value}" vs "${field.value}".`,
        targetTab: 'details',
        fieldId: field.id,
        snippet: field.value,
      });
    } else if (!existing) {
      valueByRole.set(field.role, field);
    }
  }

  // Check every body field mark for name fields against canonical field.value
  const markTextsByFieldId = new Map<string, string[]>();
  for (const block of blocks) {
    for (const node of block.nodes) {
      if (!node.fieldId || node.display === 'words') {
        continue;
      }
      const field = fieldMap.get(node.fieldId);
      if (!field) {
        continue;
      }
      const occText = normalizeWhitespace(node.text);
      const list = markTextsByFieldId.get(field.id) ?? [];
      list.push(occText);
      markTextsByFieldId.set(field.id, list);

      const expected = normalizeWhitespace(field.value);
      if (expected.length === 0) {
        continue;
      }

      if (occText !== expected) {
        issues.push({
          id: `names_consistent:occ:${field.id}:${issues.length}`,
          rule: 'names_consistent',
          severity: 'error',
          message: `"${field.label}" shows "${occText || 'blank'}" instead of "${expected}".`,
          targetTab: block.clauseId ? 'edit' : 'details',
          fieldId: field.id,
          ...(block.clauseId ? { clauseId: block.clauseId } : {}),
          ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
          snippet: occText,
        });
      }
    }
  }

  // Check signatureBlock rendered party expectations
  const walkSig = (node: TiptapJSON): void => {
    if (node.type === 'signatureBlock') {
      const rawParties = node.attrs?.parties;
      const partyLabels = Array.isArray(rawParties)
        ? rawParties.map((p) => toNfc(String(p)))
        : [];
      const party1 = fields.find((f) => f.role === 'owner' || f.role === 'seller');
      const party2 = fields.find((f) => f.role === 'tenant' || f.role === 'buyer');
      const expectedPairs: Array<[number, Field | undefined]> = [
        [0, party1],
        [1, party2],
      ];
      for (const [idx, field] of expectedPairs) {
        const label = partyLabels[idx];
        if (!label || !field || field.value.trim().length === 0) {
          continue;
        }
        const parenMatch = /\(([^)]+)\)/.exec(label);
        if (parenMatch && parenMatch[1]) {
          const inner = normalizeWhitespace(parenMatch[1]);
          const expected = normalizeWhitespace(field.value);
          if (inner.length > 0 && inner !== expected) {
            issues.push({
              id: `names_consistent:sig:${field.id}:${idx}`,
              rule: 'names_consistent',
              severity: 'error',
              message: `Signature block party "${inner}" does not match "${expected}".`,
              targetTab: 'edit',
              fieldId: field.id,
              snippet: label,
            });
          }
        }
      }
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walkSig(child);
      }
    }
  };
  walkSig(content);

  const status = issues.length > 0 ? 'error' : 'pass';
  return {
    rule: 'names_consistent',
    severity: 'error',
    status,
    titleKey: 'checks.ruleNamesConsistent',
    summary:
      status === 'pass'
        ? 'All party names are consistent across the agreement.'
        : `${issues.length} name consistency issue${issues.length === 1 ? '' : 's'} found.`,
    issues,
  };
}

function checkDatesValid(
  doc: AgreementDoc,
  fields: Field[],
  blocks: LeafTextBlock[]
): CheckItemResult {
  const issues: CheckIssue[] = [];
  const invalidFieldIds = new Set<string>();
  const dateFields = fields.filter((f) => f.kind === 'date');
  const dateFieldMap = new Map<string, Field>(dateFields.map((f) => [f.id, f]));

  for (const field of dateFields) {
    const trimmed = toNfc(field.value).trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (!parseAgreementDate(trimmed)) {
      invalidFieldIds.add(field.id);
      issues.push({
        id: `dates_valid:field:${field.id}`,
        rule: 'dates_valid',
        severity: 'error',
        message: `"${field.label}" has an invalid date (${trimmed}).`,
        targetTab: 'details',
        fieldId: field.id,
        snippet: trimmed,
      });
    }
  }

  for (const block of blocks) {
    for (const node of block.nodes) {
      if (!node.fieldId || node.display === 'words') {
        continue;
      }
      const field = dateFieldMap.get(node.fieldId);
      if (!field || invalidFieldIds.has(field.id)) {
        continue;
      }
      const trimmed = toNfc(node.text).trim();
      if (trimmed.length === 0 || /^_{3,}$/.test(trimmed)) {
        continue;
      }
      if (!parseAgreementDate(trimmed)) {
        issues.push({
          id: `dates_valid:occ:${field.id}:${issues.length}`,
          rule: 'dates_valid',
          severity: 'error',
          message: `"${field.label}" contains an invalid date (${trimmed}).`,
          targetTab: block.clauseId ? 'edit' : 'details',
          fieldId: field.id,
          ...(block.clauseId ? { clauseId: block.clauseId } : {}),
          ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
          snippet: trimmed,
        });
      }
    }
  }

  let durationText = '';
  const startField = fields.find((f) => f.role === 'start_date');
  const endField = fields.find((f) => f.role === 'end_date');
  if (
    startField &&
    endField &&
    startField.value.trim().length > 0 &&
    endField.value.trim().length > 0
  ) {
    const range = validateDateRange(startField.value, endField.value);
    if (!range.valid) {
      if (range.errorCode === 'end_before_start') {
        issues.push({
          id: `dates_valid:range:${endField.id}`,
          rule: 'dates_valid',
          severity: 'error',
          message: 'End date must be after start date.',
          targetTab: 'details',
          fieldId: endField.id,
          snippet: `${startField.value} -> ${endField.value}`,
        });
      }
    } else {
      durationText =
        doc.lang === 'en'
          ? range.durationLabelEn
          : `${range.durationLabelHi} (${range.durationLabelEn})`;
    }
  }

  const status = issues.length > 0 ? 'error' : 'pass';
  return {
    rule: 'dates_valid',
    severity: 'error',
    status,
    titleKey: 'checks.ruleDatesValid',
    summary:
      status === 'pass'
        ? durationText
          ? `All dates valid · Duration: ${durationText}`
          : 'All dates are valid.'
        : `${issues.length} date issue${issues.length === 1 ? '' : 's'} found.`,
    issues,
  };
}

function checkAmountsMatchWords(
  doc: AgreementDoc,
  fields: Field[],
  blocks: LeafTextBlock[]
): CheckItemResult {
  const issues: CheckIssue[] = [];
  const amountFields = fields.filter((f) => f.kind === 'amount');
  const amountFieldMap = new Map<string, Field>(amountFields.map((f) => [f.id, f]));
  const flaggedClauseSnippets = new Set<string>();

  for (const field of amountFields) {
    const trimmed = toNfc(field.value).trim();
    if (trimmed.length === 0) {
      continue;
    }
    const parsed = parseAmountValue(trimmed);
    if (parsed === null || parsed <= 0) {
      issues.push({
        id: `amounts_match_words:invalid:${field.id}`,
        rule: 'amounts_match_words',
        severity: 'error',
        message: `"${field.label}" must be a positive amount.`,
        targetTab: 'details',
        fieldId: field.id,
        snippet: trimmed,
      });
    }
  }

  for (const block of blocks) {
    for (const node of block.nodes) {
      if (!node.fieldId) {
        continue;
      }
      const field = amountFieldMap.get(node.fieldId);
      if (!field || field.value.trim().length === 0) {
        continue;
      }
      const fieldNum = parseAmountValue(field.value);
      if (fieldNum === null || fieldNum <= 0) {
        continue;
      }

      const occText = toNfc(node.text).trim();
      if (occText.length === 0 || /^_{3,}$/.test(occText)) {
        continue;
      }

      if (node.display === 'words') {
        if (!wordsMatchAmount(occText, fieldNum, doc.lang)) {
          const dedupeKey = `${block.clauseId ?? 'body'}:${normalizeWhitespace(occText)}`;
          flaggedClauseSnippets.add(dedupeKey);
          issues.push({
            id: `amounts_match_words:words:${field.id}:${issues.length}`,
            rule: 'amounts_match_words',
            severity: 'error',
            message: `Amount in words "${occText}" does not match ${field.label} (${fieldNum}).`,
            targetTab: block.clauseId ? 'edit' : 'details',
            fieldId: field.id,
            ...(block.clauseId ? { clauseId: block.clauseId } : {}),
            ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
            snippet: occText,
          });
        }
      } else {
        const occNum = parseAmountValue(occText);
        if (occNum !== null && occNum !== fieldNum) {
          issues.push({
            id: `amounts_match_words:val:${field.id}:${issues.length}`,
            rule: 'amounts_match_words',
            severity: 'error',
            message: `Amount "${occText}" does not match ${field.label} (${fieldNum}).`,
            targetTab: block.clauseId ? 'edit' : 'details',
            fieldId: field.id,
            ...(block.clauseId ? { clauseId: block.clauseId } : {}),
            ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
            snippet: occText,
          });
        }
      }
    }

    // Also inspect inline ₹amount (words) pairs in plain text / clauses / tables
    INLINE_AMOUNT_WORDS_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = INLINE_AMOUNT_WORDS_RE.exec(block.fullText)) !== null) {
      const inlineAmount = parseAmountValue(m[1]);
      const parenText = toNfc(m[2]).trim();
      if (
        inlineAmount === null ||
        parenText.length === 0 ||
        /^_{3,}$/.test(parenText) ||
        !AMOUNT_WORDS_HINT_RE.test(parenText)
      ) {
        continue;
      }

      if (!wordsMatchAmount(parenText, inlineAmount, doc.lang)) {
        const dedupeKey = `${block.clauseId ?? 'body'}:${normalizeWhitespace(parenText)}`;
        if (flaggedClauseSnippets.has(dedupeKey)) {
          continue;
        }
        flaggedClauseSnippets.add(dedupeKey);
        issues.push({
          id: `amounts_match_words:inline:${block.clauseId ?? 'body'}:${issues.length}`,
          rule: 'amounts_match_words',
          severity: 'error',
          message: `Inline amount (${m[1]}) does not match words "${parenText}".`,
          targetTab: 'edit',
          ...(block.clauseId ? { clauseId: block.clauseId } : {}),
          ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
          snippet: toNfc(m[0]),
        });
      }
    }
  }

  const status = issues.length > 0 ? 'error' : 'pass';
  return {
    rule: 'amounts_match_words',
    severity: 'error',
    status,
    titleKey: 'checks.ruleAmountsMatchWords',
    summary:
      status === 'pass'
        ? 'All amounts match their written words.'
        : `${issues.length} amount-to-words mismatch${issues.length === 1 ? '' : 'es'} found.`,
    issues,
  };
}

function checkClauseNumbering(content: TiptapJSON): CheckItemResult {
  const issues: CheckIssue[] = [];
  const topNodes = Array.isArray(content.content) ? content.content : [];
  const seenIds = new Set<string>();
  const seenNums = new Set<number>();
  let expected = 0;

  for (const node of topNodes) {
    if (node.type !== 'clause') {
      continue;
    }
    expected += 1;
    const rawId = typeof node.attrs?.id === 'string' ? node.attrs.id.trim() : '';
    const rawNum = node.attrs?.number;

    if (!rawId) {
      issues.push({
        id: `clause_numbering:missing_id:${expected}`,
        rule: 'clause_numbering',
        severity: 'error',
        message: `Clause ${expected} is missing an identifier.`,
        targetTab: 'edit',
        clauseNumber: expected,
      });
    } else if (seenIds.has(rawId)) {
      issues.push({
        id: `clause_numbering:dup_id:${rawId}:${expected}`,
        rule: 'clause_numbering',
        severity: 'error',
        message: `Duplicate clause identifier "${rawId}".`,
        targetTab: 'edit',
        clauseId: rawId,
        clauseNumber: expected,
      });
    }
    if (rawId) {
      seenIds.add(rawId);
    }

    if (
      typeof rawNum !== 'number' ||
      !Number.isInteger(rawNum) ||
      rawNum !== expected ||
      seenNums.has(rawNum)
    ) {
      issues.push({
        id: `clause_numbering:num:${expected}:${String(rawNum)}`,
        rule: 'clause_numbering',
        severity: 'error',
        message: `Clause numbering mismatch: expected ${expected}, found ${String(rawNum ?? 'none')}.`,
        targetTab: 'edit',
        ...(rawId ? { clauseId: rawId } : {}),
        clauseNumber: typeof rawNum === 'number' && Number.isInteger(rawNum) ? rawNum : expected,
      });
    }
    if (typeof rawNum === 'number' && Number.isInteger(rawNum)) {
      seenNums.add(rawNum);
    }
  }

  const status = issues.length > 0 ? 'error' : 'pass';
  return {
    rule: 'clause_numbering',
    severity: 'error',
    status,
    titleKey: 'checks.ruleClauseNumbering',
    summary:
      status === 'pass'
        ? expected > 0
          ? `Clauses numbered 1–${expected} continuously.`
          : 'No clauses present.'
        : `${issues.length} clause numbering issue${issues.length === 1 ? '' : 's'} found.`,
    issues,
  };
}

function checkBlankFields(fields: Field[], blocks: LeafTextBlock[]): CheckItemResult {
  const issues: CheckIssue[] = [];
  const emptyFieldIds = new Set<string>();

  for (const field of fields) {
    if (field.value.trim().length === 0) {
      emptyFieldIds.add(field.id);
      issues.push({
        id: `blank_fields:field:${field.id}`,
        rule: 'blank_fields',
        severity: 'warning',
        message: `"${field.label}" is empty.`,
        targetTab: 'details',
        fieldId: field.id,
      });
    }
  }

  for (const block of blocks) {
    for (const node of block.nodes) {
      if (node.fieldId && emptyFieldIds.has(node.fieldId)) {
        continue;
      }
      BLANK_PLACEHOLDER_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = BLANK_PLACEHOLDER_RE.exec(node.text)) !== null) {
        issues.push({
          id: `blank_fields:placeholder:${block.clauseId ?? 'body'}:${issues.length}`,
          rule: 'blank_fields',
          severity: 'warning',
          message: `Unfilled placeholder "${m[0]}" found.`,
          targetTab: 'edit',
          ...(block.clauseId ? { clauseId: block.clauseId } : {}),
          ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
          snippet: m[0],
        });
      }
    }
  }

  const status = issues.length > 0 ? 'warning' : 'pass';
  return {
    rule: 'blank_fields',
    severity: 'warning',
    status,
    titleKey: 'checks.ruleBlankFields',
    summary:
      status === 'pass'
        ? 'No blank fields or placeholders.'
        : `${issues.length} blank field${issues.length === 1 ? '' : 's'} or placeholder${issues.length === 1 ? '' : 's'} left.`,
    issues,
  };
}

function isAllowedFontCodePoint(cp: number): boolean {
  if (cp === 0x09 || cp === 0x0a || cp === 0x0d) {
    return true;
  }
  if (cp >= 0x20 && cp <= 0x7e) {
    return true;
  }
  if (cp >= 0x00a0 && cp <= 0x024f) {
    return true;
  }
  if (cp >= 0x0900 && cp <= 0x097f) {
    return true;
  }
  if (cp >= 0xa8e0 && cp <= 0xa8ff) {
    return true;
  }
  if (cp >= 0x1cd0 && cp <= 0x1cff) {
    return true;
  }
  if ((cp >= 0x200b && cp <= 0x200d) || cp === 0xfeff) {
    return true;
  }
  if (cp >= 0x2010 && cp <= 0x2027) {
    return true;
  }
  if (cp === 0x20b9 || cp === 0x26a0 || (cp >= 0x2713 && cp <= 0x2715)) {
    return true;
  }
  return false;
}

function isZeroWidthCodePoint(cp: number): boolean {
  return cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff;
}

function inspectStringForRenderingIssues(text: string, docLang: Lang): string | null {
  if (!text) {
    return null;
  }

  // Build non-zero-width code point sequence for Devanagari / combining validation
  const chars: string[] = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i);
    if (cp === undefined) break;
    const step = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + step);
    i += step;

    if (cp === 0xfffd) {
      return 'Contains replacement character () that will render as a missing glyph.';
    }
    if (cp >= 0xe000 && cp <= 0xf8ff) {
      return 'Contains unconverted private-use font glyph.';
    }
    if ((cp >= 0x0000 && cp <= 0x001f && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) || cp === 0x007f) {
      return 'Contains invalid control character.';
    }
    if (!isAllowedFontCodePoint(cp)) {
      return `Contains unsupported character "${ch}" outside Noto Sans / Noto Sans Devanagari.`;
    }
    if (!isZeroWidthCodePoint(cp)) {
      chars.push(ch);
    }
  }

  for (let idx = 0; idx < chars.length; idx += 1) {
    const ch = chars[idx];
    const prev = idx > 0 ? chars[idx - 1] : '';
    const prev2 = idx > 1 ? chars[idx - 2] : '';
    const next = idx + 1 < chars.length ? chars[idx + 1] : '';

    if (ch === '\u094D') {
      const hasConsonantBefore =
        DEVANAGARI_CONSONANT_RE.test(prev) ||
        (prev === '\u093C' && DEVANAGARI_CONSONANT_RE.test(prev2));
      if (!hasConsonantBefore) {
        return 'Contains a lone or misplaced Devanagari halant (्).';
      }
      if (next && DEVANAGARI_VOWEL_MATRA_RE.test(next)) {
        return 'Contains invalid Devanagari halant followed by a vowel sign.';
      }
      continue;
    }

    if (ch === '\u093C') {
      if (!DEVANAGARI_CONSONANT_RE.test(prev)) {
        return 'Contains a lone Devanagari nukta (़) without a consonant.';
      }
      continue;
    }

    if (DEVANAGARI_DEPENDENT_MARK_RE.test(ch)) {
      const prevIsDevanagariHost =
        DEVANAGARI_BASE_LETTER_RE.test(prev) ||
        prev === '\u093C' ||
        DEVANAGARI_DEPENDENT_MARK_RE.test(prev);
      if (!prevIsDevanagariHost) {
        return 'Contains a lone Devanagari vowel sign or combining mark without a base letter.';
      }
      if (DEVANAGARI_VOWEL_MATRA_RE.test(ch) && DEVANAGARI_VOWEL_MATRA_RE.test(prev)) {
        return 'Contains consecutive Devanagari vowel signs that cannot combine.';
      }
      continue;
    }

    if (COMBINING_MARK_RE.test(ch)) {
      if (!prev || !LETTER_OR_MARK_RE.test(prev)) {
        return 'Contains a lone combining mark without a base character.';
      }
    }
  }

  // Detect leftover Kruti Dev ASCII artifacts inside Hindi / mixed text
  const tokens = text.split(/\s+/).filter((t) => t.length > 0);
  for (const token of tokens) {
    if (/[\u0900-\u097F]/.test(token)) {
      continue;
    }
    if (KRUTI_TOKEN_ARTIFACT_RE.test(token)) {
      return `Contains unconverted Kruti Dev text artifact "${token}".`;
    }
    if (docLang !== 'en' && isLikelyKrutiDev(token)) {
      const pairHits = (token.match(KRUTI_PAIR_RE) ?? []).length;
      if (pairHits >= 1 && (/[;~\[{]/.test(token) || /[a-z][A-Z]/.test(token) || token.length >= 6)) {
        return `Contains unconverted Kruti Dev text artifact "${token}".`;
      }
    }
  }

  return null;
}

function checkHindiRendering(
  doc: AgreementDoc,
  fields: Field[],
  blocks: LeafTextBlock[]
): CheckItemResult {
  const issues: CheckIssue[] = [];

  for (const field of fields) {
    const reason = inspectStringForRenderingIssues(field.value, doc.lang);
    if (reason) {
      issues.push({
        id: `hindi_rendering:field:${field.id}`,
        rule: 'hindi_rendering',
        severity: 'error',
        message: `${field.label}: ${reason}`,
        targetTab: 'details',
        fieldId: field.id,
        snippet: field.value,
      });
    }
  }

  for (const block of blocks) {
    const reason = inspectStringForRenderingIssues(block.fullText, doc.lang);
    if (reason) {
      issues.push({
        id: `hindi_rendering:block:${block.clauseId ?? 'body'}:${issues.length}`,
        rule: 'hindi_rendering',
        severity: 'error',
        message: reason,
        targetTab: 'edit',
        ...(block.clauseId ? { clauseId: block.clauseId } : {}),
        ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
        snippet: block.fullText.slice(0, 60),
      });
    }
  }

  const status = issues.length > 0 ? 'error' : 'pass';
  return {
    rule: 'hindi_rendering',
    severity: 'error',
    status,
    titleKey: 'checks.ruleHindiRendering',
    summary:
      status === 'pass'
        ? 'All Hindi and English characters render cleanly.'
        : `${issues.length} rendering issue${issues.length === 1 ? '' : 's'} found.`,
    issues,
  };
}

function checkUnconfirmedOcr(doc: AgreementDoc, pendingOcrCount?: number): CheckItemResult {
  const count = Math.max(0, Math.trunc(pendingOcrCount ?? doc.pendingOcrCount ?? 0));
  const issues: CheckIssue[] =
    count > 0
      ? [
          {
            id: 'unconfirmed_ocr:pending',
            rule: 'unconfirmed_ocr',
            severity: 'warning',
            message: `${count} low-confidence OCR word${count === 1 ? '' : 's'} still need review.`,
            targetTab: 'edit',
          },
        ]
      : [];

  const status = issues.length > 0 ? 'warning' : 'pass';
  return {
    rule: 'unconfirmed_ocr',
    severity: 'warning',
    status,
    titleKey: 'checks.ruleUnconfirmedOcr',
    summary:
      status === 'pass'
        ? 'No unconfirmed OCR words remaining.'
        : `${count} OCR word${count === 1 ? '' : 's'} pending confirmation.`,
    issues,
  };
}

/**
 * Runs all 7 pre-PDF document validation checks from SPEC Section 5.8
 * and returns structured check items with jump targets and counts.
 */
export function runDocumentChecks(input: RunDocumentChecksInput): DocumentChecksSummary {
  const { doc, content, fields, pendingOcrCount } = input;
  const blocks = collectLeafTextBlocks(content);

  const items: CheckItemResult[] = [
    checkNamesConsistent(content, fields, blocks),
    checkDatesValid(doc, fields, blocks),
    checkAmountsMatchWords(doc, fields, blocks),
    checkClauseNumbering(content),
    checkBlankFields(fields, blocks),
    checkHindiRendering(doc, fields, blocks),
    checkUnconfirmedOcr(doc, pendingOcrCount),
  ];

  const errorCount = items.filter((item) => item.status === 'error').length;
  const warningCount = items.filter((item) => item.status === 'warning').length;

  return {
    items,
    errorCount,
    warningCount,
    allPassed: errorCount === 0 && warningCount === 0,
  };
}
