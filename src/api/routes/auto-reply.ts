import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { accounts, fixedReplyConfig, keywordRules } from '../../db/schema';
import { authenticate } from '../hooks/authenticate';

const mediaItemSchema = z.object({
  url: z.string().url(),
  type: z.enum(['image', 'audio', 'video']),
});

const fixedReplySchema = z.object({
  replyText: z.string().optional(),
  mediaUrl: z.string().url().optional().nullable(),
  mediaType: z.enum(['image', 'audio', 'video']).optional().nullable(),
  mediaItems: z.array(mediaItemSchema).optional().nullable(),
});

const keywordSchema = z.object({
  triggerKeyword: z.string().min(1),
  matchType: z.enum(['exact', 'contains']),
  replyText: z.string().optional(),
  mediaUrl: z.string().url().optional().nullable(),
  mediaType: z.enum(['image', 'audio', 'video']).optional().nullable(),
  mediaItems: z.array(mediaItemSchema).optional().nullable(),
});

async function checkAccountOwner(app: FastifyInstance, accountId: number, clientId: number) {
  return app.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.clientId, clientId)))
    .limit(1)
    .all()[0];
}

export async function autoReplyRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  // GET /api/accounts/:id/auto-reply/fixed
  app.get('/:id/auto-reply/fixed', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkAccountOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const config = app.db.select().from(fixedReplyConfig).where(eq(fixedReplyConfig.accountId, accountId)).limit(1).all()[0];
    return config || {};
  });

  // PUT /api/accounts/:id/auto-reply/fixed
  app.put('/:id/auto-reply/fixed', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkAccountOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const result = fixedReplySchema.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: 'Bad Request', message: result.error.message });

    const { mediaItems, ...rest } = result.data;
    const row = { ...rest, mediaItemsJson: mediaItems ?? null, updatedAt: new Date() };
    app.db.insert(fixedReplyConfig)
      .values({ accountId, ...row })
      .onConflictDoUpdate({ target: fixedReplyConfig.accountId, set: row })
      .run();

    return { ok: true };
  });

  // GET /api/accounts/:id/keywords
  app.get('/:id/keywords', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkAccountOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    return app.db.select().from(keywordRules).where(eq(keywordRules.accountId, accountId)).all();
  });

  // POST /api/accounts/:id/keywords
  app.post('/:id/keywords', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkAccountOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const result = keywordSchema.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: 'Bad Request', message: result.error.message });

    const { mediaItems, ...kwRest } = result.data;
    const [rule] = app.db.insert(keywordRules)
      .values({ accountId, ...kwRest, mediaItemsJson: mediaItems ?? null })
      .returning().all();
    reply.code(201);
    return rule;
  });

  // PUT /api/accounts/:id/keywords/:kid
  app.put('/:id/keywords/:kid', async (request, reply) => {
    const { id, kid } = request.params as { id: string; kid: string };
    const accountId = parseInt(id, 10);
    const ruleId = parseInt(kid, 10);
    if (!await checkAccountOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const result = keywordSchema.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: 'Bad Request', message: result.error.message });

    const { mediaItems: kwItems, ...kwUpdate } = result.data;
    app.db.update(keywordRules)
      .set({ ...kwUpdate, mediaItemsJson: kwItems ?? null })
      .where(and(eq(keywordRules.id, ruleId), eq(keywordRules.accountId, accountId)))
      .run();

    return { ok: true };
  });

  // DELETE /api/accounts/:id/keywords/:kid
  app.delete('/:id/keywords/:kid', async (request, reply) => {
    const { id, kid } = request.params as { id: string; kid: string };
    const accountId = parseInt(id, 10);
    const ruleId = parseInt(kid, 10);
    if (!await checkAccountOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    app.db.update(keywordRules)
      .set({ replyText: null }) // soft: we keep schema; hard delete below
      .where(and(eq(keywordRules.id, ruleId), eq(keywordRules.accountId, accountId)))
      .run();

    app.db.delete(keywordRules)
      .where(and(eq(keywordRules.id, ruleId), eq(keywordRules.accountId, accountId)))
      .run();

    return { ok: true };
  });
}
