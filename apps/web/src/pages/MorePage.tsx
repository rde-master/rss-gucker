import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { ThemeToggle } from '../components/ThemeToggle';
import { Card, PageHeader } from '../components/ui';
import { fetchHealth } from '../lib/api';
import { useLogout, useMe } from '../lib/queries';

const links = [
  { to: '/gefiltert', label: 'Gefiltert' },
  { to: '/statistik', label: 'Statistik' },
  { to: '/verwaltung/feeds', label: 'Feeds' },
  { to: '/verwaltung/kategorien', label: 'Kategorien' },
  { to: '/verwaltung/benachrichtigungen', label: 'Benachrichtigungen' },
  { to: '/verwaltung/widgets', label: 'Widgets' },
  { to: '/verwaltung/einstellungen', label: 'Einstellungen' },
  { to: '/verwaltung/konto', label: 'Konto' },
  { to: '/verwaltung/api', label: 'API & MCP' },
];

/** Menü für schmale Bildschirme: alles, was nicht in die untere Leiste passt. */
export function MorePage() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth });
  const all =
    me.data?.role === 'admin' ? [...links, { to: '/verwaltung/nutzer', label: 'Nutzer' }] : links;

  return (
    <section className="mx-auto max-w-xl space-y-5">
      <PageHeader title="Mehr" />
      <Card>
        <ul className="divide-y divide-stone-200 dark:divide-stone-800">
          {all.map((l) => (
            <li key={l.to}>
              <Link to={l.to} className="flex items-center justify-between px-4 py-3.5 font-medium">
                {l.label}
                <span aria-hidden="true" className="text-stone-400">
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <span className="text-sm font-medium">Farbthema</span>
        <ThemeToggle />
      </Card>
      <Card className="flex items-center justify-between gap-3 p-4">
        <span className="text-sm text-stone-600 dark:text-stone-400">
          Angemeldet als {me.data?.username}
        </span>
        <button
          type="button"
          onClick={() =>
            logout.mutate(undefined, { onSettled: () => navigate('/anmelden', { replace: true }) })
          }
          className="rounded-md px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
        >
          Abmelden
        </button>
      </Card>
      <p className="text-center text-xs text-stone-500">
        {health.data && `Version ${health.data.version}`}
      </p>
    </section>
  );
}
