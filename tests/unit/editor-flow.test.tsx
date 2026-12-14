import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
} from '../../src/db';
import { AgreementEditor, type AgreementEditorHandle } from '../../src/editor';
import { toNfc, transliteratePhrase } from '../../src/lib';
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

async function seedAndCreateHindiRentDoc(customTitle = 'किरायानामा – परीक्षण') {
  await ensureSeeded();
  const rentTpl = await getTemplate('tpl-rent-hi');
  if (!rentTpl) {
    throw new Error('Built-in tpl-rent-hi template missing');
  }
  const doc = await createDocFromTemplate(rentTpl, toNfc(customTitle));
  return { rentTpl, doc };
}

function getClauseElements(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-type="clause"]'));
}

describe('Phase 2 DocScreen & Tiptap editor flow', () => {
  beforeEach(async () => {
    await clearDatabase();
    resetStoreAndBrowser('/');
  });

  afterEach(() => {
    cleanup();
  });

  it('opens Rent Agreement (Hindi) template, switches to Edit tab, and renders clauses 1..9 and signature block inside Tiptap', async () => {
    window.history.replaceState({}, '', '/templates');
    render(<App />);

    expect(await screen.findByText('Rent Agreement (Hindi)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Rent Agreement \(Hindi\)/i }));

    const titleInput = screen.getByLabelText(/Agreement title/i) as HTMLInputElement;
    const customTitle = toNfc('किरायानामा – अमित वर्मा');
    fireEvent.change(titleInput, { target: { value: customTitle } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Agreement' }));

    await waitFor(() => {
      expect(window.location.pathname).toMatch(/^\/doc\/.+/);
    });

    const editTab = await screen.findByRole('tab', { name: 'Edit' });
    expect(editTab).toHaveAttribute('aria-selected', 'true');

    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });

    const clauses = getClauseElements();
    expect(clauses.map((el) => el.getAttribute('data-clause-number'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);
    expect(clauses[0]).toHaveTextContent('मासिक किराया');
    expect(clauses[8]).toHaveTextContent('अतिरिक्त चाबी');

    const sigBlock = document.querySelector<HTMLElement>('[data-type="signature-block"]');
    expect(sigBlock).not.toBeNull();
    expect(within(sigBlock!).getByDisplayValue('मकान मालिक के हस्ताक्षर')).toBeInTheDocument();
    expect(within(sigBlock!).getByDisplayValue('किरायेदार के हस्ताक्षर')).toBeInTheDocument();
    expect(sigBlock).toHaveTextContent('साक्षी 1:');
    expect(sigBlock).toHaveTextContent('साक्षी 2:');
  });

  it('honors ?tab=edit, toggles हि/EN button and + Clause button with live clause count increment and top-bar Undo', async () => {
    const { doc } = await seedAndCreateHindiRentDoc();
    resetStoreAndBrowser(`/doc/${doc.id}?tab=edit`);
    render(<App />);

    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });

    const editTab = screen.getByRole('tab', { name: 'Edit' });
    expect(editTab).toHaveAttribute('aria-selected', 'true');

    const langToggle = screen.getByRole('button', { name: 'हि / EN' });
    expect(langToggle).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(langToggle);
    expect(langToggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(langToggle);
    expect(langToggle).toHaveAttribute('aria-pressed', 'true');

    const topBarHeader = document.querySelector('header.as-doc-topbar') as HTMLElement;
    expect(topBarHeader).not.toBeNull();
    const topBarUndo = within(topBarHeader).getByRole('button', { name: 'Undo' });
    expect(topBarUndo).toBeDisabled();

    const addClauseBtn = screen.getByRole('button', { name: 'Clause' });
    fireEvent.click(addClauseBtn);

    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(10);
    });
    const updatedClauses = getClauseElements();
    expect(updatedClauses[9]?.getAttribute('data-clause-number')).toBe('10');

    await waitFor(() => {
      expect(topBarUndo).toBeEnabled();
    });

    fireEvent.click(topBarUndo);
    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });
  });

  it('toggles clause numbering between 1, 2, 3 and १, २, ३ via overflow menu and updates editor live', async () => {
    const { doc } = await seedAndCreateHindiRentDoc();
    resetStoreAndBrowser(`/doc/${doc.id}?tab=edit`);
    render(<App />);

    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });
    expect(getClauseElements().map((el) => el.getAttribute('data-clause-number'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Document menu' }));
    const numberingBtn = await screen.findByRole('button', { name: /Numbering:/i });
    fireEvent.click(numberingBtn);

    await waitFor(() => {
      expect(getClauseElements().map((el) => el.getAttribute('data-clause-number'))).toEqual([
        '१',
        '२',
        '३',
        '४',
        '५',
        '६',
        '७',
        '८',
        '९',
      ]);
    });
    expect((await getDoc(doc.id))?.pageSettings.numbering).toBe('devanagari');

    fireEvent.click(screen.getByRole('button', { name: 'Document menu' }));
    fireEvent.click(await screen.findByRole('button', { name: /Numbering:/i }));

    await waitFor(() => {
      expect(getClauseElements().map((el) => el.getAttribute('data-clause-number'))).toEqual([
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
      ]);
    });
    expect((await getDoc(doc.id))?.pageSettings.numbering).toBe('latin');
  });

  it('autosaves working draft after 2s and commits "Clauses edited" as v2 on leaving Edit while keeping v1 intact', async () => {
    const { doc } = await seedAndCreateHindiRentDoc();
    resetStoreAndBrowser(`/doc/${doc.id}`);
    render(<App />);

    expect(await screen.findByRole('article', { name: doc.title })).toBeInTheDocument();

    // Visiting Edit without edits and leaving creates NO new version
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(await screen.findByRole('article', { name: doc.title })).toBeInTheDocument();
    expect(await listVersions(doc.id)).toHaveLength(1);

    // Re-enter Edit, add a clause, wait for 2s autosave -> Editing draft as v2, v1 untouched
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clause' }));
    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(10);
    });

    expect(await screen.findByText('Saved', {}, { timeout: 4500 })).toBeInTheDocument();

    const draftVersions = await listVersions(doc.id);
    expect(draftVersions).toHaveLength(2);
    expect(draftVersions[0]?.number).toBe(1);
    expect(draftVersions[0]?.label).toBe('Created from template');
    expect(
      draftVersions[0]?.content.content?.filter((node) => node.type === 'clause')
    ).toHaveLength(9);
    expect(draftVersions[1]?.number).toBe(2);
    expect(draftVersions[1]?.label).toBe('Editing draft');
    expect(
      draftVersions[1]?.content.content?.filter((node) => node.type === 'clause')
    ).toHaveLength(10);

    // Leave Edit -> promotes v2 to "Clauses edited" and shows "Saved as v2"
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(await screen.findByRole('article', { name: doc.title })).toBeInTheDocument();
    expect(await screen.findByText('Saved as v2')).toBeInTheDocument();

    const committedVersions = await listVersions(doc.id);
    expect(committedVersions).toHaveLength(2);
    expect(committedVersions[0]?.number).toBe(1);
    expect(committedVersions[0]?.label).toBe('Created from template');
    expect(
      committedVersions[0]?.content.content?.filter((node) => node.type === 'clause')
    ).toHaveLength(9);
    expect(committedVersions[1]?.number).toBe(2);
    expect(committedVersions[1]?.label).toBe('Clauses edited');
    expect(
      committedVersions[1]?.content.content?.filter((node) => node.type === 'clause')
    ).toHaveLength(10);
  }, 15000);

  it('commits dirty Edit session when clicking Back', async () => {
    const { doc } = await seedAndCreateHindiRentDoc();
    resetStoreAndBrowser(`/doc/${doc.id}?tab=edit`);
    render(<App />);

    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Clause' }));
    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(10);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/documents');
    });

    const versions = await listVersions(doc.id);
    expect(versions).toHaveLength(2);
    expect(versions[1]?.number).toBe(2);
    expect(versions[1]?.label).toBe('Clauses edited');
  });

  it('learns SuggestionBar candidate selection into Settings.userWords', async () => {
    await ensureSeeded();
    const loadedSettings = await useAppStore.getState().initSettings();
    expect(loadedSettings.typingMode).toBe('roman_to_hindi');

    let editorHandle: AgreementEditorHandle | null = null;
    const onContentChange = (): void => {};

    render(
      <AgreementEditor
        initialContent={{
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'kirayedar' }] }],
        }}
        fields={[]}
        docLang="hi"
        numbering="latin"
        typingMode="roman_to_hindi"
        onContentChange={onContentChange}
        onEditorReady={(api) => {
          editorHandle = api;
        }}
      />
    );

    await waitFor(() => {
      expect(editorHandle).not.toBeNull();
    });

    const proseMirror = document.querySelector<HTMLElement>('.ProseMirror');
    expect(proseMirror).not.toBeNull();
    const paragraph = proseMirror?.querySelector('p');
    const textNode = paragraph?.firstChild;
    expect(textNode).not.toBeNull();

    // Focus ProseMirror so its selectionchange handler is active, then place cursor at end of "kirayedar"
    act(() => {
      proseMirror?.focus();
      const selection = window.getSelection();
      if (selection && textNode) {
        const range = document.createRange();
        range.setStart(textNode, textNode.textContent?.length ?? 0);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    });
    fireEvent(document, new Event('selectionchange'));
    fireEvent.mouseUp(paragraph as HTMLElement);

    const suggestionRegion = await screen.findByRole('region', { name: 'Hindi suggestions' });
    const chips = within(suggestionRegion).getAllByRole('button');
    expect(chips.length).toBeGreaterThanOrEqual(1);

    const chosenCandidate = toNfc(chips[0]?.textContent ?? '');
    expect(chosenCandidate.length).toBeGreaterThan(0);

    fireEvent.click(chips[0] as HTMLElement);

    await waitFor(async () => {
      const persisted = await getSettings();
      expect(persisted.userWords.kirayedar).toBe(chosenCandidate);
    });
    expect(useAppStore.getState().settings.userWords.kirayedar).toBe(chosenCandidate);
    expect(proseMirror).toHaveTextContent(chosenCandidate);
  });

  it('commits rapid multi-word Roman-to-Hindi input with langRun="hi", preserves trailing incomplete word, and sets as-doc-page--edit', async () => {
    await ensureSeeded();
    await useAppStore.getState().initSettings();

    expect(transliteratePhrase('kirayedar makaan maalik ki anumati ')).toBe(
      toNfc('किरायेदार मकान मालिक की अनुमति ')
    );

    let editorHandle: AgreementEditorHandle | null = null;
    render(
      <AgreementEditor
        initialContent={{
          type: 'doc',
          content: [{ type: 'paragraph', content: [] }],
        }}
        fields={[]}
        docLang="hi"
        numbering="latin"
        typingMode="roman_to_hindi"
        onContentChange={() => {}}
        onEditorReady={(api) => {
          editorHandle = api;
        }}
      />
    );

    await waitFor(() => {
      expect(editorHandle).not.toBeNull();
    });

    const proseMirror = document.querySelector<HTMLElement>('.ProseMirror');
    expect(proseMirror).not.toBeNull();

    // Focus editor at start of empty paragraph
    act(() => {
      proseMirror?.focus();
    });

    // Simulate rapid multi-word beforeinput insertion
    act(() => {
      const ev = new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: 'kirayedar makaan maalik ki anumati ',
        bubbles: true,
        cancelable: true,
      });
      proseMirror?.dispatchEvent(ev);
    });

    const expectedPhrase = toNfc('किरायेदार मकान मालिक की अनुमति ');
    await waitFor(() => {
      expect(proseMirror?.textContent).toBe(expectedPhrase);
    });

    // Verify langRun: 'hi' mark applied on committed phrase
    const hiSpan = proseMirror?.querySelector('span[lang="hi"]');
    expect(hiSpan).not.toBeNull();
    expect(hiSpan?.textContent).toBe(expectedPhrase);

    // Verify lastCommittedRef updated to last converted word ("anumati" -> "अनुमति ") so Backspace restores "anumati"
    act(() => {
      const backspaceEv = new InputEvent('beforeinput', {
        inputType: 'deleteContentBackward',
        bubbles: true,
        cancelable: true,
      });
      proseMirror?.dispatchEvent(backspaceEv);
    });

    await waitFor(() => {
      expect(proseMirror?.textContent).toBe(toNfc('किरायेदार मकान मालिक की anumati'));
    });

    // Verify trailing incomplete ASCII word without trigger stays in SuggestionBar
    act(() => {
      const partialEv = new InputEvent('beforeinput', {
        inputType: 'insertText',
        data: 'i anu',
        bubbles: true,
        cancelable: true,
      });
      proseMirror?.dispatchEvent(partialEv);
    });

    const suggestionRegion = await screen.findByRole('region', { name: 'Hindi suggestions' });
    expect(within(suggestionRegion).getByText('anu')).toBeInTheDocument();
  });

  it('adds as-doc-page--edit class and places SuggestionBar after EditorContent inside .as-editor-root', async () => {
    const { doc } = await seedAndCreateHindiRentDoc();
    resetStoreAndBrowser(`/doc/${doc.id}?tab=edit`);
    render(<App />);

    await waitFor(() => {
      expect(getClauseElements()).toHaveLength(9);
    });

    const docPage = document.querySelector('.as-doc-page');
    expect(docPage).toHaveClass('as-doc-page--edit');

    const proseMirror = document.querySelector<HTMLElement>('.ProseMirror');
    expect(proseMirror).not.toBeNull();
    act(() => {
      proseMirror?.focus();
    });

    const editorRoot = document.querySelector('.as-editor-root');
    expect(editorRoot).not.toBeNull();
    const children = Array.from(editorRoot?.children ?? []);
    const surfaceIdx = children.findIndex((el) => el.classList.contains('as-editor-surface'));
    const suggestionIdx = children.findIndex((el) => el.classList.contains('as-suggestion-bar'));
    expect(surfaceIdx).toBeGreaterThan(-1);
    expect(suggestionIdx).toBeGreaterThan(surfaceIdx);
  });

  it('allows editing signature party labels inside SignatureBlockNode, persists to Preview, and keeps v1 intact', async () => {
    await ensureSeeded();
    const rentEnTpl = await getTemplate('tpl-rent-en');
    const rentHiTpl = await getTemplate('tpl-rent-hi');
    const tpl = rentEnTpl ?? rentHiTpl;
    expect(tpl).toBeDefined();
    const doc = await createDocFromTemplate(tpl!, 'Signature Label Edit Test');
    resetStoreAndBrowser(`/doc/${doc.id}?tab=edit`);
    render(<App />);

    await waitFor(() => {
      expect(document.querySelector('[data-type="signature-block"]')).not.toBeNull();
    });

    const sigBlock = document.querySelector<HTMLElement>('[data-type="signature-block"]')!;
    const labelInputs = within(sigBlock).getAllByRole('textbox');
    expect(labelInputs).toHaveLength(2);

    const firstInput = labelInputs[0]!;
    const secondInput = labelInputs[1]!;

    fireEvent.focus(firstInput);
    fireEvent.change(firstInput, { target: { value: 'Sagar Yadav Signature' } });
    fireEvent.blur(firstInput);

    fireEvent.focus(secondInput);
    fireEvent.change(secondInput, { target: { value: 'Second Party Signature' } });
    fireEvent.blur(secondInput);

    // Clearing to whitespace should restore the previous saved label on blur
    fireEvent.focus(firstInput);
    fireEvent.change(firstInput, { target: { value: '   ' } });
    fireEvent.blur(firstInput);
    expect(firstInput).toHaveValue('Sagar Yadav Signature');

    // Switch to Preview tab and verify updated signature labels appear
    fireEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    await waitFor(() => {
      const preview = document.querySelector('.as-a4-stage');
      expect(preview).not.toBeNull();
      expect(preview).toHaveTextContent('Sagar Yadav Signature');
      expect(preview).toHaveTextContent('Second Party Signature');
    });

    // Verify original v1 version in Dexie was never mutated
    const versions = await listVersions(doc.id);
    const v1 = versions.find((v) => v.number === 1);
    expect(v1).toBeDefined();
    expect(JSON.stringify(v1!.content)).not.toContain('Sagar Yadav Signature');
  });
});
