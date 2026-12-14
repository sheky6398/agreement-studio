import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  autosaveWorkingVersion,
  commitFinalPdfVersion,
  createDocFromImport,
  db,
  ensureSeeded,
  FINAL_PDF_LABEL,
  getDoc,
  getFile,
  getVersion,
  listVersions,
} from '../../src/db';
import { toNfc } from '../../src/lib/normalize';
import type { Field, StoredFile, TiptapJSON } from '../../src/model/types';
import {
  buildPdfFileName,
  clearCachedPdfThumbnails,
  downloadPdfBlob,
  getCachedPdfThumbnails,
  setCachedPdfThumbnails,
  sharePdfFile,
} from '../../src/pdf';

function makeField(role: Field['role'], value: string): Field {
  return {
    id: `field-${role}`,
    role,
    label: role,
    kind: 'name',
    value: toNfc(value),
    confirmed: true,
  };
}

describe('buildPdfFileName', () => {
  it('maps rent documents with Hindi Devanagari tenant names to clean ASCII filenames', () => {
    expect(
      buildPdfFileName(
        { type: 'rent', title: toNfc('किरायानामा') },
        [makeField('owner', 'सुरेश गुप्ता'), makeField('tenant', 'राहुल शर्मा')],
        2
      )
    ).toBe('Kirayanama_Rahul_Sharma_v2.pdf');

    expect(
      buildPdfFileName(
        { type: 'rent', title: toNfc('किरायानामा') },
        [makeField('tenant', 'अमित वर्मा')],
        3
      )
    ).toBe('Kirayanama_Amit_Verma_v3.pdf');
  });

  it('maps sale, leave_licence, and other document types with party priority order', () => {
    expect(
      buildPdfFileName(
        { type: 'sale', title: 'Sale Deed' },
        [makeField('seller', 'Seller One'), makeField('buyer', 'John Doe')],
        1
      )
    ).toBe('AgreementToSell_John_Doe_v1.pdf');

    expect(
      buildPdfFileName(
        { type: 'leave_licence', title: 'Flat 204' },
        [makeField('owner', 'सुरेश गुप्ता')],
        4
      )
    ).toBe('LeaveAndLicence_Suresh_Gupta_v4.pdf');

    expect(
      buildPdfFileName(
        { type: 'other', title: 'José García / Draft #1' },
        [],
        2
      )
    ).toBe('Agreement_Jose_Garcia_Draft_1_v2.pdf');
  });

  it('falls back to Document when fields and title are empty or contain only symbols', () => {
    expect(
      buildPdfFileName({ type: 'other', title: '' }, [makeField('tenant', '   ')], 1)
    ).toBe('Agreement_Document_v1.pdf');

    expect(
      buildPdfFileName({ type: 'rent', title: '--- /// ***' }, [], 2)
    ).toBe('Kirayanama_Document_v2.pdf');
  });
});

describe('downloadPdfBlob and sharePdfFile', () => {
  const originalShare = navigator.share;
  const originalCanShare = navigator.canShare;
  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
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

  it('triggers clean anchor download and object URL revocation in downloadPdfBlob', () => {
    const createObjectUrlMock = vi.fn(() => 'blob:mock-pdf-url');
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

    const clickedDownloads: Array<{ download: string; href: string; isConnected: boolean }> = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedDownloads.push({
          download: this.download,
          href: this.href,
          isConnected: document.body.contains(this),
        });
      });

    const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    downloadPdfBlob(blob, 'Kirayanama_Rahul_Sharma_v2.pdf');

    expect(createObjectUrlMock).toHaveBeenCalledWith(blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickedDownloads).toHaveLength(1);
    expect(clickedDownloads[0].download).toBe('Kirayanama_Rahul_Sharma_v2.pdf');
    expect(clickedDownloads[0].href).toContain('blob:mock-pdf-url');
    expect(clickedDownloads[0].isConnected).toBe(true);
    expect(document.querySelectorAll('a[download]')).toHaveLength(0);
    expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:mock-pdf-url');
  });

  it('calls navigator.share with File when canShare returns true', async () => {
    const canShareMock = vi.fn(() => true);
    const shareMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: canShareMock,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareMock,
    });

    const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const result = await sharePdfFile(
      blob,
      'Kirayanama_Rahul_Sharma_v2.pdf',
      toNfc('किरायानामा'),
      toNfc('किरायानामा PDF साझा करें')
    );

    expect(result).toEqual({ status: 'shared' });
    expect(canShareMock).toHaveBeenCalledTimes(1);
    expect(shareMock).toHaveBeenCalledTimes(1);

    const sharePayload = (shareMock.mock.calls as unknown[][])[0]?.[0] as ShareData | undefined;
    expect(sharePayload).toBeDefined();
    expect(sharePayload?.files).toHaveLength(1);
    const sharedFile = sharePayload?.files?.[0];
    expect(sharedFile).toBeInstanceOf(File);
    expect(sharedFile?.name).toBe('Kirayanama_Rahul_Sharma_v2.pdf');
    expect(sharedFile?.type).toBe('application/pdf');
    expect(sharePayload?.title).toBe(toNfc('किरायानामा'));
    expect(sharePayload?.text).toBe(toNfc('किरायानामा PDF साझा करें'));
  });

  it('falls back to download anchor when canShare returns false or share is unavailable', async () => {
    const createObjectUrlMock = vi.fn(() => 'blob:fallback-url');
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
    const clickedDownloads: string[] = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedDownloads.push(this.download);
      });

    const shareMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: vi.fn(() => false),
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareMock,
    });

    const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const result = await sharePdfFile(
      blob,
      'Kirayanama_Amit_Verma_v3.pdf',
      'Agreement',
      'Share PDF'
    );

    expect(result).toEqual({ status: 'fallback' });
    expect(shareMock).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickedDownloads).toEqual(['Kirayanama_Amit_Verma_v3.pdf']);
    expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:fallback-url');

    // Also test when navigator.share is completely missing
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    const resultNoShare = await sharePdfFile(
      blob,
      'AgreementToSell_John_Doe_v1.pdf',
      'Sale',
      'Share'
    );
    expect(resultNoShare).toEqual({ status: 'fallback' });
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });

  it('returns cancelled without downloading when navigator.share rejects with AbortError', async () => {
    const abortErr = new DOMException('Share aborted', 'AbortError');
    const shareMock = vi.fn(async () => {
      throw abortErr;
    });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: vi.fn(() => true),
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareMock,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const result = await sharePdfFile(
      blob,
      'Kirayanama_Rahul_Sharma_v2.pdf',
      'Agreement',
      'Share'
    );

    expect(result).toEqual({ status: 'cancelled' });
    expect(clickSpy).not.toHaveBeenCalled();
  });
});

describe('PDF thumbnail session cache', () => {
  beforeEach(() => {
    clearCachedPdfThumbnails();
  });

  it('stores and retrieves defensive copies of thumbnail data URLs per version', () => {
    expect(getCachedPdfThumbnails('missing')).toBeUndefined();

    const input = ['data:image/jpeg;base64,page1', 'data:image/jpeg;base64,page2'];
    setCachedPdfThumbnails('ver-1', input);
    input.push('mutated-after-set');

    const retrieved = getCachedPdfThumbnails('ver-1');
    expect(retrieved).toEqual([
      'data:image/jpeg;base64,page1',
      'data:image/jpeg;base64,page2',
    ]);

    retrieved?.push('mutated-after-get');
    expect(getCachedPdfThumbnails('ver-1')).toHaveLength(2);

    clearCachedPdfThumbnails('ver-1');
    expect(getCachedPdfThumbnails('ver-1')).toBeUndefined();
  });
});

describe('commitFinalPdfVersion Dexie persistence', () => {
  beforeEach(async () => {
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
    await ensureSeeded();
  });

  it('saves StoredFile(kind: pdf), creates Final PDF version linked via pdfFileId, and preserves v1 untouched', async () => {
    const originalBlob = new Blob(['original-docx-bytes'], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const originalFile: StoredFile = {
      id: 'orig-file-1',
      name: 'sample-rent.docx',
      mime: originalBlob.type,
      size: originalBlob.size,
      blob: originalBlob,
      kind: 'original',
      createdAt: 1000,
    };

    const initialContent: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: toNfc('मूल किरायानामा सामग्री') }],
        },
      ],
    };
    const initialFields: Field[] = [makeField('tenant', 'राहुल शर्मा')];

    const imported = await createDocFromImport({
      title: toNfc('किरायानामा – राहुल शर्मा'),
      type: 'rent',
      lang: 'hi',
      content: initialContent,
      fields: initialFields,
      originalFile,
    });

    const v1Snapshot = await getVersion(imported.version.id);
    expect(v1Snapshot?.number).toBe(1);
    expect(v1Snapshot?.label).toBe('Original upload');
    expect(v1Snapshot?.pdfFileId).toBeUndefined();

    const updatedContent: TiptapJSON = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: toNfc('अंतिम किरायानामा सामग्री') }],
        },
      ],
    };
    const updatedFields: Field[] = [makeField('tenant', 'अमित वर्मा')];
    const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });

    const committed = await commitFinalPdfVersion(
      imported.doc.id,
      updatedContent,
      updatedFields,
      pdfBlob,
      'Kirayanama_Amit_Verma_v2.pdf'
    );

    expect(committed.file.kind).toBe('pdf');
    expect(committed.file.mime).toBe('application/pdf');
    expect(committed.file.name).toBe('Kirayanama_Amit_Verma_v2.pdf');
    expect(committed.file.size).toBe(pdfBlob.size);

    const persistedFile = await getFile(committed.file.id);
    expect(persistedFile).toBeDefined();
    expect(persistedFile?.kind).toBe('pdf');
    expect(persistedFile?.name).toBe('Kirayanama_Amit_Verma_v2.pdf');
    expect(persistedFile?.size).toBe(pdfBlob.size);

    expect(committed.version.number).toBe(2);
    expect(committed.version.label).toBe(FINAL_PDF_LABEL);
    expect(committed.version.pdfFileId).toBe(committed.file.id);
    expect(committed.doc.currentVersionId).toBe(committed.version.id);

    const reloadedDoc = await getDoc(imported.doc.id);
    expect(reloadedDoc?.currentVersionId).toBe(committed.version.id);

    // v1 must remain completely untouched
    const v1After = await getVersion(imported.version.id);
    expect(v1After?.number).toBe(1);
    expect(v1After?.label).toBe('Original upload');
    expect(v1After?.pdfFileId).toBeUndefined();
    expect(v1After?.content).toEqual(v1Snapshot?.content);
    expect(v1After?.fields).toEqual(v1Snapshot?.fields);

    // Subsequent autosaves must not overwrite the Final PDF version
    const draftAfter = await autosaveWorkingVersion(
      imported.doc.id,
      updatedContent,
      updatedFields
    );
    expect(draftAfter.version.number).toBe(3);
    const versions = await listVersions(imported.doc.id);
    expect(versions).toHaveLength(3);
    expect(versions[1].label).toBe(FINAL_PDF_LABEL);
    expect(versions[1].pdfFileId).toBe(committed.file.id);
  });
});
