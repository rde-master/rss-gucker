import { eq } from 'drizzle-orm';
import { releaseNotesSeenRequestSchema, updateSettingsRequestSchema } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { loadMe } from '../auth/routes.js';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { settings } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import { parse } from '../lib/validate.js';

export const settingsRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => loadMe(ctx, currentUser(request).id).settings);

  app.patch('/', async (request) => {
    const user = currentUser(request);
    const patch = parse(updateSettingsRequestSchema, request.body);
    if (Object.keys(patch).length > 0) {
      ctx.db.update(settings).set(patch).where(eq(settings.userId, user.id)).run();
      recordEvent(ctx.db, {
        userId: user.id,
        type: 'settings.updated',
        meta: { fields: Object.keys(patch) },
      });
    }
    return loadMe(ctx, user.id).settings;
  });

  /** „Was ist neu“ geschlossen: Hinweise bis zu dieser Version gelten als gesehen. */
  app.post('/release-notes-seen', async (request) => {
    const user = currentUser(request);
    const { version } = parse(releaseNotesSeenRequestSchema, request.body);
    ctx.db
      .update(settings)
      .set({ releaseNotesSeen: version })
      .where(eq(settings.userId, user.id))
      .run();
    return loadMe(ctx, user.id).settings;
  });
};
