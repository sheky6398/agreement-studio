import { beforeEach, describe, expect, it } from 'vitest';
import {
  autosaveWorkingVersion,
  CLAUSES_EDITED_LABEL,
  commitEditSessionVersion,
  createDocFromImport,
  createDocFromTemplate,
  createNamedVersion,
  db,
  DEFAULT_PAGE_SETTINGS,
  DEFAULT_SETTINGS,
  deleteDoc,
  duplicateDoc,
  ensureSeeded,
  getDoc,
  getDocCounts,
  getFile,
  getLatestVersion,
  getSettings,
  getTemplate,
  getVersion,
  listDocs,
  listTemplates,
  listVersions,
  renameDoc,
  resolveDefaultPageSettings,
  saveFile,
  saveTemplate,
  updateDocPageSettings,
  updateDocStatus,
  updateSettings,
  WORKING_DRAFT_LABEL,
} from '../../src/db';
import type { StoredFile, Template, TiptapJSON } from '../../src/model/types';
import { BUILT_IN_TEMPLATES } from '../../src/templates/builtInTemplates';

describe('Dexie database and repositories', () => {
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
  });

  it('seeds defaults idempotently while keeping user templates', async () => {
    const userTpl: Template = {
      id: 'tpl-user-1',
      name: 'Custom Office Lease',
      lang: 'en',
      type: 'rent',
      builtIn: false,
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      fields: [],
    };
    await saveTemplate(userTpl);

    const settings1 = await ensureSeeded();
    const settings2 = await ensureSeeded();

    expect(settings1).toEqual(DEFAULT_SETTINGS);
    expect(settings2).toEqual(DEFAULT_SETTINGS);

    const templates = await listTemplates();
    expect(templates).toHaveLength(BUILT_IN_TEMPLATES.length + 1);
    expect(templates.some((t) => t.id === 'tpl-user-1')).toBe(true);
    expect((await getTemplate('tpl-rent-hi'))?.name).toBe('Rent Agreement (Hindi)');
  });

  it('persists and updates settings', async () => {
    const initial = await getSettings();
    expect(initial).toEqual(DEFAULT_SETTINGS);
    expect(initial.appLanguage).toBe('en');
    expect(initial.defaultDocLang).toBe('en');

    const updated = await updateSettings({
      appLanguage: 'hi',
      numbering: 'devanagari',
      userWords: { kirayedar: 'किरायेदार' },
    });

    expect(updated.appLanguage).toBe('hi');
    expect(updated.numbering).toBe('devanagari');
    expect(updated.userWords.kirayedar).toBe('किरायेदार');

    const reloaded = await getSettings();
    expect(reloaded).toEqual(updated);
  });

  it('handles document lifecycle, versions, counts, and filtering', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const doc1 = await createDocFromTemplate(tpl, 'किरायानामा – सुरेश गुप्ता');
    expect(doc1.status).toBe('draft');
    expect(doc1.type).toBe('rent');
    expect(doc1.pageSettings.marginMm).toEqual(DEFAULT_PAGE_SETTINGS.marginMm);
    expect(tpl.fields.every((f) => f.value === '')).toBe(true);

    const versions1 = await listVersions(doc1.id);
    expect(versions1).toHaveLength(1);
    expect(versions1[0].number).toBe(1);
    expect((await getVersion(doc1.currentVersionId))?.id).toBe(versions1[0].id);
    expect((await getLatestVersion(doc1.id))?.number).toBe(1);

    const renamed = await renameDoc(doc1.id, 'किरायानामा – अमित वर्मा');
    expect(renamed?.title).toBe('किरायानामा – अमित वर्मा');

    const patchedPage = await updateDocPageSettings(doc1.id, {
      numbering: 'devanagari',
      stampPaperTopGapMm: 45,
      marginMm: { top: 25, right: 18, bottom: 20, left: 18 },
    });
    expect(patchedPage?.pageSettings.numbering).toBe('devanagari');
    expect(patchedPage?.pageSettings.stampPaperTopGapMm).toBe(45);
    expect(patchedPage?.pageSettings.marginMm.top).toBe(25);

    const copy = await duplicateDoc(doc1.id);
    expect(copy.id).not.toBe(doc1.id);
    expect(copy.title).toBe('किरायानामा – अमित वर्मा (Copy)');
    expect(await listVersions(copy.id)).toHaveLength(1);

    await updateDocStatus(doc1.id, 'completed');

    const counts = await getDocCounts();
    expect(counts).toEqual({
      total: 2,
      drafts: 1,
      completed: 1,
      templates: BUILT_IN_TEMPLATES.length,
    });

    const completedList = await listDocs({ query: '', status: 'completed', type: 'all' });
    expect(completedList).toHaveLength(1);
    expect(completedList[0].id).toBe(doc1.id);

    const searchList = await listDocs({ query: 'अमित', status: 'all', type: 'rent' });
    expect(searchList).toHaveLength(2);

    await deleteDoc(copy.id);
    expect(await getDoc(copy.id)).toBeUndefined();
    expect(await listVersions(copy.id)).toHaveLength(0);
  });

  it('stores files and protects original uploads from being overwritten', async () => {
    const originalFile: StoredFile = {
      id: 'file-orig-1',
      name: 'agreement.pdf',
      mime: 'application/pdf',
      size: 12,
      blob: new Blob(['original-v1'], { type: 'application/pdf' }),
      kind: 'original',
      createdAt: Date.now(),
    };

    await saveFile(originalFile);
    const attemptOverwrite: StoredFile = {
      ...originalFile,
      name: 'tampered.pdf',
      size: 8,
      blob: new Blob(['tampered'], { type: 'application/pdf' }),
    };
    await saveFile(attemptOverwrite);

    const stored = await getFile('file-orig-1');
    expect(stored?.name).toBe('agreement.pdf');
    expect(stored?.size).toBe(12);
  });

  it('autosaveWorkingVersion never mutates v1, updates Editing draft in place, and commitEditSessionVersion promotes or creates Clauses edited', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const doc = await createDocFromTemplate(tpl, 'किरायानामा – वर्जन टेस्ट');
    const initialVersions = await listVersions(doc.id);
    expect(initialVersions).toHaveLength(1);
    const v1 = initialVersions[0];
    expect(v1.number).toBe(1);
    expect(v1.label).toBe('Created from template');

    const editedContent1: TiptapJSON = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'पहला बदलाव' }] }],
    };
    const editedFields1 = [{ ...tpl.fields[0], value: 'सुरेश गुप्ता', confirmed: true }];

    // First autosave must create v2 ("Editing draft") and leave v1 untouched
    const auto1 = await autosaveWorkingVersion(doc.id, editedContent1, editedFields1);
    expect(auto1.version.number).toBe(2);
    expect(auto1.version.label).toBe(WORKING_DRAFT_LABEL);
    expect(auto1.doc.currentVersionId).toBe(auto1.version.id);

    const v1After = await getVersion(v1.id);
    expect(v1After?.content).toEqual(v1.content);
    expect(v1After?.fields).toEqual(v1.fields);
    expect(v1After?.label).toBe('Created from template');

    // Second autosave updates the existing v2 ("Editing draft") in place
    const editedContent2: TiptapJSON = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'दूसरा बदलाव' }] }],
    };
    const auto2 = await autosaveWorkingVersion(doc.id, editedContent2, editedFields1);
    expect(auto2.version.id).toBe(auto1.version.id);
    expect(auto2.version.number).toBe(2);
    expect(auto2.version.label).toBe(WORKING_DRAFT_LABEL);
    expect(auto2.version.content).toEqual(editedContent2);
    expect(await listVersions(doc.id)).toHaveLength(2);

    // Committing promotes v2 from "Editing draft" to "Clauses edited"
    const committedContent: TiptapJSON = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'अंतिम शर्त' }] }],
    };
    const committed = await commitEditSessionVersion(doc.id, committedContent, editedFields1);
    expect(committed.version.id).toBe(auto1.version.id);
    expect(committed.version.number).toBe(2);
    expect(committed.version.label).toBe(CLAUSES_EDITED_LABEL);
    expect(committed.version.content).toEqual(committedContent);
    expect(await listVersions(doc.id)).toHaveLength(2);

    // Subsequent autosave after finalized snapshot must create v3, never mutating v2 ("Clauses edited")
    const editedContent3: TiptapJSON = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'तीसरा बदलाव' }] }],
    };
    const auto3 = await autosaveWorkingVersion(doc.id, editedContent3, editedFields1);
    expect(auto3.version.number).toBe(3);
    expect(auto3.version.label).toBe(WORKING_DRAFT_LABEL);
    expect((await getVersion(committed.version.id))?.label).toBe(CLAUSES_EDITED_LABEL);
    expect((await getVersion(committed.version.id))?.content).toEqual(committedContent);

    // createNamedVersion always creates v(maxNumber + 1)
    const named = await createNamedVersion(doc.id, 'Details updated', editedContent3, editedFields1);
    expect(named.version.number).toBe(4);
    expect(named.version.label).toBe('Details updated');
    expect(named.doc.currentVersionId).toBe(named.version.id);

    // commitEditSessionVersion when current version is a finalized snapshot creates v5
    const committed2 = await commitEditSessionVersion(doc.id, committedContent, editedFields1);
    expect(committed2.version.number).toBe(5);
    expect(committed2.version.label).toBe(CLAUSES_EDITED_LABEL);
    expect(await listVersions(doc.id)).toHaveLength(5);

    // Even if a version has Editing draft label with a pdfFileId, it must never be mutated
    await db.versions.put({ ...committed2.version, label: WORKING_DRAFT_LABEL, pdfFileId: 'pdf-1' });
    const autoAfterPdf = await autosaveWorkingVersion(doc.id, editedContent1, editedFields1);
    expect(autoAfterPdf.version.number).toBe(6);
    expect((await getVersion(committed2.version.id))?.pdfFileId).toBe('pdf-1');
  });

  it('persists default page preferences in settings and inherits them in createDocFromTemplate and createDocFromImport', async () => {
    await ensureSeeded();
    const tpl = await getTemplate('tpl-rent-hi');
    expect(tpl).toBeDefined();
    if (!tpl) return;

    const updated = await updateSettings({
      numbering: 'devanagari',
      defaultPageMarginsMm: { top: 25, right: 15, bottom: 25, left: 15 },
      defaultFontSizePt: 14,
      defaultStampPaperTopGapMm: 40,
    });

    expect(updated.defaultPageMarginsMm).toEqual({ top: 25, right: 15, bottom: 25, left: 15 });
    expect(updated.defaultFontSizePt).toBe(14);
    expect(updated.defaultStampPaperTopGapMm).toBe(40);

    const resolved = resolveDefaultPageSettings(updated);
    expect(resolved.marginMm).toEqual({ top: 25, right: 15, bottom: 25, left: 15 });
    expect(resolved.fontSizePt).toBe(14);
    expect(resolved.stampPaperTopGapMm).toBe(40);
    expect(resolved.numbering).toBe('devanagari');

    const tplDoc = await createDocFromTemplate(tpl, 'किरायानामा – डिफ़ॉल्ट पेज');
    expect(tplDoc.pageSettings.marginMm).toEqual({ top: 25, right: 15, bottom: 25, left: 15 });
    expect(tplDoc.pageSettings.fontSizePt).toBe(14);
    expect(tplDoc.pageSettings.stampPaperTopGapMm).toBe(40);
    expect(tplDoc.pageSettings.numbering).toBe('devanagari');

    const { doc: importedDoc } = await createDocFromImport({
      title: 'किरायानामा – इम्पोर्ट डिफ़ॉल्ट',
      type: 'rent',
      lang: 'hi',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'नमूना' }] }] },
      fields: [],
      originalFile: {
        id: 'orig-default-test',
        name: 'sample.txt',
        mime: 'text/plain',
        size: 6,
        blob: new Blob(['sample'], { type: 'text/plain' }),
        kind: 'original',
        createdAt: Date.now(),
      },
    });
    expect(importedDoc.pageSettings.marginMm).toEqual({ top: 25, right: 15, bottom: 25, left: 15 });
    expect(importedDoc.pageSettings.fontSizePt).toBe(14);
    expect(importedDoc.pageSettings.stampPaperTopGapMm).toBe(40);
    expect(importedDoc.pageSettings.numbering).toBe('devanagari');

    // Explicit override takes precedence
    const overriddenDoc = await createDocFromTemplate(tpl, 'Override Doc', {
      pageSettings: {
        fontSizePt: 11,
        stampPaperTopGapMm: 0,
        numbering: 'latin',
      },
    });
    expect(overriddenDoc.pageSettings.fontSizePt).toBe(11);
    expect(overriddenDoc.pageSettings.stampPaperTopGapMm).toBe(0);
    expect(overriddenDoc.pageSettings.numbering).toBe('latin');
    expect(overriddenDoc.pageSettings.marginMm).toEqual({ top: 25, right: 15, bottom: 25, left: 15 });
  });
});
