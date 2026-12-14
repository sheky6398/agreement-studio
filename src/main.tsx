import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles/fonts.css';
import './ui';
import './features/features.css';
import App from './App';
import { translate } from './i18n';
import {
  useAppStore,
  type BeforeInstallPromptEvent,
  type UpdateSwCallback,
} from './store/useAppStore';

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    useAppStore.getState().setInstallPrompt(event as BeforeInstallPromptEvent);
  });

  window.addEventListener('appinstalled', () => {
    useAppStore.getState().setInstallPrompt(null);
  });
}

let updateSW: UpdateSwCallback | undefined;
updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    const store = useAppStore.getState();
    const lang = store.settings.appLanguage;
    store.setPwaStatus({
      needRefresh: true,
      updateSwCallback: updateSW ?? null,
    });
    store.addToast({
      id: 'pwa-update-available',
      message: translate(lang, 'dashboard.updateAvailable'),
      tone: 'info',
      durationMs: 0,
      actionLabel: translate(lang, 'common.refresh'),
      onAction: () => {
        void useAppStore.getState().triggerPwaUpdate();
      },
    });
  },
  onOfflineReady() {
    const store = useAppStore.getState();
    const lang = store.settings.appLanguage;
    store.setPwaStatus({ offlineReady: true });
    store.addToast({
      id: 'pwa-offline-ready',
      message: translate(lang, 'dashboard.offlineReady'),
      tone: 'success',
    });
  },
});

const rootElement = document.getElementById('root');
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
