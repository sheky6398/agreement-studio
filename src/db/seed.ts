import { requestPersistentStorage } from '../lib/storage';
import type { Settings } from '../model/types';
import { BUILT_IN_TEMPLATES } from '../templates/builtInTemplates';
import { db } from './dexie';
import { getSettings } from './settings';

let inFlightSeed: Promise<Settings> | null = null;

/**
 * Idempotently seeds built-in templates and default settings, preserving user templates,
 * and requests persistent storage.
 */
export async function ensureSeeded(): Promise<Settings> {
  if (inFlightSeed) {
    return inFlightSeed;
  }

  inFlightSeed = (async (): Promise<Settings> => {
    await db.transaction('rw', db.templates, db.settings, async () => {
      await db.templates.bulkPut(BUILT_IN_TEMPLATES);
    });

    const settings = await getSettings();
    void requestPersistentStorage();
    return settings;
  })();

  try {
    return await inFlightSeed;
  } finally {
    inFlightSeed = null;
  }
}
