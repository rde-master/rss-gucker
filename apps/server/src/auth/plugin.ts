import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { AppContext } from '../context.js';
import { forbidden, unauthorized, AppError } from '../lib/errors.js';
import { resolveSession, SESSION_COOKIE, type SessionUser } from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    sessionId: string | null;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'rss-gucker';

export function sessionCookieOptions(ctx: AppContext, expires: Date) {
  return {
    path: '/',
    httpOnly: true,
    secure: ctx.config.cookieSecure,
    sameSite: 'lax' as const,
    expires,
  };
}

/**
 * Liest die Sitzung aus dem Cookie und schützt ändernde Anfragen gegen CSRF:
 * Sie brauchen einen eigenen Header (den fremde Seiten ohne CORS nicht setzen
 * können) und dürfen nicht als „cross-site“ gekennzeichnet sein.
 */
const authPlugin: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionId', null);

  app.addHook('onRequest', async (request, reply) => {
    // Die öffentliche API (/api/v1) nutzt nur Bearer-Token, keine Cookies – dort kein CSRF-Risiko.
    if (!request.url.startsWith('/api/') || request.url.startsWith('/api/v1/')) return;

    if (!SAFE_METHODS.has(request.method)) {
      const fetchSite = request.headers['sec-fetch-site'];
      if (request.headers[CSRF_HEADER] !== CSRF_VALUE || fetchSite === 'cross-site') {
        throw new AppError(403, 'Anfrage abgelehnt (CSRF-Schutz)', 'csrf');
      }
    }

    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const session = resolveSession(ctx.db, token, ctx.config.sessionDays);
    if (!session) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return;
    }
    request.user = session.user;
    request.sessionId = session.id;
    if (session.renewedUntil) {
      reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(ctx, session.renewedUntil));
    }
  });
};

export const auth = fp(authPlugin, { name: 'auth' });

export async function requireUser(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!request.user) throw unauthorized();
}

export async function requireAdmin(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!request.user) throw unauthorized();
  if (request.user.role !== 'admin') throw forbidden('Nur für Admins');
}

/** Angemeldeter Nutzer; nur nach `requireUser` verwenden. */
export function currentUser(request: FastifyRequest): SessionUser {
  if (!request.user) throw unauthorized();
  return request.user;
}
