import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { DEFAULT_SETTINGS, getSettings, saveUserWord, updateSettings } from '../db/settings';
import type { AppToast, Settings } from '../model/types';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type UpdateSwCallback = (reloadPage?: boolean) => Promise<void> | void;

export type ToastInput = Omit<AppToast, 'id'> & { id?: string };

export interface AppStoreState {
  settings: Settings;
  settingsLoaded: boolean;
  toasts: AppToast[];
  installPrompt: BeforeInstallPromptEvent | null;
  needRefresh: boolean;
  offlineReady: boolean;
  updateSwCallback: UpdateSwCallback | null;

  initSettings: () => Promise<Settings>;
  updateAppSettings: (patch: Partial<Settings>) => Promise<Settings>;
  learnUserWord: (roman: string, devanagari: string) => Promise<Settings>;
  addToast: (toast: ToastInput) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
  setInstallPrompt: (event: BeforeInstallPromptEvent | null) => void;
  setPwaStatus: (status: {
    needRefresh?: boolean;
    offlineReady?: boolean;
    updateSwCallback?: UpdateSwCallback | null;
  }) => void;
  triggerPwaUpdate: () => Promise<void>;
}

function syncDocumentLang(lang: Settings['appLanguage']): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  settingsLoaded: false,
  toasts: [],
  installPrompt: null,
  needRefresh: false,
  offlineReady: false,
  updateSwCallback: null,

  initSettings: async (): Promise<Settings> => {
    const loaded = await getSettings();
    syncDocumentLang(loaded.appLanguage);
    set({ settings: loaded, settingsLoaded: true });
    return loaded;
  },

  updateAppSettings: async (patch: Partial<Settings>): Promise<Settings> => {
    const updated = await updateSettings(patch);
    syncDocumentLang(updated.appLanguage);
    set({ settings: updated, settingsLoaded: true });
    return updated;
  },

  learnUserWord: async (roman: string, devanagari: string): Promise<Settings> => {
    const updated = await saveUserWord(roman, devanagari);
    syncDocumentLang(updated.appLanguage);
    set({ settings: updated, settingsLoaded: true });
    return updated;
  },

  addToast: (toast: ToastInput): string => {
    const id = toast.id ?? nanoid();
    const nextToast: AppToast = {
      ...toast,
      id,
      tone: toast.tone ?? 'info',
    };
    set((state) => ({
      toasts: [...state.toasts.filter((t) => t.id !== id), nextToast],
    }));
    return id;
  },

  dismissToast: (id: string): void => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  clearToasts: (): void => {
    set({ toasts: [] });
  },

  setInstallPrompt: (event: BeforeInstallPromptEvent | null): void => {
    set({ installPrompt: event });
  },

  setPwaStatus: (status): void => {
    set((state) => ({
      needRefresh: status.needRefresh ?? state.needRefresh,
      offlineReady: status.offlineReady ?? state.offlineReady,
      updateSwCallback:
        status.updateSwCallback !== undefined
          ? status.updateSwCallback
          : state.updateSwCallback,
    }));
  },

  triggerPwaUpdate: async (): Promise<void> => {
    const cb = get().updateSwCallback;
    if (cb) {
      await cb(true);
    }
    set({ needRefresh: false });
  },
}));
