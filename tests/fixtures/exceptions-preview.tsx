// Visual fixture only, excluded from the production router and bundle.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/archivo/400.css';
import '@fontsource/archivo/500.css';
import '@fontsource/archivo/600.css';
import '@fontsource/archivo/700.css';
import '../../src/styles/globals.css';
import viMessages from '../../messages/vi.json';
import enMessages from '../../messages/en.json';
import ExceptionsPage from '../../src/pages/workspace/ExceptionsPage';
import { useAuthStore } from '../../src/stores/authStore';
import { useLocaleStore } from '../../src/stores/localeStore';

const params = new URLSearchParams(location.search);
const roleParam = params.get('role');
const langParam = params.get('lang') === 'en' ? 'en' : 'vi';
const roleName =
  roleParam === 'manager'
    ? 'WAREHOUSE_MANAGER'
    : roleParam === 'admin'
      ? 'ORCA_ADMIN'
      : 'OPS_DISPATCHER';

useLocaleStore.getState().setLocale(langParam);

useAuthStore.getState().setSession({
  accessToken: `preview-${roleName.toLowerCase()}`,
  expiresIn: 3600,
  user: {
    userId: '00000000-0000-4000-8000-000000000002',
    tenantId: '00000000-0000-4000-8000-000000000003',
    email: 'preview@example.test',
    fullName: 'Synthetic operator',
    actorScope: 'PLATFORM',
    serviceStatus: 'ACTIVE',
    roles: [roleName],
    warehouseIds: ['00000000-0000-4000-8000-000000000010'],
    permissions: [],
  },
});

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <NextIntlClientProvider
        locale={langParam}
        messages={langParam === 'en' ? enMessages : viMessages}
      >
        <main className="min-h-screen bg-[var(--sc-bg-primary)] p-6 text-[var(--sc-text-primary)]">
          <p className="mb-4 text-sm text-[var(--sc-text-secondary)]">
            Preview riêng • dữ liệu synthetic • {roleName} • {langParam}
          </p>
          <ExceptionsPage />
        </main>
      </NextIntlClientProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
