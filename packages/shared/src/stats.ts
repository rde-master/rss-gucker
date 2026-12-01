import { z } from 'zod';

export const statsQuerySchema = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

/** Ausgang der Einträge eines Zeitraums (nach Abrufdatum). */
export interface Outcome {
  read: number;
  seen: number;
  unseen: number;
}

export interface FeedStat extends Outcome {
  feedId: number;
  title: string;
  categoryId: number | null;
  categoryName: string;
  color: string;
  fetched: number;
  /** Anteil gelesen an allen abgerufenen Einträgen (0–1) oder null ohne Einträge. */
  readRate: number | null;
}

export interface CategoryStat extends Outcome {
  categoryId: number | null;
  name: string;
  color: string;
  fetched: number;
  readRate: number | null;
}

export interface FeedHealth {
  feedId: number;
  title: string;
  runs: number;
  errors: number;
  errorRate: number | null;
  avgDurationMs: number | null;
  lastSuccessAt: string | null;
  lastNewEntryAt: string | null;
  fulltextRate: number | null;
  paused: boolean;
  lastError: string | null;
}

export interface UserStats {
  range: { from: string; to: string; days: number };
  kpis: {
    unreadNow: number;
    fetched: number;
    outcome: Outcome;
    readRate: number | null;
  };
  daily: { day: string; fetched: number; seen: number; read: number }[];
  feeds: FeedStat[];
  categories: CategoryStat[];
  /** [Wochentag 0=Montag … 6=Sonntag][Stunde 0–23] = gelesene Einträge */
  heatmap: number[][];
  health: FeedHealth[];
  activity: {
    unreadMarked: number;
    readLater: number;
    external: number;
    markAllRead: number;
    deleted: number;
  };
  usage: { logins: number; loginsFailed: number; searches: number; views: Record<string, number> };
  interfaces: { api: number; mcp: number; widget: number; aiSaved: number };
  notifications: {
    sent: number;
    entries: number;
    failed: number;
    byReason: Record<string, number>;
  };
  fulltext: { ok: number; total: number };
  images: { count: number; bytes: number };
}

export interface SystemStats {
  range: { from: string; to: string };
  users: number;
  activeUsers: number;
  feeds: number;
  entries: number;
  databaseBytes: number;
  images: { count: number; bytes: number };
  fetch: { runs: number; errors: number; newEntries: number };
  logins: number;
  loginsFailed: number;
  apiCalls: number;
  mcpCalls: number;
  rawEvents: number;
  rolledUpUntil: string | null;
}
