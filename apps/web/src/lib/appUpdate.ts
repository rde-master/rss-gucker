import { createUpdateScheduler } from './updateScheduler';

/** Wie oft eine offene Seite nach einer neuen Version fragt. */
const CHECK_INTERVAL_MS = 5 * 60_000;

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'range']);

/** Offener Dialog (Artikel-Popup, Bearbeiten …) oder angefangene Eingabe. */
function isBusy(): boolean {
  if (document.querySelector('dialog[open]')) return true;
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return el.value !== '';
  if (el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type)) return el.value !== '';
  return false;
}

/**
 * Hält eine offene Seite aktuell. Der Service Worker installiert neue Versionen im
 * Hintergrund; ohne Eingriff bliebe er wartend, bis alle Tabs geschlossen sind. Hier wird
 * regelmäßig und bei der Rückkehr zum Tab nachgefragt und die neue Version zu einem
 * unauffälligen Zeitpunkt aktiviert (Seite lädt neu).
 */
export function startAppUpdates(onNavigate: (listener: () => void) => void): void {
  const scheduler = createUpdateScheduler({
    isHidden: () => document.visibilityState === 'hidden',
    isBusy,
    now: () => Date.now(),
  });

  let registration: ServiceWorkerRegistration | undefined;
  let knownVersion: string | null = null;

  /** Wartenden Worker aktivieren; sobald er die Seite übernimmt, neu laden. */
  const activate = () => {
    const waiting = registration?.waiting;
    if (!waiting) return window.location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), {
      once: true,
    });
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  /** Neuer Worker ist installiert und wartet – nur ein Update, wenn schon einer die Seite steuert. */
  const onWaiting = () => {
    if (navigator.serviceWorker.controller) scheduler.updateReady(activate);
  };

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        registration = reg;
        if (reg.waiting) onWaiting();
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed') onWaiting();
          });
        });
      })
      .catch((error: unknown) => console.warn('Service Worker nicht registriert', error));
  }

  /** Ohne Service Worker (z. B. HTTP im Heimnetz): Version des Servers vergleichen. */
  async function checkServerVersion() {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = (await res.json()) as { version: string };
    if (knownVersion === null) knownVersion = version;
    else if (version !== knownVersion) scheduler.updateReady(() => window.location.reload());
  }

  const check = () => {
    if (!navigator.onLine || scheduler.pending) return;
    const pending = registration ? registration.update() : checkServerVersion();
    pending.catch(() => {
      /* nächster Versuch beim nächsten Anlass */
    });
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      scheduler.hidden();
    } else {
      scheduler.visible();
      check();
    }
  });
  window.addEventListener('online', check);
  setInterval(check, CHECK_INTERVAL_MS);
  onNavigate(() => scheduler.navigated());
  if (!registration) check();
}
