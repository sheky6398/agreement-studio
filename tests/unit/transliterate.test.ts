import { describe, expect, it } from 'vitest';
import hindiWords from '../../src/lib/hindiWords.json';
import {
  containsDevanagari,
  getTransliterationCandidates,
  isAsciiLetters,
  nextGraphemeLength,
  phoneticTransliterate,
  prevGraphemeLength,
  splitGraphemes,
  transliteratePhrase,
  transliterateWord,
} from '../../src/lib/transliterate';

describe('hindiWords dictionary', () => {
  it('contains at least 5,000 unique lowercase Roman entries and all values are Unicode NFC', () => {
    const entries = Object.entries(hindiWords as Record<string, string | string[]>);
    expect(entries.length).toBeGreaterThanOrEqual(5000);

    for (const [key, val] of entries) {
      expect(key).toMatch(/^[a-z]+$/);
      if (typeof val === 'string') {
        expect(val.length).toBeGreaterThan(0);
        expect(val).toBe(val.normalize('NFC'));
      } else {
        expect(Array.isArray(val)).toBe(true);
        expect(val.length).toBeGreaterThan(0);
        for (const item of val) {
          expect(item.length).toBeGreaterThan(0);
          expect(item).toBe(item.normalize('NFC'));
        }
      }
    }
  });

  it('includes and accurately ranks all required legal, property, and variant terms', () => {
    const expected: Record<string, string> = {
      kirayedar: 'किरायेदार',
      kirayedaar: 'किरायेदार',
      makaan: 'मकान',
      makan: 'मकान',
      maalik: 'मालिक',
      malik: 'मालिक',
      ki: 'की',
      anumati: 'अनुमति',
      suraksha: 'सुरक्षा',
      raashi: 'राशि',
      rashi: 'राशि',
      anubandh: 'अनुबंध',
      gawah: 'गवाह',
      gawaah: 'गवाह',
      hastakshar: 'हस्ताक्षर',
      pratham: 'प्रथम',
      dwitiya: 'द्वितीय',
      paksh: 'पक्ष',
      kirayanama: 'किरायानामा',
      shart: 'शर्त',
      shartein: 'शर्तें',
      sampatti: 'संपत्ति',
      niwasi: 'निवासी',
      putra: 'पुत्र',
      dinank: 'दिनांक',
      avdhi: 'अवधि',
      bijli: 'बिजली',
      paani: 'पानी',
      pani: 'पानी',
      vriddhi: 'वृद्धि',
      samapt: 'समाप्त',
      likhit: 'लिखित',
      sakshi: 'साक्षी',
      vikray: 'विक्रय',
      bayana: 'बयाना',
      panjikaran: 'पंजीकरण',
      mah: 'माह',
      tarikh: 'तारीख',
      khata: 'खाता',
      bank: 'बैंक',
      awasiya: 'आवासीय',
      prayojan: 'प्रयोजन',
      nireekshan: 'निरीक्षण',
      suchna: 'सूचना',
      chabhi: 'चाबी',
      paltoo: 'पालतू',
      jaanwar: 'जानवर',
      bina: 'बिना',
      samay: 'समय',
      wapas: 'वापस',
      byaj: 'ब्याज',
      lucknow: 'लखनऊ',
      dilli: 'दिल्ली',
    };

    for (const [roman, hindi] of Object.entries(expected)) {
      expect(transliterateWord(roman)).toBe(hindi);
    }
  });
});

describe('transliteration engine', () => {
  it('transliterates the spec acceptance phrase accurately', () => {
    expect(transliteratePhrase('kirayedar makaan maalik ki anumati')).toBe(
      'किरायेदार मकान मालिक की अनुमति'
    );
  });

  it('preserves punctuation, numbers, and already-Devanagari text in transliteratePhrase', () => {
    const result = transliteratePhrase('kirayedar, ₹12,000/- suraksha raashi (लखनऊ).');
    expect(result).toBe('किरायेदार, ₹12,000/- सुरक्षा राशि (लखनऊ).');
    expect(result).toBe(result.normalize('NFC'));
  });

  it('ranks userWords first, then dictionary exact/prefix matches, then phonetic fallback', () => {
    const userWords = { kirayedar: 'किराएदार', customterm: 'कस्टमटर्म' };
    const candidates = getTransliterationCandidates('kirayedar', userWords, 3);
    expect(candidates[0]).toBe('किराएदार');
    expect(candidates).toContain('किरायेदार');
    expect(candidates.length).toBeLessThanOrEqual(3);

    expect(transliterateWord('customterm', userWords)).toBe('कस्टमटर्म');

    const prefixCandidates = getTransliterationCandidates('kiraye', undefined, 3);
    expect(prefixCandidates[0]).toBe('किराये');
    expect(prefixCandidates.some((c) => c === 'किरायेदार' || c === 'किरायेदारी')).toBe(true);
  });

  it('handles phonetic fallback for vowels, conjuncts, reph, anusvara, and nukta', () => {
    // Reph: rk -> र्क
    expect(phoneticTransliterate('rk')).toBe('र्क');
    expect(phoneticTransliterate('ark')).toBe('अर्क');

    // Conjunct clusters & special consonants: ksh, tr, gy, shr, shh, chh
    expect(phoneticTransliterate('kshama')).toBe('क्षमा');
    expect(phoneticTransliterate('gyaan')).toBe('ज्ञान');
    expect(phoneticTransliterate('shh')).toBe('ष');
    expect(phoneticTransliterate('chh')).toBe('छ');
    expect(phoneticTransliterate('tr')).toBe('त्र');
    expect(phoneticTransliterate('shr')).toBe('श्र');

    // Initial vowel ri -> ऋ
    expect(phoneticTransliterate('ri')).toBe('ऋ');

    // Anusvara before consonants
    expect(phoneticTransliterate('sankalp')).toBe('संकल्प');
    expect(phoneticTransliterate('sampann')).toBe('संपन्न');

    // Nukta: z/f/q
    expect(phoneticTransliterate('zafar')).toBe('ज़फ़र');
    expect(phoneticTransliterate('qalam')).toBe('क़लम');

    // Unknown word fallback via transliterateWord
    const unknown = transliterateWord('zafarkhan');
    expect(containsDevanagari(unknown)).toBe(true);
    expect(unknown).toBe(unknown.normalize('NFC'));
  });

  it('detects ASCII letters and Devanagari characters accurately', () => {
    expect(isAsciiLetters('kirayedar')).toBe(true);
    expect(isAsciiLetters('Kirayedar')).toBe(true);
    expect(isAsciiLetters('kirayedar1')).toBe(false);
    expect(isAsciiLetters('किरायेदार')).toBe(false);
    expect(isAsciiLetters('')).toBe(false);

    expect(containsDevanagari('किरायेदार')).toBe(true);
    expect(containsDevanagari('Rent किराया')).toBe(true);
    expect(containsDevanagari('Rent Agreement 123')).toBe(false);
  });
});

describe('Devanagari grapheme clustering', () => {
  it('keeps क्ष, त्र, श्र, द्ध, कि, र्क intact as single grapheme units', () => {
    expect(splitGraphemes('क्ष')).toEqual(['क्ष']);
    expect(splitGraphemes('त्र')).toEqual(['त्र']);
    expect(splitGraphemes('श्र')).toEqual(['श्र']);
    expect(splitGraphemes('द्ध')).toEqual(['द्ध']);
    expect(splitGraphemes('कि')).toEqual(['कि']);
    expect(splitGraphemes('र्क')).toEqual(['र्क']);

    expect(splitGraphemes('क्षत्रश्रद्धकिर्क')).toEqual(['क्ष', 'त्र', 'श्र', 'द्ध', 'कि', 'र्क']);
    expect(splitGraphemes('किरायेदार')).toEqual(['कि', 'रा', 'ये', 'दा', 'र']);
  });

  it('computes prevGraphemeLength and nextGraphemeLength across conjuncts and matras', () => {
    const sample = 'किरायेदार क्ष र्क';
    expect(prevGraphemeLength('कि')).toBe(2);
    expect(prevGraphemeLength('किरा')).toBe(2);
    expect(prevGraphemeLength('क्ष')).toBe(3);
    expect(prevGraphemeLength('द्ध')).toBe(3);
    expect(prevGraphemeLength('र्क')).toBe(3);
    expect(prevGraphemeLength('')).toBe(0);

    expect(nextGraphemeLength('क्षत्र')).toBe(3);
    expect(nextGraphemeLength('किरायेदार')).toBe(2);
    expect(nextGraphemeLength(sample)).toBe(2);
    expect(nextGraphemeLength('')).toBe(0);
  });

  it('keeps conjuncts intact even when Intl.Segmenter is unavailable (regex fallback)', () => {
    const intlObj = Intl as { Segmenter?: unknown };
    const originalSegmenter = intlObj.Segmenter;
    try {
      intlObj.Segmenter = undefined;
      expect(splitGraphemes('क्षत्रश्रद्धकिर्क')).toEqual(['क्ष', 'त्र', 'श्र', 'द्ध', 'कि', 'र्क']);
      expect(prevGraphemeLength('शर्त')).toBe(3); // र् + त = 'र्त'
      expect(nextGraphemeLength('किरायेदार')).toBe(2);
    } finally {
      intlObj.Segmenter = originalSegmenter;
    }
  });
});
