import {
  createUserRequestSchema,
  resetPasswordRequestSchema,
  updateUserRequestSchema,
} from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireAdmin } from '../auth/plugin.js';
import { deleteUserSessions } from '../auth/sessions.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { badRequest } from '../lib/errors.js';
import { idParamSchema, parse } from '../lib/validate.js';
import { createUser, deleteUser, listUsers, setPassword, updateUser } from './service.js';

/** Nutzerverwaltung, nur für Admins. */
export const userRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db } = ctx;
  app.addHook('preHandler', requireAdmin);

  app.get('/', async () => listUsers(db));

  app.post('/', async (request, reply) => {
    const input = parse(createUserRequestSchema, request.body);
    const id = await createUser(db, input);
    recordEvent(db, {
      userId: currentUser(request).id,
      type: 'user.created',
      meta: { targetUserId: id },
    });
    return reply.code(201).send(listUsers(db).find((u) => u.id === id));
  });

  app.patch('/:id', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    const patch = parse(updateUserRequestSchema, request.body);
    if (id === currentUser(request).id && (patch.disabled === true || patch.role === 'user')) {
      throw badRequest('Das eigene Konto kann nicht gesperrt oder herabgestuft werden');
    }
    updateUser(db, id, patch);
    recordEvent(db, {
      userId: currentUser(request).id,
      type: 'user.updated',
      meta: { targetUserId: id, ...patch },
    });
    return listUsers(db).find((u) => u.id === id);
  });

  app.post('/:id/password', async (request, reply) => {
    const { id } = parse(idParamSchema, request.params);
    const { password } = parse(resetPasswordRequestSchema, request.body);
    await setPassword(db, id, password);
    deleteUserSessions(
      db,
      id,
      id === currentUser(request).id ? (request.sessionId ?? undefined) : undefined,
    );
    recordEvent(db, {
      userId: currentUser(request).id,
      type: 'user.password_reset',
      meta: { targetUserId: id },
    });
    return reply.code(204).send();
  });

  app.delete('/:id', async (request, reply) => {
    const { id } = parse(idParamSchema, request.params);
    if (id === currentUser(request).id) {
      throw badRequest('Das eigene Konto kann nicht gelöscht werden');
    }
    deleteUser(db, id);
    recordEvent(db, {
      userId: currentUser(request).id,
      type: 'user.deleted',
      meta: { targetUserId: id },
    });
    return reply.code(204).send();
  });
};
