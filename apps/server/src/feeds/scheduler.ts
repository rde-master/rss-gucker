import { and, asc, eq, isNull, lte, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { deleteExpiredSessions } from '../auth/sessions.js';
import type { Db } from '../db/client.js';
import { feeds, users } from '../db/schema.js';
import type { HttpClient } from '../net/http-client.js';
import { fetchFeed, type NewEntriesHook } from './fetcher.js';

const TICK_MS = 30_000;
const CLEANUP_MS = 60 * 60_000;

/**
 * Ruft fällige Feeds ab. Läuft im Serverprozess, prüft alle 30 Sekunden und
 * begrenzt die Zahl gleichzeitiger Abrufe. Pausierte Feeds und gesperrte
 * Nutzer werden übersprungen.
 */
export class Scheduler {
  private timer: NodeJS.Timeout | undefined;
  private readonly running = new Set<number>();
  private ticking: Promise<void> | undefined;
  private lastCleanup = 0;
  private stopped = false;

  constructor(
    private readonly db: Db,
    private readonly http: HttpClient,
    private readonly log: FastifyBaseLogger,
    private readonly concurrency: number,
    /** Stündliche Wartung (Bereinigungslauf). */
    private readonly maintenance?: () => Promise<void>,
    private readonly hooks: { onNewEntries?: NewEntriesHook; afterTick?: () => Promise<void> } = {},
  ) {}

  start(): void {
    this.stopped = false;
    const loop = () => {
      if (this.stopped) return;
      this.ticking = this.tick()
        .then(() => undefined)
        .catch((error: unknown) =>
          this.log.error({ err: error }, 'Scheduler-Durchlauf fehlgeschlagen'),
        )
        .finally(() => {
          if (!this.stopped) this.timer = setTimeout(loop, TICK_MS);
        });
    };
    loop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.ticking;
  }

  dueFeeds(now = new Date(), limit = 100): number[] {
    return this.db
      .select({ id: feeds.id })
      .from(feeds)
      .innerJoin(users, eq(users.id, feeds.userId))
      .where(
        and(
          eq(feeds.paused, false),
          eq(users.disabled, false),
          or(isNull(feeds.nextFetchAt), lte(feeds.nextFetchAt, now)),
        ),
      )
      .orderBy(asc(feeds.nextFetchAt))
      .limit(limit)
      .all()
      .map((r) => r.id)
      .filter((id) => !this.running.has(id));
  }

  /** Arbeitet alle fälligen Feeds ab (mit begrenzter Parallelität). */
  async tick(now = new Date()): Promise<number> {
    if (now.getTime() - this.lastCleanup > CLEANUP_MS) {
      this.lastCleanup = now.getTime();
      const removed = deleteExpiredSessions(this.db, now);
      if (removed > 0) this.log.debug({ removed }, 'Abgelaufene Sitzungen entfernt');
      try {
        await this.maintenance?.();
      } catch (error) {
        this.log.error({ err: error }, 'Bereinigung fehlgeschlagen');
      }
    }

    const queue = this.dueFeeds(now);
    let done = 0;
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined && !this.stopped; id = queue.shift()) {
        this.running.add(id);
        try {
          const outcome = await fetchFeed(this.db, this.http, id, this.hooks.onNewEntries);
          if (!outcome.ok)
            this.log.info({ feedId: id, error: outcome.error }, 'Feed-Abruf fehlgeschlagen');
        } catch (error) {
          this.log.error({ err: error, feedId: id }, 'Feed-Abruf abgebrochen');
        } finally {
          this.running.delete(id);
          done++;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, queue.length) }, worker));
    // Treffer dieses Abruflaufs gebündelt melden.
    if (done > 0) {
      try {
        await this.hooks.afterTick?.();
      } catch (error) {
        this.log.error({ err: error }, 'Benachrichtigungen fehlgeschlagen');
      }
    }
    return done;
  }
}
