import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import {
  commitDetailsVersion,
  createDocFromImport,
  createDocFromTemplate,
  db,
  DEFAULT_SETTINGS,
  ensureSeeded,
  FIND_REPLACE_LABEL,
  getTemplate,
  listTemplates,
  listVersions,
} from '../../src/db';
import enJson from '../../src/i18n/en.json';
import hiJson from '../../src/i18n/hi.json';
import { importDocx } from '../../src/import/importDocx';
import { applyFieldUpdates, detectFieldsInDoc, toNfc } from '../../src/lib';
import type { StoredFile } from '../../src/model/types';
import { useAppStore } from '../../src/store/useAppStore';
import { createSection7SampleDoc } from '../../src/templates/builtInTemplates';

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

async function seedImportedSection7Doc(initialRent?: string) {
  await ensureSeeded();
  const buf = readFileSync(resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx'));
  const file = new File([buf], 'sample-rent-hi.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const parsed = await importDocx(file, 'sample-rent-hi.docx');
  const detected = detectFieldsInDoc(parsed.content, { docLang: parsed.lang });

  const originalFile: StoredFile = {
    id: 'orig_sample_docx_p5',
    name: 'sample-rent-hi.docx',
    mime: file.type,
    size: buf.byteLength,
    blob: file,
    kind: 'original',
    createdAt: Date.now(),
  };

  const created = await createDocFromImport({
    title: toNfc('किरायानामा – सुरेश गुप्ता'),
    type: 'rent',
    lang: parsed.lang,
    content: detected.content,
    fields: detected.fields,
    originalFile,
  });

  if (initialRent) {
    const rentField = created.version.fields.find((f) => f.role === 'monthly_rent');
    if (rentField) {
      const nextFields = created.version.fields.map((f) =>
        f.id === rentField.id ? { ...f, value: initialRent, confirmed: true } : f
      );
      const updated = applyFieldUpdates(
        created.version.content,
        nextFields,
        [rentField.id],
        created.doc.lang
      );
      const committed = await commitDetailsVersion(
        created.doc.id,
        updated.content,
        updated.fields
      );
      return { doc: committed.doc, version: committed.version };
    }
  }

  return created;
}

describe('Phase 5 Find & Replace, ChecksSheet, and Templates flow', () => {
  beforeEach(async () => {
    await clearDatabase();
    resetStoreAndBrowser('/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps all Phase 5 i18n keys (including all 7 check rule keys) in 100% NFC parity', () => {
    const enKeys = Object.keys(enJson).sort();
    const hiKeys = Object.keys(hiJson).sort();
    expect(hiKeys).toEqual(enKeys);

    const requiredCheckKeys = [
      'checks.ruleNamesConsistent',
      'checks.ruleDatesValid',
      'checks.ruleAmountsMatchWords',
      'checks.ruleClauseNumbering',
      'checks.ruleBlankFields',
      'checks.ruleHindiRendering',
      'checks.ruleUnconfirmedOcr',
    ] as const;

    for (const key of requiredCheckKeys) {
      expect(enJson[key]).toBeTruthy();
      expect(hiJson[key]).toBeTruthy();
    }

    for (const [key, value] of Object.entries(hiJson)) {
      expect(value, `hi.json key "${key}" must be NFC`).toBe(toNfc(value));
    }
  });

  it('Section 5.5: finds "15,000" (2 matches), Replace all with "18,000" updates amount + Hindi words via confirm modal, saves Find & Replace version, and supports toast + topbar Undo', async () => {
    const { doc } = await seedImportedSection7Doc('15000');
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=find`);

    render(<App />);

    const findInput = (await screen.findByLabelText('Find')) as HTMLInputElement;
    const replaceInput = screen.getByLabelText('Replace with') as HTMLInputElement;

    const wholeWordCheck = screen.getByLabelText('Match whole word') as HTMLInputElement;
    const nuktaCheck = screen.getByLabelText(/Treat nukta variants as equal/i) as HTMLInputElement;
    const wordsCheck = screen.getByLabelText('Also update amount in words') as HTMLInputElement;
    expect(wholeWordCheck.checked).toBe(false);
    expect(nuktaCheck.checked).toBe(true);
    expect(wordsCheck.checked).toBe(true);

    fireEvent.change(findInput, { target: { value: '15,000' } });

    expect(await screen.findByText('2 matches')).toBeInTheDocument();
    const matchesList = screen.getByRole('list', { name: '2 matches' });
    const matchItems = within(matchesList).getAllByRole('listitem');
    expect(matchItems).toHaveLength(2);
    expect(matchItems[0]).toHaveTextContent('Table');
    expect(matchItems[0]).toHaveTextContent('Field: Monthly Rent');
    expect(matchItems[1]).toHaveTextContent('Clause 1');
    expect(matchItems[1]).toHaveTextContent('Field: Monthly Rent');

    // Toggle Select all / Deselect all
    const deselectBtn = screen.getByRole('button', { name: 'Deselect all' });
    fireEvent.click(deselectBtn);
    expect(screen.getByRole('button', { name: 'Replace selected' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByRole('button', { name: 'Replace selected' })).toBeEnabled();

    // Replace all with 18,000 -> triggers field confirm modal
    fireEvent.change(replaceInput, { target: { value: '18,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace all' }));

    expect(await screen.findByRole('heading', { name: 'Update linked details?' })).toBeInTheDocument();
    expect(screen.getByText(/linked to Monthly Rent/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Update all places' }));

    expect(await screen.findByText('Replaced 2 matches · Saved as v3')).toBeInTheDocument();

    // Verify topbar Undo is enabled on Find and Preview right after Find & Replace
    const topBarHeader = document.querySelector('header.as-doc-topbar') as HTMLElement;
    expect(within(topBarHeader).getByRole('button', { name: 'Undo' })).toBeEnabled();

    // Switch to Preview tab to verify updated amount, Hindi words, and yellow highlight
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    const article = await screen.findByRole('article', { name: doc.title });
    expect(article).toHaveTextContent('₹18,000/-');
    expect(article).toHaveTextContent('(अठारह हज़ार रुपये)');
    expect(article).not.toHaveTextContent('15,000');
    expect(article).not.toHaveTextContent('पंद्रह हज़ार');
    expect(within(topBarHeader).getByRole('button', { name: 'Undo' })).toBeEnabled();

    // Verify Dexie version history: v1 untouched, v3 has Find & Replace label
    const versionsAfterReplace = await listVersions(doc.id);
    expect(versionsAfterReplace).toHaveLength(3);
    expect(versionsAfterReplace[0].label).toBe('Original upload');
    expect(versionsAfterReplace[0].fields.find((f) => f.role === 'monthly_rent')?.value).toBe('12000');
    expect(versionsAfterReplace[2].number).toBe(3);
    expect(versionsAfterReplace[2].label).toBe(FIND_REPLACE_LABEL);
    expect(versionsAfterReplace[2].fields.find((f) => f.role === 'monthly_rent')?.value).toBe('18000');

    // Click toast Undo button -> restores pre-replace snapshot cleanly as v4
    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    const toastUndoBtn = within(toastRegion).getByRole('button', { name: 'Undo' });
    fireEvent.click(toastUndoBtn);

    expect(await screen.findByText('Reverted Find & Replace · Saved as v4')).toBeInTheDocument();
    await waitFor(() => {
      expect(article).toHaveTextContent('₹15,000/-');
      expect(article).toHaveTextContent('(पंद्रह हज़ार रुपये)');
    });
    expect(within(topBarHeader).getByRole('button', { name: 'Undo' })).toBeDisabled();

    const versionsAfterUndo = await listVersions(doc.id);
    expect(versionsAfterUndo).toHaveLength(4);
    expect(versionsAfterUndo[3].label).toBe('Restored from v2');
    expect(versionsAfterUndo[3].fields.find((f) => f.role === 'monthly_rent')?.value).toBe('15000');
  });

  it('supports topbar Undo on Find tab after non-field plain-text Replace selected', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=find`);

    render(<App />);

    const findInput = await screen.findByLabelText('Find');
    const replaceInput = screen.getByLabelText('Replace with');

    fireEvent.change(findInput, { target: { value: 'आवासीय' } });
    expect(await screen.findByText('1 match')).toBeInTheDocument();

    fireEvent.change(replaceInput, { target: { value: 'व्यावसायिक' } });
    fireEvent.click(screen.getByRole('button', { name: 'Replace selected' }));

    expect(await screen.findByText('Replaced 1 match · Saved as v2')).toBeInTheDocument();

    const topBarHeader = document.querySelector('header.as-doc-topbar') as HTMLElement;
    const topBarUndo = within(topBarHeader).getByRole('button', { name: 'Undo' });
    expect(topBarUndo).toBeEnabled();

    fireEvent.click(topBarUndo);
    expect(await screen.findByText('Reverted Find & Replace · Saved as v3')).toBeInTheDocument();

    const versions = await listVersions(doc.id);
    expect(versions).toHaveLength(3);
    expect(versions[1].label).toBe(FIND_REPLACE_LABEL);
    expect(versions[2].label).toBe('Restored from v1');
  });

  it('Preview Checks chip opens ChecksSheet, shows broken amount/words & blank placeholders, and jumps to Edit or Details', async () => {
    const { doc, version } = await seedImportedSection7Doc();

    // Corrupt clause 1 inline amount/words text and clear f_notice -> triggers amounts_match_words error + blank_fields warning (2 issues)
    const mutatedContent = JSON.parse(JSON.stringify(version.content)) as typeof version.content;
    const clause1 = mutatedContent.content?.find((n) => n.type === 'clause');
    expect(clause1).toBeDefined();
    if (clause1?.content?.[0]?.content) {
      for (const inlineNode of clause1.content[0].content) {
        if (typeof inlineNode.text === 'string' && inlineNode.text.includes('बारह हज़ार')) {
          inlineNode.text = 'सौ रुपये';
        }
      }
    }
    const mutatedFields = version.fields.map((f) =>
      f.role === 'notice_period' ? { ...f, value: '' } : f
    );
    await db.versions.put({
      ...version,
      content: mutatedContent,
      fields: mutatedFields,
    });

    window.history.replaceState({}, '', `/doc/${doc.id}`);
    render(<App />);

    // Preview tab should show Checks chip with issue count
    const checksChip = await screen.findByRole('button', { name: /2 issues/i });
    expect(checksChip).toHaveClass('as-chip--danger');
    fireEvent.click(checksChip);

    expect(await screen.findByRole('heading', { name: 'Pre-PDF Checks' })).toBeInTheDocument();
    expect(screen.getByText('Names consistent')).toBeInTheDocument();
    expect(screen.getByText('Dates valid')).toBeInTheDocument();
    expect(screen.getByText('Amounts match words')).toBeInTheDocument();
    expect(screen.getByText('Clause numbering')).toBeInTheDocument();
    expect(screen.getByText('Blank fields')).toBeInTheDocument();
    expect(screen.getByText('Hindi rendering')).toBeInTheDocument();
    expect(screen.getByText('Unconfirmed OCR words')).toBeInTheDocument();

    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    // Click the amounts mismatch issue -> closes sheet, switches to Edit tab, scrolls clause into view
    const mismatchBtn = screen.getByRole('button', { name: /Amount in words "सौ रुपये" does not match Monthly Rent/i });
    fireEvent.click(mismatchBtn);

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Pre-PDF Checks' })).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
    });

    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalled();
    });
  });

  it('Preview Checks chip shows green "All checks passed" on a clean document and jumps to Details when a date error exists', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const sample = createSection7SampleDoc();
    const applied = applyFieldUpdates(
      sample.content,
      sample.fields,
      sample.fields.map((f) => f.id),
      'hi'
    );
    const created = await createDocFromTemplate(tpl, 'Clean Rent Agreement', {
      fields: applied.fields,
      content: applied.content,
    });

    window.history.replaceState({}, '', `/doc/${created.id}`);
    render(<App />);

    const passedChip = await screen.findByRole('button', { name: 'All checks passed' });
    expect(passedChip).toHaveClass('as-chip--success');

    // Now break end_date < start_date in DB and re-render to test jumping to Details
    cleanup();
    const latest = (await listVersions(created.id))[0];
    const brokenFields = latest.fields.map((f) =>
      f.role === 'end_date' ? { ...f, value: '2026-12-01' } : f
    );
    await db.versions.put({ ...latest, fields: brokenFields });

    resetStoreAndBrowser(`/doc/${created.id}`);
    render(<App />);

    const issueChip = await screen.findByRole('button', { name: '1 issue' });
    expect(issueChip).toHaveClass('as-chip--danger');
    fireEvent.click(issueChip);

    const dateIssueBtn = await screen.findByRole('button', {
      name: /End date must be after start date/i,
    });
    fireEvent.click(dateIssueBtn);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    });
    expect(await screen.findByLabelText('End Date')).toBeInTheDocument();
  });

  it('Save as template from DocScreen and DocumentsPage creates empty-value user template, and NewFromTemplateSheet pre-fills Owner/Rent and opens Editor', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}`);

    const firstMount = render(<App />);

    expect(await screen.findByRole('article', { name: doc.title })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Document menu' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save as template' }));

    expect(await screen.findByRole('heading', { name: 'Save as Template' })).toBeInTheDocument();
    const tplNameInput = screen.getByLabelText(/Template name/i) as HTMLInputElement;
    expect(tplNameInput.value).toBe(doc.title);

    const customTplName = toNfc('लखनऊ किराया प्रारूप');
    fireEvent.change(tplNameInput, { target: { value: customTplName } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved as template')).toBeInTheDocument();

    const templates = await listTemplates();
    const savedTpl = templates.find((item) => item.name === customTplName);
    expect(savedTpl).toBeDefined();
    expect(savedTpl?.builtIn).toBe(false);
    expect(savedTpl?.fields.every((f) => f.value === '' && !f.confirmed)).toBe(true);

    // Also verify DocumentsPage action menu uses SaveAsTemplateModal instead of Phase 5 notice
    firstMount.unmount();
    cleanup();
    resetStoreAndBrowser('/documents');
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: `More actions for ${doc.title}` }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save as template' }));
    expect(await screen.findByRole('heading', { name: 'Save as Template' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Open TemplatesPage and create a new agreement from the saved user template with pre-filled Owner & Rent
    fireEvent.click(screen.getByRole('link', { name: 'Templates' }));
    const savedTplButtons = await screen.findAllByRole('button', {
      name: new RegExp(customTplName),
    });
    fireEvent.click(savedTplButtons[0]!);

    expect(await screen.findByRole('heading', { name: 'New from Template' })).toBeInTheDocument();
    const docTitleInput = screen.getByLabelText(/Agreement title/i) as HTMLInputElement;
    const newAgreementTitle = toNfc('नया किरायानामा – अमित वर्मा');
    fireEvent.change(docTitleInput, { target: { value: newAgreementTitle } });

    const ownerInput = screen.getByLabelText('Landlord / Owner Name') as HTMLInputElement;
    const rentInput = screen.getByLabelText('Monthly Rent') as HTMLInputElement;
    fireEvent.change(ownerInput, { target: { value: 'सुरेश कुमार गुप्ता' } });
    fireEvent.change(rentInput, { target: { value: '18000' } });

    // Live amount words rendered inside NewFromTemplateSheet
    expect(screen.getByText('अठारह हज़ार रुपये')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create Agreement' }));

    await waitFor(() => {
      expect(window.location.pathname).toMatch(/^\/doc\/.+/);
      expect(window.location.search).toBe('?tab=edit');
    });

    expect(await screen.findByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
    const createdDocId = window.location.pathname.split('/doc/')[1];
    const versions = await listVersions(createdDocId);
    expect(versions).toHaveLength(1);
    expect(versions[0].fields.find((f) => f.role === 'owner')?.value).toBe('सुरेश कुमार गुप्ता');
    expect(versions[0].fields.find((f) => f.role === 'monthly_rent')?.value).toBe('18000');

    // Switch to Preview to confirm pre-filled Owner & Rent (including words) appear in the document
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    const createdArticle = await screen.findByRole('article', { name: newAgreementTitle });
    expect(createdArticle).toHaveTextContent('सुरेश कुमार गुप्ता');
    expect(createdArticle).toHaveTextContent('18,000');
    expect(createdArticle).toHaveTextContent('अठारह हज़ार रुपये');
  });
});
