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
 * Hält eine offene Seite aktuell. Ein neuer Service Worker übernimmt sofort nach der
 * Installation (`skipWaiting`/`clientsClaim`); die offene Seite läuft aber mit dem alten Code
 * weiter. Hier wird regelmäßig und bei der Rückkehr zum Tab nach einer neuen Version gefragt
 * und die Seite zu einem unauffälligen Zeitpunkt neu geladen.
 */
export function startAppUpdates(onNavigate: (listener: () => void) => void): void {
  const scheduler = createUpdateScheduler({
    isHidden: () => document.visibilityState === 'hidden',
    isBusy,
    now: () => Date.now(),
  });
  const reload = () => window.location.reload();

  let registration: ServiceWorkerRegistration | undefined;
  let knownVersion: string | null = null;

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    // Ohne Steuerung beim Laden ist die erste Übernahme kein Update (erster Besuch).
    let controlled = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (controlled) scheduler.updateReady(reload);
      controlled = true;
    });
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        registration = reg;
      })
      .catch((error: unknown) => console.warn('Service Worker nicht registriert', error));
  }

  /** Ohne Service Worker (z. B. HTTP ohne TLS): Version des Servers vergleichen. */
  async function checkServerVersion() {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = (await res.json()) as { version: string };
    if (knownVersion === null) knownVersion = version;
    else if (version !== knownVersion) scheduler.updateReady(reload);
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
  check();
}
