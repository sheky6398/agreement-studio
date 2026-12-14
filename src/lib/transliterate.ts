import hindiWordsData from './hindiWords.json';
import { toNfc } from './normalize';

type DictValue = string | readonly string[];
type HindiDictionary = Readonly<Record<string, DictValue>>;

const HINDI_DICT: HindiDictionary = hindiWordsData as HindiDictionary;
const HINDI_DICT_KEYS: readonly string[] = Object.keys(HINDI_DICT);

const ASCII_LETTERS_RE = /^[A-Za-z]+$/;
const ASCII_WORD_RUN_RE = /[A-Za-z]+/g;
const DEVANAGARI_RE = /\p{Script=Devanagari}/u;
const VIRAMA = '\u094D';
const ANUSVARA = '\u0902';

// Fallback regex for Devanagari grapheme clusters (keeps conjuncts like क्ष, त्र, श्र, द्ध, कि, र्क intact).
const DEVANAGARI_CLUSTER_RE =
  /(?:[\u0915-\u0939\u0958-\u095F]\u093C?\u094D)*[\u0904-\u0939\u0958-\u0961\u0972-\u097F][\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962-\u0963\u200C\u200D]*/g;
const FALLBACK_CLUSTER_RE = new RegExp(
  `${DEVANAGARI_CLUSTER_RE.source}|\\P{M}\\p{M}*|[\\s\\S]`,
  'gu'
);

interface GraphemeSegment {
  segment: string;
}

interface GraphemeSegmenter {
  segment(input: string): Iterable<GraphemeSegment>;
}

type SegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity?: 'grapheme' | 'word' | 'sentence' }
) => GraphemeSegmenter;

interface VowelSpec {
  roman: string;
  independent: string;
  matra: string;
}

interface ConsonantSpec {
  roman: string;
  base: string;
}

type PhoneticToken =
  | { kind: 'vowel'; roman: string; independent: string; matra: string }
  | { kind: 'consonant'; roman: string; base: string };

// Ordered longest-first for greedy tokenization.
const VOWEL_SPECS: readonly VowelSpec[] = [
  { roman: 'ein', independent: 'ऐं', matra: '\u0947\u0902' },
  { roman: 'ain', independent: 'ऐं', matra: '\u0948\u0902' },
  { roman: 'aa', independent: 'आ', matra: '\u093E' },
  { roman: 'ee', independent: 'ई', matra: '\u0940' },
  { roman: 'ii', independent: 'ई', matra: '\u0940' },
  { roman: 'oo', independent: 'ऊ', matra: '\u0942' },
  { roman: 'uu', independent: 'ऊ', matra: '\u0942' },
  { roman: 'ai', independent: 'ऐ', matra: '\u0948' },
  { roman: 'ae', independent: 'ऐ', matra: '\u0948' },
  { roman: 'au', independent: 'औ', matra: '\u094C' },
  { roman: 'ou', independent: 'औ', matra: '\u094C' },
  { roman: 'a', independent: 'अ', matra: '' },
  { roman: 'i', independent: 'इ', matra: '\u093F' },
  { roman: 'u', independent: 'उ', matra: '\u0941' },
  { roman: 'e', independent: 'ए', matra: '\u0947' },
  { roman: 'o', independent: 'ओ', matra: '\u094B' },
];

// Ordered longest-first for greedy tokenization.
const CONSONANT_SPECS: readonly ConsonantSpec[] = [
  { roman: 'ksh', base: 'क\u094Dष' },
  { roman: 'shr', base: 'श\u094Dर' },
  { roman: 'chh', base: 'छ' },
  { roman: 'shh', base: 'ष' },
  { roman: 'kh', base: 'ख' },
  { roman: 'gh', base: 'घ' },
  { roman: 'ch', base: 'च' },
  { roman: 'jh', base: 'झ' },
  { roman: 'th', base: 'थ' },
  { roman: 'dh', base: 'ध' },
  { roman: 'ph', base: 'फ' },
  { roman: 'bh', base: 'भ' },
  { roman: 'sh', base: 'श' },
  { roman: 'tr', base: 'त\u094Dर' },
  { roman: 'gy', base: 'ज\u094Dञ' },
  { roman: 'k', base: 'क' },
  { roman: 'g', base: 'ग' },
  { roman: 'c', base: 'क' },
  { roman: 'j', base: 'ज' },
  { roman: 't', base: 'त' },
  { roman: 'd', base: 'द' },
  { roman: 'n', base: 'न' },
  { roman: 'p', base: 'प' },
  { roman: 'b', base: 'ब' },
  { roman: 'm', base: 'म' },
  { roman: 'y', base: 'य' },
  { roman: 'r', base: 'र' },
  { roman: 'l', base: 'ल' },
  { roman: 'v', base: 'व' },
  { roman: 'w', base: 'व' },
  { roman: 's', base: 'स' },
  { roman: 'h', base: 'ह' },
  { roman: 'z', base: 'ज\u093C' },
  { roman: 'f', base: 'फ\u093C' },
  { roman: 'q', base: 'क\u093C' },
  { roman: 'x', base: 'क\u094Dस' },
];

const ANUSVARA_AFTER_N_BLOCKED = new Set(['n', 'y', 'r', 'l', 'v', 'w']);
const ANUSVARA_AFTER_M_ALLOWED = new Set([
  'p',
  'ph',
  'b',
  'bh',
  'f',
  'k',
  'kh',
  'g',
  'gh',
  't',
  'th',
  'd',
  'dh',
  's',
  'sh',
  'shh',
  'v',
  'w',
  'h',
]);

function canUseAnusvara(
  tokens: readonly PhoneticToken[],
  index: number
): boolean {
  if (index <= 0) {
    return false;
  }
  const current = tokens[index];
  const next = tokens[index + 1];
  if (!current || current.kind !== 'consonant' || !next || next.kind !== 'consonant') {
    return false;
  }
  if (current.roman === 'n') {
    return !ANUSVARA_AFTER_N_BLOCKED.has(next.roman);
  }
  if (current.roman === 'm') {
    return ANUSVARA_AFTER_M_ALLOWED.has(next.roman);
  }
  return false;
}

function tokenizeRoman(lower: string): PhoneticToken[] {
  const tokens: PhoneticToken[] = [];
  let pos = 0;

  while (pos < lower.length) {
    // Handle word-initial 'ri' as vowel ऋ (e.g. 'ri', 'rishi', 'rin')
    const prev = tokens[tokens.length - 1];
    if (
      (pos === 0 || (prev && prev.kind === 'vowel')) &&
      lower.startsWith('ri', pos)
    ) {
      tokens.push({
        kind: 'vowel',
        roman: 'ri',
        independent: 'ऋ',
        matra: '\u0943',
      });
      pos += 2;
      continue;
    }

    let matched = false;

    // Check longest match between vowel specs and consonant specs
    let bestVowel: VowelSpec | undefined;
    for (const v of VOWEL_SPECS) {
      if (lower.startsWith(v.roman, pos)) {
        bestVowel = v;
        break;
      }
    }

    let bestConsonant: ConsonantSpec | undefined;
    for (const c of CONSONANT_SPECS) {
      if (lower.startsWith(c.roman, pos)) {
        bestConsonant = c;
        break;
      }
    }

    if (
      bestConsonant &&
      (!bestVowel || bestConsonant.roman.length >= bestVowel.roman.length)
    ) {
      tokens.push({
        kind: 'consonant',
        roman: bestConsonant.roman,
        base: bestConsonant.base,
      });
      pos += bestConsonant.roman.length;
      matched = true;
    } else if (bestVowel) {
      tokens.push({
        kind: 'vowel',
        roman: bestVowel.roman,
        independent: bestVowel.independent,
        matra: bestVowel.matra,
      });
      pos += bestVowel.roman.length;
      matched = true;
    }

    if (!matched) {
      pos += 1;
    }
  }

  return tokens;
}

/**
 * Rule-based phonetic Roman-to-Devanagari transliterator (Unicode NFC).
 */
export function phoneticTransliterate(roman: string): string {
  const cleaned = roman.trim().toLowerCase();
  if (!cleaned) {
    return '';
  }

  const tokens = tokenizeRoman(cleaned);
  let out = '';
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok) {
      break;
    }

    if (tok.kind === 'vowel') {
      out += tok.independent;
      i += 1;
      continue;
    }

    if (canUseAnusvara(tokens, i)) {
      out += ANUSVARA;
      i += 1;
      continue;
    }

    out += tok.base;
    const next = tokens[i + 1];

    if (next && next.kind === 'vowel') {
      if (next.roman === 'a') {
        const isWordFinalA = i + 1 === tokens.length - 1;
        out += isWordFinalA ? '\u093E' : '';
      } else {
        out += next.matra;
      }
      i += 2;
    } else if (next && next.kind === 'consonant') {
      if (!canUseAnusvara(tokens, i + 1)) {
        out += VIRAMA;
      }
      i += 1;
    } else {
      i += 1;
    }
  }

  return toNfc(out);
}

function pushUniqueCandidate(target: string[], candidate: string): void {
  const normalized = toNfc(candidate);
  if (normalized && !target.includes(normalized)) {
    target.push(normalized);
  }
}

function pushDictValues(target: string[], value: DictValue | undefined): void {
  if (!value) {
    return;
  }
  if (typeof value === 'string') {
    pushUniqueCandidate(target, value);
    return;
  }
  for (const item of value) {
    pushUniqueCandidate(target, item);
  }
}

function findUserWordMatch(
  raw: string,
  lower: string,
  userWords?: Record<string, string>
): string | undefined {
  if (!userWords) {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(userWords, raw)) {
    return userWords[raw];
  }
  if (Object.prototype.hasOwnProperty.call(userWords, lower)) {
    return userWords[lower];
  }
  for (const key of Object.keys(userWords)) {
    if (key.toLowerCase() === lower) {
      return userWords[key];
    }
  }
  return undefined;
}

/**
 * Returns ranked Devanagari transliteration candidates for a Roman word:
 * 1) userWords exact match
 * 2) hindiWords.json exact match, then prefix matches
 * 3) rule-based phonetic converter
 */
export function getTransliterationCandidates(
  roman: string,
  userWords?: Record<string, string>,
  limit = 3
): string[] {
  const trimmed = roman.trim();
  if (!trimmed || limit <= 0) {
    return [];
  }

  const lower = trimmed.toLowerCase();
  const candidates: string[] = [];

  // 1. User-learned exact match
  const learned = findUserWordMatch(trimmed, lower, userWords);
  if (learned) {
    pushUniqueCandidate(candidates, learned);
  }

  // 2a. Dictionary exact match
  if (Object.prototype.hasOwnProperty.call(HINDI_DICT, lower)) {
    pushDictValues(candidates, HINDI_DICT[lower]);
  }

  // 2b. Dictionary prefix matches (sorted by closest length, then alphabetical)
  if (candidates.length < limit && isAsciiLetters(lower)) {
    const prefixKeys: string[] = [];
    for (const key of HINDI_DICT_KEYS) {
      if (key !== lower && key.startsWith(lower)) {
        prefixKeys.push(key);
      }
    }
    prefixKeys.sort((a, b) => a.length - b.length || a.localeCompare(b));

    for (const key of prefixKeys) {
      pushDictValues(candidates, HINDI_DICT[key]);
      if (candidates.length >= limit) {
        break;
      }
    }
  }

  // 3. Rule-based phonetic fallback
  if (candidates.length < limit && isAsciiLetters(lower)) {
    const phonetic = phoneticTransliterate(lower);
    pushUniqueCandidate(candidates, phonetic);
  }

  return candidates.slice(0, limit);
}

/**
 * Transliterates a single Roman word using the top-ranked candidate.
 */
export function transliterateWord(
  roman: string,
  userWords?: Record<string, string>
): string {
  if (!roman) {
    return '';
  }
  if (!isAsciiLetters(roman)) {
    return toNfc(roman);
  }
  const candidates = getTransliterationCandidates(roman, userWords, 1);
  return candidates[0] ?? toNfc(roman);
}

/**
 * Transliterates all Roman words in a phrase while preserving punctuation and whitespace.
 * Output is normalized to Unicode NFC.
 */
export function transliteratePhrase(
  phrase: string,
  userWords?: Record<string, string>
): string {
  if (!phrase) {
    return '';
  }
  const converted = phrase.replace(ASCII_WORD_RUN_RE, (word) =>
    transliterateWord(word, userWords)
  );
  return toNfc(converted);
}

/**
 * Returns true when text is non-empty and consists solely of ASCII letters (A-Z, a-z).
 */
export function isAsciiLetters(text: string): boolean {
  return ASCII_LETTERS_RE.test(text);
}

/**
 * Returns true if text contains at least one Devanagari character.
 */
export function containsDevanagari(text: string): boolean {
  return DEVANAGARI_RE.test(text);
}

function getGraphemeSegmenter(): GraphemeSegmenter | null {
  const ctor = (Intl as { Segmenter?: SegmenterConstructor }).Segmenter;
  if (typeof ctor !== 'function') {
    return null;
  }
  return new ctor('hi', { granularity: 'grapheme' });
}

function startsWithDevanagariLetter(segment: string): boolean {
  const firstCode = segment.charCodeAt(0);
  return (
    (firstCode >= 0x0915 && firstCode <= 0x0939) ||
    (firstCode >= 0x0958 && firstCode <= 0x095f)
  );
}

function segmentPreservingRawUnits(text: string): string[] {
  if (!text) {
    return [];
  }

  const segmenter = getGraphemeSegmenter();
  let rawSegments: string[];

  if (segmenter) {
    rawSegments = [];
    for (const part of segmenter.segment(text)) {
      rawSegments.push(part.segment);
    }
  } else {
    rawSegments = text.match(FALLBACK_CLUSTER_RE) ?? [];
  }

  // Ensure virama conjuncts (e.g. क्ष, त्र, श्र, द्ध, र्क) never split across segments.
  const merged: string[] = [];
  for (let i = 0; i < rawSegments.length; i += 1) {
    let current = rawSegments[i];
    while (
      current.endsWith(VIRAMA) &&
      i + 1 < rawSegments.length &&
      startsWithDevanagariLetter(rawSegments[i + 1])
    ) {
      i += 1;
      current += rawSegments[i];
    }
    merged.push(current);
  }

  return merged;
}

/**
 * Splits text into grapheme clusters, keeping Devanagari conjuncts and matras
 * (such as क्ष, त्र, श्र, द्ध, कि, र्क) intact as single units.
 */
export function splitGraphemes(text: string): string[] {
  if (!text) {
    return [];
  }
  const normalized = toNfc(text);
  return segmentPreservingRawUnits(normalized);
}

/**
 * Returns the UTF-16 length of the grapheme cluster immediately before the cursor.
 */
export function prevGraphemeLength(textBeforeCursor: string): number {
  if (!textBeforeCursor) {
    return 0;
  }
  const clusters = segmentPreservingRawUnits(textBeforeCursor);
  const last = clusters[clusters.length - 1];
  return last ? last.length : 0;
}

/**
 * Returns the UTF-16 length of the grapheme cluster immediately after the cursor.
 */
export function nextGraphemeLength(textAfterCursor: string): number {
  if (!textAfterCursor) {
    return 0;
  }
  const clusters = segmentPreservingRawUnits(textAfterCursor);
  const first = clusters[0];
  return first ? first.length : 0;
}
