import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { accounts, followUpConfig, accountFeatures } from '../../db/schema';
import { authenticate } from '../hooks/authenticate';

const mediaItemSchema = z.object({ url: z.string().url(), type: z.enum(['image', 'audio', 'video']) });

const followUpSchema = z.object({
  messageText: z.string().optional(),
  mediaUrl: z.string().url().optional().nullable(),
  mediaType: z.enum(['image', 'audio', 'video']).optional().nullable(),
  mediaItems: z.array(mediaItemSchema).optional().nullable(),
  delayDays: z.number().int().min(1).max(365).optional(),
});

async function checkOwner(app: FastifyInstance, accountId: number, clientId: number) {
  return app.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.clientId, clientId)))
    .limit(1)
    .all()[0];
}

export async function followUpRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  // GET /api/accounts/:id/follow-up
  app.get('/:id/follow-up', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const config = app.db.select().from(followUpConfig).where(eq(followUpConfig.accountId, accountId)).limit(1).all()[0];
    const feature = app.db
      .select({ enabled: accountFeatures.enabled })
      .from(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.featureKey, 'follow_up')))
      .limit(1)
      .all()[0];

    return { config: config || null, enabled: feature?.enabled ?? false };
  });

  // PUT /api/accounts/:id/follow-up
  app.put('/:id/follow-up', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const result = followUpSchema.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: 'Bad Request', message: result.error.message });

    const { mediaItems, ...fuRest } = result.data;
    const fuRow = { ...fuRest, mediaItemsJson: mediaItems ?? null, delayDays: fuRest.delayDays ?? 14, updatedAt: new Date() };
    app.db
      .insert(followUpConfig)
      .values({ accountId, ...fuRow })
      .onConflictDoUpdate({ target: followUpConfig.accountId, set: fuRow })
      .run();

    return { ok: true };
  });

  // PUT /api/accounts/:id/follow-up/toggle
  app.put('/:id/follow-up/toggle', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const { enabled } = request.body as { enabled: boolean };

    app.db
      .insert(accountFeatures)
      .values({ accountId, featureKey: 'follow_up', enabled })
      .onConflictDoUpdate({
        target: [accountFeatures.accountId, accountFeatures.featureKey],
        set: { enabled },
      })
      .run();

    return { ok: true };
  });
}
