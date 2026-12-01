import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { Spinner } from './ui';

/** Leitet nicht angemeldete Besucher zur Anmeldung und übernimmt das gespeicherte Thema. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();
  const { setTheme } = useTheme();
  const serverTheme = me.data?.settings.theme;

  useEffect(() => {
    if (serverTheme) setTheme(serverTheme);
  }, [serverTheme, setTheme]);

  if (me.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-stone-500">
        <Spinner />
      </div>
    );
  }
  if (!me.data) {
    const next = location.pathname + location.search;
    return (
      <Navigate
        to={next === '/' ? '/anmelden' : `/anmelden?weiter=${encodeURIComponent(next)}`}
        replace
      />
    );
  }
  return <Outlet />;
}
