import { createBrowserRouter, Navigate } from 'react-router';
import { Layout } from './components/Layout';
import { NotFoundPage } from './components/NotFoundPage';
import { PlaceholderPage } from './components/PlaceholderPage';
import { RequireAuth } from './components/RequireAuth';
import { navItems } from './lib/navigation';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { LaterPage } from './pages/LaterPage';
import { ReadPage } from './pages/ReadPage';
import { SearchPage } from './pages/SearchPage';
import { SeenPage } from './pages/SeenPage';
import { AccountPage } from './pages/verwaltung/AccountPage';
import { ApiPage } from './pages/verwaltung/ApiPage';
import { CategoriesPage } from './pages/verwaltung/CategoriesPage';
import { FeedsPage } from './pages/verwaltung/FeedsPage';
import { SettingsPage } from './pages/verwaltung/SettingsPage';
import { UsersPage } from './pages/verwaltung/UsersPage';
import { VerwaltungLayout } from './pages/verwaltung/VerwaltungLayout';

const realPages = new Set(['/', '/gesehen', '/gelesen', '/spaeter', '/suche', '/verwaltung']);
const placeholders = navItems.filter((item) => !realPages.has(item.path));

export const router = createBrowserRouter([
  { path: '/anmelden', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: 'gesehen', element: <SeenPage /> },
          { path: 'gelesen', element: <ReadPage /> },
          { path: 'spaeter', element: <LaterPage /> },
          { path: 'suche', element: <SearchPage /> },
          ...placeholders.map((item) => ({
            path: item.path.slice(1),
            element: <PlaceholderPage item={item} />,
          })),
          {
            path: 'verwaltung',
            element: <VerwaltungLayout />,
            children: [
              { index: true, element: <Navigate to="feeds" replace /> },
              { path: 'feeds', element: <FeedsPage /> },
              { path: 'kategorien', element: <CategoriesPage /> },
              { path: 'einstellungen', element: <SettingsPage /> },
              { path: 'konto', element: <AccountPage /> },
              { path: 'api', element: <ApiPage /> },
              { path: 'nutzer', element: <UsersPage /> },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
