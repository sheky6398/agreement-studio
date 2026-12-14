import { toNfc } from '../lib/normalize';

const LEGACY_FONT_RE = /kruti|devlys|chanakya|walkman/i;
const DEVANAGARI_LETTER_RE = /[\u0900-\u097F]/;
const LETTER_OR_MARKER_RE = /[\p{L}\p{N}~\\[\]{}'"`;,./?@#$%^&*+=|<>()-]/u;

// Private Use Area sentinels used during intermediate reordering
const SENTINEL_I_MATRA = '\uE001'; // Kruti Dev 'f' (ि) before consonant cluster
const SENTINEL_REPH = '\uE002'; // Kruti Dev 'Z' (र्) after syllable

const KRUTI_MARKER_CHARS = new Set([
  'd',
  'j',
  'k',
  'f',
  's',
  'S',
  '\\',
  '~',
  'h',
  'q',
  'w',
  'a',
  'y',
  '[',
  ']',
  ';',
  "'",
  '"',
  '{',
  '}',
  'A',
  'Z',
  'H',
  'I',
  'K',
  'L',
  'O',
  'P',
  'R',
  'T',
  'U',
  'X',
  'Y',
]);

const KRUTI_PAIR_RE =
  /(?:fd|fu|fo|fy|fj|fi|fn|f\}|dk|jk|ek|rk|nk|lk|Hk|'k|"k|\[k|\.k|\/k|\?k|\{k|vk|ds|us|ls|es|rs|dh|jh|lh|uh|qj|lq|iw|kZ|rZ|eZ|jZ|nZ|iz|dz)/g;

const ENGLISH_STOPWORD_RE =
  /\b(?:the|and|for|that|this|with|from|will|shall|have|been|were|which|their|there|about|under|after|before|between|agreement|tenant|landlord|owner|property|monthly|security|deposit|witness|signature|hereby|whereas|rupees|months|date|address|party|parties|rent|lease)\b/gi;

/**
 * Ordered multi-character Kruti Dev 010 / DevLys 010 mappings (longest match first).
 * Handled before single-character lookup so sequences like `bZ` (ई), `vkS` (औ),
 * `{k` (क्ष), `'k` (श), `Ùk` (त्त) do not split prematurely.
 */
const MULTI_CHAR_MAP: ReadonlyArray<readonly [string, string]> = [
  ['vkW', 'ऑ'],
  ['vkS', 'औ'],
  ['vks', 'ओ'],
  ['vk', 'आ'],
  ['bZ', 'ई'],
  [',s', 'ऐ'],
  ['kW', 'ॉ'],
  ['kS', 'ौ'],
  ['ks', 'ो'],
  ['Ùk', 'त्त'],
  ['{k', 'क्ष'],
  ['"k', 'ष'],
  ["'k", 'श'],
  ['[k', 'ख'],
  ['.k', 'ण'],
  ['/k', 'ध'],
  ['?k', 'घ'],
  ['Hk', 'भ'],
  ['Fk', 'थ'],
  ['Ck', 'ब'],
  ['Dk', 'क'],
  ['Ek', 'म'],
  ['Ik', 'प'],
  ['Lk', 'स'],
  ['Ok', 'व'],
  ['Pk', 'च'],
  ['Rk', 'त'],
  ['Tk', 'ज'],
  ['Uk', 'न'],
  ['Xk', 'ग'],
  ['Yk', 'ल'],
  ['=k', 'त्रा'],
  ['n~/k', 'द्ध'],
  ['n~n', 'द्द'],
  ['V~V', 'ट्ट'],
  ['M~M', 'ड्ड'],
  ['mQ', 'उफ'],
  ['~', '्'],
];

/**
 * Single-character Kruti Dev 010 / DevLys 010 mappings.
 */
const SINGLE_CHAR_MAP: Readonly<Record<string, string>> = {
  // Vowels & modifiers
  a: 'ं',
  b: 'इ',
  f: SENTINEL_I_MATRA,
  h: 'ी',
  k: 'ा',
  m: 'उ',
  q: 'ु',
  s: 'े',
  v: 'अ',
  w: 'ू',
  S: 'ै',
  W: 'ॅ',
  Z: SENTINEL_REPH,
  ',': 'ए',
  '`': 'ृ',
  '+': '़',
  '%': 'ः',
  '¡': 'ँ',
  Å: 'ऊ',

  // Full consonants & conjuncts
  c: 'ब',
  d: 'क',
  e: 'म',
  g: 'ह',
  i: 'प',
  j: 'र',
  l: 'स',
  n: 'द',
  o: 'व',
  p: 'च',
  r: 'त',
  t: 'ज',
  u: 'न',
  x: 'ग',
  y: 'ल',
  z: '्र',
  ';': 'य',
  '=': 'त्र',
  '|': 'द्य',
  '}': 'द्व',
  ')': 'द्ध',
  '#': 'रु',
  ':': 'रू',
  '<': 'ढ',
  '>': 'झ',
  B: 'ठ',
  G: 'ळ',
  J: 'श्र',
  K: 'ज्ञ',
  M: 'ड',
  N: 'छ',
  Q: 'फ',
  V: 'ट',

  // Half consonants
  C: 'ब्',
  D: 'क्',
  E: 'म्',
  F: 'थ्',
  H: 'भ्',
  I: 'प्',
  L: 'स्',
  O: 'व्',
  P: 'च्',
  R: 'त्',
  T: 'ज्',
  U: 'न्',
  X: 'ग्',
  Y: 'ल्',
  '[': 'ख्',
  "'": 'श्',
  '"': 'ष्',
  '.': 'ण्',
  '/': 'ध्',
  '?': 'घ्',
  '{': 'क्ष्',

  // Extended Kruti Dev / DevLys Alt-code conjuncts & punctuation
  '¼': '(',
  '½': ')',
  '¿': '?',
  'ª': '्र',
  '¶': 'फ्',
  Ø: 'क्र',
  ø: 'क्र',
  Ù: 'त्त्',
  Ú: 'त्',
  Û: 'द्य',
  Ü: 'ध्',
  Ý: 'द्ध',
  à: 'ह्ण',
  á: 'ह्म',
  â: 'ह्य',
  ã: 'ह्ल',
  ä: 'ह्व',
  æ: 'क्त',
  è: 'ह्र',
  é: 'ह्न',
  ê: 'हृ',
  ì: 'श्च',
  í: 'श्व',
  î: 'द्ग',
  ï: 'द्घ',
  ð: 'द्द',
  ñ: 'द्ध',
  ò: 'द्ब',
  ó: 'द्भ',
  ô: 'द्म',
  õ: 'द्य',
  ö: 'द्व',
  ù: 'न्न',
  ú: 'न्त्',
  Ò: 'ट्ट',
  Ó: 'ट्ठ',
  Ô: 'ड्ड',
  Õ: 'ड्ढ',
  Ö: 'द्र',
  '³': 'ङ',

  // Displaced ASCII punctuation
  A: '।',
  ']': ',',
  '-': '.',
  '&': '-',
  '@': '/',
  '\\': '?',
  '(': ';',
  $: '+',
  '^': '‘',
  '*': '’',
};

const MULTI_CHAR_KEYS_BY_LENGTH = [...MULTI_CHAR_MAP].sort(
  (a, b) => b[0].length - a[0].length
);

const CONSONANT_CHAR_CLASS = '[\\u0915-\\u0939\\u0958-\\u095F]';
const CLUSTER_PATTERN = `(?:${CONSONANT_CHAR_CLASS}\\u093C?\\u094D)*${CONSONANT_CHAR_CLASS}\\u093C?`;
const I_MATRA_REORDER_RE = new RegExp(`${SENTINEL_I_MATRA}(${CLUSTER_PATTERN})`, 'g');
const REPH_TRAILING_SIGNS =
  '[\\u0901-\\u0903\\u093C\\u093E-\\u094C\\u094E\\u094F\\u0955-\\u0957\\u0962\\u0963]*';
const REPH_REORDER_RE = new RegExp(
  `(${CLUSTER_PATTERN}${REPH_TRAILING_SIGNS})${SENTINEL_REPH}`,
  'g'
);

/**
 * Returns true if the font metadata or text distribution strongly indicates
 * legacy Kruti Dev / DevLys / Chanakya / Walkman encoding.
 */
export function isLikelyKrutiDev(text: string, fontNames?: string[]): boolean {
  if (Array.isArray(fontNames) && fontNames.some((name) => LEGACY_FONT_RE.test(name))) {
    return true;
  }

  const trimmed = text.trim();
  if (trimmed.length < 4) {
    return false;
  }

  let devanagariCount = 0;
  let letterCount = 0;
  let markerCount = 0;
  let nonSpaceCount = 0;

  for (const ch of trimmed) {
    if (/\s/.test(ch)) {
      continue;
    }
    nonSpaceCount += 1;
    if (DEVANAGARI_LETTER_RE.test(ch)) {
      devanagariCount += 1;
      letterCount += 1;
      continue;
    }
    if (/\p{L}/u.test(ch)) {
      letterCount += 1;
    }
    if (KRUTI_MARKER_CHARS.has(ch)) {
      markerCount += 1;
    }
  }

  if (nonSpaceCount === 0) {
    return false;
  }

  const devanagariShare = letterCount > 0 ? devanagariCount / letterCount : 0;
  if (devanagariShare >= 0.05) {
    return false;
  }

  const englishMatches = trimmed.match(ENGLISH_STOPWORD_RE) ?? [];
  const words = trimmed.split(/\s+/).filter((w) => w.length > 0);
  const englishRatio = words.length > 0 ? englishMatches.length / words.length : 0;
  if (englishMatches.length >= 2 || englishRatio >= 0.2) {
    return false;
  }

  const markerDensity = markerCount / nonSpaceCount;
  const pairHits = (trimmed.match(KRUTI_PAIR_RE) ?? []).length;

  if (markerDensity >= 0.35 && pairHits >= 2) {
    return true;
  }
  if (markerDensity >= 0.45 && words.length <= 2 && pairHits >= 1) {
    return true;
  }
  return markerDensity >= 0.55 && englishMatches.length === 0;
}

function normalizeVowelCombinations(text: string): string {
  return text
    .replace(/\u0905\u093E\u0945/g, 'ऑ')
    .replace(/\u0905\u093E\u0947/g, 'ओ')
    .replace(/\u0905\u093E\u0948/g, 'औ')
    .replace(/\u0905\u093E/g, 'आ')
    .replace(/\u0906\u0945/g, 'ऑ')
    .replace(/\u0906\u0947/g, 'ओ')
    .replace(/\u0906\u0948/g, 'औ')
    .replace(/\u0905\u094B/g, 'ओ')
    .replace(/\u0905\u094C/g, 'औ')
    .replace(/\u090F[\u0947\u0948]/g, 'ऐ')
    .replace(/\u093E\u0945/g, '\u0949') // ा + ॅ -> ॉ
    .replace(/\u093E\u0947/g, '\u094B') // ा + े -> ो
    .replace(/\u093E\u0948/g, '\u094C'); // ा + ै -> ौ
}

/**
 * Converts Kruti Dev 010 / DevLys 010 encoded text to Unicode NFC Devanagari,
 * handling half-consonants, special conjuncts, vowel normalization, left-positioned
 * ि (`f`) matra reordering, and र् (`Z`) reph reordering.
 */
export function convertKrutiDevToUnicode(input: string): string {
  if (input.length === 0) {
    return '';
  }

  let raw = '';
  let idx = 0;

  while (idx < input.length) {
    let matched = false;
    for (const [key, replacement] of MULTI_CHAR_KEYS_BY_LENGTH) {
      if (input.startsWith(key, idx)) {
        raw += replacement;
        idx += key.length;
        matched = true;
        break;
      }
    }
    if (matched) {
      continue;
    }

    const ch = input[idx];
    const mapped = SINGLE_CHAR_MAP[ch];
    raw += mapped !== undefined ? mapped : ch;
    idx += 1;
  }

  // Normalize vowel combinations before matra/reph reordering
  let out = normalizeVowelCombinations(raw);

  // 1. Reorder left-positioned ि (f) after the following consonant cluster
  out = out.replace(I_MATRA_REORDER_RE, '$1\u093F');
  // Any leftover unmatched sentinel becomes literal ि
  out = out.replace(new RegExp(SENTINEL_I_MATRA, 'g'), '\u093F');

  // 2. Reorder र् (Z) before the preceding consonant cluster + matras
  out = out.replace(REPH_REORDER_RE, '\u0930\u094D$1');
  // Any leftover unmatched reph sentinel becomes र्
  out = out.replace(new RegExp(SENTINEL_REPH, 'g'), '\u0930\u094D');

  // Clean up accidental double halants or vowel combos created post-reorder
  out = out.replace(/\u094D{2,}/g, '\u094D');
  out = normalizeVowelCombinations(out);

  return toNfc(out);
}

const VALID_CONVERTED_CHAR_RE =
  /[\u0900-\u097F\uA8E0-\uA8FF0-9.,;:?!()[\]{}\-–—/\\'"‘’“”₹%+\u0964\u0965_]/;

/**
 * Estimates conversion confidence in `0..1` by measuring valid Devanagari,
 * digits, and standard punctuation against leftover unmapped ASCII/control characters.
 */
export function estimateKrutiDevConfidence(unicodeText: string): number {
  const normalized = toNfc(unicodeText);
  let valid = 0;
  let total = 0;

  for (const ch of normalized) {
    if (/\s/.test(ch)) {
      continue;
    }
    if (!LETTER_OR_MARKER_RE.test(ch) && !DEVANAGARI_LETTER_RE.test(ch)) {
      // Non-ASCII symbol or control char
      total += 1;
      if (VALID_CONVERTED_CHAR_RE.test(ch)) {
        valid += 1;
      }
      continue;
    }
    total += 1;
    if (VALID_CONVERTED_CHAR_RE.test(ch)) {
      valid += 1;
    }
  }

  if (total === 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, valid / total));
}
