import React, { useEffect, useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { ensureSeeded } from './db';
import { AppRoutes } from './routes';
import { useAppStore } from './store/useAppStore';
import { SkeletonCard } from './ui';

export const App: React.FC = () => {
  const initSettings = useAppStore((state) => state.initSettings);
  const [bootReady, setBootReady] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await ensureSeeded();
        if (active) {
          await initSettings();
        }
      } catch {
        if (active) {
          await initSettings().catch(() => undefined);
        }
      } finally {
        if (active) {
          setBootReady(true);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [initSettings]);

  if (!bootReady) {
    return (
      <div className="as-app-shell">
        <div className="as-page as-page--no-nav">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={4} />
        </div>
      </div>
    );
  }

  return (
    <BrowserRouter
      future={{
        v7_startTransition: true,
        v7_relativeSplatPath: true,
      }}
    >
      <AppRoutes />
    </BrowserRouter>
  );
};

export default App;
