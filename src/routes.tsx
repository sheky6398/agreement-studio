import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './features/features.css';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { DocScreen } from './features/doc/DocScreen';
import { DocumentsPage } from './features/documents/DocumentsPage';
import { PdfReadyPage, PdfTestPage } from './features/pdf';
import { SettingsPage } from './features/settings/SettingsPage';
import { TemplateEditorPage } from './features/templates/TemplateEditorPage';
import { TemplatesPage } from './features/templates/TemplatesPage';
import { ProcessingPage } from './features/upload';
import { VersionsPage } from './features/versions';
import { BottomNav, ToastContainer } from './ui';

const BOTTOM_NAV_ROUTES = new Set(['/', '/documents', '/templates', '/settings']);

function normalizePath(pathname: string): string {
  if (pathname.length > 1) {
    return pathname.replace(/\/+$/, '');
  }
  return pathname;
}

export function isBottomNavRoute(pathname: string): boolean {
  return BOTTOM_NAV_ROUTES.has(normalizePath(pathname));
}

export const AppRoutes: React.FC = () => {
  const location = useLocation();
  const normalizedPath = normalizePath(location.pathname);
  const showBottomNav = isBottomNavRoute(normalizedPath);
  const hasDocTabBar = normalizedPath.startsWith('/doc/');

  return (
    <div className="as-app-shell">
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/templates" element={<TemplatesPage />} />
        <Route path="/templates/:id/edit" element={<TemplateEditorPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/dev/pdf-test" element={<PdfTestPage />} />
        <Route path="/doc/:id" element={<DocScreen />} />
        <Route path="/doc/:id/pdf" element={<PdfReadyPage />} />
        <Route path="/doc/:id/versions" element={<VersionsPage />} />
        <Route path="/import/:jobId" element={<ProcessingPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {showBottomNav ? <BottomNav /> : null}
      <ToastContainer hasBottomNav={showBottomNav || hasDocTabBar} />
    </div>
  );
};
