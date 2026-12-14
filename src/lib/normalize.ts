import type { Lang } from '../model/types';

const DEVANAGARI_SCRIPT_RE = /\p{Script=Devanagari}/u;
const LETTER_RE = /\p{L}/u;
const COMBINING_MARK_RE = /^\p{M}$/u;
const WORD_CHAR_RE = /^[\p{L}\p{N}\p{M}]$/u;
const DIGIT_RE = /^[0-9]$/;
const HAS_ANY_DIGIT_RE = /[0-9\u0966-\u096F]/;
const ZERO_WIDTH_CODE_POINTS = new Set([0x200b, 0x200c, 0x200d, 0xfeff]);

const PRECOMPOSED_NUKTA_FOLD_MAP: Readonly<Record<string, string>> = {
  '\u0929': '\u0928', // ऩ -> न
  '\u0931': '\u0930', // ऱ -> र
  '\u0934': '\u0933', // ऴ -> ळ
  '\u0958': '\u0915', // क़ -> क
  '\u0959': '\u0916', // ख़ -> ख
  '\u095A': '\u0917', // ग़ -> ग
  '\u095B': '\u091C', // ज़ -> ज
  '\u095C': '\u0921', // ड़ -> ड
  '\u095D': '\u0922', // ढ़ -> ढ
  '\u095E': '\u092B', // फ़ -> फ
  '\u095F': '\u092F', // य़ -> य
};

export interface SearchMatchOptions {
  matchWholeWord?: boolean;
  ignoreNukta?: boolean;
  ignoreCommasInNumbers?: boolean;
}

export interface TextMatchRange {
  start: number;
  end: number;
  matchedText: string;
}

interface SearchUnit {
  ch: string;
  rawStart: number;
  rawEnd: number;
}

function isZeroWidthCodePoint(cp: number): boolean {
  return ZERO_WIDTH_CODE_POINTS.has(cp);
}

function foldNuktaString(text: string): string {
  let out = '';
  for (const ch of text) {
    if (ch === '\u093C') {
      continue;
    }
    out += PRECOMPOSED_NUKTA_FOLD_MAP[ch] ?? ch;
  }
  return out;
}

function mapDevanagariDigits(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x0966 && code <= 0x096f) {
      out += String(code - 0x0966);
    } else {
      out += ch;
    }
  }
  return out;
}

function stripZeroWidth(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && isZeroWidthCodePoint(cp)) {
      continue;
    }
    out += ch;
  }
  return out;
}

function hasCombiningMarkFollowing(text: string, idx: number): boolean {
  let pos = idx;
  while (pos < text.length) {
    const cp = text.codePointAt(pos);
    if (cp === undefined) {
      return false;
    }
    const step = cp > 0xffff ? 2 : 1;
    const ch = text.slice(pos, pos + step);
    if (isZeroWidthCodePoint(cp)) {
      pos += step;
      continue;
    }
    return COMBINING_MARK_RE.test(ch);
  }
  return false;
}

function buildSearchUnits(
  rawText: string,
  ignoreNukta: boolean,
  stripNumericCommas: boolean
): SearchUnit[] {
  const units: SearchUnit[] = [];
  let i = 0;

  while (i < rawText.length) {
    const cp = rawText.codePointAt(i);
    if (cp === undefined) {
      break;
    }
    const step = cp > 0xffff ? 2 : 1;

    if (isZeroWidthCodePoint(cp)) {
      i += step;
      continue;
    }

    const rawStart = i;
    let cursor = i + step;

    // Group immediately following combining marks (and zero-width chars bridging to combining marks)
    while (cursor < rawText.length) {
      const nextCp = rawText.codePointAt(cursor);
      if (nextCp === undefined) {
        break;
      }
      const nextStep = nextCp > 0xffff ? 2 : 1;
      const nextCh = rawText.slice(cursor, cursor + nextStep);
      if (COMBINING_MARK_RE.test(nextCh)) {
        cursor += nextStep;
        continue;
      }
      if (isZeroWidthCodePoint(nextCp) && hasCombiningMarkFollowing(rawText, cursor + nextStep)) {
        cursor += nextStep;
        continue;
      }
      break;
    }

    const rawEnd = cursor;
    let normalized = toNfc(stripZeroWidth(rawText.slice(rawStart, rawEnd)));
    if (ignoreNukta) {
      normalized = toNfc(foldNuktaString(normalized));
    }
    normalized = mapDevanagariDigits(normalized).toLowerCase();

    for (let k = 0; k < normalized.length; ) {
      const nCp = normalized.codePointAt(k);
      if (nCp === undefined) {
        break;
      }
      const nStep = nCp > 0xffff ? 2 : 1;
      const nCh = normalized.slice(k, k + nStep);
      units.push({ ch: nCh, rawStart, rawEnd });
      k += nStep;
    }

    i = rawEnd;
  }

  if (!stripNumericCommas || units.length < 3) {
    return units;
  }

  const filtered: SearchUnit[] = [];
  for (let idx = 0; idx < units.length; idx += 1) {
    const cur = units[idx];
    if (
      cur.ch === ',' &&
      idx > 0 &&
      idx + 1 < units.length &&
      DIGIT_RE.test(units[idx - 1].ch) &&
      DIGIT_RE.test(units[idx + 1].ch)
    ) {
      continue;
    }
    filtered.push(cur);
  }
  return filtered;
}

function getCodePointBefore(text: string, index: number): string {
  if (index <= 0) {
    return '';
  }
  const prevUnit = text.charCodeAt(index - 1);
  if (prevUnit >= 0xdc00 && prevUnit <= 0xdfff && index >= 2) {
    const highUnit = text.charCodeAt(index - 2);
    if (highUnit >= 0xd800 && highUnit <= 0xdbff) {
      return text.slice(index - 2, index);
    }
  }
  return text.slice(index - 1, index);
}

function getCodePointAt(text: string, index: number): string {
  if (index < 0 || index >= text.length) {
    return '';
  }
  const cp = text.codePointAt(index);
  if (cp === undefined) {
    return '';
  }
  return String.fromCodePoint(cp);
}

function passesWholeWordBoundary(rawText: string, start: number, end: number): boolean {
  const matched = rawText.slice(start, end);
  if (matched.length === 0) {
    return false;
  }
  const firstChar = getCodePointAt(matched, 0);
  const lastChar = getCodePointBefore(matched, matched.length);

  if (WORD_CHAR_RE.test(firstChar)) {
    const prev = getCodePointBefore(rawText, start);
    if (prev && WORD_CHAR_RE.test(prev)) {
      return false;
    }
  }
  if (WORD_CHAR_RE.test(lastChar)) {
    const next = getCodePointAt(rawText, end);
    if (next && WORD_CHAR_RE.test(next)) {
      return false;
    }
  }
  return true;
}

/**
 * Normalizes a string to Unicode NFC so Devanagari combining sequences stay canonical.
 */
export function toNfc(text: string): string {
  return text.normalize('NFC');
}

/**
 * Normalizes text to NFC, converts non-breaking spaces, collapses whitespace runs, and trims.
 */
export function normalizeWhitespace(text: string): string {
  return toNfc(text)
    .replace(/[\s\u00A0]+/g, ' ')
    .trim();
}

/**
 * Detects document language based on Devanagari share of alphabetic letters:
 * > 60% Devanagari letters -> 'hi', < 10% -> 'en', otherwise 'mixed'.
 */
export function detectLanguage(text: string): Lang {
  const normalized = toNfc(text);
  let devanagariLetters = 0;
  let totalLetters = 0;

  for (const ch of normalized) {
    if (!LETTER_RE.test(ch)) {
      continue;
    }
    totalLetters += 1;
    if (DEVANAGARI_SCRIPT_RE.test(ch)) {
      devanagariLetters += 1;
    }
  }

  if (totalLetters === 0) {
    return 'en';
  }

  const ratio = devanagariLetters / totalLetters;
  if (ratio > 0.6) {
    return 'hi';
  }
  if (ratio < 0.1) {
    return 'en';
  }
  return 'mixed';
}

/**
 * Finds Hindi- and English-aware text matches in `rawText` and returns exact character
 * offsets back into `rawText` (`rawText.slice(start, end) === matchedText`).
 *
 * - Normalizes NFC and strips zero-width joiners/non-joiners/BOM (`\u200B`, `\u200C`, `\u200D`, `\uFEFF`).
 * - Converts Devanagari digits `०-९` to `0-9`.
 * - Optionally folds nukta variants (`ज/ज़`, `फ/फ़`, etc., default `true`).
 * - Optionally matches numbers regardless of commas when query has digits (default `true`).
 * - Optionally enforces Unicode `[\p{L}\p{N}\p{M}]` whole-word boundaries on `rawText`.
 */
export function findTextMatches(
  rawText: string,
  query: string,
  options?: SearchMatchOptions
): TextMatchRange[] {
  if (!rawText || !query) {
    return [];
  }

  const ignoreNukta = options?.ignoreNukta ?? true;
  const ignoreCommasInNumbers = options?.ignoreCommasInNumbers ?? true;
  const matchWholeWord = options?.matchWholeWord ?? false;
  const stripNumericCommas = ignoreCommasInNumbers && HAS_ANY_DIGIT_RE.test(query);

  const queryUnits = buildSearchUnits(query, ignoreNukta, stripNumericCommas);
  if (queryUnits.length === 0) {
    return [];
  }
  const textUnits = buildSearchUnits(rawText, ignoreNukta, stripNumericCommas);
  if (textUnits.length < queryUnits.length) {
    return [];
  }

  // Build cumulative UTF-16 offsets into normalized string for O(1) indexOf scanning
  const normStrings: string[] = [];
  const normOffsetToUnitIdx: number[] = [];
  let normCursor = 0;
  for (let uIdx = 0; uIdx < textUnits.length; uIdx += 1) {
    const ch = textUnits[uIdx].ch;
    normStrings.push(ch);
    for (let k = 0; k < ch.length; k += 1) {
      normOffsetToUnitIdx[normCursor + k] = uIdx;
    }
    normCursor += ch.length;
  }

  const normText = normStrings.join('');
  const normQuery = queryUnits.map((u) => u.ch).join('');
  if (normQuery.length === 0) {
    return [];
  }

  const matches: TextMatchRange[] = [];
  let searchFrom = 0;

  while (searchFrom <= normText.length - normQuery.length) {
    const foundAt = normText.indexOf(normQuery, searchFrom);
    if (foundAt === -1) {
      break;
    }

    const foundEnd = foundAt + normQuery.length;
    const startUnitIdx = normOffsetToUnitIdx[foundAt];
    const endUnitIdx = normOffsetToUnitIdx[foundEnd - 1];

    // Prevent splitting a nukta character when ignoreNukta is false (e.g. 'ज' must not match 'ज़')
    const nextUnit =
      endUnitIdx + 1 < textUnits.length ? textUnits[endUnitIdx + 1] : undefined;
    if (!ignoreNukta && nextUnit && nextUnit.ch === '\u093C') {
      searchFrom = foundAt + 1;
      continue;
    }

    const rawStart = textUnits[startUnitIdx].rawStart;
    const rawEnd = textUnits[endUnitIdx].rawEnd;

    if (matchWholeWord && !passesWholeWordBoundary(rawText, rawStart, rawEnd)) {
      searchFrom = foundAt + 1;
      continue;
    }

    matches.push({
      start: rawStart,
      end: rawEnd,
      matchedText: rawText.slice(rawStart, rawEnd),
    });

    searchFrom = foundEnd;
  }

  return matches;
}
