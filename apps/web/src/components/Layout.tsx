import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { fetchHealth } from '../lib/api';
import { navItems } from '../lib/navigation';
import { useEntryCounts, useLogout, useMe } from '../lib/queries';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

function UserMenu() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  if (!me.data) return null;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="hidden text-stone-600 sm:inline dark:text-stone-400">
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

function navClass({ isActive }: { isActive: boolean }): string {
  const base =
    'block whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-500';
  return isActive
    ? `${base} bg-brand-600/10 text-brand-700 dark:bg-brand-500/15 dark:text-brand-500`
    : `${base} text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100`;
}

export function Layout() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth });
  const counts = useEntryCounts();

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="border-b border-stone-200 bg-white md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 md:flex-col md:border-r md:border-b-0 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-5 md:py-5">
          <NavLink to="/" className="flex items-center gap-2.5" aria-label="RSS Gucker – Übersicht">
            <Logo className="size-8" />
            <span className="text-lg font-semibold tracking-tight">RSS Gucker</span>
          </NavLink>
          <div className="flex items-center gap-2 md:hidden">
            <UserMenu />
          </div>
        </div>
        <nav aria-label="Hauptnavigation" className="overflow-x-auto px-2 pb-2 md:flex-1 md:px-3">
          <ul className="flex gap-1 md:flex-col">
            {navItems.map((item) => (
              <li key={item.path}>
                <NavLink to={item.path} end={item.path === '/'} className={navClass}>
                  <span className="flex items-center justify-between gap-2">
                    {item.label}
                    {item.path === '/' && !!counts.data?.unread && (
                      <span
                        className="rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white tabular-nums"
                        aria-label={`${counts.data.unread} ungelesen`}
                      >
                        {counts.data.unread}
                      </span>
                    )}
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="hidden px-5 py-4 text-xs text-stone-500 md:block dark:text-stone-500">
          {health.data
            ? `Version ${health.data.version}`
            : health.isError
              ? 'Server nicht erreichbar'
              : '…'}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 hidden items-center justify-end gap-4 border-b border-stone-200 bg-stone-50/80 px-6 py-3 backdrop-blur md:flex dark:border-stone-800 dark:bg-stone-950/80">
          <ThemeToggle />
          <UserMenu />
        </header>
        <main className="flex-1 px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
