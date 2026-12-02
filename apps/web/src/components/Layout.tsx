import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { fetchHealth } from '../lib/api';
import { navItems } from '../lib/navigation';
import { useEntryCounts, useLogout, useMe } from '../lib/queries';
import { Logo } from './Logo';
import { OfflineBanner } from './OfflineBanner';
import { BookmarkNavIcon, CheckIcon, EyeIcon, InboxIcon, MenuIcon, SearchIcon } from './NavIcons';
import { ThemeToggle } from './ThemeToggle';
import { WhatsNewDialog } from './releaseNotes/WhatsNewDialog';

function UserMenu() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  if (!me.data) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-stone-600 dark:text-stone-400">
        {me.data.username}
        {me.data.role === 'admin' && <span className="ml-1 text-xs text-stone-400">(Admin)</span>}
      </span>
      <button
        type="button"
        onClick={() =>
          logout.mutate(undefined, { onSettled: () => navigate('/anmelden', { replace: true }) })
        }
        className="rounded-md px-2 py-1 font-medium text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
      >
        Abmelden
      </button>
    </div>
  );
}

function UnreadBadge({ className = '' }: { className?: string }) {
  const counts = useEntryCounts();
  const n = counts.data?.unread;
  if (!n) return null;
  return (
    <span
      className={`rounded-full bg-brand-700 px-1.5 text-[11px] leading-4 font-semibold text-white tabular-nums ${className}`}
      aria-label={`${n} ungelesen`}
    >
      {n > 999 ? '999+' : n}
    </span>
  );
}

/** „Später lesen“: Anzahl vorgemerkter Artikel, davon ungelesene im Markenfarben-Badge. */
function ReadLaterBadge() {
  const counts = useEntryCounts();
  const later = counts.data?.readLater;
  if (!later?.total) return null;
  const fmt = (n: number) => (n > 999 ? '999+' : n);
  return (
    <span className="flex items-center gap-1.5">
      <span className="sr-only">
        {later.total} Artikel, davon {later.unread} ungelesen
      </span>
      <span
        aria-hidden="true"
        title={`${later.total} vorgemerkt`}
        className="text-[11px] leading-4 font-semibold text-stone-500 tabular-nums dark:text-stone-400"
      >
        {fmt(later.total)}
      </span>
      {later.unread > 0 && (
        <span
          aria-hidden="true"
          title={`${later.unread} ungelesen`}
          className="rounded-full bg-brand-700 px-1.5 text-[11px] leading-4 font-semibold text-white tabular-nums"
        >
          {fmt(later.unread)}
        </span>
      )}
    </span>
  );
}

/** „Gefiltert“: Anzahl ausgeblendeter Einträge (dezent, kein Handlungsbedarf). */
function FilteredBadge() {
  const counts = useEntryCounts();
  const n = counts.data?.filtered;
  if (!n) return null;
  return (
    <span
      aria-label={`${n} gefiltert`}
      className="text-[11px] leading-4 font-semibold text-stone-500 tabular-nums dark:text-stone-400"
    >
      {n > 999 ? '999+' : n}
    </span>
  );
}

function navClass({ isActive }: { isActive: boolean }): string {
  const base =
    'block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-500';
  return isActive
    ? `${base} bg-brand-600/10 text-brand-700 dark:bg-brand-500/15 dark:text-brand-500`
    : `${base} text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100`;
}

const tabs: { path: string; label: string; icon: (props: { className?: string }) => ReactNode }[] =
  [
    { path: '/', label: 'Übersicht', icon: InboxIcon },
    { path: '/gesehen', label: 'Gesehen', icon: EyeIcon },
    { path: '/gelesen', label: 'Gelesen', icon: CheckIcon },
    { path: '/spaeter', label: 'Später lesen', icon: BookmarkNavIcon },
    { path: '/suche', label: 'Suche', icon: SearchIcon },
  ];

/** Untere Navigationsleiste für schmale Bildschirme (PWA). */
function TabBar() {
  return (
    <nav
      aria-label="Hauptnavigation"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-stone-800 dark:bg-stone-900/95"
    >
      <ul className="grid grid-cols-5">
        {tabs.map(({ path, label, icon: Icon }) => (
          <li key={path}>
            <NavLink
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                `relative flex flex-col items-center gap-0.5 px-1 pt-2 pb-1.5 text-[10.5px] font-medium ${
                  isActive
                    ? 'text-brand-700 dark:text-brand-500'
                    : 'text-stone-500 dark:text-stone-400'
                }`
              }
            >
              <Icon className="size-6" />
              <span className="whitespace-nowrap">{label}</span>
              {path === '/' && <UnreadBadge className="absolute top-1 left-1/2 ml-2" />}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Layout() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth });

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      {/* Desktop: Seitenleiste */}
      <aside className="hidden border-r border-stone-200 bg-white md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 md:flex-col dark:border-stone-800 dark:bg-stone-900">
        <div className="px-5 py-5">
          <NavLink to="/" className="flex items-center gap-2.5" aria-label="RSS Gucker – Übersicht">
            <Logo className="size-8" />
            <span className="text-lg font-semibold tracking-tight">RSS Gucker</span>
          </NavLink>
        </div>
        <nav aria-label="Hauptnavigation" className="flex-1 px-3">
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => (
              <li key={item.path}>
                <NavLink to={item.path} end={item.path === '/'} className={navClass}>
                  <span className="flex items-center justify-between gap-2">
                    {item.label}
                    {item.path === '/' && <UnreadBadge />}
                    {item.path === '/spaeter' && <ReadLaterBadge />}
                    {item.path === '/gefiltert' && <FilteredBadge />}
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="px-5 py-4 text-xs text-stone-500">
          {health.data ? (
            <Link to="/verwaltung/changelog" className="hover:underline" title="Changelog">
              Version {health.data.version}
            </Link>
          ) : health.isError ? (
            'Server nicht erreichbar'
          ) : (
            '…'
          )}
        </div>
      </aside>

      {/* Mobil: kompakte Kopfzeile */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-stone-200 bg-white/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden dark:border-stone-800 dark:bg-stone-900/95">
        <NavLink to="/" className="flex items-center gap-2" aria-label="RSS Gucker – Übersicht">
          <Logo className="size-7" />
          <span className="font-semibold tracking-tight">RSS Gucker</span>
        </NavLink>
        <NavLink
          to="/mehr"
          aria-label="Mehr"
          className={({ isActive }) =>
            `-mr-2 rounded-lg p-2 ${isActive ? 'text-brand-700 dark:text-brand-500' : 'text-stone-600 dark:text-stone-300'}`
          }
        >
          <MenuIcon className="size-6" />
        </NavLink>
      </header>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 hidden h-14 items-center justify-end gap-4 border-b border-stone-200 bg-stone-50/80 px-6 backdrop-blur md:flex dark:border-stone-800 dark:bg-stone-950/80">
          <ThemeToggle />
          <UserMenu />
        </header>
        <OfflineBanner />
        <main className="flex-1 px-4 pt-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>
      <TabBar />
      <WhatsNewDialog />
    </div>
  );
}
