import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  commitFinalPdfVersion,
  createDocFromImport,
  createDocFromTemplate,
  db,
  ensureSeeded,
  getDoc,
  getFile,
  getSettings,
  getTemplate,
  listDocs,
  listTemplates,
  listVersions,
  saveTemplate,
  updateSettings,
} from '../../src/db';
import {
  BACKUP_REMINDER_INTERVAL_MS,
  exportBackupArchive,
  parseBackupArchive,
  restoreFromBackupArchive,
  shareOrDownloadBackup,
  shouldShowBackupReminder,
} from '../../src/features/backup/backup';
import { toNfc } from '../../src/lib/normalize';
import type { AgreementDoc, Settings, StoredFile, Template } from '../../src/model/types';
import { BUILT_IN_TEMPLATES } from '../../src/templates/builtInTemplates';

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read blob'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsArrayBuffer(blob);
  });
}

async function clearAllTables(): Promise<void> {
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

describe('backup and restore engine (.asbackup)', () => {
  beforeEach(async () => {
    await clearAllTables();
    vi.restoreAllMocks();
  });

  it('exports a valid .asbackup zip archive readable by parseBackupArchive with exact counts and filename', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const doc = await createDocFromTemplate(tpl, toNfc('किरायानामा – सुरेश गुप्ता'));
    const archive = await exportBackupArchive();

    expect(archive.fileName).toMatch(/^AgreementStudio-backup-\d{4}-\d{2}-\d{2}\.asbackup$/);
    expect(archive.sizeBytes).toBe(archive.bytes.byteLength);
    expect(archive.manifest.formatVersion).toBe(1);
    expect(archive.manifest.counts).toEqual({
      docs: 1,
      versions: 1,
      templates: BUILT_IN_TEMPLATES.length,
      files: 0,
    });

    const parsed = await parseBackupArchive(archive.blob);
    expect(parsed.manifest).toEqual(archive.manifest);
    expect(parsed.docs).toHaveLength(1);
    expect(parsed.docs[0].id).toBe(doc.id);
    expect(parsed.versions).toHaveLength(1);
    expect(parsed.templates).toHaveLength(BUILT_IN_TEMPLATES.length);
    expect(parsed.files).toHaveLength(0);
  });

  it('restores full Phone A -> Phone B fidelity in replace mode including v1, PDF, templates, settings, and binary files', async () => {
    await ensureSeeded();
    const updatedSettings = await updateSettings({
      appLanguage: 'hi',
      numbering: 'devanagari',
      defaultDocLang: 'mixed',
      defaultPageMarginsMm: { top: 24, right: 16, bottom: 22, left: 16 },
      defaultFontSizePt: 13,
      defaultStampPaperTopGapMm: 45,
      userWords: { kirayedar: toNfc('किरायेदार'), maalik: toNfc('मालिक') },
    });

    const originalBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xfe, 0xff, 0x7a]);
    const originalFile: StoredFile = {
      id: 'orig-file-phone-a',
      name: 'sample-rent-hi.pdf',
      mime: 'application/pdf',
      size: originalBytes.byteLength,
      blob: new Blob([originalBytes], { type: 'application/pdf' }),
      kind: 'original',
      createdAt: 1_700_000_000_000,
    };

    const { doc, version: v1 } = await createDocFromImport({
      title: toNfc('किरायानामा – अमित वर्मा'),
      type: 'rent',
      lang: 'hi',
      content: {
        type: 'doc',
        content: [
          {
            type: 'clause',
            attrs: { id: 'c1', number: 1 },
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: toNfc('किरायेदार अमित वर्मा ₹18,000/- देगा।') }],
              },
            ],
          },
        ],
      },
      fields: [
        {
          id: 'f_tenant',
          role: 'tenant',
          label: 'Tenant Name',
          kind: 'name',
          value: toNfc('अमित वर्मा'),
          confirmed: true,
        },
      ],
      originalFile,
    });

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
    const committedPdf = await commitFinalPdfVersion(
      doc.id,
      v1.content,
      v1.fields,
      pdfBlob,
      'Kirayanama_Amit_Verma_v2.pdf'
    );

    const customTemplate: Template = {
      id: 'tpl-user-custom',
      name: toNfc('मेरा कस्टम किरायानामा'),
      lang: 'hi',
      type: 'rent',
      builtIn: false,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: toNfc('नमूना') }] }] },
      fields: [],
    };
    await saveTemplate(customTemplate);

    const phoneADoc = await getDoc(doc.id);
    const phoneAVersions = await listVersions(doc.id);
    const phoneATemplates = await listTemplates();

    // Export from Phone A
    const exported = await exportBackupArchive();
    expect(exported.manifest.counts).toEqual({
      docs: 1,
      versions: 2,
      templates: BUILT_IN_TEMPLATES.length + 1,
      files: 2,
    });

    // Clear DB completely (simulating fresh Phone B)
    await clearAllTables();
    expect(await listDocs()).toHaveLength(0);
    expect(await listTemplates()).toHaveLength(0);

    // Parse & restore on Phone B
    const parsed = await parseBackupArchive(exported.bytes);
    const result = await restoreFromBackupArchive(parsed, 'replace');

    expect(result.docsRestored).toBe(1);
    expect(result.versionsRestored).toBe(2);
    expect(result.templatesRestored).toBe(BUILT_IN_TEMPLATES.length + 1);
    expect(result.filesRestored).toBe(2);

    const phoneBDoc = await getDoc(doc.id);
    expect(phoneBDoc).toEqual(phoneADoc);

    const phoneBVersions = await listVersions(doc.id);
    expect(phoneBVersions).toEqual(phoneAVersions);
    expect(phoneBVersions[0].number).toBe(1);
    expect(phoneBVersions[0].label).toBe('Original upload');

    const phoneBTemplates = await listTemplates();
    expect(phoneBTemplates).toEqual(phoneATemplates);

    const phoneBSettings = await getSettings();
    expect(phoneBSettings).toEqual(updatedSettings);

    const restoredOriginal = await getFile(originalFile.id);
    expect(restoredOriginal).toBeDefined();
    expect(restoredOriginal?.name).toBe(originalFile.name);
    expect(restoredOriginal?.kind).toBe('original');
    expect(await readBlobBytes(restoredOriginal!.blob)).toEqual(originalBytes);

    const restoredPdf = await getFile(committedPdf.file.id);
    expect(restoredPdf).toBeDefined();
    expect(restoredPdf?.kind).toBe('pdf');
    expect(await readBlobBytes(restoredPdf!.blob)).toEqual(pdfBytes);
  });

  it('merges archive in merge mode without overwriting existing IDs while importing new records and merging userWords', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    // Create Phone A archive with docA + userWord 'maalik'
    await updateSettings({ userWords: { kirayedar: toNfc('किरायेदार'), maalik: toNfc('मालिक') } });
    const docA = await createDocFromTemplate(tpl, toNfc('दस्तावेज़ A'));
    const docAVersions = await listVersions(docA.id);
    const docB = await createDocFromTemplate(tpl, toNfc('दस्तावेज़ B'));
    const archiveBytes = (await exportBackupArchive()).bytes;

    // Reset DB to represent Phone B which already has docA (edited title) + its v1, a local doc, and local userWords
    await clearAllTables();
    await ensureSeeded();
    await updateSettings({
      appLanguage: 'en',
      userWords: { kirayedar: toNfc('किराएदार_local'), anubandh: toNfc('अनुबंध') },
    });
    await db.docs.put({ ...docA, title: toNfc('दस्तावेज़ A (Local Edited)') });
    await db.versions.bulkPut(docAVersions);
    const localDoc = await createDocFromTemplate(tpl, toNfc('लोकल दस्तावेज़'));

    const parsed = await parseBackupArchive(archiveBytes);
    const mergeResult = await restoreFromBackupArchive(parsed, 'merge');

    // Only docB and its version are new; docA and built-in templates already exist
    expect(mergeResult.docsRestored).toBe(1);
    expect(mergeResult.versionsRestored).toBe(1);
    expect(mergeResult.templatesRestored).toBe(0);

    const preservedDocA = await getDoc(docA.id);
    expect(preservedDocA?.title).toBe(toNfc('दस्तावेज़ A (Local Edited)'));
    expect(await getDoc(docB.id)).toBeDefined();
    expect(await getDoc(localDoc.id)).toBeDefined();

    const mergedSettings = await getSettings();
    expect(mergedSettings.userWords).toEqual({
      kirayedar: toNfc('किराएदार_local'),
      maalik: toNfc('मालिक'),
      anubandh: toNfc('अनुबंध'),
    });
  });

  it('throws descriptive errors for corrupt or invalid backup archives', async () => {
    const fflateU8 = strToU8('', true).constructor as typeof Uint8Array;
    const toZipBytes = (text: string): Uint8Array => {
      const raw = strToU8(text);
      const copy = new fflateU8(raw.byteLength);
      copy.set(raw);
      return copy;
    };

    await expect(parseBackupArchive(new Uint8Array(0))).rejects.toThrow(/empty/i);
    await expect(parseBackupArchive(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/zip/i);

    const missingFilesZip = zipSync({
      'manifest.json': toZipBytes(
        JSON.stringify({
          appName: 'Agreement Studio',
          appVersion: '0.1.0',
          formatVersion: 1,
          createdAt: Date.now(),
          counts: { docs: 0, versions: 0, templates: 0, files: 0 },
        })
      ),
    });
    await expect(parseBackupArchive(missingFilesZip)).rejects.toThrow(/missing docs\.json/i);

    const badVersionZip = zipSync({
      'manifest.json': toZipBytes(
        JSON.stringify({
          appName: 'Agreement Studio',
          appVersion: '0.1.0',
          formatVersion: 99,
          createdAt: Date.now(),
          counts: { docs: 0, versions: 0, templates: 0, files: 0 },
        })
      ),
    });
    await expect(parseBackupArchive(badVersionZip)).rejects.toThrow(/unsupported backup format version/i);
  });

  it('shares via Web Share API when supported, falls back to anchor download, and handles AbortError', async () => {
    const archive = {
      fileName: 'AgreementStudio-backup-2026-12-12.asbackup',
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'application/zip' }),
    };

    const shareSpy = vi.fn().mockResolvedValue(undefined);
    const canShareSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'share', { configurable: true, value: shareSpy });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShareSpy });

    const sharedOutcome = await shareOrDownloadBackup(archive, 'Backup', 'Agreement Studio backup');
    expect(sharedOutcome).toBe('shared');
    expect(canShareSpy).toHaveBeenCalledTimes(1);
    expect(shareSpy).toHaveBeenCalledTimes(1);

    const abortErr = new Error('User cancelled');
    abortErr.name = 'AbortError';
    shareSpy.mockRejectedValueOnce(abortErr);
    const cancelledOutcome = await shareOrDownloadBackup(archive, 'Backup', 'Text');
    expect(cancelledOutcome).toBe('cancelled');

    // Fallback to download when canShare returns false
    canShareSpy.mockReturnValue(false);
    const createUrlSpy = vi.fn().mockReturnValue('blob:mock-backup-url');
    const revokeUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createUrlSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeUrlSpy });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const downloadOutcome = await shareOrDownloadBackup(archive, 'Backup', 'Text');
    expect(downloadOutcome).toBe('downloaded');
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mock-backup-url');
  });

  it('evaluates 7-day backup reminder logic accurately per SPEC 5.12', () => {
    const now = 1_800_000_000_000;
    const baseSettings: Settings = {
      appLanguage: 'en',
      defaultDocLang: 'hi',
      numbering: 'latin',
      typingMode: 'roman_to_hindi',
      userWords: {},
    };

    const makeDoc = (createdAt: number, updatedAt: number): AgreementDoc => ({
      id: 'd1',
      title: 'Test',
      type: 'rent',
      lang: 'hi',
      status: 'draft',
      currentVersionId: 'v1',
      createdAt,
      updatedAt,
      pageSettings: {
        size: 'A4',
        marginMm: { top: 20, right: 18, bottom: 20, left: 18 },
        fontSizePt: 12,
        numbering: 'latin',
      },
    });

    // No documents -> never show reminder
    expect(shouldShowBackupReminder([], baseSettings, now)).toBe(false);

    // > 7 days since lastBackupAt AND doc updated after lastBackupAt -> true
    const eightDaysAgo = now - BACKUP_REMINDER_INTERVAL_MS - 10_000;
    expect(
      shouldShowBackupReminder(
        [makeDoc(eightDaysAgo - 50_000, eightDaysAgo + 5_000)],
        { ...baseSettings, lastBackupAt: eightDaysAgo },
        now
      )
    ).toBe(true);

    // > 7 days since lastBackupAt BUT zero edits after lastBackupAt -> false
    expect(
      shouldShowBackupReminder(
        [makeDoc(eightDaysAgo - 50_000, eightDaysAgo)],
        { ...baseSettings, lastBackupAt: eightDaysAgo },
        now
      )
    ).toBe(false);

    // < 7 days since lastBackupAt -> false
    const threeDaysAgo = now - 3 * 24 * 60 * 60 * 1000;
    expect(
      shouldShowBackupReminder(
        [makeDoc(threeDaysAgo - 50_000, now - 1000)],
        { ...baseSettings, lastBackupAt: threeDaysAgo },
        now
      )
    ).toBe(false);

    // Never backed up: > 7 days since earliest createdAt -> true; <= 7 days -> false
    expect(
      shouldShowBackupReminder([makeDoc(eightDaysAgo, eightDaysAgo)], baseSettings, now)
    ).toBe(true);
    expect(
      shouldShowBackupReminder([makeDoc(threeDaysAgo, threeDaysAgo)], baseSettings, now)
    ).toBe(false);
  });
});
