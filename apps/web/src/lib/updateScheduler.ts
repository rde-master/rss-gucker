/** Umgebung, die der Planer abfragt (im Browser: Dokument und Uhr). */
export interface UpdateEnv {
  /** Tab im Hintergrund. */
  isHidden(): boolean;
  /** Nutzer ist mitten in etwas (offener Dialog, Eingabe), das ein Neuladen zerstören würde. */
  isBusy(): boolean;
  now(): number;
}

/** So lange nach dem Öffnen oder der Rückkehr zum Tab gilt Neuladen noch als unauffällig. */
export const RETURN_WINDOW_MS = 15_000;

/**
 * Entscheidet, wann eine bereitliegende neue Version eingespielt wird: nicht mitten im Lesen,
 * sondern im Hintergrund, direkt nach der Rückkehr zum Tab oder beim Wechsel der Ansicht –
 * und nie, solange ein Dialog offen ist oder eine Eingabe läuft.
 */
export function createUpdateScheduler(env: UpdateEnv) {
  let apply: (() => void) | null = null;
  let visibleSince = env.now();

  const tryApply = () => {
    if (!apply || env.isBusy()) return;
    const run = apply;
    apply = null;
    run();
  };

  return {
    get pending() {
      return apply !== null;
    },
    /** Neue Version liegt bereit; `run` spielt sie ein (lädt die Seite neu). */
    updateReady(run: () => void) {
      apply = run;
      if (env.isHidden() || env.now() - visibleSince < RETURN_WINDOW_MS) tryApply();
    },
    hidden: tryApply,
    visible() {
      visibleSince = env.now();
      tryApply();
    },
    navigated: tryApply,
  };
}

export type UpdateScheduler = ReturnType<typeof createUpdateScheduler>;
