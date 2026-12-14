import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';
import {
  createDocFromImport,
  db,
  DEFAULT_SETTINGS,
  DETAILS_UPDATED_LABEL,
  ensureSeeded,
  getSettings,
  listVersions,
} from '../../src/db';
import {
  getRomanToHindiNameSuggestions,
  validateDetailDrafts,
} from '../../src/features/details';
import enJson from '../../src/i18n/en.json';
import hiJson from '../../src/i18n/hi.json';
import { importDocx } from '../../src/import/importDocx';
import { detectFieldsInDoc, toNfc } from '../../src/lib';
import type { Field, StoredFile } from '../../src/model/types';
import { useAppStore } from '../../src/store/useAppStore';

function createEmptyRect(): DOMRect {
  return {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    toJSON: () => ({}),
  };
}

function createEmptyRectList(): DOMRectList {
  const empty: DOMRect[] = [];
  return {
    length: 0,
    item: (): DOMRect | null => null,
    [Symbol.iterator]: () => empty.values(),
  };
}

if (typeof Range !== 'undefined') {
  if (typeof Range.prototype.getClientRects !== 'function') {
    Range.prototype.getClientRects = createEmptyRectList;
  }
  if (typeof Range.prototype.getBoundingClientRect !== 'function') {
    Range.prototype.getBoundingClientRect = createEmptyRect;
  }
}

if (typeof Element !== 'undefined') {
  if (typeof Element.prototype.getClientRects !== 'function') {
    Element.prototype.getClientRects = createEmptyRectList;
  }
  if (typeof Element.prototype.getBoundingClientRect !== 'function') {
    Element.prototype.getBoundingClientRect = createEmptyRect;
  }
}

async function clearDatabase(): Promise<void> {
  await db.transaction(
    'rw',
    [db.docs, db.versions, db.files, db.templates, db.settings],
    async () => {
      await db.docs.clear();
      await db.versions.clear();
      await db.files.clear();
      await db.templates.clear();
      await db.settings.clear();
    }
  );
}

function resetStoreAndBrowser(initialPath = '/'): void {
  useAppStore.setState({
    settings: {
      ...DEFAULT_SETTINGS,
      userWords: {},
    },
    settingsLoaded: false,
    toasts: [],
    installPrompt: null,
    needRefresh: false,
    offlineReady: false,
    updateSwCallback: null,
  });

  if (typeof document !== 'undefined') {
    document.documentElement.lang = 'en';
  }
  window.history.replaceState({}, '', initialPath);
}

async function seedImportedSection7Doc() {
  await ensureSeeded();
  const buf = readFileSync(resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx'));
  const file = new File([buf], 'sample-rent-hi.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const parsed = await importDocx(file, 'sample-rent-hi.docx');
  const detected = detectFieldsInDoc(parsed.content, { docLang: parsed.lang });

  const originalFile: StoredFile = {
    id: 'orig_sample_docx',
    name: 'sample-rent-hi.docx',
    mime: file.type,
    size: buf.byteLength,
    blob: file,
    kind: 'original',
    createdAt: Date.now(),
  };

  const created = await createDocFromImport({
    title: toNfc('किरायानामा – सैंपल'),
    type: 'rent',
    lang: parsed.lang,
    content: detected.content,
    fields: detected.fields,
    originalFile,
  });

  return { doc: created.doc, fields: detected.fields };
}

function getRowButton(labelText: string): HTMLButtonElement {
  const buttons = screen.getAllByRole('button');
  const match = buttons.find((btn) => btn.textContent?.includes(labelText));
  if (!match) {
    throw new Error(`Could not find detail row button containing "${labelText}"`);
  }
  return match as HTMLButtonElement;
}

describe('Phase 4 Details Tab & DocScreen integration', () => {
  beforeEach(async () => {
    await clearDatabase();
    resetStoreAndBrowser('/');
  });

  afterEach(() => {
    cleanup();
  });

  it('keeps 100% key parity and valid NFC across en.json and hi.json', () => {
    const enKeys = Object.keys(enJson).sort();
    const hiKeys = Object.keys(hiJson).sort();
    expect(hiKeys).toEqual(enKeys);
    for (const [key, value] of Object.entries(hiJson)) {
      expect(value, `hi.json key ${key} must be Unicode NFC`).toBe(toNfc(value));
    }
  });

  it('displays grouped fields (Parties, Property, Payment, Term) with accurate N places badges', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=details`);

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Detected fields (11)' })).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Parties' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Property' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payment' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Term' })).toBeInTheDocument();

    expect(getRowButton('Landlord / Owner Name')).toHaveTextContent('3 places');
    expect(getRowButton('Tenant Name')).toHaveTextContent('3 places');
    expect(getRowButton('Property Address')).toHaveTextContent('1 place');
    expect(getRowButton('Monthly Rent')).toHaveTextContent('2 places');
    expect(getRowButton('Monthly Rent')).toHaveTextContent('₹12,000');
    expect(getRowButton('Security Deposit')).toHaveTextContent('2 places');
    expect(getRowButton('Start Date')).toHaveTextContent('2 places');
    expect(getRowButton('End Date')).toHaveTextContent('2 places');
    expect(getRowButton('Notice Period')).toHaveTextContent('2 places');
    expect(getRowButton('Annual Increment (%)')).toHaveTextContent('1 place');
    expect(getRowButton('Rent Due Day')).toHaveTextContent('1 place');
    expect(getRowButton('Agreement Date')).toHaveTextContent('1 place');

    // All imported fields start unconfirmed, and Confirm all stages confirmations cleanly
    expect(screen.getAllByText('Unconfirmed')).toHaveLength(11);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm all' }));
    expect(screen.queryByText('Unconfirmed')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm 11 details' })).toBeEnabled();
  });

  it('updates Monthly Rent 12000 -> 15000 across table & clause 1 with Hindi words, yellow highlight, toast, and v2 while keeping v1 untouched', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=details`);

    render(<App />);

    const rentRowBtn = await waitFor(() => getRowButton('Monthly Rent'));
    fireEvent.click(rentRowBtn);

    const rentInput = screen.getByLabelText('Monthly Rent') as HTMLInputElement;
    expect(rentInput).toHaveAttribute('inputmode', 'numeric');
    expect(rentInput.value).toBe('12000');

    fireEvent.change(rentInput, { target: { value: '15000' } });

    expect(screen.getByText('पंद्रह हज़ार रुपये')).toBeInTheDocument();
    const wordsEl = screen.getByText('पंद्रह हज़ार रुपये').closest('.as-amount-words');
    expect(wordsEl).toHaveClass('as-amount-words--valid');
    expect(rentRowBtn).toHaveTextContent('Edited');

    const applyBtn = screen.getByRole('button', { name: 'Apply 1 change' });
    expect(applyBtn).toBeEnabled();
    fireEvent.click(applyBtn);

    // Switches to Preview (document view) with yellow highlights and toast
    const article = await screen.findByRole('article', { name: doc.title });
    expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute('aria-selected', 'true');

    expect(article).toHaveTextContent('₹15,000/-');
    expect(article).toHaveTextContent('(पंद्रह हज़ार रुपये)');
    expect(article).not.toHaveTextContent('12,000');
    expect(article).not.toHaveTextContent('बारह हज़ार');

    const highlighted = article.querySelectorAll('.as-highlight-changed');
    expect(highlighted.length).toBeGreaterThanOrEqual(2);

    expect(
      await screen.findByText('1 detail updated in 2 places · Saved as v2')
    ).toBeInTheDocument();

    // Verify Dexie version history: v2 created, v1 untouched
    const versions = await listVersions(doc.id);
    expect(versions).toHaveLength(2);
    expect(versions[0].number).toBe(1);
    expect(versions[0].label).toBe('Original upload');
    expect(versions[0].fields.find((f) => f.role === 'monthly_rent')?.value).toBe('12000');

    expect(versions[1].number).toBe(2);
    expect(versions[1].label).toBe(DETAILS_UPDATED_LABEL);
    expect(versions[1].fields.find((f) => f.role === 'monthly_rent')?.value).toBe('15000');
    expect(versions[1].fields.find((f) => f.role === 'monthly_rent')?.confirmed).toBe(true);

    // Entering Edit tab clears changed highlights
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    await waitFor(() => {
      expect(document.querySelectorAll('.as-highlight-changed')).toHaveLength(0);
    });
  });

  it('jumps from a field click in document view to Details with that field expanded, and updates owner across all 3 places including signature block', async () => {
    const { doc, fields } = await seedImportedSection7Doc();
    const ownerField = fields.find((f) => f.role === 'owner');
    expect(ownerField).toBeDefined();

    window.history.replaceState({}, '', `/doc/${doc.id}`);
    render(<App />);

    const article = await screen.findByRole('article', { name: doc.title });
    const ownerOccurrence = article.querySelector(
      `.as-field[data-field-id="${ownerField!.id}"]`
    );
    expect(ownerOccurrence).not.toBeNull();
    fireEvent.click(ownerOccurrence!);

    expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    const ownerInput = (await screen.findByLabelText('Landlord / Owner Name')) as HTMLInputElement;
    expect(ownerInput.value).toBe('सुरेश गुप्ता');

    fireEvent.change(ownerInput, { target: { value: 'सुरेश कुमार गुप्ता' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply 1 change' }));

    const updatedArticle = await screen.findByRole('article', { name: doc.title });
    expect(
      await screen.findByText('1 detail updated in 3 places · Saved as v2')
    ).toBeInTheDocument();
    expect(updatedArticle).toHaveTextContent('(सुरेश कुमार गुप्ता)');
    expect(updatedArticle).not.toHaveTextContent('(सुरेश गुप्ता)');
  });

  it('validates dates (shows 11 months when valid, blocks apply when end <= start) and percent (0-100)', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=details`);

    render(<App />);

    const endRowBtn = await waitFor(() => getRowButton('End Date'));
    expect(screen.getByText('11 months')).toBeInTheDocument();

    fireEvent.click(endRowBtn);
    const endInput = screen.getByLabelText('End Date') as HTMLInputElement;
    expect(endInput.value).toBe('2027-11-30');

    // Invalid date range: end <= start
    fireEvent.change(endInput, { target: { value: '2026-12-01' } });
    expect(await screen.findByText('End date must be after start date')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply 1 change' })).toBeDisabled();

    // Fix date back to valid and test percent validation
    fireEvent.change(endInput, { target: { value: '2027-11-30' } });
    await waitFor(() => {
      expect(screen.queryByText('End date must be after start date')).not.toBeInTheDocument();
    });

    const incRowBtn = getRowButton('Annual Increment (%)');
    fireEvent.click(incRowBtn);
    const incInput = screen.getByLabelText('Annual Increment (%)') as HTMLInputElement;
    fireEvent.change(incInput, { target: { value: '150' } });

    expect(
      await screen.findByText('Enter a percentage between 0 and 100')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply 1 change' })).toBeDisabled();
  });

  it('offers Roman-to-Hindi name suggestions and learns chosen word into Settings.userWords', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=details`);

    render(<App />);

    const tenantRowBtn = await waitFor(() => getRowButton('Tenant Name'));
    fireEvent.click(tenantRowBtn);

    const tenantInput = screen.getByLabelText('Tenant Name') as HTMLInputElement;
    fireEvent.change(tenantInput, { target: { value: 'amit' } });

    const amitChip = await screen.findByRole('button', { name: 'अमित' });
    fireEvent.click(amitChip);

    expect(tenantInput.value).toBe('अमित');

    await waitFor(async () => {
      const saved = await getSettings();
      expect(saved.userWords.amit).toBe('अमित');
    });
  });

  it('supports + Add detail to mark a phrase as a new field and commits a new version without mutating v1', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=details`);

    render(<App />);

    const addBtn = await screen.findByRole('button', { name: /\+ Add detail/i });
    fireEvent.click(addBtn);

    const sheetHeading = await screen.findByRole('heading', { name: 'Add Detail' });
    const dialog = sheetHeading.closest('dialog');
    expect(dialog).not.toBeNull();
    const sheet = within(dialog!);

    fireEvent.change(sheet.getByLabelText(/Text in document/i), {
      target: { value: 'लखनऊ' },
    });
    expect(sheet.getByText(/Matches \d+ places? in document/i)).toBeInTheDocument();

    fireEvent.change(sheet.getByLabelText(/Display label/i), {
      target: { value: 'City' },
    });
    fireEvent.click(sheet.getByRole('button', { name: 'Make this a detail' }));

    expect(await screen.findByText(/Detail added · Saved as v2/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Other' })).toBeInTheDocument();
    expect(getRowButton('City')).toHaveTextContent('लखनऊ');

    const versions = await listVersions(doc.id);
    expect(versions).toHaveLength(2);
    expect(versions[0].fields).toHaveLength(11);
    expect(versions[1].fields).toHaveLength(12);
    expect(versions[1].label).toBe(DETAILS_UPDATED_LABEL);
  });

  it('validates detail drafts and produces Roman-to-Hindi multi-word suggestions in pure helpers', () => {
    const sampleFields: Field[] = [
      { id: 'f_rent', role: 'monthly_rent', label: 'Monthly Rent', kind: 'amount', value: '12000', confirmed: true },
      { id: 'f_start', role: 'start_date', label: 'Start Date', kind: 'date', value: '2027-01-01', confirmed: true },
      { id: 'f_end', role: 'end_date', label: 'End Date', kind: 'date', value: '2027-11-30', confirmed: true },
      { id: 'f_inc', role: 'annual_increment', label: 'Annual Increment (%)', kind: 'percent', value: '5', confirmed: true },
      { id: 'f_due', role: 'rent_due_day', label: 'Rent Due Day', kind: 'duration', value: '5', confirmed: true },
    ];

    const ok = validateDetailDrafts(sampleFields, {}, 'hi');
    expect(ok.valid).toBe(true);
    expect(ok.dateRange?.durationLabelEn).toBe('11 months');
    expect(ok.dateRange?.durationLabelHi).toBe('11 माह');

    const bad = validateDetailDrafts(
      sampleFields,
      {
        f_rent: '0',
        f_end: '2026-12-31',
        f_inc: '120',
        f_due: '35',
      },
      'hi'
    );
    expect(bad.valid).toBe(false);
    expect(bad.errorCodes.f_rent).toBe('amount_positive');
    expect(bad.errorCodes.f_end).toBe('end_before_start');
    expect(bad.errorCodes.f_inc).toBe('percent_range');
    expect(bad.errorCodes.f_due).toBe('due_day_range');

    const suggestions = getRomanToHindiNameSuggestions('amit verma', {});
    expect(suggestions.length).toBeGreaterThanOrEqual(1);
    expect(suggestions.length).toBeLessThanOrEqual(3);
    expect(suggestions[0]).toBe(toNfc('अमित वर्मा'));
  });
});
