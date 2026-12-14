import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';
import {
  createBlankTemplate,
  db,
  DEFAULT_SETTINGS,
  deleteTemplate,
  duplicateTemplate,
  ensureSeeded,
  getTemplate,
  listDocs,
  listTemplates,
  updateUserTemplate,
} from '../../src/db';
import { useAppStore } from '../../src/store/useAppStore';
import { useImportStore } from '../../src/store/useImportStore';

async function clearDb(): Promise<void> {
  await Promise.all([
    db.docs.clear(),
    db.versions.clear(),
    db.templates.clear(),
    db.files.clear(),
    db.settings.clear(),
  ]);
}

function resetApp(path = '/templates'): void {
  useAppStore.setState({
    settings: { ...DEFAULT_SETTINGS },
    settingsLoaded: true,
    toasts: [],
    installPrompt: null,
    needRefresh: false,
    offlineReady: false,
    updateSwCallback: null,
  });
  useImportStore.setState({ jobs: {} });
  window.history.replaceState({}, '', path);
}

describe('Custom template creation, editing, and sample property workflows', () => {
  beforeEach(async () => {
    await clearDb();
    await ensureSeeded();
    resetApp('/templates');
  });

  afterEach(() => {
    cleanup();
  });

  it('creates, updates, duplicates, syncs fields, and deletes custom templates while protecting built-ins', async () => {
    const blank = await createBlankTemplate({
      name: 'Society Parking NOC',
      type: 'other',
      lang: 'en',
      partyLabels: ['Society Secretary', 'Flat Owner'],
      clauseCount: 4,
    });

    expect(blank.builtIn).toBe(false);
    expect(blank.fields.map((f) => f.label)).toContain('First Party Name');
    expect(blank.content.content?.filter((n) => n.type === 'clause')).toHaveLength(4);

    const updated = await updateUserTemplate(blank.id, {
      name: 'Society Parking NOC v2',
      fields: [
        ...blank.fields,
        {
          id: 'f_slot',
          role: 'custom',
          label: 'Parking Slot No.',
          kind: 'text',
          value: '',
          confirmed: false,
        },
      ],
      content: {
        ...blank.content,
        content: [
          ...(blank.content.content ?? []),
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Slot: ' },
              {
                type: 'text',
                text: '________',
                marks: [{ type: 'field', attrs: { fieldId: 'f_slot', display: 'value' } }],
              },
            ],
          },
        ],
      },
    });

    expect(updated.name).toBe('Society Parking NOC v2');
    expect(updated.fields.some((f) => f.id === 'f_slot')).toBe(true);

    const copy = await duplicateTemplate('tpl-sale-en', 'Commercial Shop Sale Custom');
    expect(copy.builtIn).toBe(false);
    expect(copy.type).toBe('sale');
    expect(copy.name).toBe('Commercial Shop Sale Custom');

    await expect(
      updateUserTemplate('tpl-sale-en', { name: 'Should fail' })
    ).rejects.toThrow();

    await deleteTemplate(blank.id);
    expect(await getTemplate(blank.id)).toBeUndefined();
    await deleteTemplate('tpl-sale-en');
    expect(await getTemplate('tpl-sale-en')).toBeDefined();
  });

  it('supports Create Template sheet -> Blank custom template -> Template Editor -> insert field & save', async () => {
    render(<App />);

    expect(await screen.findByText('Agreement to Sell (English)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Create template' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    const nameInput = screen.getByLabelText(/Template name/i);
    fireEvent.change(nameInput, { target: { value: 'Broker Commission Confirmation' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create & edit template' }));

    await waitFor(() => {
      expect(window.location.pathname).toMatch(/^\/templates\/tpl-user-.*\/edit$/);
    });
    expect(await screen.findByText('Edit Template')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ Insert field/i }));
    const fieldLabelInput = await screen.findByLabelText(/Field label/i);
    fireEvent.change(fieldLabelInput, { target: { value: 'Brokerage Percentage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Insert at cursor' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '+ Brokerage Percentage' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save template' }));
    expect(await screen.findByText('Template saved')).toBeInTheDocument();

    const allTemplates = await listTemplates();
    const saved = allTemplates.find((tpl) => tpl.name === 'Broker Commission Confirmation');
    expect(saved).toBeDefined();
    expect(saved?.fields.some((f) => f.label === 'Brokerage Percentage')).toBe(true);
  });

  it('converts an imported sample DOCX file into a reusable template without leaving an extra document', async () => {
    const docxBytes = readFileSync(resolve(process.cwd(), 'tests/fixtures/sample-rent-hi.docx'));
    const file = new File([docxBytes], 'custom-indemnity.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    let navigatedTo = '';
    const jobId = useImportStore.getState().startImportJob(
      [file],
      (path) => {
        navigatedTo = path;
      },
      { target: 'template', templateName: 'Uploaded Sample Indemnity' }
    );

    expect(navigatedTo).toBe(`/import/${jobId}`);

    await waitFor(
      () => {
        const job = useImportStore.getState().jobs[jobId];
        if (job?.phase === 'error') {
          throw new Error(`Import job failed: ${job.errorCode} ${job.error}`);
        }
        expect(job?.phase).toBe('done');
        expect(job?.templateId).toBeDefined();
      },
      { timeout: 10000 }
    );

    const job = useImportStore.getState().jobs[jobId]!;
    const tpl = await getTemplate(job.templateId!);
    expect(tpl).toBeDefined();
    expect(tpl?.builtIn).toBe(false);
    expect(tpl?.name).toBe('Uploaded Sample Indemnity');

    // Temporary document used for extraction should be cleaned up
    const docs = await listDocs();
    expect(docs).toHaveLength(0);
    await act(async () => {
      useImportStore.getState().clearJob(jobId);
    });
  }, 15000);
});
