import { NavLink, Outlet } from 'react-router';
import { useMe } from '../../lib/queries';

const tabs = [
  { to: 'feeds', label: 'Feeds' },
  { to: 'kategorien', label: 'Kategorien' },
  { to: 'benachrichtigungen', label: 'Benachrichtigungen' },
  { to: 'widgets', label: 'Widgets' },
  { to: 'einstellungen', label: 'Einstellungen' },
  { to: 'konto', label: 'Konto' },
  { to: 'api', label: 'API & MCP' },
  { to: 'changelog', label: 'Changelog' },
];

export function VerwaltungLayout() {
  const me = useMe();
  const all = me.data?.role === 'admin' ? [...tabs, { to: 'nutzer', label: 'Nutzer' }] : tabs;
  return (
    <div className="mx-auto max-w-5xl">
      <nav
        aria-label="Verwaltung"
        className="mb-6 overflow-x-auto border-b border-stone-200 dark:border-stone-800"
      >
        <ul className="flex gap-1">
          {all.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                className={({ isActive }) =>
                  `-mb-px block whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'border-brand-600 text-brand-700 dark:border-brand-500 dark:text-brand-500'
                      : 'border-transparent text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
                  }`
                }
              >
                {tab.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Outlet />
    </div>
  );
}
