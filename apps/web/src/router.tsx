import { createBrowserRouter, Navigate } from 'react-router';
import { Layout } from './components/Layout';
import { NotFoundPage } from './components/NotFoundPage';
import { PlaceholderPage } from './components/PlaceholderPage';
import { RequireAuth } from './components/RequireAuth';
import { navItems } from './lib/navigation';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { AccountPage } from './pages/verwaltung/AccountPage';
import { CategoriesPage } from './pages/verwaltung/CategoriesPage';
import { FeedsPage } from './pages/verwaltung/FeedsPage';
import { SettingsPage } from './pages/verwaltung/SettingsPage';
import { UsersPage } from './pages/verwaltung/UsersPage';
import { VerwaltungLayout } from './pages/verwaltung/VerwaltungLayout';

const placeholders = navItems.filter((item) => item.path !== '/' && item.path !== '/verwaltung');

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
              { path: 'nutzer', element: <UsersPage /> },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
