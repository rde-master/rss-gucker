import {
  createFeedRequestSchema,
  discoverRequestSchema,
  updateFeedRequestSchema,
} from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { idParamSchema, parse } from '../lib/validate.js';

export const feedRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const service = ctx.feeds;
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => service.list(currentUser(request).id));

  app.post('/discover', async (request) => {
    const { url } = parse(discoverRequestSchema, request.body);
    return service.discover(currentUser(request).id, url);
  });

  app.post('/', async (request, reply) => {
    const input = parse(createFeedRequestSchema, request.body);
    return reply.code(201).send(await service.create(currentUser(request).id, input));
  });

  app.get('/:id', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    return service.get(currentUser(request).id, id);
  });

  app.patch('/:id', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    return service.update(
      currentUser(request).id,
      id,
      parse(updateFeedRequestSchema, request.body),
    );
  });

  app.delete('/:id', async (request, reply) => {
    const { id } = parse(idParamSchema, request.params);
    service.remove(currentUser(request).id, id);
    return reply.code(204).send();
  });

  app.post('/:id/refresh', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    const { feed } = await service.refresh(currentUser(request).id, id);
    return feed;
  });
};
