import Dexie, { type Table } from 'dexie';
import type { AgreementDoc, Settings, StoredFile, Template, Version } from '../model/types';

export interface SettingsRecord extends Settings {
  id: 'app';
}

export class AgreementStudioDB extends Dexie {
  docs!: Table<AgreementDoc, string>;
  versions!: Table<Version, string>;
  files!: Table<StoredFile, string>;
  templates!: Table<Template, string>;
  settings!: Table<SettingsRecord, string>;

  constructor(name = 'AgreementStudioDB') {
    super(name);
    this.version(1).stores({
      docs: 'id, status, type, updatedAt, createdAt',
      versions: 'id, docId, number, createdAt',
      files: 'id, kind, createdAt',
      templates: 'id, type, lang, builtIn',
      settings: 'id',
    });
  }
}

export const db = new AgreementStudioDB();
