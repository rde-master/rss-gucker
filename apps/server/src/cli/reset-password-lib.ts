import { eq } from 'drizzle-orm';
import { passwordSchema } from '@rss-gucker/shared';
import { deleteUserSessions } from '../auth/sessions.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { findUserByName, setPassword } from '../users/service.js';

/** Setzt das Passwort eines Nutzers neu, entsperrt ihn und beendet seine Sitzungen. */
export async function resetPassword(db: Db, username: string, password: string): Promise<void> {
  const user = findUserByName(db, username);
  if (!user) throw new Error(`Nutzer „${username}“ gibt es nicht`);
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
  await setPassword(db, user.id, parsed.data);
  db.update(users).set({ disabled: false }).where(eq(users.id, user.id)).run();
  deleteUserSessions(db, user.id);
}
