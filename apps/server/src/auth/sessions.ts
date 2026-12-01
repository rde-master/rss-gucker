import { and, eq, lt, ne } from 'drizzle-orm';
import type { Role } from '@rss-gucker/shared';
import type { Db } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export const SESSION_COOKIE = 'rssg_session';
/** Die Sitzung wird höchstens einmal pro Stunde verlängert, um Schreibzugriffe zu sparen. */
const TOUCH_AFTER_MS = 60 * 60 * 1000;

export interface SessionUser {
  id: number;
  username: string;
  role: Role;
}

export interface ActiveSession {
  id: string;
  user: SessionUser;
  /** Gesetzt, wenn die Sitzung verlängert wurde und das Cookie erneuert werden muss. */
  renewedUntil: Date | null;
}

export function createSession(db: Db, userId: number, days: number, now = new Date()) {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  db.insert(sessions)
    .values({ id: sha256(token), userId, expiresAt, lastSeenAt: now })
    .run();
  return { token, expiresAt };
}

export function resolveSession(
  db: Db,
  token: string,
  days: number,
  now = new Date(),
): ActiveSession | null {
  const id = sha256(token);
  const row = db
    .select({
      id: sessions.id,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      userId: users.id,
      username: users.username,
      role: users.role,
      disabled: users.disabled,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .get();
  if (!row) return null;
  if (row.expiresAt <= now || row.disabled) {
    db.delete(sessions).where(eq(sessions.id, id)).run();
    return null;
  }
  let renewedUntil: Date | null = null;
  if (now.getTime() - row.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
    renewedUntil = new Date(now.getTime() + days * 86_400_000);
    db.update(sessions)
      .set({ lastSeenAt: now, expiresAt: renewedUntil })
      .where(eq(sessions.id, id))
      .run();
  }
  return {
    id,
    user: { id: row.userId, username: row.username, role: row.role },
    renewedUntil,
  };
}

export function deleteSession(db: Db, sessionId: string): void {
  db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

/** Beendet alle Sitzungen eines Nutzers, auf Wunsch außer der aktuellen. */
export function deleteUserSessions(db: Db, userId: number, exceptSessionId?: string): void {
  db.delete(sessions)
    .where(
      exceptSessionId
        ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId))
        : eq(sessions.userId, userId),
    )
    .run();
}

export function deleteExpiredSessions(db: Db, now = new Date()): number {
  return db.delete(sessions).where(lt(sessions.expiresAt, now)).run().changes;
}
