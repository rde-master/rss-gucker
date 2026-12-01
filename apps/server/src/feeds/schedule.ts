const MINUTE = 60_000;
/** Obergrenze für die verlängerte Wartezeit nach Fehlern. */
export const MAX_BACKOFF_MS = 24 * 60 * MINUTE;

/**
 * Nächster Abrufzeitpunkt. Nach Fehlern verdoppelt sich die Wartezeit je Fehler
 * (höchstens 24 Stunden); ein Retry-After des Servers wird respektiert.
 */
export function computeNextFetch(
  now: Date,
  intervalMinutes: number,
  errorCount: number,
  retryAfterMs?: number,
): Date {
  const base = intervalMinutes * MINUTE;
  let delay =
    errorCount > 0 ? Math.min(base * 2 ** errorCount, Math.max(MAX_BACKOFF_MS, base)) : base;
  if (retryAfterMs && retryAfterMs > delay) delay = Math.min(retryAfterMs, MAX_BACKOFF_MS);
  return new Date(now.getTime() + delay);
}

/** Retry-After als Sekunden oder HTTP-Datum. */
export function parseRetryAfter(value: string | null, now: Date): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now.getTime());
}
