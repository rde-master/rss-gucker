import { and, asc, eq, sql } from 'drizzle-orm';
import { categoryInputSchema, categoryUpdateSchema, type Category } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { categories } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import { conflict, notFound } from '../lib/errors.js';
import { idParamSchema, parse } from '../lib/validate.js';

export function listCategories(db: Db, userId: number): Category[] {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      color: categories.color,
      position: categories.position,
      feedCount: sql<number>`(select count(*) from "feeds" where "feeds"."category_id" = "categories"."id")`,
    })
    .from(categories)
    .where(eq(categories.userId, userId))
    .orderBy(asc(categories.position), sql`lower(${categories.name})`)
    .all();
}

function nameTaken(db: Db, userId: number, name: string, exceptId?: number): boolean {
  const row = db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.userId, userId), sql`lower(${categories.name}) = lower(${name})`))
    .get();
  return !!row && row.id !== exceptId;
}

export const categoryRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db } = ctx;
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => listCategories(db, currentUser(request).id));

  app.post('/', async (request, reply) => {
    const user = currentUser(request);
    const input = parse(categoryInputSchema, request.body);
    if (nameTaken(db, user.id, input.name)) throw conflict('Diese Kategorie gibt es bereits');
    const maxPos = db
      .select({ max: sql<number>`coalesce(max(${categories.position}), -1)` })
      .from(categories)
      .where(eq(categories.userId, user.id))
      .get()!.max;
    const row = db
      .insert(categories)
      .values({ userId: user.id, name: input.name, color: input.color, position: maxPos + 1 })
      .returning({ id: categories.id })
      .get();
    recordEvent(db, { userId: user.id, type: 'category.created' });
    return reply.code(201).send(listCategories(db, user.id).find((c) => c.id === row.id));
  });

  app.patch('/:id', async (request) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const patch = parse(categoryUpdateSchema, request.body);
    if (patch.name && nameTaken(db, user.id, patch.name, id)) {
      throw conflict('Diese Kategorie gibt es bereits');
    }
    const res = db
      .update(categories)
      .set(patch)
      .where(and(eq(categories.id, id), eq(categories.userId, user.id)))
      .run();
    if (res.changes === 0) throw notFound('Kategorie');
    recordEvent(db, { userId: user.id, type: 'category.updated' });
    return listCategories(db, user.id).find((c) => c.id === id);
  });

  app.delete('/:id', async (request, reply) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const category = listCategories(db, user.id).find((c) => c.id === id);
    if (!category) throw notFound('Kategorie');
    if (category.feedCount > 0) {
      throw conflict(
        'Die Kategorie enthält noch Feeds. Bitte die Feeds zuerst verschieben oder löschen.',
        'category_not_empty',
      );
    }
    db.delete(categories)
      .where(and(eq(categories.id, id), eq(categories.userId, user.id)))
      .run();
    recordEvent(db, { userId: user.id, type: 'category.deleted' });
    return reply.code(204).send();
  });
};
