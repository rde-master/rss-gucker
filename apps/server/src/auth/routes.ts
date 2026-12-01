import { eq } from 'drizzle-orm';
import rateLimit from '@fastify/rate-limit';
import { changePasswordRequestSchema, loginRequestSchema, type Me } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import type { AppContext } from '../context.js';
import { settings, users } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import { AppError, badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { findUserByName, setPassword } from '../users/service.js';
import { verifyDummy, verifyPassword } from './passwords.js';
import { currentUser, requireUser, sessionCookieOptions } from './plugin.js';
import { createSession, deleteSession, deleteUserSessions, SESSION_COOKIE } from './sessions.js';

const INVALID = 'Benutzername oder Passwort falsch';

function formatTime(date: Date): string {
  return date.toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: process.env.TZ ?? 'Europe/Berlin',
  });
}

export function loadMe(ctx: AppContext, userId: number): Me {
  const row = ctx.db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      fetchIntervalMinutes: settings.fetchIntervalMinutes,
      theme: settings.theme,
      viewMode: settings.viewMode,
      grouping: settings.grouping,
      entryRetentionDays: settings.entryRetentionDays,
      imageRetentionDays: settings.imageRetentionDays,
      releaseNotesSeen: settings.releaseNotesSeen,
    })
    .from(users)
    .innerJoin(settings, eq(settings.userId, users.id))
    .where(eq(users.id, userId))
    .get();
  if (!row) throw unauthorized();
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    settings: {
      fetchIntervalMinutes: row.fetchIntervalMinutes,
      theme: row.theme,
      viewMode: row.viewMode,
      grouping: row.grouping,
      entryRetentionDays: row.entryRetentionDays,
      imageRetentionDays: row.imageRetentionDays,
      releaseNotesSeen: row.releaseNotesSeen,
    },
  };
}

export const authRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db, config } = ctx;

  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, context) =>
      new AppError(
        429,
        `Zu viele Anmeldeversuche von dieser Adresse. Bitte in ${Math.ceil(context.ttl / 60000)} Minuten erneut versuchen.`,
        'rate_limited',
      ),
  });

  app.post(
    '/login',
    {
      config: {
        rateLimit: {
          max: config.login.ipLimit,
          timeWindow: config.login.ipWindowMinutes * 60_000,
        },
      },
    },
    async (request, reply) => {
      const input = parse(loginRequestSchema, request.body);
      const now = new Date();
      const user = findUserByName(db, input.username);

      if (!user) {
        await verifyDummy(input.password);
        recordEvent(db, { type: 'auth.login_failed', meta: { reason: 'unknown_user' } });
        throw unauthorized(INVALID);
      }

      if (user.lockedUntil && user.lockedUntil > now) {
        recordEvent(db, { userId: user.id, type: 'auth.login_failed', meta: { reason: 'locked' } });
        throw new AppError(
          423,
          `Zu viele Fehlversuche. Das Konto ist bis ${formatTime(user.lockedUntil)} Uhr gesperrt.`,
          'locked',
        );
      }

      if (!(await verifyPassword(user.passwordHash, input.password))) {
        const failed = user.failedLogins + 1;
        const lock = failed >= config.login.maxAttempts;
        const lockedUntil = lock
          ? new Date(now.getTime() + config.login.lockMinutes * 60_000)
          : null;
        db.update(users)
          .set({ failedLogins: lock ? 0 : failed, lockedUntil })
          .where(eq(users.id, user.id))
          .run();
        recordEvent(db, {
          userId: user.id,
          type: 'auth.login_failed',
          meta: { reason: 'password', locked: lock },
        });
        if (lockedUntil) {
          throw new AppError(
            423,
            `Zu viele Fehlversuche. Das Konto ist bis ${formatTime(lockedUntil)} Uhr gesperrt.`,
            'locked',
          );
        }
        throw unauthorized(INVALID);
      }

      if (user.disabled) {
        recordEvent(db, {
          userId: user.id,
          type: 'auth.login_failed',
          meta: { reason: 'disabled' },
        });
        throw forbidden('Dieses Konto ist gesperrt. Bitte an den Admin wenden.');
      }

      db.update(users)
        .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: now })
        .where(eq(users.id, user.id))
        .run();
      const session = createSession(db, user.id, config.sessionDays, now);
      recordEvent(db, { userId: user.id, type: 'auth.login' });
      reply.setCookie(SESSION_COOKIE, session.token, sessionCookieOptions(ctx, session.expiresAt));
      return loadMe(ctx, user.id);
    },
  );

  app.post('/logout', async (request, reply) => {
    if (request.sessionId) {
      deleteSession(db, request.sessionId);
      recordEvent(db, { userId: request.user?.id ?? null, type: 'auth.logout' });
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/me', { preHandler: requireUser }, async (request) =>
    loadMe(ctx, currentUser(request).id),
  );

  app.post('/password', { preHandler: requireUser }, async (request, reply) => {
    const me = currentUser(request);
    const input = parse(changePasswordRequestSchema, request.body);
    const user = db.select().from(users).where(eq(users.id, me.id)).get();
    if (!user || !(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw badRequest('Das bisherige Passwort stimmt nicht', 'wrong_password');
    }
    if (input.currentPassword === input.newPassword) {
      throw badRequest('Das neue Passwort muss sich vom bisherigen unterscheiden');
    }
    await setPassword(db, me.id, input.newPassword);
    // Andere Geräte abmelden, die aktuelle Sitzung bleibt bestehen.
    deleteUserSessions(db, me.id, request.sessionId ?? undefined);
    recordEvent(db, { userId: me.id, type: 'auth.password_changed' });
    return reply.code(204).send();
  });
};
