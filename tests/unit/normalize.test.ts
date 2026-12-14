import { describe, expect, it } from 'vitest';
import { cn } from '../../src/lib/cn';
import {
  detectLanguage,
  findTextMatches,
  normalizeWhitespace,
  toNfc,
} from '../../src/lib/normalize';

describe('cn', () => {
  it('joins truthy class names and ignores falsy values', () => {
    expect(cn('btn', false, null, undefined, 'btn-primary', '  active  ')).toBe(
      'btn btn-primary active'
    );
    expect(cn(undefined, false, '')).toBe('');
  });
});

describe('normalize utilities', () => {
  it('normalizes NFD/decomposed characters to NFC', () => {
    const nfd = '\u0915\u093C';
    const cafeNfd = 'Cafe\u0301';
    expect(toNfc(cafeNfd)).toBe('Café');
    expect(toNfc(nfd)).toBe(nfd.normalize('NFC'));

    const hindiSample = 'किरायानामा और शर्तें';
    expect(toNfc(hindiSample)).toBe(hindiSample.normalize('NFC'));
  });

  it('normalizes whitespace including non-breaking spaces and line breaks', () => {
    expect(normalizeWhitespace('  किराया\u00A0\u00A0  राशि \n\t ₹12,000/-  ')).toBe(
      'किराया राशि ₹12,000/-'
    );
  });

  it('detects Hindi, English, and mixed text accurately', () => {
    expect(detectLanguage('यह किरायानामा आज लखनऊ में निष्पादित किया गया।')).toBe('hi');
    expect(detectLanguage('This Rent Agreement is executed between Landlord and Tenant.')).toBe('en');
    expect(detectLanguage('यह Rent Agreement आज execute किया गया।')).toBe('mixed');
    expect(detectLanguage('This agreement includes किरायेदार and मकान मालिक clauses.')).toBe('mixed');
  });

  it('ignores numbers and punctuation when computing Devanagari letter share', () => {
    expect(detectLanguage('₹12,000/- 01/01/2027 से 30/11/2027 तक मान्य।')).toBe('hi');
    expect(detectLanguage('1234567890')).toBe('en');
  });
});

describe('findTextMatches (Hindi & English search matching)', () => {
  it('strips ZWJ/ZWNJ/ZWSP/BOM while returning exact rawText slice offsets', () => {
    const raw = '\uFEFFकि\u200Bरा\u200Cया और क्\u200Dषति पूर्ति\u200B';
    const rentMatches = findTextMatches(raw, 'किराया');
    expect(rentMatches).toHaveLength(1);
    expect(rentMatches[0].matchedText).toBe('कि\u200Bरा\u200Cया');
    expect(raw.slice(rentMatches[0].start, rentMatches[0].end)).toBe(rentMatches[0].matchedText);

    const kshaMatches = findTextMatches(raw, 'क्षति');
    expect(kshaMatches).toHaveLength(1);
    expect(kshaMatches[0].matchedText).toBe('क्\u200Dषति');
    expect(raw.slice(kshaMatches[0].start, kshaMatches[0].end)).toBe('क्\u200Dषति');
  });

  it('folds nukta variants across precomposed and NFD forms when ignoreNukta is true', () => {
    const raw = 'ज़मीन (\u095Bमीन) और फ\u093Cैसला (\u095Eैसला) तथा क़ानून';
    const zaminMatches = findTextMatches(raw, 'जमीन');
    expect(zaminMatches).toHaveLength(2);
    expect(zaminMatches.map((m) => m.matchedText)).toEqual(['ज़मीन', '\u095Bमीन']);
    for (const m of zaminMatches) {
      expect(raw.slice(m.start, m.end)).toBe(m.matchedText);
    }

    const faislaMatches = findTextMatches(raw, 'फैसला');
    expect(faislaMatches).toHaveLength(2);
    expect(faislaMatches.map((m) => m.matchedText)).toEqual(['फ\u093Cैसला', '\u095Eैसला']);

    const qanoonMatches = findTextMatches(raw, 'कानून');
    expect(qanoonMatches).toHaveLength(1);
    expect(qanoonMatches[0].matchedText).toBe('क़ानून');

    // When ignoreNukta is false, ज must not match ज़ or \u095B
    expect(findTextMatches(raw, 'जमीन', { ignoreNukta: false })).toHaveLength(0);
    expect(findTextMatches(raw, 'ज़मीन', { ignoreNukta: false })).toHaveLength(2);
  });

  it('matches Latin and Devanagari digits and ignores commas in numbers', () => {
    const raw = 'किराया ₹15,000/-, अग्रिम 15000, देवनागरी ₹१५,०००/- और १५०००।';
    const matches = findTextMatches(raw, '15,000');
    expect(matches.map((m) => m.matchedText)).toEqual(['15,000', '15000', '१५,०००', '१५०००']);
    for (const m of matches) {
      expect(raw.slice(m.start, m.end)).toBe(m.matchedText);
    }

    // Disabling ignoreCommasInNumbers keeps comma sensitivity while still normalizing digits
    const strictComma = findTextMatches(raw, '15,000', { ignoreCommasInNumbers: false });
    expect(strictComma.map((m) => m.matchedText)).toEqual(['15,000', '१५,०००']);

    // Non-numeric comma query still matches commas literally
    expect(findTextMatches(raw, ',')).toHaveLength(4);
  });

  it('enforces Unicode whole-word boundaries on rawText when matchWholeWord is true', () => {
    const raw = 'राम और रामप्रसाद तथा अभिराम और ₹15,000/- बनाम 150,000।';
    const partial = findTextMatches(raw, 'राम', { matchWholeWord: false });
    expect(partial).toHaveLength(3);

    const whole = findTextMatches(raw, 'राम', { matchWholeWord: true });
    expect(whole).toHaveLength(1);
    expect(whole[0].matchedText).toBe('राम');
    expect(raw.slice(whole[0].start, whole[0].end)).toBe('राम');

    const numWhole = findTextMatches(raw, '15,000', { matchWholeWord: true });
    expect(numWhole).toHaveLength(1);
    expect(numWhole[0].matchedText).toBe('15,000');
  });

  it('maps NFD Latin combining marks back to exact rawText indices', () => {
    const raw = 'Meet at Cafe\u0301 today.';
    const matches = findTextMatches(raw, 'Café');
    expect(matches).toHaveLength(1);
    expect(matches[0].matchedText).toBe('Cafe\u0301');
    expect(raw.slice(matches[0].start, matches[0].end)).toBe('Cafe\u0301');
  });
});
