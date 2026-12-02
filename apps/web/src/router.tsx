import type { ComponentType } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { Layout } from './components/Layout';
import { NotFoundPage } from './components/NotFoundPage';
import { RequireAuth } from './components/RequireAuth';
import { RouteError } from './components/RouteError';
import { clearChunkReloadFlag } from './lib/chunkReload';
import { LaterPage } from './pages/LaterPage';
import { FilteredPage } from './pages/FilteredPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { ReadPage } from './pages/ReadPage';
import { SeenPage } from './pages/SeenPage';

/** Seite erst beim ersten Aufruf laden (eigene Datei im Build). */
function lazyPage<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return async () => {
    const module = await load();
    clearChunkReloadFlag();
    return { Component: module[name] };
  };
}

export const router = createBrowserRouter([
  { path: '/anmelden', element: <LoginPage />, errorElement: <RouteError /> },
  {
    element: <RequireAuth />,
    errorElement: <RouteError />,
    children: [
      {
        path: '/',
        element: <Layout />,
        children: [
          // Lese-Ansichten sofort, alles Übrige bei Bedarf
          { index: true, element: <OverviewPage /> },
          { path: 'gesehen', element: <SeenPage /> },
          { path: 'gelesen', element: <ReadPage /> },
          { path: 'spaeter', element: <LaterPage /> },
          { path: 'gefiltert', element: <FilteredPage /> },
          { path: 'suche', lazy: lazyPage(() => import('./pages/SearchPage'), 'SearchPage') },
          { path: 'mehr', lazy: lazyPage(() => import('./pages/MorePage'), 'MorePage') },
          { path: 'statistik', lazy: lazyPage(() => import('./pages/StatsPage'), 'StatsPage') },
          {
            path: 'verwaltung',
            lazy: lazyPage(() => import('./pages/verwaltung/VerwaltungLayout'), 'VerwaltungLayout'),
            children: [
              { index: true, element: <Navigate to="feeds" replace /> },
              {
                path: 'feeds',
                lazy: lazyPage(() => import('./pages/verwaltung/FeedsPage'), 'FeedsPage'),
              },
              {
                path: 'kategorien',
                lazy: lazyPage(() => import('./pages/verwaltung/CategoriesPage'), 'CategoriesPage'),
              },
              {
                path: 'benachrichtigungen',
                lazy: lazyPage(
                  () => import('./pages/verwaltung/NotificationsPage'),
                  'NotificationsPage',
                ),
              },
              {
                path: 'widgets',
                lazy: lazyPage(() => import('./pages/verwaltung/WidgetsPage'), 'WidgetsPage'),
              },
              {
                path: 'einstellungen',
                lazy: lazyPage(() => import('./pages/verwaltung/SettingsPage'), 'SettingsPage'),
              },
              {
                path: 'konto',
                lazy: lazyPage(() => import('./pages/verwaltung/AccountPage'), 'AccountPage'),
              },
              {
                path: 'api',
                lazy: lazyPage(() => import('./pages/verwaltung/ApiPage'), 'ApiPage'),
              },
              {
                path: 'changelog',
                lazy: lazyPage(() => import('./pages/verwaltung/ChangelogPage'), 'ChangelogPage'),
              },
              {
                path: 'nutzer',
                lazy: lazyPage(() => import('./pages/verwaltung/UsersPage'), 'UsersPage'),
              },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
