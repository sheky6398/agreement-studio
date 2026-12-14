import { toNfc } from '../lib/normalize';
import type { AgreementDoc, DocType, Field } from '../model/types';

export interface SharePdfResult {
  status: 'shared' | 'fallback' | 'cancelled';
}

const DOC_TYPE_PREFIX: Readonly<Record<DocType, string>> = {
  rent: 'Kirayanama',
  sale: 'AgreementToSell',
  leave_licence: 'LeaveAndLicence',
  other: 'Agreement',
};

const PRIMARY_PARTY_ROLES = ['tenant', 'buyer', 'owner', 'seller'] as const;

const COMMON_DEVANAGARI_WORD_MAP: Readonly<Record<string, string>> = {
  [toNfc('वर्मा')]: 'Verma',
  [toNfc('सिंह')]: 'Singh',
  [toNfc('लखनऊ')]: 'Lucknow',
  [toNfc('दिल्ली')]: 'Delhi',
  [toNfc('मुंबई')]: 'Mumbai',
  [toNfc('पांडे')]: 'Pandey',
  [toNfc('पाण्डेय')]: 'Pandey',
  [toNfc('तिवारी')]: 'Tiwari',
  [toNfc('चौधरी')]: 'Chaudhary',
  [toNfc('मेहता')]: 'Mehta',
  [toNfc('सिन्हा')]: 'Sinha',
  [toNfc('भट्ट')]: 'Bhatt',
  [toNfc('कपूर')]: 'Kapoor',
  [toNfc('खन्ना')]: 'Khanna',
  [toNfc('चोपड़ा')]: 'Chopra',
  [toNfc('अरोड़ा')]: 'Arora',
  [toNfc('मल्होत्रा')]: 'Malhotra',
  [toNfc('रेड्डी')]: 'Reddy',
  [toNfc('नायर')]: 'Nair',
  [toNfc('पटेल')]: 'Patel',
  [toNfc('ठाकुर')]: 'Thakur',
  [toNfc('मिश्रा')]: 'Mishra',
  [toNfc('अग्रवाल')]: 'Agrawal',
  [toNfc('चटर्जी')]: 'Chatterjee',
  [toNfc('बनर्जी')]: 'Banerjee',
  [toNfc('मुखर्जी')]: 'Mukherjee',
  [toNfc('गांगुली')]: 'Ganguly',
};

const INDEPENDENT_VOWELS: Readonly<Record<string, string>> = {
  [toNfc('अ')]: 'a',
  [toNfc('आ')]: 'a',
  [toNfc('इ')]: 'i',
  [toNfc('ई')]: 'ee',
  [toNfc('उ')]: 'u',
  [toNfc('ऊ')]: 'oo',
  [toNfc('ऋ')]: 'ri',
  [toNfc('ए')]: 'e',
  [toNfc('ऐ')]: 'ai',
  [toNfc('ओ')]: 'o',
  [toNfc('औ')]: 'au',
  [toNfc('ऑ')]: 'o',
  [toNfc('ऍ')]: 'e',
};

const CONSONANTS: Readonly<Record<string, string>> = {
  [toNfc('क')]: 'k',
  [toNfc('ख')]: 'kh',
  [toNfc('ग')]: 'g',
  [toNfc('घ')]: 'gh',
  [toNfc('ङ')]: 'ng',
  [toNfc('च')]: 'ch',
  [toNfc('छ')]: 'chh',
  [toNfc('ज')]: 'j',
  [toNfc('झ')]: 'jh',
  [toNfc('ञ')]: 'ny',
  [toNfc('ट')]: 't',
  [toNfc('ठ')]: 'th',
  [toNfc('ड')]: 'd',
  [toNfc('ढ')]: 'dh',
  [toNfc('ण')]: 'n',
  [toNfc('त')]: 't',
  [toNfc('थ')]: 'th',
  [toNfc('द')]: 'd',
  [toNfc('ध')]: 'dh',
  [toNfc('न')]: 'n',
  [toNfc('प')]: 'p',
  [toNfc('फ')]: 'ph',
  [toNfc('ब')]: 'b',
  [toNfc('भ')]: 'bh',
  [toNfc('म')]: 'm',
  [toNfc('य')]: 'y',
  [toNfc('र')]: 'r',
  [toNfc('ल')]: 'l',
  [toNfc('ळ')]: 'l',
  [toNfc('व')]: 'v',
  [toNfc('श')]: 'sh',
  [toNfc('ष')]: 'sh',
  [toNfc('स')]: 's',
  [toNfc('ह')]: 'h',
  [toNfc('क़')]: 'q',
  [toNfc('ख़')]: 'kh',
  [toNfc('ग़')]: 'gh',
  [toNfc('ज़')]: 'z',
  [toNfc('ड़')]: 'd',
  [toNfc('ढ़')]: 'dh',
  [toNfc('फ़')]: 'f',
  [toNfc('य़')]: 'y',
  [toNfc('ऩ')]: 'n',
  [toNfc('ऱ')]: 'r',
};

const NUKTA_CONSONANT_FOLD: Readonly<Record<string, string>> = {
  [toNfc('क')]: 'q',
  [toNfc('ख')]: 'kh',
  [toNfc('ग')]: 'gh',
  [toNfc('ज')]: 'z',
  [toNfc('ड')]: 'd',
  [toNfc('ढ')]: 'dh',
  [toNfc('फ')]: 'f',
  [toNfc('य')]: 'y',
  [toNfc('न')]: 'n',
  [toNfc('र')]: 'r',
};

const LONG_MATRAS = new Set<string>(['\u093E', '\u0940', '\u0942', '\u0947', '\u0948', '\u094B', '\u094C']);

const MATRAS: Readonly<Record<string, string>> = {
  '\u093E': 'a', // ा
  '\u093F': 'i', // ि
  '\u0940': 'ee', // ी
  '\u0941': 'u', // ु
  '\u0942': 'oo', // ू
  '\u0943': 'ri', // ृ
  '\u0945': 'e', // ॅ
  '\u0947': 'e', // े
  '\u0948': 'ai', // ै
  '\u0949': 'o', // ॉ
  '\u094B': 'o', // ो
  '\u094C': 'au', // औ matra
};

const LABIAL_CONSONANTS = new Set<string>([
  toNfc('प'),
  toNfc('फ'),
  toNfc('ब'),
  toNfc('भ'),
  toNfc('म'),
  toNfc('फ़'),
]);

const VIRAMA = '\u094D';
const NUKTA = '\u093C';
const ANUSVARA = '\u0902';
const CHANDRABINDU = '\u0901';
const VISARGA = '\u0903';

function isModifierTrailOnly(word: string, fromIdx: number): boolean {
  for (let i = fromIdx; i < word.length; i++) {
    const ch = word[i];
    if (ch !== ANUSVARA && ch !== CHANDRABINDU && ch !== VISARGA) {
      return false;
    }
  }
  return true;
}

function isFollowedByLongVowelConsonant(word: string, idx: number): boolean {
  if (idx >= word.length) {
    return false;
  }
  const nextChar = word[idx];
  if (!(nextChar in CONSONANTS)) {
    return false;
  }
  let look = idx + 1;
  if (word[look] === NUKTA) {
    look += 1;
  }
  const sign = word[look];
  return sign !== undefined && LONG_MATRAS.has(sign);
}

function transliterateDevanagariWord(rawWord: string): string {
  const word = toNfc(rawWord);
  const mapped = COMMON_DEVANAGARI_WORD_MAP[word];
  if (mapped) {
    return mapped;
  }

  let out = '';
  let i = 0;
  let prevHadVirama = false;

  while (i < word.length) {
    const ch = word[i];
    const code = ch.charCodeAt(0);

    if (code >= 0x0966 && code <= 0x096f) {
      out += String(code - 0x0966);
      prevHadVirama = false;
      i += 1;
      continue;
    }

    if (ch in INDEPENDENT_VOWELS) {
      out += INDEPENDENT_VOWELS[ch];
      prevHadVirama = false;
      i += 1;
      continue;
    }

    if (ch in CONSONANTS) {
      let base = CONSONANTS[ch];
      let cursor = i + 1;

      if (word[cursor] === NUKTA) {
        base = NUKTA_CONSONANT_FOLD[ch] ?? base;
        cursor += 1;
      }

      // Handle ज्ञ (ज + ् + ञ) as 'gy'
      if (ch === toNfc('ज') && word[cursor] === VIRAMA && word[cursor + 1] === toNfc('ञ')) {
        base = 'gy';
        cursor += 2;
      }

      const next = word[cursor];
      if (next === VIRAMA) {
        out += base;
        prevHadVirama = true;
        i = cursor + 1;
        continue;
      }

      if (next !== undefined && next in MATRAS) {
        let matraSound = MATRAS[next];
        const atWordEnd = cursor + 1 >= word.length || isModifierTrailOnly(word, cursor + 1);
        if (next === '\u0940' && atWordEnd) {
          matraSound = 'i';
        } else if (next === '\u0942' && atWordEnd) {
          matraSound = 'u';
        }
        out += `${base}${matraSound}`;
        prevHadVirama = false;
        i = cursor + 1;
        continue;
      }

      // Inherent schwa decision
      const atEnd = cursor >= word.length;
      const keepFinalSchwaAfterVirama = prevHadVirama && (ch === toNfc('र') || ch === toNfc('य'));
      const dropEndSchwa = atEnd && out.length > 0 && !keepFinalSchwaAfterVirama;
      const dropMedialSchwa =
        !atEnd &&
        out.length > 0 &&
        !prevHadVirama &&
        isFollowedByLongVowelConsonant(word, cursor);

      out += dropEndSchwa || dropMedialSchwa ? base : `${base}a`;
      prevHadVirama = false;
      i = cursor;
      continue;
    }

    if (ch === ANUSVARA) {
      const nextChar = word[i + 1];
      out += nextChar !== undefined && LABIAL_CONSONANTS.has(nextChar) ? 'm' : 'n';
      prevHadVirama = false;
      i += 1;
      continue;
    }

    if (ch === CHANDRABINDU) {
      out += 'n';
      prevHadVirama = false;
      i += 1;
      continue;
    }

    if (ch === VISARGA) {
      out += 'h';
      prevHadVirama = false;
      i += 1;
      continue;
    }

    if (ch === '\u200C' || ch === '\u200D') {
      i += 1;
      continue;
    }

    out += ch;
    prevHadVirama = false;
    i += 1;
  }

  return out;
}

function toAsciiTitleTokens(rawInput: string): string {
  const normalized = toNfc(rawInput).trim();
  if (!normalized) {
    return 'Document';
  }

  const devanagariWordRun = /[\u0900-\u097F]+/gu;
  const transliterated = normalized.replace(devanagariWordRun, (segment) =>
    transliterateDevanagariWord(segment)
  );

  // Strip Latin diacritics and non-filesystem-safe symbols
  const ascii = transliterated
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim();

  if (!ascii) {
    return 'Document';
  }

  const tokens = ascii
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1));

  return tokens.length > 0 ? tokens.join('_') : 'Document';
}

function resolvePrimaryPartyName(
  doc: Pick<AgreementDoc, 'type' | 'title'>,
  fields: Field[]
): string {
  for (const role of PRIMARY_PARTY_ROLES) {
    const match = fields.find(
      (field) => field.role === role && toNfc(field.value).trim().length > 0
    );
    if (match) {
      return toNfc(match.value).trim();
    }
  }
  return toNfc(doc.title ?? '').trim();
}

/**
 * Builds a deterministic, filesystem-safe PDF file name from document type,
 * primary party name (with Devanagari transliteration), and version number.
 */
export function buildPdfFileName(
  doc: Pick<AgreementDoc, 'type' | 'title'>,
  fields: Field[],
  versionNumber: number
): string {
  const prefix = DOC_TYPE_PREFIX[doc.type] ?? 'Agreement';
  const rawParty = resolvePrimaryPartyName(doc, fields);
  const safeParty = toAsciiTitleTokens(rawParty);
  const safeVersion = Number.isFinite(versionNumber) ? Math.max(1, Math.floor(versionNumber)) : 1;
  return `${prefix}_${safeParty}_v${safeVersion}.pdf`;
}

/**
 * Triggers a client-side file download for a PDF Blob and cleans up the object URL.
 */
export function downloadPdfBlob(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  if (typeof URL.createObjectURL !== 'function') {
    return;
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';

  try {
    document.body?.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return (error as { name?: unknown }).name === 'AbortError';
  }
  return false;
}

/**
 * Shares a generated PDF via the Web Share API (files), falling back to a local
 * download when file sharing is unsupported or fails (unless user cancelled).
 */
export async function sharePdfFile(
  blob: Blob,
  fileName: string,
  title: string,
  text: string
): Promise<SharePdfResult> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof File !== 'function'
  ) {
    downloadPdfBlob(blob, fileName);
    return { status: 'fallback' };
  }

  const pdfFile = new File([blob], fileName, { type: 'application/pdf' });
  const shareData: ShareData = {
    files: [pdfFile],
    title: toNfc(title),
    text: toNfc(text),
  };

  if (typeof navigator.canShare === 'function') {
    let canShareFiles = false;
    try {
      canShareFiles = navigator.canShare({ files: [pdfFile] });
    } catch {
      canShareFiles = false;
    }
    if (!canShareFiles) {
      downloadPdfBlob(blob, fileName);
      return { status: 'fallback' };
    }
  }

  try {
    await navigator.share(shareData);
    return { status: 'shared' };
  } catch (error: unknown) {
    if (isAbortError(error)) {
      return { status: 'cancelled' };
    }
    downloadPdfBlob(blob, fileName);
    return { status: 'fallback' };
  }
}

const MAX_CACHED_VERSION_THUMBNAILS = 20;
const pdfThumbnailCache = new Map<string, string[]>();

/**
 * Stores generated PDF page data URLs in memory for fast thumbnail rendering on `/doc/:id/pdf`.
 */
export function setCachedPdfThumbnails(versionId: string, dataUrls: string[]): void {
  if (!versionId) {
    return;
  }
  if (pdfThumbnailCache.has(versionId)) {
    pdfThumbnailCache.delete(versionId);
  } else if (pdfThumbnailCache.size >= MAX_CACHED_VERSION_THUMBNAILS) {
    const oldestKey = pdfThumbnailCache.keys().next().value;
    if (oldestKey !== undefined) {
      pdfThumbnailCache.delete(oldestKey);
    }
  }
  pdfThumbnailCache.set(versionId, [...dataUrls]);
}

/**
 * Retrieves in-memory cached PDF page thumbnail data URLs for a version, if present.
 */
export function getCachedPdfThumbnails(versionId: string): string[] | undefined {
  const cached = pdfThumbnailCache.get(versionId);
  return cached ? [...cached] : undefined;
}

/**
 * Clears one or all entries from the in-memory PDF thumbnail cache.
 */
export function clearCachedPdfThumbnails(versionId?: string): void {
  if (versionId !== undefined) {
    pdfThumbnailCache.delete(versionId);
    return;
  }
  pdfThumbnailCache.clear();
}
