import { describe, expect, it } from 'vitest';
import {
  detectDateStyle,
  formatAgreementDate,
  formatFooterDate,
  formatRelativeTime,
  formatShortDate,
  parseAgreementDate,
  toIsoDateString,
  validateDateRange,
} from '../../src/lib/dates';

describe('date formatting utilities', () => {
  const anchor = new Date(2026, 11, 28, 12, 0, 0).getTime(); // Dec 28, 2026 local midday

  it('formats relative time in English', () => {
    expect(formatRelativeTime(anchor - 15_000, 'en', anchor)).toBe('Just now');
    expect(formatRelativeTime(anchor - 5 * 60_000, 'en', anchor)).toBe('5m ago');
    expect(formatRelativeTime(anchor - 3 * 3_600_000, 'en', anchor)).toBe('3h ago');
    expect(formatRelativeTime(anchor - 24 * 3_600_000, 'en', anchor)).toBe('Yesterday');
    expect(formatRelativeTime(anchor - 4 * 24 * 3_600_000, 'en', anchor)).toBe('4d ago');
    expect(formatRelativeTime(anchor - 10 * 24 * 3_600_000, 'en', anchor)).toBe('18 Dec 2026');
  });

  it('formats relative time in Hindi (NFC)', () => {
    expect(formatRelativeTime(anchor - 10_000, 'hi', anchor)).toBe('अभी');
    expect(formatRelativeTime(anchor - 10 * 60_000, 'hi', anchor)).toBe('10 मिनट पहले');
    expect(formatRelativeTime(anchor - 2 * 3_600_000, 'hi', anchor)).toBe('2 घंटे पहले');
    expect(formatRelativeTime(anchor - 24 * 3_600_000, 'hi', anchor)).toBe('कल');
    expect(formatRelativeTime(anchor - 3 * 24 * 3_600_000, 'hi', anchor)).toBe('3 दिन पहले');
  });

  it('formats short and footer dates in English and Hindi', () => {
    expect(formatShortDate(anchor, 'en')).toBe('28 Dec 2026');
    expect(formatFooterDate(anchor, 'en')).toBe('28 December 2026');

    const hiShort = formatShortDate(anchor, 'hi');
    const hiFooter = formatFooterDate(anchor, 'hi');
    expect(hiShort).toContain('28');
    expect(hiShort).toContain('2026');
    expect(hiShort).toBe(hiShort.normalize('NFC'));
    expect(hiFooter).toBe('28 दिसंबर 2026');
    expect(hiFooter).toBe(hiFooter.normalize('NFC'));
  });

  it('parses ISO, DMY, Hindi long, and English ordinal/long dates and rejects impossible dates', () => {
    expect(parseAgreementDate('2027-01-01')).toEqual({ year: 2027, month: 1, day: 1 });
    expect(parseAgreementDate('01/01/2027')).toEqual({ year: 2027, month: 1, day: 1 });
    expect(parseAgreementDate('30-11-2027')).toEqual({ year: 2027, month: 11, day: 30 });
    expect(parseAgreementDate('28.12.2026')).toEqual({ year: 2026, month: 12, day: 28 });
    expect(parseAgreementDate('1 जनवरी 2027')).toEqual({ year: 2027, month: 1, day: 1 });
    expect(parseAgreementDate('२८ दिसम्बर २०२६')).toEqual({ year: 2026, month: 12, day: 28 });
    expect(parseAgreementDate('1st January 2027')).toEqual({ year: 2027, month: 1, day: 1 });
    expect(parseAgreementDate('1 January 2027')).toEqual({ year: 2027, month: 1, day: 1 });

    // Impossible dates rejected
    expect(parseAgreementDate('30/02/2027')).toBeNull();
    expect(parseAgreementDate('2027-02-30')).toBeNull();
    expect(parseAgreementDate('29/02/2027')).toBeNull();
    expect(parseAgreementDate('29/02/2024')).toEqual({ year: 2024, month: 2, day: 29 });

    expect(toIsoDateString('01/01/2027')).toBe('2027-01-01');
    expect(toIsoDateString('30/02/2027')).toBe('');
  });

  it('detects date styles and formats preserving template style', () => {
    expect(detectDateStyle('2027-01-01')).toBe('iso');
    expect(detectDateStyle('01/01/2027')).toBe('dmy_slash');
    expect(detectDateStyle('01-01-2027')).toBe('dmy_dash');
    expect(detectDateStyle('1 जनवरी 2027')).toBe('hi_long');
    expect(detectDateStyle('1 January 2027')).toBe('en_long');
    expect(detectDateStyle('1st January 2027')).toBe('en_ordinal');

    expect(formatAgreementDate('2027-02-05', '01/01/2027', 'hi')).toBe('05/02/2027');
    expect(formatAgreementDate('2027-02-05', '01-01-2027', 'hi')).toBe('05-02-2027');
    expect(formatAgreementDate('2027-02-05', '2027-01-01', 'en')).toBe('2027-02-05');
    expect(formatAgreementDate('2027-02-03', '1st January 2027', 'en')).toBe('3rd February 2027');
    expect(formatAgreementDate('2027-01-01', '1 जनवरी 2027', 'hi')).toBe('1 जनवरी 2027');
    expect(formatAgreementDate('2026-12-28', 'date_long', 'hi')).toBe('28 दिसंबर 2026');
    expect(formatAgreementDate('2026-12-28', 'date_long', 'en')).toBe('28 December 2026');
  });

  it('validates date ranges and computes 11 months for 01/01/2027..30/11/2027', () => {
    const inclusive11 = validateDateRange('01/01/2027', '30/11/2027');
    expect(inclusive11.valid).toBe(true);
    expect(inclusive11.months).toBe(11);
    expect(inclusive11.remainingDays).toBe(0);
    expect(inclusive11.durationLabelEn).toBe('11 months');
    expect(inclusive11.durationLabelHi).toBe('11 माह');

    const exact11 = validateDateRange('01/01/2027', '01/12/2027');
    expect(exact11.valid).toBe(true);
    expect(exact11.months).toBe(11);
    expect(exact11.remainingDays).toBe(0);
    expect(exact11.durationLabelEn).toBe('11 months');
    expect(exact11.durationLabelHi).toBe('11 माह');

    const sameDay = validateDateRange('01/01/2027', '01/01/2027');
    expect(sameDay.valid).toBe(false);
    expect(sameDay.errorCode).toBe('end_before_start');

    const reversed = validateDateRange('30/11/2027', '01/01/2027');
    expect(reversed.valid).toBe(false);
    expect(reversed.errorCode).toBe('end_before_start');

    const badDate = validateDateRange('30/02/2027', '30/11/2027');
    expect(badDate.valid).toBe(false);
    expect(badDate.errorCode).toBe('invalid_date');
  });
});
