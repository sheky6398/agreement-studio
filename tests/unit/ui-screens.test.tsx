import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';
import {
  createDocFromTemplate,
  db,
  DEFAULT_SETTINGS,
  ensureSeeded,
  getDoc,
  getSettings,
  getTemplate,
  listVersions,
  updateDocStatus,
} from '../../src/db';
import { toNfc } from '../../src/lib';
import { useAppStore } from '../../src/store/useAppStore';
import { BUILT_IN_TEMPLATES } from '../../src/templates/builtInTemplates';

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

function getAccessibleButtonName(button: HTMLElement): string {
  const ariaLabel = button.getAttribute('aria-label')?.trim() ?? '';
  if (ariaLabel.length > 0) {
    return ariaLabel;
  }
  const labelledBy = button.getAttribute('aria-labelledby')?.trim() ?? '';
  if (labelledBy.length > 0) {
    const labelText = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
      .join(' ')
      .trim();
    if (labelText.length > 0) {
      return labelText;
    }
  }
  return button.textContent?.trim() ?? '';
}

function assertAllButtonsHaveAccessibleNames(): void {
  const buttons = Array.from(document.querySelectorAll('button'));
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) {
    expect(getAccessibleButtonName(button).length).toBeGreaterThan(0);
  }
}

describe('Phase 1 UI screens integration', () => {
  beforeEach(async () => {
    await clearDatabase();
    resetStoreAndBrowser('/');
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Dashboard empty state, hero cards, counts strip, and BottomNav links', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Agreement Studio' })).toBeInTheDocument();
    expect(screen.getByText('Sagar Yadav Ji')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No agreements yet' })).toBeInTheDocument();
    expect(screen.getByText('Create an agreement from a template to get started.')).toBeInTheDocument();

    const createHero = screen.getByRole('button', { name: /Create New Agreement\s*Start from a ready template/i });
    const uploadHero = screen.getByRole('button', {
      name: /Upload Existing Document\s*PDF, Word \(\.docx\), or camera scan/i,
    });
    expect(createHero).toBeInTheDocument();
    expect(uploadHero).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /0\s*Drafts/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /0\s*Completed/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: new RegExp(`${BUILT_IN_TEMPLATES.length}\\s*Templates`, 'i'),
      })
    ).toBeInTheDocument();

    const draftsTabBtn = screen.getByRole('button', { name: 'Drafts' });
    const completedTabBtn = screen.getByRole('button', { name: 'Completed' });
    expect(draftsTabBtn).toHaveAttribute('aria-pressed', 'true');
    expect(completedTabBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(completedTabBtn);
    expect(completedTabBtn).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('heading', { name: 'No agreements yet' })).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    const homeLink = within(nav).getByRole('link', { name: 'Home' });
    const docsLink = within(nav).getByRole('link', { name: 'Documents' });
    const templatesLink = within(nav).getByRole('link', { name: 'Templates' });
    const settingsLink = within(nav).getByRole('link', { name: 'Settings' });

    expect(homeLink).toHaveAttribute('href', '/');
    expect(docsLink).toHaveAttribute('href', '/documents');
    expect(templatesLink).toHaveAttribute('href', '/templates');
    expect(settingsLink).toHaveAttribute('href', '/settings');
    expect(homeLink).toHaveAttribute('aria-current', 'page');
    expect(docsLink).not.toHaveAttribute('aria-current', 'page');

    fireEvent.click(uploadHero);
    expect(screen.getByRole('heading', { name: 'Upload Document' })).toBeInTheDocument();
    expect(screen.getByText('Browse Files')).toBeInTheDocument();
    expect(screen.getByText('Scan with Camera')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Upload Document' })).not.toBeInTheDocument();
    });

    fireEvent.click(createHero);
    expect(screen.getByRole('heading', { name: 'Create New Agreement' })).toBeInTheDocument();
    expect(screen.getAllByText('Rent Agreement (Hindi)').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Create New Agreement' })).not.toBeInTheDocument();
    });
  });

  it('lists all 4 built-in templates, creates an agreement in Dexie, and opens /doc/:id with rendered agreement and empty fields', async () => {
    window.history.replaceState({}, '', '/templates');
    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Templates' })).toBeInTheDocument();
    expect(await screen.findByText('Rent Agreement (Hindi)')).toBeInTheDocument();
    expect(screen.getByText('Rent Agreement (English)')).toBeInTheDocument();
    expect(screen.getByText('Agreement to Sell (Hindi)')).toBeInTheDocument();
    expect(screen.getByText('Leave & Licence (English)')).toBeInTheDocument();
    expect(screen.getByText('No saved templates yet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Rent Agreement \(Hindi\)/i }));

    expect(screen.getByRole('heading', { name: 'New from Template' })).toBeInTheDocument();
    const titleInput = screen.getByLabelText(/Agreement title/i) as HTMLInputElement;
    expect(titleInput.value).toBe('Rent Agreement (Hindi)');

    fireEvent.change(titleInput, { target: { value: '   ' } });
    const createForm = document.getElementById('templates-new-doc-form');
    expect(createForm).not.toBeNull();
    fireEvent.submit(createForm as HTMLFormElement);
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a title');
    expect(await db.docs.count()).toBe(0);

    const customTitle = toNfc('किरायानामा – अमित वर्मा');
    fireEvent.change(titleInput, { target: { value: customTitle } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Agreement' }));

    await waitFor(() => {
      expect(window.location.pathname).toMatch(/^\/doc\/.+/);
    });

    const docsInDb = await db.docs.toArray();
    expect(docsInDb).toHaveLength(1);
    const createdDoc = docsInDb[0];
    expect(createdDoc.title).toBe(customTitle);
    expect(createdDoc.status).toBe('draft');
    expect(createdDoc.type).toBe('rent');
    expect(createdDoc.templateId).toBe('tpl-rent-hi');
    expect(window.location.pathname).toBe(`/doc/${createdDoc.id}`);

    const versionsInDb = await listVersions(createdDoc.id);
    expect(versionsInDb).toHaveLength(1);
    expect(versionsInDb[0].fields).toHaveLength(11);
    expect(versionsInDb[0].fields.every((field) => field.value === '')).toBe(true);

    const sourceTemplate = await getTemplate('tpl-rent-hi');
    expect(sourceTemplate?.fields.every((field) => field.value === '')).toBe(true);

    expect(await screen.findByText(customTitle)).toBeInTheDocument();
    expect(screen.getByText(/Hindi · (\d+ pages?|1 page) · v1/)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    const article = await screen.findByRole('article', { name: customTitle });
    expect(article).toHaveTextContent('किरायानामा');
    expect(article).toHaveTextContent('(रेंट एग्रीमेंट)');
    expect(article).toHaveTextContent('किराया विवरण');
    expect(article).toHaveTextContent('शर्तें');
    expect(article).toHaveTextContent('________');
    expect(article).toHaveTextContent('साक्षी 1:');

    const detailsTab = screen.getByRole('tab', { name: 'Details' });
    fireEvent.click(detailsTab);
    expect(detailsTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Detected fields (11)' })).toBeInTheDocument();
    expect(screen.getByText('Landlord / Owner Name')).toBeInTheDocument();
    expect(screen.getByText('Tenant Name')).toBeInTheDocument();
    expect(screen.getByText('Monthly Rent')).toBeInTheDocument();
    expect(screen.getAllByText('Not filled yet')).toHaveLength(11);
  });

  it('handles DocumentsPage empty vs filtered-to-zero states, search, status filters, Rename, and Delete confirmation', async () => {
    window.history.replaceState({}, '', '/documents');
    const firstRender = render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Documents' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No documents saved' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Browse Templates' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No matching documents' })).not.toBeInTheDocument();

    firstRender.unmount();
    cleanup();
    await clearDatabase();
    resetStoreAndBrowser('/documents');

    await ensureSeeded();
    const rentTpl = await getTemplate('tpl-rent-hi');
    const saleTpl = await getTemplate('tpl-sale-hi');
    expect(rentTpl).toBeDefined();
    expect(saleTpl).toBeDefined();
    if (!rentTpl || !saleTpl) return;

    const draftTitle = toNfc('किरायानामा – सुरेश गुप्ता');
    const completedTitle = toNfc('विक्रय अनुबंध – राजू वर्मा');
    const draftDoc = await createDocFromTemplate(rentTpl, draftTitle);
    const completedDoc = await createDocFromTemplate(saleTpl, completedTitle);
    await updateDocStatus(completedDoc.id, 'completed');

    render(<App />);

    expect(await screen.findByText(draftTitle)).toBeInTheDocument();
    expect(screen.getByText(completedTitle)).toBeInTheDocument();

    const draftsPill = screen.getByRole('button', { name: 'Drafts' });
    const completedPill = screen.getByRole('button', { name: 'Completed' });
    const allPill = screen.getByRole('button', { name: 'All' });

    fireEvent.click(draftsPill);
    await waitFor(() => {
      expect(screen.getByText(draftTitle)).toBeInTheDocument();
      expect(screen.queryByText(completedTitle)).not.toBeInTheDocument();
    });
    expect(window.location.search).toBe('?status=draft');

    fireEvent.click(completedPill);
    await waitFor(() => {
      expect(screen.getByText(completedTitle)).toBeInTheDocument();
      expect(screen.queryByText(draftTitle)).not.toBeInTheDocument();
    });
    expect(window.location.search).toBe('?status=completed');

    fireEvent.click(allPill);
    await waitFor(() => {
      expect(screen.getByText(draftTitle)).toBeInTheDocument();
      expect(screen.getByText(completedTitle)).toBeInTheDocument();
    });

    const searchInput = screen.getByRole('searchbox', { name: 'Search by title, name, or type' });
    fireEvent.change(searchInput, { target: { value: 'zzzz-no-match' } });

    expect(await screen.findByRole('heading', { name: 'No matching documents' })).toBeInTheDocument();
    expect(screen.getByText('Try clearing your search or status filter.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No documents saved' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText(draftTitle)).toBeInTheDocument();
    expect(screen.getByText(completedTitle)).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'राजू' } });
    await waitFor(() => {
      expect(screen.getByText(completedTitle)).toBeInTheDocument();
      expect(screen.queryByText(draftTitle)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(await screen.findByText(draftTitle)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: `More actions for ${draftTitle}` }));
    expect(screen.getByRole('heading', { name: 'Document actions' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));

    expect(screen.getByRole('heading', { name: 'Rename document' })).toBeInTheDocument();
    const renameInput = screen.getByLabelText(/Document title/i) as HTMLInputElement;
    expect(renameInput.value).toBe(draftTitle);

    fireEvent.change(renameInput, { target: { value: '   ' } });
    const renameForm = document.getElementById('rename-doc-form');
    expect(renameForm).not.toBeNull();
    fireEvent.submit(renameForm as HTMLFormElement);
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a title');

    const renamedTitle = toNfc('किरायानामा – नवीन नाम');
    fireEvent.change(renameInput, { target: { value: renamedTitle } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(renamedTitle)).toBeInTheDocument();
    expect(screen.getByText('Document renamed')).toBeInTheDocument();
    expect((await getDoc(draftDoc.id))?.title).toBe(renamedTitle);

    fireEvent.click(screen.getByRole('button', { name: `More actions for ${renamedTitle}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(screen.getByRole('heading', { name: 'Delete document?' })).toBeInTheDocument();
    expect(
      screen.getByText(`"${renamedTitle}" and all its versions on this device will be permanently removed.`)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Delete document?' })).not.toBeInTheDocument();
    });
    expect(await getDoc(draftDoc.id)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: `More actions for ${renamedTitle}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));

    await waitFor(() => {
      expect(screen.queryByText(renamedTitle)).not.toBeInTheDocument();
    });
    expect(screen.getByText('Document deleted')).toBeInTheDocument();
    expect(await getDoc(draftDoc.id)).toBeUndefined();
    expect(await listVersions(draftDoc.id)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: `More actions for ${completedTitle}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));

    expect(await screen.findByRole('heading', { name: 'No documents saved' })).toBeInTheDocument();
    expect(await db.docs.count()).toBe(0);
  });

  it('toggles App language and Clause numbering on SettingsPage, updates UI live, and persists to Dexie', async () => {
    window.history.replaceState({}, '', '/settings');
    const firstMount = render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(await screen.findByRole('progressbar', { name: 'Storage used' })).toBeInTheDocument();

    const appLangGroup = screen.getByRole('group', { name: 'App language' });
    const numberingGroup = screen.getByRole('group', { name: 'Clause numbering' });
    const enLangBtn = within(appLangGroup).getByRole('button', { name: 'English' });
    const hiLangBtn = within(appLangGroup).getByRole('button', { name: 'हिंदी (Hindi)' });
    const latinNumBtn = within(numberingGroup).getByRole('button', { name: '1, 2, 3 (English digits)' });
    const devaNumBtn = within(numberingGroup).getByRole('button', { name: '१, २, ३ (Hindi digits)' });

    expect(enLangBtn).toHaveAttribute('aria-pressed', 'true');
    expect(hiLangBtn).toHaveAttribute('aria-pressed', 'false');
    expect(latinNumBtn).toHaveAttribute('aria-pressed', 'true');
    expect(devaNumBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(hiLangBtn);

    expect(await screen.findByRole('heading', { level: 1, name: 'सेटिंग्स' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'भाषा और टाइपिंग' })).toBeInTheDocument();
    expect(screen.getByText('सेटिंग्स सहेजी गईं')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('hi');

    const hiNav = screen.getByRole('navigation', { name: 'मुख्य नेविगेशन' });
    expect(within(hiNav).getByRole('link', { name: 'होम' })).toBeInTheDocument();
    expect(within(hiNav).getByRole('link', { name: 'दस्तावेज़' })).toBeInTheDocument();
    expect(within(hiNav).getByRole('link', { name: 'टेम्पलेट' })).toBeInTheDocument();
    expect(within(hiNav).getByRole('link', { name: 'सेटिंग्स' })).toHaveAttribute('aria-current', 'page');

    const hiNumberingGroup = screen.getByRole('group', { name: 'शर्तों की क्रम संख्या' });
    const hiDevaNumBtn = within(hiNumberingGroup).getByRole('button', { name: '१, २, ३ (हिंदी अंक)' });
    fireEvent.click(hiDevaNumBtn);
    await waitFor(() => {
      expect(hiDevaNumBtn).toHaveAttribute('aria-pressed', 'true');
    });

    const persisted = await getSettings();
    expect(persisted.appLanguage).toBe('hi');
    expect(persisted.numbering).toBe('devanagari');

    firstMount.unmount();
    cleanup();
    resetStoreAndBrowser('/settings');

    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'सेटिंग्स' })).toBeInTheDocument();
    expect(await screen.findByRole('progressbar', { name: 'उपयोग किया गया स्टोरेज' })).toBeInTheDocument();
    const reloadedAppLangGroup = screen.getByRole('group', { name: 'ऐप की भाषा' });
    const reloadedNumberingGroup = screen.getByRole('group', { name: 'शर्तों की क्रम संख्या' });
    expect(within(reloadedAppLangGroup).getByRole('button', { name: 'हिंदी' })).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(reloadedNumberingGroup).getByRole('button', { name: '१, २, ३ (हिंदी अंक)' })
    ).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(reloadedAppLangGroup).getByRole('button', { name: 'English (अंग्रेज़ी)' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    const revertedNumberingGroup = screen.getByRole('group', { name: 'Clause numbering' });
    fireEvent.click(within(revertedNumberingGroup).getByRole('button', { name: '1, 2, 3 (English digits)' }));
    await waitFor(async () => {
      const reverted = await getSettings();
      expect(reverted.appLanguage).toBe('en');
      expect(reverted.numbering).toBe('latin');
    });
    expect(document.documentElement.lang).toBe('en');
  });

  it('passes accessibility and mobile sanity checks across routes (headings, aria-current, icon button names)', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-en');
    expect(tpl).toBeDefined();
    if (!tpl) return;
    const sampleDoc = await createDocFromTemplate(tpl, 'Flat 12B Rent Agreement');

    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Agreement Studio' })).toBeInTheDocument();
    expect(await screen.findByText('Flat 12B Rent Agreement')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /1\s*Drafts/i })).toBeInTheDocument();
    expect(document.querySelector('.as-app-shell')).not.toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Recent Documents' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Saved Templates' })).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    assertAllButtonsHaveAccessibleNames();

    const dashSearch = screen.getByRole('searchbox', { name: 'Search agreements, names, address' });
    fireEvent.change(dashSearch, { target: { value: 'Flat' } });
    const clearSearchBtn = screen.getByRole('button', { name: 'Clear' });
    expect(clearSearchBtn).toHaveAttribute('aria-label', 'Clear');
    assertAllButtonsHaveAccessibleNames();
    fireEvent.click(clearSearchBtn);

    fireEvent.click(within(nav).getByRole('link', { name: 'Documents' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Documents' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Documents' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current', 'page');
    expect(
      await screen.findByRole('button', { name: `More actions for ${sampleDoc.title}` })
    ).toBeInTheDocument();
    assertAllButtonsHaveAccessibleNames();

    fireEvent.click(within(nav).getByRole('link', { name: 'Templates' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Templates' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Built-in Templates' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Templates' })).toHaveAttribute('aria-current', 'page');
    assertAllButtonsHaveAccessibleNames();

    fireEvent.click(within(nav).getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    const progressBar = await screen.findByRole('progressbar', { name: 'Storage used' });
    expect(progressBar).toHaveAttribute('aria-valuemin', '0');
    expect(progressBar).toHaveAttribute('aria-valuemax', '100');
    expect(within(nav).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page');
    assertAllButtonsHaveAccessibleNames();

    fireEvent.click(within(nav).getByRole('link', { name: 'Documents' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Flat 12B Rent Agreement/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe(`/doc/${sampleDoc.id}`);
    });
    expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Document menu' })).toBeInTheDocument();
    assertAllButtonsHaveAccessibleNames();
  });
});
