import { desc, eq } from 'drizzle-orm';
import {
  updateNotificationSettingsSchema,
  type NotificationLogEntry,
  type NotificationSettings,
} from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { notifications, settings } from '../db/schema.js';
import { parse } from '../lib/validate.js';

function loadSettings(db: Db, userId: number): NotificationSettings {
  const s = db.select().from(settings).where(eq(settings.userId, userId)).get()!;
  return {
    pushoverUserKey: s.pushoverUserKey,
    pushoverAppTokenSet: !!s.pushoverAppToken,
    configured: !!s.pushoverUserKey && !!s.pushoverAppToken,
    keywords: s.notifyKeywords,
    aiEnabled: s.notifyAiEnabled,
    aiThreshold: s.notifyAiThreshold,
  };
}

export const notifyRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db } = ctx;
  app.addHook('preHandler', requireUser);

  app.get('/settings', async (request) => loadSettings(db, currentUser(request).id));

  app.patch('/settings', async (request) => {
    const user = currentUser(request);
    const input = parse(updateNotificationSettingsSchema, request.body);
    const set: Partial<typeof settings.$inferInsert> = {};
    if (input.pushoverUserKey !== undefined) set.pushoverUserKey = input.pushoverUserKey;
    if (input.pushoverAppToken !== undefined) set.pushoverAppToken = input.pushoverAppToken;
    if (input.keywords !== undefined) set.notifyKeywords = input.keywords;
    if (input.aiEnabled !== undefined) set.notifyAiEnabled = input.aiEnabled;
    if (input.aiThreshold !== undefined) set.notifyAiThreshold = input.aiThreshold;
    if (Object.keys(set).length)
      db.update(settings).set(set).where(eq(settings.userId, user.id)).run();
    return loadSettings(db, user.id);
  });

  app.post('/test', async (request) => ctx.notifier.sendTest(currentUser(request).id));

  app.get('/log', async (request): Promise<NotificationLogEntry[]> =>
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, currentUser(request).id))
      .orderBy(desc(notifications.id))
      .limit(20)
      .all()
      .map((n) => ({
        id: n.id,
        sentAt: n.sentAt.toISOString(),
        entryCount: n.entryCount,
        reasons: n.reasons,
        title: n.title,
        ok: n.ok,
        error: n.error,
      })),
  );
};
