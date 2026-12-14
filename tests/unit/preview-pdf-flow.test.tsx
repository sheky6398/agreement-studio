import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import {
  createDocFromImport,
  db,
  DEFAULT_SETTINGS,
  ensureSeeded,
  FINAL_PDF_LABEL,
  getDoc,
  getFile,
  listVersions,
} from '../../src/db';
import enJson from '../../src/i18n/en.json';
import hiJson from '../../src/i18n/hi.json';
import { importDocx } from '../../src/import/importDocx';
import { detectFieldsInDoc, toNfc } from '../../src/lib';
import type { StoredFile } from '../../src/model/types';
import * as generatePdfModule from '../../src/pdf/generatePdf';
import { clearCachedPdfThumbnails } from '../../src/pdf/sharePdf';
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
    id: 'orig_sample_docx_p6',
    name: 'sample-rent-hi.docx',
    mime: file.type,
    size: buf.byteLength,
    blob: file,
    kind: 'original',
    createdAt: Date.now(),
  };

  return createDocFromImport({
    title: toNfc('किरायानामा – राहुल शर्मा'),
    type: 'rent',
    lang: parsed.lang,
    content: detected.content,
    fields: detected.fields,
    originalFile,
  });
}

describe('Phase 6 Preview, PageSettings, Checks gate, and PdfReady flow', () => {
  const originalShare = navigator.share;
  const originalCanShare = navigator.canShare;
  const originalPrint = window.print;
  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;

  beforeEach(async () => {
    clearCachedPdfThumbnails();
    await clearDatabase();
    resetStoreAndBrowser('/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    clearCachedPdfThumbnails();
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: originalShare,
    });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: originalCanShare,
    });
    Object.defineProperty(window, 'print', {
      configurable: true,
      writable: true,
      value: originalPrint,
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: originalCreateObjectUrl,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: originalRevokeObjectUrl,
    });
  });

  it('maintains 100% NFC i18n key parity for all Phase 6 keys', () => {
    const enKeys = Object.keys(enJson).sort();
    const hiKeys = Object.keys(hiJson).sort();
    expect(hiKeys).toEqual(enKeys);

    const phase6Keys = [
      'checks.generateAnyway',
      'checks.fixIssues',
      'preview.zoomIn',
      'preview.zoomOut',
      'preview.fitWidth',
      'preview.pageSettings',
      'preview.generatePdf',
      'pageSettings.title',
      'pageSettings.stampGapLabel',
      'pdfReady.shareWhatsapp',
      'pdfReady.downloadPdf',
      'pdfReady.print',
      'pdfReady.whatsappFallback',
      'pdfReady.markCompleted',
    ] as const;

    for (const key of phase6Keys) {
      expect(enJson[key]).toBeTruthy();
      expect(hiJson[key]).toBe(toNfc(hiJson[key]));
    }
  });

  it('renders paginated A4 pages inside article, zooms, saves PageSettings, and opens tap-to-edit popup', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=preview`);

    render(<App />);

    const article = await screen.findByRole('article', { name: doc.title });
    expect(article.querySelectorAll('.as-a4-page--preview').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'All checks passed' })).toBeInTheDocument();

    // Zoom controls update page scale and Fit resets
    const firstPage = article.querySelector('.as-a4-page--preview') as HTMLElement;
    const initialTransform = firstPage.style.transform;
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(firstPage.style.transform).not.toBe(initialTransform);
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(firstPage.style.transform).toBe(initialTransform);

    // Page settings sheet saves stampPaperTopGapMm: 40 and fontSizePt: 13
    fireEvent.click(screen.getByRole('button', { name: 'Page settings' }));
    expect(await screen.findByRole('heading', { name: 'Page Settings' })).toBeInTheDocument();

    const stampInput = screen.getByLabelText(/Stamp paper top gap/i) as HTMLInputElement;
    const fontInput = screen.getByLabelText(/Font size/i) as HTMLInputElement;
    fireEvent.change(stampInput, { target: { value: '40' } });
    fireEvent.change(fontInput, { target: { value: '13' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      const updatedDoc = await getDoc(doc.id);
      expect(updatedDoc?.pageSettings.stampPaperTopGapMm).toBe(40);
      expect(updatedDoc?.pageSettings.fontSizePt).toBe(13);
    });
    expect(article.querySelector('.as-a4-stamp-gap')).not.toBeNull();

    // Tap-to-edit on a clause block (non-field text) opens popup with Edit/Details jumps
    const clauseBlock = article.querySelector('.as-doc-block--clause') as HTMLElement;
    expect(clauseBlock).not.toBeNull();
    fireEvent.click(clauseBlock);

    expect(await screen.findByRole('button', { name: 'Open in Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit in Details' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save text' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open in Edit' }));
    expect(screen.getByRole('tab', { name: 'Edit' })).toHaveAttribute('aria-selected', 'true');
  });

  it('saves inline block edit from tap-to-edit popup as a new version without mutating v1', async () => {
    const { doc } = await seedImportedSection7Doc();
    window.history.replaceState({}, '', `/doc/${doc.id}?tab=preview`);

    render(<App />);

    const article = await screen.findByRole('article', { name: doc.title });
    const clauseBlocks = article.querySelectorAll('.as-doc-block--clause');
    expect(clauseBlocks.length).toBeGreaterThanOrEqual(4);

    // Click clause 4 (no field marks, pure text)
    fireEvent.click(clauseBlocks[3] as HTMLElement);
    const textarea = (await screen.findByLabelText('Text')) as HTMLTextAreaElement;
    const updatedClauseText = toNfc(
      'बिजली एवं पानी का बिल किरायेदार द्वारा अलग से अदा किया जाएगा और ₹500/- मेंटेनेंस शुल्क भी देगा।'
    );
    fireEvent.change(textarea, { target: { value: updatedClauseText } });
    fireEvent.click(screen.getByRole('button', { name: 'Save text' }));

    await waitFor(async () => {
      const versions = await listVersions(doc.id);
      expect(versions).toHaveLength(2);
      expect(versions[0].number).toBe(1);
      expect(versions[1].number).toBe(2);
    });
    expect(article).toHaveTextContent('₹500/- मेंटेनेंस शुल्क');
  });

  it('gates Generate PDF via ChecksSheet when an error exists and generates on "Generate anyway"', async () => {
    const { doc, version } = await seedImportedSection7Doc();
    // Break date validation (end_date <= start_date)
    const brokenFields = version.fields.map((field) =>
      field.role === 'end_date' ? { ...field, value: '2026-01-01' } : field
    );
    await db.versions.put({ ...version, fields: brokenFields });

    const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
    const generateSpy = vi
      .spyOn(generatePdfModule, 'generatePdfFromPages')
      .mockImplementation(async (elements, options) => {
        options?.onProgress?.(0, elements.length);
        options?.onProgress?.(elements.length, elements.length);
        return {
          blob: pdfBlob,
          bytes: pdfBytes,
          pageCount: elements.length,
          pageDataUrls: elements.map((_, i) => `data:image/jpeg;base64,page-${i + 1}`),
          durationMs: 120,
          sizeBytes: pdfBytes.byteLength,
        };
      });

    window.history.replaceState({}, '', `/doc/${doc.id}?tab=preview`);
    render(<App />);

    await screen.findByRole('article', { name: doc.title });
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));

    // Opens ChecksSheet in error gate mode without generating yet
    expect(await screen.findByRole('heading', { name: 'Pre-PDF Checks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fix issues' })).toBeInTheDocument();
    const overrideBtn = screen.getByRole('button', { name: 'Generate anyway' });
    expect(generateSpy).not.toHaveBeenCalled();

    fireEvent.click(overrideBtn);

    await waitFor(
      () => {
        expect(generateSpy).toHaveBeenCalledTimes(1);
        expect(window.location.pathname).toBe(`/doc/${doc.id}/pdf`);
      },
      { timeout: 5000 }
    );
  });

  it('generates PDF, saves Final PDF version preserving v1, and supports Download, Print, WhatsApp fallback, and Mark as completed on PdfReadyPage', async () => {
    const { doc } = await seedImportedSection7Doc();

    const pdfBytes = new Uint8Array(1024);
    pdfBytes.set([37, 80, 68, 70, 45, 49, 46, 55]);
    const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });

    const generateSpy = vi
      .spyOn(generatePdfModule, 'generatePdfFromPages')
      .mockImplementation(async (elements, options) => {
        options?.onProgress?.(0, elements.length);
        options?.onProgress?.(elements.length, elements.length);
        return {
          blob: pdfBlob,
          bytes: pdfBytes,
          pageCount: elements.length,
          pageDataUrls: elements.map((_, i) => `data:image/jpeg;base64,mock-thumb-${i + 1}`),
          durationMs: 250,
          sizeBytes: pdfBytes.byteLength,
        };
      });

    // Mock anchor download + print + unavailable Web Share for fallback test
    const createObjectUrlMock = vi.fn(() => 'blob:mock-ready-pdf');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      configurable: true,
      writable: true,
      value: printSpy,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    window.history.replaceState({}, '', `/doc/${doc.id}?tab=preview`);
    render(<App />);

    await screen.findByRole('article', { name: doc.title });
    fireEvent.click(screen.getByRole('button', { name: 'Generate PDF' }));

    await waitFor(
      () => {
        expect(generateSpy).toHaveBeenCalledTimes(1);
        expect(window.location.pathname).toBe(`/doc/${doc.id}/pdf`);
      },
      { timeout: 5000 }
    );

    // Verify Dexie version history: v2 is Final PDF with pdfFileId, v1 untouched
    const versions = await listVersions(doc.id);
    expect(versions).toHaveLength(2);
    expect(versions[0].number).toBe(1);
    expect(versions[0].label).toBe('Original upload');
    expect(versions[0].pdfFileId).toBeUndefined();

    expect(versions[1].number).toBe(2);
    expect(versions[1].label).toBe(FINAL_PDF_LABEL);
    expect(versions[1].pdfFileId).toBeTruthy();

    const storedPdf = await getFile(versions[1].pdfFileId!);
    expect(storedPdf?.kind).toBe('pdf');
    expect(storedPdf?.name).toBe('Kirayanama_Rahul_Sharma_v2.pdf');

    // PdfReadyPage UI checks
    expect(await screen.findByText('Kirayanama_Rahul_Sharma_v2.pdf')).toBeInTheDocument();
    expect(screen.getByText('Ready for WhatsApp (< 1.5 MB)')).toBeInTheDocument();
    expect(screen.getByAltText('Page 1')).toBeInTheDocument();

    // Download PDF
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(createObjectUrlMock).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();

    // Print
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Share via WhatsApp fallback
    fireEvent.click(screen.getByRole('button', { name: 'Share via WhatsApp' }));
    expect(
      (await screen.findAllByText('Open WhatsApp and attach from Downloads')).length
    ).toBeGreaterThanOrEqual(1);

    // Mark as completed
    fireEvent.click(screen.getByRole('button', { name: 'Mark as completed' }));
    await waitFor(async () => {
      const updated = await getDoc(doc.id);
      expect(updated?.status).toBe('completed');
    });
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });
});
