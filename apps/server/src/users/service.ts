import { and, count, eq, ne, sql } from 'drizzle-orm';
import {
  DEFAULT_CATEGORY,
  latestReleaseNotesVersion,
  passwordSchema,
  usernameSchema,
  type Role,
  type UserSummary,
} from '@rss-gucker/shared';
import { hashPassword } from '../auth/passwords.js';
import { deleteUserSessions } from '../auth/sessions.js';
import type { Db } from '../db/client.js';
import { categories, feeds, settings, statsDaily, users } from '../db/schema.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';

export function findUserByName(db: Db, username: string) {
  return db
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = lower(${username.trim()})`)
    .get();
}

export async function createUser(
  db: Db,
  input: { username: string; password: string; role: Role },
): Promise<number> {
  if (findUserByName(db, input.username)) {
    throw conflict('Dieser Benutzername ist bereits vergeben', 'username_taken');
  }
  const passwordHash = await hashPassword(input.password);
  return db.transaction((tx) => {
    const user = tx
      .insert(users)
      .values({ username: input.username.trim(), passwordHash, role: input.role })
      .returning({ id: users.id })
      .get();
    // Neue Nutzer kennen keine alte Version – kein „Was ist neu“ beim ersten Besuch.
    tx.insert(settings)
      .values({ userId: user.id, releaseNotesSeen: latestReleaseNotesVersion })
      .run();
    tx.insert(categories)
      .values({ userId: user.id, name: DEFAULT_CATEGORY.name, color: DEFAULT_CATEGORY.color })
      .run();
    return user.id;
  });
}

/** Legt beim ersten Start den Admin aus ADMIN_USERNAME und ADMIN_PASSWORD an. */
export async function ensureInitialAdmin(
  db: Db,
  admin: { username: string; password: string } | undefined,
): Promise<'created' | 'exists'> {
  const existing = db.select({ n: count() }).from(users).get()!.n;
  if (existing > 0) return 'exists';
  if (!admin) {
    throw new Error(
      'Es gibt noch keinen Nutzer. Für den ersten Start ADMIN_PASSWORD setzen (ADMIN_USERNAME optional, Standard: admin).',
    );
  }
  const username = usernameSchema.safeParse(admin.username);
  if (!username.success) throw new Error(`ADMIN_USERNAME: ${username.error.issues[0]!.message}`);
  const password = passwordSchema.safeParse(admin.password);
  if (!password.success) throw new Error(`ADMIN_PASSWORD: ${password.error.issues[0]!.message}`);
  await createUser(db, { username: username.data, password: password.data, role: 'admin' });
  return 'created';
}

export function listUsers(db: Db): UserSummary[] {
  const rows = db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      disabled: users.disabled,
      lockedUntil: users.lockedUntil,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      feedCount: sql<number>`(select count(*) from "feeds" where "feeds"."user_id" = "users"."id")`,
    })
    .from(users)
    .orderBy(sql`lower(${users.username})`)
    .all();
  const now = Date.now();
  return rows.map((r) => ({
    ...r,
    lockedUntil:
      r.lockedUntil && r.lockedUntil.getTime() > now ? r.lockedUntil.toISOString() : null,
    lastLoginAt: r.lastLoginAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

function getUser(db: Db, id: number) {
  const user = db.select().from(users).where(eq(users.id, id)).get();
  if (!user) throw notFound('Nutzer');
  return user;
}

function otherActiveAdmins(db: Db, exceptId: number): number {
  return db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.disabled, false), ne(users.id, exceptId)))
    .get()!.n;
}

function assertNotLastAdmin(
  db: Db,
  user: { id: number; role: Role; disabled: boolean },
  action: string,
) {
  if (user.role === 'admin' && !user.disabled && otherActiveAdmins(db, user.id) === 0) {
    throw badRequest(`Der letzte aktive Admin kann nicht ${action} werden`, 'last_admin');
  }
}

export function updateUser(db: Db, id: number, patch: { disabled?: boolean; role?: Role }): void {
  const user = getUser(db, id);
  if (patch.disabled === true && !user.disabled) assertNotLastAdmin(db, user, 'gesperrt');
  if (patch.role === 'user' && user.role === 'admin') assertNotLastAdmin(db, user, 'herabgestuft');
  db.update(users)
    .set({
      ...(patch.disabled !== undefined ? { disabled: patch.disabled } : {}),
      ...(patch.role !== undefined ? { role: patch.role } : {}),
      // Entsperren hebt auch eine Sperre nach Fehlversuchen auf.
      ...(patch.disabled === false ? { failedLogins: 0, lockedUntil: null } : {}),
    })
    .where(eq(users.id, id))
    .run();
  if (patch.disabled === true) deleteUserSessions(db, id);
}

export async function setPassword(db: Db, id: number, password: string): Promise<void> {
  getUser(db, id);
  const passwordHash = await hashPassword(password);
  db.update(users)
    .set({ passwordHash, failedLogins: 0, lockedUntil: null })
    .where(eq(users.id, id))
    .run();
}

export function deleteUser(db: Db, id: number): void {
  const user = getUser(db, id);
  assertNotLastAdmin(db, user, 'gelöscht');
  db.transaction((tx) => {
    // Feeds zuerst: Kategorien sind gegen das Löschen mit Feeds geschützt.
    tx.delete(feeds).where(eq(feeds.userId, id)).run();
    tx.delete(users).where(eq(users.id, id)).run();
    tx.delete(statsDaily).where(eq(statsDaily.userId, id)).run();
  });
}
