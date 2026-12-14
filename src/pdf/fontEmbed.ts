// Self-hosted Noto Sans Devanagari and Noto Sans font embedding for deterministic
// html-to-image rasterization and OpenType Devanagari shaping in generated PDFs.

export interface PdfFontFaceSpec {
  readonly family: 'Noto Sans Devanagari' | 'Noto Sans';
  readonly weight: 400 | 600 | 700 | 800;
  readonly style: 'normal';
  readonly url: string;
  readonly unicodeRange: string;
}

export const DEVANAGARI_UNICODE_RANGE =
  'U+0900-097F,U+1CD0-1CF4,U+1CF7-1CF9,U+200C-200D,U+20A8,U+20B9,U+20F0,U+25CC,U+A830-A839,U+A8E0-A8FF,U+11B00-11B0A';

export const LATIN_UNICODE_RANGE =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

export const PDF_FONT_SPECS: readonly PdfFontFaceSpec[] = [
  {
    family: 'Noto Sans Devanagari',
    weight: 400,
    style: 'normal',
    url: '/fonts/noto-sans-devanagari-devanagari-400-normal.woff2',
    unicodeRange: DEVANAGARI_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans Devanagari',
    weight: 600,
    style: 'normal',
    url: '/fonts/noto-sans-devanagari-devanagari-600-normal.woff2',
    unicodeRange: DEVANAGARI_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans Devanagari',
    weight: 700,
    style: 'normal',
    url: '/fonts/noto-sans-devanagari-devanagari-700-normal.woff2',
    unicodeRange: DEVANAGARI_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans Devanagari',
    weight: 400,
    style: 'normal',
    url: '/fonts/noto-sans-devanagari-latin-400-normal.woff2',
    unicodeRange: LATIN_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans Devanagari',
    weight: 700,
    style: 'normal',
    url: '/fonts/noto-sans-devanagari-latin-700-normal.woff2',
    unicodeRange: LATIN_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans',
    weight: 400,
    style: 'normal',
    url: '/fonts/noto-sans-latin-400-normal.woff2',
    unicodeRange: LATIN_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans',
    weight: 600,
    style: 'normal',
    url: '/fonts/noto-sans-latin-600-normal.woff2',
    unicodeRange: LATIN_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans',
    weight: 700,
    style: 'normal',
    url: '/fonts/noto-sans-latin-700-normal.woff2',
    unicodeRange: LATIN_UNICODE_RANGE,
  },
  {
    family: 'Noto Sans',
    weight: 800,
    style: 'normal',
    url: '/fonts/noto-sans-latin-800-normal.woff2',
    unicodeRange: LATIN_UNICODE_RANGE,
  },
];

const DEVANAGARI_LOAD_SAMPLE = 'किरायानामा सुरक्षा पत्र श्रीराम शुद्ध विक्रय प्रथम संपर्क प्रतिज्ञ द्वितीय उत्तम अन्त ब्राह्मण 12345';
const LATIN_LOAD_SAMPLE = 'Agreement Studio Rent INR 12,000/- ABCxyz';

let cachedFontEmbedCss: string | null = null;
let cachedEmbeddedFontCount = 0;
let inFlightEmbedCssPromise: Promise<string> | null = null;

function encodeBase64Bytes(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      chunks.push(String.fromCharCode(...slice));
    }
    return btoa(chunks.join(''));
  }

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triplet >> 18) & 0x3f];
    out += alphabet[(triplet >> 12) & 0x3f];
    out += i + 1 < bytes.length ? alphabet[(triplet >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? alphabet[triplet & 0x3f] : '=';
  }
  return out;
}

function formatFontFaceRule(spec: PdfFontFaceSpec, base64Data: string): string {
  return [
    '@font-face {',
    `  font-family: '${spec.family}';`,
    `  font-style: ${spec.style};`,
    `  font-weight: ${spec.weight};`,
    '  font-display: block;',
    `  src: url('data:font/woff2;base64,${base64Data}') format('woff2');`,
    `  unicode-range: ${spec.unicodeRange};`,
    '}',
  ].join('\n');
}

async function fetchFontAsRule(spec: PdfFontFaceSpec): Promise<string | null> {
  try {
    const response = await fetch(spec.url);
    if (!response.ok) {
      return null;
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) {
      return null;
    }
    const base64 = encodeBase64Bytes(new Uint8Array(buffer));
    return formatFontFaceRule(spec, base64);
  } catch {
    return null;
  }
}

/**
 * Ensures Noto Sans Devanagari (400/600/700) and Noto Sans (400/600/700/800)
 * faces are explicitly loaded in the browser before measuring or rasterizing.
 */
export async function ensureDocumentFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined') {
    return;
  }
  const fontSet = document.fonts;
  if (!fontSet) {
    return;
  }

  try {
    await fontSet.ready;
  } catch {
    // Ignore ready errors in partial environments.
  }

  if (typeof fontSet.load !== 'function') {
    return;
  }

  const loadRequests: Array<Promise<FontFace[]>> = [
    fontSet.load('400 16px "Noto Sans Devanagari"', DEVANAGARI_LOAD_SAMPLE),
    fontSet.load('600 16px "Noto Sans Devanagari"', DEVANAGARI_LOAD_SAMPLE),
    fontSet.load('700 16px "Noto Sans Devanagari"', DEVANAGARI_LOAD_SAMPLE),
    fontSet.load('400 16px "Noto Sans Devanagari"', LATIN_LOAD_SAMPLE),
    fontSet.load('700 16px "Noto Sans Devanagari"', LATIN_LOAD_SAMPLE),
    fontSet.load('400 16px "Noto Sans"', LATIN_LOAD_SAMPLE),
    fontSet.load('600 16px "Noto Sans"', LATIN_LOAD_SAMPLE),
    fontSet.load('700 16px "Noto Sans"', LATIN_LOAD_SAMPLE),
    fontSet.load('800 16px "Noto Sans"', LATIN_LOAD_SAMPLE),
  ];

  await Promise.allSettled(loadRequests);
}

/**
 * Fetches all 9 self-hosted woff2 subsets once, converts them to base64
 * @font-face CSS rules, and caches the resulting CSS string in memory.
 * Returns empty string safely if fetch is unavailable (e.g. unit test jsdom).
 */
export async function getPdfFontEmbedCss(): Promise<string> {
  if (cachedFontEmbedCss !== null) {
    return cachedFontEmbedCss;
  }

  if (inFlightEmbedCssPromise !== null) {
    return inFlightEmbedCssPromise;
  }

  if (typeof fetch !== 'function') {
    return '';
  }

  inFlightEmbedCssPromise = (async (): Promise<string> => {
    try {
      const results = await Promise.all(PDF_FONT_SPECS.map((spec) => fetchFontAsRule(spec)));
      const rules = results.filter((rule): rule is string => rule !== null);
      if (rules.length === 0) {
        return '';
      }
      cachedEmbeddedFontCount = rules.length;
      cachedFontEmbedCss = rules.join('\n');
      return cachedFontEmbedCss;
    } finally {
      inFlightEmbedCssPromise = null;
    }
  })();

  return inFlightEmbedCssPromise;
}

export function getEmbeddedFontCount(): number {
  return cachedEmbeddedFontCount;
}

export function clearFontEmbedCache(): void {
  cachedFontEmbedCss = null;
  cachedEmbeddedFontCount = 0;
  inFlightEmbedCssPromise = null;
}
