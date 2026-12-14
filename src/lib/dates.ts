import { format } from 'date-fns';
import { enIN, hi } from 'date-fns/locale';
import type { AppLanguage, Lang } from '../model/types';
import { toNfc } from './normalize';
import { toLatinDigits } from './numbering';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export interface ParsedAgreementDate {
  year: number;
  month: number;
  day: number;
}

export type DateStyleHint =
  | 'dmy_slash'
  | 'dmy_dash'
  | 'iso'
  | 'hi_long'
  | 'en_long'
  | 'en_ordinal';

export interface DateRangeValidationResult {
  valid: boolean;
  errorCode?: 'invalid_date' | 'end_before_start';
  totalDays: number;
  months: number;
  remainingDays: number;
  durationLabelEn: string;
  durationLabelHi: string;
}

const DATE_STYLE_HINTS = new Set<DateStyleHint>([
  'dmy_slash',
  'dmy_dash',
  'iso',
  'hi_long',
  'en_long',
  'en_ordinal',
]);

const EN_MONTH_NAMES: readonly string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
  [toNfc('जनवरी')]: 1,
  [toNfc('जन')]: 1,
  [toNfc('फरवरी')]: 2,
  [toNfc('फ़रवरी')]: 2,
  [toNfc('फर')]: 2,
  [toNfc('फ़र')]: 2,
  [toNfc('मार्च')]: 3,
  [toNfc('मार')]: 3,
  [toNfc('अप्रैल')]: 4,
  [toNfc('अप्रै')]: 4,
  [toNfc('मई')]: 5,
  [toNfc('जून')]: 6,
  [toNfc('जुलाई')]: 7,
  [toNfc('जुल')]: 7,
  [toNfc('अगस्त')]: 8,
  [toNfc('अग')]: 8,
  [toNfc('सितंबर')]: 9,
  [toNfc('सितम्बर')]: 9,
  [toNfc('सितं')]: 9,
  [toNfc('सित')]: 9,
  [toNfc('अक्टूबर')]: 10,
  [toNfc('अक्तूबर')]: 10,
  [toNfc('अक्टू')]: 10,
  [toNfc('नवंबर')]: 11,
  [toNfc('नवम्बर')]: 11,
  [toNfc('नवं')]: 11,
  [toNfc('नव')]: 11,
  [toNfc('दिसंबर')]: 12,
  [toNfc('दिसम्बर')]: 12,
  [toNfc('दिसं')]: 12,
  [toNfc('दिस')]: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1000 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function buildValidParsedDate(year: number, month: number, day: number): ParsedAgreementDate | null {
  return isValidCalendarDate(year, month, day) ? { year, month, day } : null;
}

function resolveMonthToken(token: string): number | null {
  const cleaned = toNfc(token).replace(/\.+$/, '').trim().toLowerCase();
  return MONTH_NAME_TO_NUMBER[cleaned] ?? null;
}

function getEnglishOrdinalSuffix(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return 'th';
  }
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0, 12, 0, 0)).getUTCDate();
}

function addCalendarMonths(start: ParsedAgreementDate, monthsToAdd: number): ParsedAgreementDate {
  const totalZeroBased = start.year * 12 + (start.month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalZeroBased / 12);
  const targetMonth = (totalZeroBased % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  return {
    year: targetYear,
    month: targetMonth,
    day: Math.min(start.day, maxDay),
  };
}

function toUtcNoonMs(date: ParsedAgreementDate): number {
  return Date.UTC(date.year, date.month - 1, date.day, 12, 0, 0);
}

function isValidTimestamp(timestamp: number): boolean {
  return Number.isFinite(timestamp) && !Number.isNaN(new Date(timestamp).getTime());
}

/**
 * Formats a short localized date (e.g. "28 Dec 2026" or "28 दिस 2026").
 */
export function formatShortDate(timestamp: number, lang: AppLanguage): string {
  if (!isValidTimestamp(timestamp)) {
    return '';
  }
  const date = new Date(timestamp);
  const locale = lang === 'hi' ? hi : enIN;
  return toNfc(format(date, 'dd MMM yyyy', { locale }));
}

/**
 * Formats a full localized date suitable for agreement footers and summaries.
 */
export function formatFooterDate(timestamp: number, lang: AppLanguage): string {
  if (!isValidTimestamp(timestamp)) {
    return '';
  }
  const date = new Date(timestamp);
  const locale = lang === 'hi' ? hi : enIN;
  return toNfc(format(date, 'd MMMM yyyy', { locale }));
}

/**
 * Formats relative time from `now` (defaults to Date.now()) in English or Hindi.
 */
export function formatRelativeTime(
  timestamp: number,
  lang: AppLanguage,
  now: number = Date.now()
): string {
  if (!isValidTimestamp(timestamp)) {
    return '';
  }

  const diffMs = Math.max(0, now - timestamp);
  if (diffMs < MINUTE_MS) {
    return lang === 'hi' ? toNfc('अभी') : 'Just now';
  }

  if (diffMs < HOUR_MS) {
    const mins = Math.floor(diffMs / MINUTE_MS);
    return lang === 'hi' ? toNfc(`${mins} मिनट पहले`) : `${mins}m ago`;
  }

  if (diffMs < DAY_MS) {
    const hours = Math.floor(diffMs / HOUR_MS);
    return lang === 'hi' ? toNfc(`${hours} घंटे पहले`) : `${hours}h ago`;
  }

  const days = Math.floor(diffMs / DAY_MS);
  if (days === 1) {
    return lang === 'hi' ? toNfc('कल') : 'Yesterday';
  }

  if (days < 7) {
    return lang === 'hi' ? toNfc(`${days} दिन पहले`) : `${days}d ago`;
  }

  return formatShortDate(timestamp, lang);
}

/**
 * Parses common agreement date formats:
 * - ISO: `YYYY-MM-DD`
 * - DMY numeric: `dd/mm/yyyy`, `dd-mm-yyyy`, `dd.mm.yyyy` (supports Devanagari digits `०-९`)
 * - Hindi long: `1 जनवरी 2027`, `२८ दिसम्बर २०२६`
 * - English long/ordinal: `1st January 2027`, `1 January 2027`, `January 1, 2027`
 * Rejects impossible calendar dates such as Feb 30.
 */
export function parseAgreementDate(raw: string): ParsedAgreementDate | null {
  const normalized = toLatinDigits(toNfc(raw)).replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) {
    return null;
  }

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
  if (isoMatch) {
    return buildValidParsedDate(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
  }

  const dmyMatch = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(normalized);
  if (dmyMatch) {
    return buildValidParsedDate(
      Number(dmyMatch[3]),
      Number(dmyMatch[2]),
      Number(dmyMatch[1])
    );
  }

  const dayMonthYearMatch = /^(\d{1,2})(?:st|nd|rd|th)?\s+([^\s,]+)\s*,?\s*(\d{4})$/iu.exec(
    normalized
  );
  if (dayMonthYearMatch) {
    const month = resolveMonthToken(dayMonthYearMatch[2]);
    if (month !== null) {
      return buildValidParsedDate(
        Number(dayMonthYearMatch[3]),
        month,
        Number(dayMonthYearMatch[1])
      );
    }
  }

  const monthDayYearMatch = /^([^\s,]+)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})$/iu.exec(
    normalized
  );
  if (monthDayYearMatch) {
    const month = resolveMonthToken(monthDayYearMatch[1]);
    if (month !== null) {
      return buildValidParsedDate(
        Number(monthDayYearMatch[3]),
        month,
        Number(monthDayYearMatch[2])
      );
    }
  }

  return null;
}

/**
 * Converts a date string or `ParsedAgreementDate` into `'YYYY-MM-DD'`, or `''` if invalid.
 */
export function toIsoDateString(input: string | ParsedAgreementDate): string {
  const parsed =
    typeof input === 'string'
      ? parseAgreementDate(input)
      : buildValidParsedDate(input.year, input.month, input.day);
  if (!parsed) {
    return '';
  }
  const yyyy = String(parsed.year).padStart(4, '0');
  const mm = String(parsed.month).padStart(2, '0');
  const dd = String(parsed.day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Detects the formatting style used by an existing date string in a document.
 */
export function detectDateStyle(raw: string): DateStyleHint {
  const normalized = toLatinDigits(toNfc(raw)).replace(/\s+/g, ' ').trim();
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(normalized)) {
    return 'iso';
  }
  if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(normalized)) {
    return 'dmy_dash';
  }
  if (/^\d{1,2}[/.]\d{1,2}[/.]\d{4}$/.test(normalized)) {
    return 'dmy_slash';
  }
  if (/[\u0900-\u097F]/.test(normalized)) {
    return 'hi_long';
  }
  if (/\b\d{1,2}(?:st|nd|rd|th)\b/i.test(normalized)) {
    return 'en_ordinal';
  }
  if (/[a-zA-Z]{3,}/.test(normalized)) {
    return 'en_long';
  }
  return 'dmy_slash';
}

function isDateStyleHint(value: string): value is DateStyleHint {
  return DATE_STYLE_HINTS.has(value as DateStyleHint);
}

/**
 * Formats an agreement date using either an explicit style hint (`DateStyleHint` or `'date_long'`)
 * or the style detected from an existing template date string.
 */
export function formatAgreementDate(
  isoOrRaw: string,
  styleOrTemplate: string,
  docLang: Lang
): string {
  const parsed = parseAgreementDate(isoOrRaw);
  if (!parsed) {
    return toNfc(isoOrRaw);
  }

  const trimmedStyle = toNfc(styleOrTemplate).trim();
  const latinStyle = toLatinDigits(trimmedStyle);
  const dotStyleMatch = /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(latinStyle);

  let style: DateStyleHint;
  if (trimmedStyle === 'date_long') {
    style = docLang === 'en' ? 'en_long' : 'hi_long';
  } else if (isDateStyleHint(trimmedStyle)) {
    style = trimmedStyle;
  } else if (parseAgreementDate(trimmedStyle) !== null) {
    style = detectDateStyle(trimmedStyle);
  } else {
    style = 'dmy_slash';
  }

  const dd = String(parsed.day).padStart(2, '0');
  const mm = String(parsed.month).padStart(2, '0');
  const yyyy = String(parsed.year).padStart(4, '0');

  if (dotStyleMatch) {
    return `${dd}.${mm}.${yyyy}`;
  }

  switch (style) {
    case 'iso':
      return `${yyyy}-${mm}-${dd}`;
    case 'dmy_dash':
      return `${dd}-${mm}-${yyyy}`;
    case 'dmy_slash':
      return `${dd}/${mm}/${yyyy}`;
    case 'hi_long': {
      const localMidday = new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0);
      return formatFooterDate(localMidday.getTime(), 'hi');
    }
    case 'en_long': {
      const monthName = EN_MONTH_NAMES[parsed.month - 1] ?? '';
      return `${parsed.day} ${monthName} ${parsed.year}`;
    }
    case 'en_ordinal': {
      const monthName = EN_MONTH_NAMES[parsed.month - 1] ?? '';
      return `${parsed.day}${getEnglishOrdinalSuffix(parsed.day)} ${monthName} ${parsed.year}`;
    }
  }
}

/**
 * Validates that `startValue` and `endValue` are valid dates with `end > start`,
 * and computes clean calendar month + remaining day duration labels in English and Hindi.
 */
export function validateDateRange(
  startValue: string,
  endValue: string
): DateRangeValidationResult {
  const start = parseAgreementDate(startValue);
  const end = parseAgreementDate(endValue);
  if (!start || !end) {
    return {
      valid: false,
      errorCode: 'invalid_date',
      totalDays: 0,
      months: 0,
      remainingDays: 0,
      durationLabelEn: '',
      durationLabelHi: '',
    };
  }

  const startMs = toUtcNoonMs(start);
  const endMs = toUtcNoonMs(end);
  if (endMs <= startMs) {
    return {
      valid: false,
      errorCode: 'end_before_start',
      totalDays: 0,
      months: 0,
      remainingDays: 0,
      durationLabelEn: '',
      durationLabelHi: '',
    };
  }

  const totalDays = Math.round((endMs - startMs) / DAY_MS);

  // Check inclusive end-of-period anniversary (e.g. 01/01/2027 to 30/11/2027 -> end+1 is 01/12/2027 = 11 months)
  const endPlusOne = new Date(Date.UTC(end.year, end.month - 1, end.day + 1, 12, 0, 0));
  const e1Year = endPlusOne.getUTCFullYear();
  const e1Month = endPlusOne.getUTCMonth() + 1;
  const e1Day = endPlusOne.getUTCDate();
  const isClampedMonthEnd =
    start.day > daysInMonth(e1Year, e1Month) && e1Day === daysInMonth(e1Year, e1Month);

  let months: number;
  let remainingDays: number;

  if (e1Day === start.day || isClampedMonthEnd) {
    months = (e1Year - start.year) * 12 + (e1Month - start.month);
    remainingDays = 0;
  } else {
    months = (end.year - start.year) * 12 + (end.month - start.month);
    let anchor = addCalendarMonths(start, months);
    let anchorMs = toUtcNoonMs(anchor);
    if (anchorMs > endMs && months > 0) {
      months -= 1;
      anchor = addCalendarMonths(start, months);
      anchorMs = toUtcNoonMs(anchor);
    }
    remainingDays = Math.max(0, Math.round((endMs - anchorMs) / DAY_MS));
  }

  const enParts: string[] = [];
  const hiParts: string[] = [];
  if (months > 0) {
    enParts.push(`${months} ${months === 1 ? 'month' : 'months'}`);
    hiParts.push(`${months} माह`);
  }
  if (remainingDays > 0) {
    enParts.push(`${remainingDays} ${remainingDays === 1 ? 'day' : 'days'}`);
    hiParts.push(`${remainingDays} दिन`);
  }

  return {
    valid: true,
    totalDays,
    months,
    remainingDays,
    durationLabelEn: enParts.join(' '),
    durationLabelHi: toNfc(hiParts.join(' ')),
  };
}
