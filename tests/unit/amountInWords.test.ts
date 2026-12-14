import { describe, expect, it } from 'vitest';
import {
  HI_UNITS,
  formatAmountWordsWithStyle,
  formatIndianAmount,
  numberToIndianWords,
  parseAmountValue,
} from '../../src/lib/amountInWords';
import { toNfc } from '../../src/lib/normalize';

describe('amountInWords utilities (SPEC § 5.6)', () => {
  it('exposes complete 0-99 irregular Hindi unit table in Unicode NFC', () => {
    expect(HI_UNITS).toHaveLength(100);
    expect(HI_UNITS[0]).toBe('शून्य');
    expect(HI_UNITS[18]).toBe('अठारह');
    expect(HI_UNITS[45]).toBe('पैंतालीस');
    expect(HI_UNITS[67]).toBe('सड़सठ');
    expect(HI_UNITS[99]).toBe('निन्यानवे');
    for (const unit of HI_UNITS) {
      expect(unit).toBe(toNfc(unit));
    }
  });

  it('parses amounts with currency symbols, commas, /-, whitespace, and Devanagari digits', () => {
    expect(parseAmountValue('12,000')).toBe(12000);
    expect(parseAmountValue('₹12,000/-')).toBe(12000);
    expect(parseAmountValue('रु. १५,०००')).toBe(15000);
    expect(parseAmountValue('Rs. 1,50,000/-')).toBe(150000);
    expect(parseAmountValue('२,४५,६७,८९०')).toBe(24567890);
    expect(parseAmountValue('0')).toBe(0);
    expect(parseAmountValue('')).toBeNull();
    expect(parseAmountValue('-500')).toBeNull();
    expect(parseAmountValue('abc')).toBeNull();
  });

  it('formats numbers using Indian comma grouping', () => {
    expect(formatIndianAmount(0)).toBe('0');
    expect(formatIndianAmount(500)).toBe('500');
    expect(formatIndianAmount(15000)).toBe('15,000');
    expect(formatIndianAmount(150000)).toBe('1,50,000');
    expect(formatIndianAmount(24567890)).toBe('2,45,67,890');
    expect(formatIndianAmount('₹1,50,000/-')).toBe('1,50,000');
    expect(formatIndianAmount('१८०००')).toBe('18,000');
  });

  it('converts all SPEC § 5.6 acceptance numbers into bare Hindi and English words', () => {
    expect(numberToIndianWords(500, 'hi', { includeCurrency: false })).toBe('पाँच सौ');
    expect(numberToIndianWords(15000, 'hi', { includeCurrency: false })).toBe('पंद्रह हज़ार');
    expect(numberToIndianWords(150000, 'hi', { includeCurrency: false })).toBe(
      'एक लाख पचास हज़ार'
    );
    expect(numberToIndianWords(150000, 'en', { includeCurrency: false })).toBe(
      'One Lakh Fifty Thousand'
    );
    expect(numberToIndianWords('2,45,67,890', 'hi', { includeCurrency: false })).toBe(
      'दो करोड़ पैंतालीस लाख सड़सठ हज़ार आठ सौ नब्बे'
    );

    expect(numberToIndianWords(0, 'hi', { includeCurrency: false })).toBe('शून्य');
    expect(numberToIndianWords(18, 'hi', { includeCurrency: false })).toBe('अठारह');
    expect(numberToIndianWords(45, 'hi', { includeCurrency: false })).toBe('पैंतालीस');
    expect(numberToIndianWords(99, 'hi', { includeCurrency: false })).toBe('निन्यानवे');
  });

  it('formats currency output in Hindi and English styles', () => {
    expect(numberToIndianWords(18000, 'hi', { includeCurrency: true })).toBe(
      'अठारह हज़ार रुपये'
    );
    expect(numberToIndianWords(18000, 'hi', { includeCurrency: true, onlySuffix: true })).toBe(
      'अठारह हज़ार रुपये मात्र'
    );
    expect(numberToIndianWords(18000, 'en', { includeCurrency: true })).toBe(
      'Eighteen Thousand Rupees Only'
    );
    expect(numberToIndianWords('१८,०००', 'hi', { includeCurrency: true })).toBe(
      'अठारह हज़ार रुपये'
    );
  });

  it('preserves existing phrase style cues in formatAmountWordsWithStyle', () => {
    expect(formatAmountWordsWithStyle(15000, 'बारह हज़ार रुपये', 'hi')).toBe(
      'पंद्रह हज़ार रुपये'
    );
    expect(formatAmountWordsWithStyle(15000, 'बारह हज़ार रुपये मात्र', 'hi')).toBe(
      'पंद्रह हज़ार रुपये मात्र'
    );
    expect(formatAmountWordsWithStyle(15000, 'बारह हज़ार रुपये केवल', 'hi')).toBe(
      'पंद्रह हज़ार रुपये केवल'
    );
    expect(formatAmountWordsWithStyle(15000, 'बारह हज़ार', 'hi')).toBe('पंद्रह हज़ार');
    expect(formatAmountWordsWithStyle(18000, 'Twelve Thousand Rupees Only', 'en')).toBe(
      'Eighteen Thousand Rupees Only'
    );
    expect(formatAmountWordsWithStyle(18000, 'Twelve Thousand Rupees', 'en')).toBe(
      'Eighteen Thousand Rupees'
    );
    expect(formatAmountWordsWithStyle(18000, 'Twelve Thousand', 'en')).toBe(
      'Eighteen Thousand'
    );
  });
});
