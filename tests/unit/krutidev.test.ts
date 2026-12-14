import { describe, expect, it } from 'vitest';
import {
  convertKrutiDevToUnicode,
  estimateKrutiDevConfidence,
  isLikelyKrutiDev,
} from '../../src/import/krutidev';

describe('isLikelyKrutiDev', () => {
  it('returns true when fontNames contain legacy Hindi font families', () => {
    expect(isLikelyKrutiDev('abc', ['Kruti Dev 010'])).toBe(true);
    expect(isLikelyKrutiDev('abc', ['Arial', 'DevLys 010'])).toBe(true);
    expect(isLikelyKrutiDev('abc', ['Chanakya'])).toBe(true);
    expect(isLikelyKrutiDev('abc', ['Walkman-Chanakya-905'])).toBe(true);
  });

  it('detects Kruti Dev ASCII text without font metadata', () => {
    const sample = 'fdjk;snkj edku ekfyd dh lqj{kk jkf\'k 12]000@& #i;s tek djsxkA';
    expect(isLikelyKrutiDev(sample)).toBe(true);
  });

  it('returns false for standard English legal text', () => {
    const english =
      'This Rent Agreement is executed between the Landlord and the Tenant for the property.';
    expect(isLikelyKrutiDev(english)).toBe(false);
  });

  it('returns false for Unicode Devanagari text', () => {
    const unicodeHindi =
      'यह किरायानामा मकान मालिक और किरायेदार के बीच दिनांक 28/12/2026 को निष्पादित किया गया।';
    expect(isLikelyKrutiDev(unicodeHindi)).toBe(false);
  });
});

describe('convertKrutiDevToUnicode', () => {
  it('converts core rent agreement vocabulary to NFC Unicode Devanagari', () => {
    expect(convertKrutiDevToUnicode('fdjk;snkj')).toBe('किरायेदार');
    expect(convertKrutiDevToUnicode('edku')).toBe('मकान');
    expect(convertKrutiDevToUnicode('ekfyd')).toBe('मालिक');
    expect(convertKrutiDevToUnicode('lqj{kk')).toBe('सुरक्षा');
  });

  it('reorders left-positioned f (ि) matra across single consonants and halant clusters', () => {
    expect(convertKrutiDevToUnicode('fd')).toBe('कि');
    expect(convertKrutiDevToUnicode('fuoklh')).toBe('निवासी');
    expect(convertKrutiDevToUnicode('fnukad')).toBe('दिनांक');
    expect(convertKrutiDevToUnicode('fLFkfr')).toBe('स्थिति');
    expect(convertKrutiDevToUnicode('O;fDr')).toBe('व्यक्ति');
    expect(convertKrutiDevToUnicode('lEifRr')).toBe('सम्पत्ति');
    expect(convertKrutiDevToUnicode('f}rh;')).toBe('द्वितीय');
  });

  it('reorders Z (र्) reph before the preceding consonant cluster and matra', () => {
    expect(convertKrutiDevToUnicode("'kZ")).toBe('र्श');
    expect(convertKrutiDevToUnicode('rkZ')).toBe('र्ता');
    expect(convertKrutiDevToUnicode("'krZ")).toBe('शर्त');
    expect(convertKrutiDevToUnicode('o"kZ')).toBe('वर्ष');
    expect(convertKrutiDevToUnicode('dk;kZy;')).toBe('कार्यालय');
    expect(convertKrutiDevToUnicode('bZ";kZ')).toBe('ईर्ष्या');
    expect(convertKrutiDevToUnicode("'krZsa")).toBe('शर्तें');
  });

  it('converts special conjuncts and vowel combinations accurately', () => {
    // क्ष त्र ज्ञ श्र क्र प्र द्ध त्त द्व न्त स्त
    expect(convertKrutiDevToUnicode('i{k')).toBe('पक्ष');
    expect(convertKrutiDevToUnicode('i=')).toBe('पत्र');
    expect(convertKrutiDevToUnicode('Kku')).toBe('ज्ञान');
    expect(convertKrutiDevToUnicode('Jh')).toBe('श्री');
    expect(convertKrutiDevToUnicode('dz;')).toBe('क्रय');
    expect(convertKrutiDevToUnicode('Øe')).toBe('क्रम');
    expect(convertKrutiDevToUnicode('izFke')).toBe('प्रथम');
    expect(convertKrutiDevToUnicode('izfl)')).toBe('प्रसिद्ध');
    expect(convertKrutiDevToUnicode('mÙkj')).toBe('उत्तर');
    expect(convertKrutiDevToUnicode('}kjk')).toBe('द्वारा');
    expect(convertKrutiDevToUnicode('vUr')).toBe('अन्त');
    expect(convertKrutiDevToUnicode('LrEHk')).toBe('स्तम्भ');

    // Vowels
    expect(convertKrutiDevToUnicode('v vk b bZ m Å , ,s vks vkS')).toBe(
      'अ आ इ ई उ ऊ ए ऐ ओ औ'
    );
    expect(convertKrutiDevToUnicode('MkW')).toBe('डॉ');
  });

  it('preserves numerals and maps displaced punctuation cleanly', () => {
    const converted = convertKrutiDevToUnicode(
      '1- fdjk;snkj ¼1½ 12]000@& #i;s fnukad 28@12@2026 dks nsxkA vr%'
    );
    expect(converted).toBe('1. किरायेदार (1) 12,000/- रुपये दिनांक 28/12/2026 को देगा। अतः');
    expect(converted).toBe(converted.normalize('NFC'));
  });
});

describe('estimateKrutiDevConfidence', () => {
  it('returns high confidence for cleanly converted Devanagari with digits and punctuation', () => {
    const unicode = convertKrutiDevToUnicode('1- fdjk;snkj 12]000@& #i;s tek djsxkA');
    expect(estimateKrutiDevConfidence(unicode)).toBeGreaterThanOrEqual(0.95);
  });

  it('returns low confidence when unmapped ASCII letters or control symbols remain', () => {
    expect(estimateKrutiDevConfidence('unmapped ascii text ~ ^ |')).toBeLessThan(0.3);
    expect(estimateKrutiDevConfidence('   ')).toBe(0);
  });
});
