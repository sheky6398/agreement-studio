import type { Lang } from '../model/types';
import { toNfc } from './normalize';
import { toLatinDigits } from './numbering';

export const HI_UNITS: readonly string[] = (
  'शून्य|एक|दो|तीन|चार|पाँच|छह|सात|आठ|नौ|' +
  'दस|ग्यारह|बारह|तेरह|चौदह|पंद्रह|सोलह|सत्रह|अठारह|उन्नीस|' +
  'बीस|इक्कीस|बाईस|तेईस|चौबीस|पच्चीस|छब्बीस|सत्ताईस|अट्ठाईस|उनतीस|' +
  'तीस|इकतीस|बत्तीस|तैंतीस|चौंतीस|पैंतीस|छत्तीस|सैंतीस|अड़तीस|उनतालीस|' +
  'चालीस|इकतालीस|बयालीस|तैंतालीस|चवालीस|पैंतालीस|छियालीस|सैंतालीस|अड़तालीस|उनचास|' +
  'पचास|इक्यावन|बावन|तिरेपन|चौवन|पचपन|छप्पन|सत्तावन|अट्ठावन|उनसठ|' +
  'साठ|इकसठ|बासठ|तिरेसठ|चौंसठ|पैंसठ|छियासठ|सड़सठ|अड़सठ|उनहत्तर|' +
  'सत्तर|इकहत्तर|बहत्तर|तिहत्तर|चौहत्तर|पचहत्तर|छिहत्तर|सतहत्तर|अठहत्तर|उनासी|' +
  'अस्सी|इक्यासी|बयासी|तिरासी|चौरासी|पचासी|छियासी|सत्तासी|अठासी|नवासी|' +
  'नब्बे|इक्यानवे|बानवे|तिरानवे|चौरानवे|पचानवे|छियानवे|सत्तानवे|अट्ठानवे|निन्यानवे'
)
  .split('|')
  .map((word) => toNfc(word));

const EN_ONES: readonly string[] = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const EN_TENS: readonly string[] = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

export interface NumberToIndianWordsOptions {
  includeCurrency?: boolean;
  onlySuffix?: boolean;
}

/**
 * Parses a raw amount string (supporting commas, ₹, रु., Rs., /-, whitespace, and Devanagari digits ०-९)
 * into a non-negative finite number, or null if invalid.
 */
export function parseAmountValue(raw: string): number | null {
  const latin = toLatinDigits(toNfc(raw));
  const cleaned = latin
    .replace(/₹/g, '')
    .replace(/(?:rs\.?|inr|रु\.?|रुपये|रुपए)/giu, '')
    .replace(/\/-/g, '')
    .replace(/[,\s\u00A0]/g, '')
    .trim();

  if (cleaned.length === 0 || !/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

/**
 * Formats a non-negative number or numeric string using Indian digit grouping
 * (e.g. 150000 -> "1,50,000", 24567890 -> "2,45,67,890").
 */
export function formatIndianAmount(value: number | string): string {
  let numericText: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      return '';
    }
    numericText = String(value);
  } else {
    const trimmed = toLatinDigits(toNfc(value)).replace(/[,\s\u00A0]/g, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      numericText = trimmed;
    } else {
      const parsed = parseAmountValue(value);
      if (parsed === null) {
        return '';
      }
      numericText = String(parsed);
    }
  }

  const [rawIntPart, decPart] = numericText.split('.');
  const intPart = rawIntPart.replace(/^0+(?=\d)/, '');
  if (intPart.length <= 3) {
    return decPart !== undefined ? `${intPart}.${decPart}` : intPart;
  }

  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const grouped = `${rest},${lastThree}`;
  return decPart !== undefined ? `${grouped}.${decPart}` : grouped;
}

function twoDigitsToEn(num: number): string {
  if (num < 20) {
    return EN_ONES[num] ?? '';
  }
  const ten = Math.floor(num / 10);
  const unit = num % 10;
  return unit === 0 ? EN_TENS[ten] : `${EN_TENS[ten]} ${EN_ONES[unit]}`;
}

function threeDigitsToEn(num: number): string {
  const hundreds = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];
  if (hundreds > 0) {
    parts.push(`${EN_ONES[hundreds]} Hundred`);
  }
  if (rem > 0) {
    parts.push(twoDigitsToEn(rem));
  }
  return parts.join(' ');
}

function threeDigitsToHi(num: number): string {
  const hundreds = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];
  if (hundreds > 0) {
    parts.push(`${HI_UNITS[hundreds] ?? ''} सौ`);
  }
  if (rem > 0) {
    parts.push(HI_UNITS[rem] ?? '');
  }
  return toNfc(parts.join(' '));
}

function integerToIndianBaseEn(n: number): string {
  if (n === 0) {
    return 'Zero';
  }
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1_000);
  const rest = n % 1_000;

  if (crore > 0) {
    parts.push(`${integerToIndianBaseEn(crore)} Crore`);
  }
  if (lakh > 0) {
    parts.push(`${twoDigitsToEn(lakh)} Lakh`);
  }
  if (thousand > 0) {
    parts.push(`${twoDigitsToEn(thousand)} Thousand`);
  }
  if (rest > 0) {
    parts.push(threeDigitsToEn(rest));
  }
  return parts.join(' ');
}

function integerToIndianBaseHi(n: number): string {
  if (n === 0) {
    return HI_UNITS[0];
  }
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1_000);
  const rest = n % 1_000;

  if (crore > 0) {
    parts.push(`${integerToIndianBaseHi(crore)} करोड़`);
  }
  if (lakh > 0) {
    parts.push(`${HI_UNITS[lakh] ?? ''} लाख`);
  }
  if (thousand > 0) {
    parts.push(`${HI_UNITS[thousand] ?? ''} हज़ार`);
  }
  if (rest > 0) {
    parts.push(threeDigitsToHi(rest));
  }
  return toNfc(parts.join(' '));
}

/**
 * Converts an amount into Indian numbering words in Hindi or English.
 * Defaults to bare words (`includeCurrency: false`); pass `{ includeCurrency: true }`
 * for `"अठारह हज़ार रुपये"` / `"Eighteen Thousand Rupees Only"`.
 */
export function numberToIndianWords(
  amount: number | string,
  lang: Lang,
  options?: NumberToIndianWordsOptions
): string {
  const parsed =
    typeof amount === 'number'
      ? Number.isFinite(amount) && amount >= 0
        ? amount
        : null
      : parseAmountValue(amount);

  if (parsed === null) {
    return '';
  }

  const intPart = Math.trunc(parsed);
  const paise = Math.round((parsed - intPart) * 100);
  const includeCurrency = options?.includeCurrency ?? false;
  const isEnglish = lang === 'en';
  const onlySuffix = options?.onlySuffix ?? (isEnglish && includeCurrency);

  if (isEnglish) {
    const base = integerToIndianBaseEn(intPart);
    if (!includeCurrency) {
      return onlySuffix ? `${base} Only` : base;
    }
    let phrase =
      paise > 0 && paise < 100
        ? intPart > 0
          ? `${base} Rupees and ${twoDigitsToEn(paise)} Paise`
          : `${twoDigitsToEn(paise)} Paise`
        : `${base} Rupees`;
    if (onlySuffix) {
      phrase = `${phrase} Only`;
    }
    return phrase;
  }

  const base = integerToIndianBaseHi(intPart);
  if (!includeCurrency) {
    return toNfc(onlySuffix ? `${base} मात्र` : base);
  }
  let phrase =
    paise > 0 && paise < 100
      ? intPart > 0
        ? `${base} रुपये ${HI_UNITS[paise] ?? ''} पैसे`
        : `${HI_UNITS[paise] ?? ''} पैसे`
      : `${base} रुपये`;
  if (onlySuffix) {
    phrase = `${phrase} मात्र`;
  }
  return toNfc(phrase);
}

/**
 * Updates an amount-in-words phrase while preserving the style cues already present
 * in `existingPhrase` (language, currency word, prefix/suffix position, मात्र/केवल/Only).
 */
export function formatAmountWordsWithStyle(
  amount: number | string,
  existingPhrase: string,
  docLang: Lang
): string {
  const phrase = toNfc(existingPhrase).trim();
  if (phrase.length === 0) {
    return numberToIndianWords(amount, docLang, { includeCurrency: true });
  }

  const hasDevanagari = /[\u0900-\u097F]/.test(phrase);
  const hasLatin = /[a-zA-Z]/.test(phrase);
  const targetLang: Lang = hasDevanagari
    ? 'hi'
    : hasLatin
      ? 'en'
      : docLang === 'en'
        ? 'en'
        : 'hi';

  const bareWords = numberToIndianWords(amount, targetLang, {
    includeCurrency: false,
    onlySuffix: false,
  });
  if (!bareWords) {
    return '';
  }

  if (targetLang === 'en') {
    const currencyMatch = /\b(rupees?)\b/i.exec(phrase);
    const currencyWord = currencyMatch ? currencyMatch[1] : '';
    const isPrefix = /^rupees?\b/i.test(phrase);
    const hasOnly = /\bonly\b/i.test(phrase);
    const onlyWord = /\bonly\b/.test(phrase) ? 'only' : 'Only';

    const parts: string[] = [];
    if (currencyWord && isPrefix) {
      parts.push(currencyWord);
    }
    parts.push(bareWords);
    if (currencyWord && !isPrefix) {
      parts.push(currencyWord);
    }
    if (hasOnly) {
      parts.push(onlyWord);
    }
    return parts.join(' ');
  }

  const currencyWord = /रुपए/u.test(phrase)
    ? 'रुपए'
    : /रुपये|रुपया/u.test(phrase)
      ? 'रुपये'
      : '';
  const isPrefix = /^रुप[यए]/u.test(phrase);
  const suffixWord = /केवल/u.test(phrase)
    ? 'केवल'
    : /मात्र/u.test(phrase)
      ? 'मात्र'
      : '';

  const parts: string[] = [];
  if (currencyWord && isPrefix) {
    parts.push(currencyWord);
  }
  parts.push(bareWords);
  if (currencyWord && !isPrefix) {
    parts.push(currencyWord);
  }
  if (suffixWord) {
    parts.push(suffixWord);
  }

  return toNfc(parts.join(' '));
}
