import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { notFound } from '../lib/errors.js';
import { idParamSchema, parse } from '../lib/validate.js';

/** Liefert Bilder ausschließlich aus dem eigenen Zwischenspeicher – nur an den Besitzer. */
export const imageRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.addHook('preHandler', requireUser);

  app.get('/:id', { logLevel: 'warn' }, async (request, reply) => {
    const { id } = parse(idParamSchema, request.params);
    const image = ctx.images.get(currentUser(request).id, id);
    if (!image || image.fileName === 'pending') throw notFound('Bild');
    let data: Buffer;
    try {
      data = await ctx.images.read(image);
    } catch {
      throw notFound('Bild');
    }
    return reply
      .header('Content-Type', image.contentType)
      .header('Cache-Control', 'private, max-age=31536000, immutable')
      .header('Content-Disposition', 'inline')
      .send(data);
  });
};
