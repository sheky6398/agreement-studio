import { translate } from '../../i18n';
import {
  formatAgreementDate,
  parseAgreementDate,
  toIsoDateString,
  validateDateRange,
  type DateRangeValidationResult,
} from '../../lib/dates';
import {
  formatIndianAmount,
  parseAmountValue,
} from '../../lib/amountInWords';
import { toNfc } from '../../lib/normalize';
import { toLatinDigits } from '../../lib/numbering';
import { getTransliterationCandidates } from '../../lib/transliterate';
import type {
  AppLanguage,
  Field,
  FieldKind,
  FieldRole,
  Lang,
  TiptapJSON,
} from '../../model/types';

export type DetailGroupKey = 'parties' | 'property' | 'payment' | 'term' | 'other';

export type DetailValidationErrorCode =
  | 'amount_positive'
  | 'invalid_date'
  | 'end_before_start'
  | 'percent_range'
  | 'due_day_range';

export interface DetailValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  errorCodes: Record<string, DetailValidationErrorCode>;
  dateRange: DateRangeValidationResult | null;
}

export interface RoleOptionMeta {
  role: FieldRole;
  defaultLabel: string;
  defaultKind: FieldKind;
  group: DetailGroupKey;
}

export const DETAIL_GROUP_ORDER: readonly DetailGroupKey[] = [
  'parties',
  'property',
  'payment',
  'term',
  'other',
];

export const ROLE_TO_GROUP: Record<FieldRole, DetailGroupKey> = {
  owner: 'parties',
  tenant: 'parties',
  seller: 'parties',
  buyer: 'parties',
  witness1: 'parties',
  witness2: 'parties',
  property_address: 'property',
  monthly_rent: 'payment',
  security_deposit: 'payment',
  sale_price: 'payment',
  advance: 'payment',
  agreement_date: 'term',
  start_date: 'term',
  end_date: 'term',
  rent_due_day: 'term',
  notice_period: 'term',
  annual_increment: 'term',
  custom: 'other',
};

export const ROLE_OPTIONS: readonly RoleOptionMeta[] = [
  { role: 'custom', defaultLabel: 'Custom Detail', defaultKind: 'text', group: 'other' },
  { role: 'owner', defaultLabel: 'Landlord / Owner Name', defaultKind: 'name', group: 'parties' },
  { role: 'tenant', defaultLabel: 'Tenant Name', defaultKind: 'name', group: 'parties' },
  { role: 'seller', defaultLabel: 'Seller Name', defaultKind: 'name', group: 'parties' },
  { role: 'buyer', defaultLabel: 'Buyer Name', defaultKind: 'name', group: 'parties' },
  { role: 'witness1', defaultLabel: 'Witness 1', defaultKind: 'name', group: 'parties' },
  { role: 'witness2', defaultLabel: 'Witness 2', defaultKind: 'name', group: 'parties' },
  { role: 'property_address', defaultLabel: 'Property Address', defaultKind: 'address', group: 'property' },
  { role: 'monthly_rent', defaultLabel: 'Monthly Rent', defaultKind: 'amount', group: 'payment' },
  { role: 'security_deposit', defaultLabel: 'Security Deposit', defaultKind: 'amount', group: 'payment' },
  { role: 'sale_price', defaultLabel: 'Total Sale Price', defaultKind: 'amount', group: 'payment' },
  { role: 'advance', defaultLabel: 'Advance / Bayana', defaultKind: 'amount', group: 'payment' },
  { role: 'agreement_date', defaultLabel: 'Agreement Date', defaultKind: 'date', group: 'term' },
  { role: 'start_date', defaultLabel: 'Start Date', defaultKind: 'date', group: 'term' },
  { role: 'end_date', defaultLabel: 'End Date', defaultKind: 'date', group: 'term' },
  { role: 'rent_due_day', defaultLabel: 'Rent Due Day', defaultKind: 'duration', group: 'term' },
  { role: 'notice_period', defaultLabel: 'Notice Period', defaultKind: 'duration', group: 'term' },
  { role: 'annual_increment', defaultLabel: 'Annual Increment (%)', defaultKind: 'percent', group: 'term' },
];

export function getFieldGroup(role: FieldRole): DetailGroupKey {
  return ROLE_TO_GROUP[role] ?? 'other';
}

export function groupFields(fields: Field[]): Array<{ group: DetailGroupKey; fields: Field[] }> {
  const buckets: Record<DetailGroupKey, Field[]> = {
    parties: [],
    property: [],
    payment: [],
    term: [],
    other: [],
  };

  for (const field of fields) {
    buckets[getFieldGroup(field.role)].push(field);
  }

  return DETAIL_GROUP_ORDER
    .map((group) => ({ group, fields: buckets[group] }))
    .filter((entry) => entry.fields.length > 0);
}

/**
 * Normalizes a draft value into canonical storage form for comparison and saving.
 */
export function normalizeDraftValue(field: Field, rawValue: string): string {
  const trimmed = toNfc(rawValue).trim();
  if (trimmed.length === 0) {
    return '';
  }

  if (field.kind === 'amount') {
    const parsed = parseAmountValue(trimmed);
    if (parsed !== null) {
      return String(Math.trunc(parsed) === parsed ? Math.trunc(parsed) : parsed);
    }
    return trimmed;
  }

  if (field.kind === 'date') {
    const iso = toIsoDateString(trimmed);
    return iso || trimmed;
  }

  if (field.kind === 'percent') {
    const stripped = toLatinDigits(trimmed).replace(/%/g, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(stripped)) {
      return stripped;
    }
    return trimmed;
  }

  if (field.role === 'rent_due_day') {
    const digits = toLatinDigits(trimmed).trim();
    if (/^\d+$/.test(digits)) {
      return String(Number(digits));
    }
    return trimmed;
  }

  return trimmed;
}

/**
 * Formats a field value for compact display inside the Details row.
 */
export function formatFieldRowPreview(
  field: Field,
  rawValue: string,
  docLang: Lang,
  dateStyleHint?: string
): string {
  const trimmed = toNfc(rawValue).trim();
  if (trimmed.length === 0) {
    return '';
  }

  if (field.kind === 'amount') {
    const parsed = parseAmountValue(trimmed);
    if (parsed !== null && parsed > 0) {
      return `₹${formatIndianAmount(parsed)}`;
    }
    return trimmed;
  }

  if (field.kind === 'date') {
    if (parseAgreementDate(trimmed)) {
      return formatAgreementDate(trimmed, dateStyleHint ?? 'dmy_slash', docLang);
    }
    return trimmed;
  }

  if (field.kind === 'percent') {
    const cleaned = toLatinDigits(trimmed).replace(/%/g, '').trim();
    return cleaned.length > 0 ? `${cleaned}%` : trimmed;
  }

  return trimmed;
}

/**
 * Finds the existing surface formatting sample for each date fieldId inside the document,
 * so DateField previews match the document's existing style (e.g. `dd/mm/yyyy`).
 */
export function collectDateStyleHints(content: TiptapJSON): Record<string, string> {
  const hints: Record<string, string> = {};
  const walk = (node: TiptapJSON): void => {
    if (node.type === 'text' && Array.isArray(node.marks) && typeof node.text === 'string') {
      const mark = node.marks.find((m) => m.type === 'field');
      const fieldId = typeof mark?.attrs?.fieldId === 'string' ? mark.attrs.fieldId : '';
      const display = mark?.attrs?.display;
      if (fieldId && display !== 'words' && !hints[fieldId]) {
        const text = toNfc(node.text).trim();
        if (parseAgreementDate(text)) {
          hints[fieldId] = text;
        }
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
      }
    }
  };
  walk(content);
  return hints;
}

function getErrorMessage(code: DetailValidationErrorCode, lang: AppLanguage): string {
  switch (code) {
    case 'amount_positive':
      return translate(lang, 'details.errAmountPositive');
    case 'invalid_date':
      return translate(lang, 'details.errInvalidDate');
    case 'end_before_start':
      return translate(lang, 'details.errEndBeforeStart');
    case 'percent_range':
      return translate(lang, 'details.errPercentRange');
    case 'due_day_range':
      return translate(lang, 'details.errDueDayRange');
  }
}

/**
 * Validates draft values across all fields:
 * - amount: must be > 0 (when non-empty, or if a previously filled amount was cleared)
 * - date: must be a real calendar date; if both start_date & end_date exist, end > start
 * - percent: 0 <= n <= 100
 * - rent_due_day: integer 1 <= n <= 31
 */
export function validateDetailDrafts(
  fields: Field[],
  drafts: Record<string, string>,
  docLang: Lang,
  appLang: AppLanguage = docLang === 'en' ? 'en' : 'en'
): DetailValidationResult {
  const errors: Record<string, string> = {};
  const errorCodes: Record<string, DetailValidationErrorCode> = {};

  const setError = (fieldId: string, code: DetailValidationErrorCode): void => {
    errorCodes[fieldId] = code;
    errors[fieldId] = getErrorMessage(code, appLang);
  };

  for (const field of fields) {
    const raw = drafts[field.id] !== undefined ? drafts[field.id] : field.value;
    const trimmed = toNfc(raw).trim();

    if (field.kind === 'amount') {
      if (trimmed.length === 0) {
        if (field.value.trim().length > 0) {
          setError(field.id, 'amount_positive');
        }
        continue;
      }
      const parsed = parseAmountValue(trimmed);
      if (parsed === null || parsed <= 0) {
        setError(field.id, 'amount_positive');
      }
      continue;
    }

    if (field.kind === 'date') {
      if (trimmed.length > 0 && !parseAgreementDate(trimmed)) {
        setError(field.id, 'invalid_date');
      }
      continue;
    }

    if (field.kind === 'percent') {
      if (trimmed.length > 0) {
        const cleaned = toLatinDigits(trimmed).replace(/%/g, '').trim();
        const validSyntax = /^-?\d+(?:\.\d+)?$/.test(cleaned);
        const parsed = validSyntax ? Number(cleaned) : Number.NaN;
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
          setError(field.id, 'percent_range');
        }
      }
      continue;
    }

    if (field.role === 'rent_due_day' && trimmed.length > 0) {
      const cleaned = toLatinDigits(trimmed).trim();
      const validInt = /^\d+$/.test(cleaned);
      const parsed = validInt ? Number(cleaned) : Number.NaN;
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 31) {
        setError(field.id, 'due_day_range');
      }
    }
  }

  let dateRange: DateRangeValidationResult | null = null;
  const startField = fields.find((f) => f.role === 'start_date');
  const endField = fields.find((f) => f.role === 'end_date');

  if (startField && endField) {
    const startRaw = toNfc(
      drafts[startField.id] !== undefined ? drafts[startField.id] : startField.value
    ).trim();
    const endRaw = toNfc(
      drafts[endField.id] !== undefined ? drafts[endField.id] : endField.value
    ).trim();

    if (startRaw.length > 0 && endRaw.length > 0) {
      const range = validateDateRange(startRaw, endRaw);
      dateRange = range;
      if (!range.valid && range.errorCode === 'end_before_start' && !errorCodes[endField.id]) {
        setError(endField.id, 'end_before_start');
      }
    }
  }

  return {
    valid: Object.keys(errorCodes).length === 0,
    errors,
    errorCodes,
    dateRange,
  };
}

const ASCII_LETTERS_ANY_RE = /[A-Za-z]/;
const PURE_ASCII_WORD_RE = /^[A-Za-z]+$/;

/**
 * Generates up to 3 Hindi name suggestions when the input contains ASCII letters,
 * transliterating word-by-word via `getTransliterationCandidates` (including `userWords`).
 */
export function getRomanToHindiNameSuggestions(
  raw: string,
  userWords: Record<string, string>
): string[] {
  const normalized = toNfc(raw).trim();
  if (normalized.length === 0 || !ASCII_LETTERS_ANY_RE.test(normalized)) {
    return [];
  }

  const results: string[] = [];
  const pushUnique = (candidate: string): void => {
    const nfc = toNfc(candidate).trim();
    if (nfc.length > 0 && !results.includes(nfc)) {
      results.push(nfc);
    }
  };

  const fullKey = normalized.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(userWords, fullKey)) {
    pushUnique(userWords[fullKey]);
  }

  const tokens = normalized.split(/\s+/);
  const perTokenCandidates: string[][] = tokens.map((token) => {
    if (PURE_ASCII_WORD_RE.test(token)) {
      const list = getTransliterationCandidates(token, userWords, 3);
      return list.length > 0 ? list : [token];
    }
    if (ASCII_LETTERS_ANY_RE.test(token)) {
      const converted = token.replace(/[A-Za-z]+/g, (run) => {
        const list = getTransliterationCandidates(run, userWords, 1);
        return list[0] ?? run;
      });
      return [toNfc(converted)];
    }
    return [token];
  });

  // Top full-phrase combination
  pushUnique(perTokenCandidates.map((list) => list[0]).join(' '));

  // Vary the last ASCII token first (most likely what the user is typing), then earlier ones
  for (let idx = perTokenCandidates.length - 1; idx >= 0 && results.length < 3; idx -= 1) {
    const options = perTokenCandidates[idx];
    for (let optIdx = 1; optIdx < options.length && results.length < 3; optIdx += 1) {
      const phrase = perTokenCandidates
        .map((list, pos) => (pos === idx ? options[optIdx] : list[0]))
        .join(' ');
      pushUnique(phrase);
    }
  }

  return results.slice(0, 3);
}

const BLANK_TOKEN_RE = /^(?:[_X\u2014\u2013-]+|\[\s*\])$/;

/**
 * Extracts short unmarked candidate phrases from document content so mobile users
 * can tap a phrase in `AddDetailSheet` instead of typing it from scratch.
 */
export function extractUnmarkedCandidatePhrases(
  content: TiptapJSON,
  limit = 12
): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushCandidate = (raw: string): void => {
    const cleaned = toNfc(raw).replace(/\s+/g, ' ').trim();
    if (
      cleaned.length < 2 ||
      cleaned.length > 42 ||
      BLANK_TOKEN_RE.test(cleaned) ||
      seen.has(cleaned)
    ) {
      return;
    }
    seen.add(cleaned);
    candidates.push(cleaned);
  };

  const walk = (node: TiptapJSON): void => {
    if (candidates.length >= limit) {
      return;
    }
    if (node.type === 'text' && typeof node.text === 'string') {
      const hasField = Array.isArray(node.marks) && node.marks.some((m) => m.type === 'field');
      if (!hasField) {
        const parts = toNfc(node.text).split(/[।.,:;()[\]|/\n]+/);
        for (const part of parts) {
          const trimmed = part.trim();
          if (trimmed.length >= 2 && trimmed.length <= 36) {
            pushCandidate(trimmed);
          } else if (trimmed.length > 36) {
            const words = trimmed.split(/\s+/);
            for (const word of words) {
              if (word.length >= 3) {
                pushCandidate(word);
              }
              if (candidates.length >= limit) break;
            }
          }
          if (candidates.length >= limit) break;
        }
      }
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
        if (candidates.length >= limit) break;
      }
    }
  };

  walk(content);
  return candidates.slice(0, limit);
}
