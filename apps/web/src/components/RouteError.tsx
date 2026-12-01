import { useEffect } from 'react';
import { isRouteErrorResponse, useRouteError } from 'react-router';
import { Button } from './ui';

import { RELOAD_KEY } from '../lib/chunkReload';

/** Nachgeladene Datei fehlt – meist, weil inzwischen eine neue Version läuft. */
function isChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(
    message,
  );
}

/** Fehlerseite für die Navigation (statt einer leeren Seite). */
export function RouteError() {
  const error = useRouteError();
  const chunk = isChunkError(error);

  useEffect(() => {
    if (!chunk) return;
    // Einmal automatisch neu laden, um die neue Version zu holen.
    try {
      if (!sessionStorage.getItem(RELOAD_KEY)) {
        sessionStorage.setItem(RELOAD_KEY, '1');
        window.location.reload();
      }
    } catch {
      /* ohne Speicher kein automatischer Versuch */
    }
  }, [chunk]);

  const status = isRouteErrorResponse(error) ? error.status : null;
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div role="alert" className="max-w-md space-y-4 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">
          {chunk
            ? 'Neue Version verfügbar'
            : status === 404
              ? 'Seite nicht gefunden'
              : 'Etwas ist schiefgelaufen'}
        </h1>
        <p className="text-stone-600 dark:text-stone-400">
          {chunk
            ? 'RSS Gucker wurde aktualisiert. Bitte die Seite neu laden.'
            : 'Die Seite konnte nicht angezeigt werden. Ein Neuladen hilft oft; sonst bitte später erneut versuchen.'}
        </p>
        <div className="flex justify-center gap-2">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Neu laden
          </Button>
          <Button onClick={() => window.location.assign('/')}>Zur Übersicht</Button>
        </div>
      </div>
    </main>
  );
}
