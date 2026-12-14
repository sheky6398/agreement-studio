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
  getDoc,
  getFile,
  getSettings,
  getTemplate,
  listDocs,
  listVersions,
  updateSettings,
} from '../../src/db';
import { exportBackupArchive, BACKUP_REMINDER_INTERVAL_MS } from '../../src/features/backup';
import enJson from '../../src/i18n/en.json';
import hiJson from '../../src/i18n/hi.json';
import { importDocx } from '../../src/import/importDocx';
import { applyFieldUpdates, detectFieldsInDoc, toNfc } from '../../src/lib';
import type { StoredFile } from '../../src/model/types';
import { useAppStore } from '../../src/store/useAppStore';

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

function resetAppState(route: string): void {
  window.history.replaceState({}, '', route);
  useAppStore.setState({
    settings: { ...DEFAULT_SETTINGS, userWords: {} },
    settingsLoaded: false,
    toasts: [],
    installPrompt: null,
    needRefresh: false,
    offlineReady: false,
    updateSwCallback: null,
  });
}

async function seedImportedDocWithVersions() {
  await ensureSeeded();
  const docxPath = resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx');
  const bytes = new Uint8Array(readFileSync(docxPath));
  const file = new File([bytes], 'sample-rent-hi.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const parsed = await importDocx(file, file.name);
  const detected = detectFieldsInDoc(parsed.content, { docLang: parsed.lang });
  const originalFile: StoredFile = {
    id: 'orig-p7-1',
    name: file.name,
    mime: file.type,
    size: bytes.byteLength,
    blob: file,
    kind: 'original',
    createdAt: Date.now() - 20_000,
  };
  const { doc, version: v1 } = await createDocFromImport({
    title: parsed.title,
    type: parsed.type,
    lang: parsed.lang,
    content: detected.content,
    fields: detected.fields,
    originalFile,
  });

  const updatedFields = v1.fields.map((f) => {
    if (f.role === 'tenant') return { ...f, value: toNfc('अमित वर्मा'), confirmed: true };
    if (f.role === 'monthly_rent') return { ...f, value: '18000', confirmed: true };
    return f;
  });
  const changedIds = updatedFields
    .filter((f) => f.role === 'tenant' || f.role === 'monthly_rent')
    .map((f) => f.id);
  const applied = applyFieldUpdates(v1.content, updatedFields, changedIds, doc.lang);
  const { version: v2 } = await commitDetailsVersion(doc.id, applied.content, applied.fields);

  return { doc, v1, v2, originalBytes: bytes };
}

describe('Phase 7: Versions, Backup, Restore & Full Settings', () => {
  beforeEach(async () => {
    await clearDatabase();
    resetAppState('/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
  });

  it('maintains 100% NFC key parity between en.json and hi.json', () => {
    const enKeys = Object.keys(enJson).sort();
    const hiKeys = Object.keys(hiJson).sort();
    expect(enKeys).toEqual(hiKeys);
    for (const [k, v] of [...Object.entries(enJson), ...Object.entries(hiJson)]) {
      expect(v, `Non-NFC string at ${k}`).toBe(toNfc(v));
    }
  });

  it('renders /doc/:id/versions timeline with v1 Locked, read-only View, green/red Compare diff, and Restore creating v3', async () => {
    const { doc, v1 } = await seedImportedDocWithVersions();
    resetAppState(`/doc/${doc.id}/versions`);

    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Version History' })).toBeInTheDocument();
    expect(screen.getByText('v1')).toBeInTheDocument();
    expect(screen.getByText('Locked')).toBeInTheDocument();
    expect(screen.getByText('Original upload')).toBeInTheDocument();
    expect(screen.getByText('v2')).toBeInTheDocument();
    expect(screen.getByText('Details updated')).toBeInTheDocument();
    expect(screen.getByText('Current')).toBeInTheDocument();

    // Open read-only View modal on v1
    const viewButtons = screen.getAllByRole('button', { name: 'View' });
    fireEvent.click(viewButtons[0]);
    const readonlyArticle = await screen.findByRole('article', { name: 'v1 read-only' });
    expect(within(readonlyArticle).getAllByText(/राहुल शर्मा/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Download original' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]);

    // Open Compare diff for v1 vs current v2
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    const diffDialog = await screen.findByRole('dialog');
    expect(within(diffDialog).getByText(/Compare v1 with current v2/)).toBeInTheDocument();
    const deletedNodes = diffDialog.querySelectorAll('del.as-diff-removed');
    const addedNodes = diffDialog.querySelectorAll('ins.as-diff-added');
    expect(deletedNodes.length).toBeGreaterThan(0);
    expect(addedNodes.length).toBeGreaterThan(0);
    fireEvent.click(within(diffDialog).getAllByRole('button', { name: 'Close' })[0]);

    // Restore v1 -> creates v3 without altering v1 or v2
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(await screen.findByText('Restored v1 as v3')).toBeInTheDocument();
    expect(screen.getByText('Restored from v1')).toBeInTheDocument();

    const versionsAfter = await listVersions(doc.id);
    expect(versionsAfter).toHaveLength(3);
    expect(versionsAfter[0].id).toBe(v1.id);
    expect(versionsAfter[0].label).toBe('Original upload');
    expect(versionsAfter[2].label).toBe('Restored from v1');
  });

  it('saves Default Page Layout settings, switches full Settings UI between English & हिंदी, and applies defaults to new docs', async () => {
    await ensureSeeded();
    resetAppState('/settings');

    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    // Update margins, font size, and stamp-paper top gap
    fireEvent.change(screen.getByLabelText('Top (mm)'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Font size (pt)'), { target: { value: '14' } });
    fireEvent.change(screen.getByLabelText('Stamp paper top gap on page 1 (mm)'), {
      target: { value: '50' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save page defaults' }));

    await waitFor(async () => {
      const saved = await getSettings();
      expect(saved.defaultPageMarginsMm?.top).toBe(25);
      expect(saved.defaultFontSizePt).toBe(14);
      expect(saved.defaultStampPaperTopGapMm).toBe(50);
    });

    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    const createdDoc = await createDocFromTemplate(tpl!, 'Stamped Test Doc');
    expect(createdDoc.pageSettings.marginMm.top).toBe(25);
    expect(createdDoc.pageSettings.fontSizePt).toBe(14);
    expect(createdDoc.pageSettings.stampPaperTopGapMm).toBe(50);

    // Toggle UI language to हिंदी and confirm full Settings labels switch
    fireEvent.click(screen.getByRole('button', { name: /हिंदी/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'सेटिंग्स' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'डिफ़ॉल्ट पेज लेआउट' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'अभी बैकअप लें' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'बैकअप से वापस लाएँ' })).toBeInTheDocument();
  });

  it('runs Backup now and Restore (Replace all with 2 confirmations) in SettingsPage across simulated phones', async () => {
    const { doc, originalBytes } = await seedImportedDocWithVersions();

    // Export an archive from "Phone A" before clearing
    const exported = await exportBackupArchive();
    const archiveFile = new File([exported.bytes], exported.fileName, {
      type: 'application/zip',
    });

    // Clear DB completely (fresh "Phone B")
    await clearDatabase();
    await ensureSeeded();
    expect(await listDocs()).toHaveLength(0);

    // Mock navigator.share unavailable + anchor/URL helpers for Backup now button test
    Object.defineProperty(window.navigator, 'canShare', { value: undefined, configurable: true });
    Object.defineProperty(window.navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:mock-backup'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    resetAppState('/settings');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    // Pick backup file into Restore input -> opens RestoreModal
    const restoreInput = screen.getByLabelText('Restore from backup') as HTMLInputElement;
    fireEvent.change(restoreInput, { target: { files: [archiveFile] } });

    const modal = await screen.findByRole('dialog');
    expect(within(modal).getByText('Restore Backup')).toBeInTheDocument();
    expect(within(modal).getByText('1 docs')).toBeInTheDocument();
    expect(within(modal).getByText('2 versions')).toBeInTheDocument();

    // Choose Replace all -> requires TWO confirmations
    fireEvent.click(within(modal).getByRole('radio', { name: /Replace all data/i }));
    fireEvent.click(within(modal).getByRole('button', { name: 'Continue to replace all' }));

    expect(within(modal).getByText('Erase all current documents?')).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button', { name: 'Confirm erase & restore' }));

    expect(
      await screen.findByText('Restored 1 documents and 1 files', {}, { timeout: 5000 })
    ).toBeInTheDocument();

    // Verify full fidelity restoration on Phone B
    const restoredDoc = await getDoc(doc.id);
    expect(restoredDoc).toBeDefined();
    expect(restoredDoc?.title).toBe(doc.title);
    const restoredVersions = await listVersions(doc.id);
    expect(restoredVersions).toHaveLength(2);
    const restoredOriginal = await getFile('orig-p7-1');
    expect(restoredOriginal?.size).toBe(originalBytes.byteLength);

    // Also click Backup now button and verify lastBackupAt gets recorded
    fireEvent.click(screen.getByRole('button', { name: 'Backup now' }));
    await waitFor(async () => {
      const updatedSettings = await getSettings();
      expect(updatedSettings.lastBackupAt).toBeDefined();
    });
  });

  it('shows 7-day backup reminder on Dashboard when overdue with changes, and hides after backup', async () => {
    const { doc } = await seedImportedDocWithVersions();
    const eightDaysAgo = Date.now() - BACKUP_REMINDER_INTERVAL_MS - 86_400_000;
    await updateSettings({ lastBackupAt: eightDaysAgo });
    expect(doc.updatedAt).toBeGreaterThan(eightDaysAgo);

    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn(() => 'blob:dash-backup'),
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    Object.defineProperty(window.navigator, 'canShare', { value: undefined, configurable: true });
    Object.defineProperty(window.navigator, 'share', { value: undefined, configurable: true });

    resetAppState('/');
    render(<App />);

    const banner = await screen.findByRole('region', { name: 'Back up your documents' });
    expect(banner).toBeInTheDocument();

    fireEvent.click(within(banner).getByRole('button', { name: 'Backup' }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Back up your documents' })).not.toBeInTheDocument();
    });
  });
});
