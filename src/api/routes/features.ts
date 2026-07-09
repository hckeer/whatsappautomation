import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { accounts, accountFeatures } from '../../db/schema';
import { authenticate } from '../hooks/authenticate';

const updateFeatureSchema = z.object({
  enabled: z.boolean(),
  config: z.record(z.unknown()).optional(),
});

const VALID_KEYS = ['auto_reply', 'keyword_reply', 'follow_up', 'bulk_message'] as const;

export async function featureRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  // GET /api/accounts/:id/features
  app.get('/:id/features', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);

    const [account] = app.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();
    if (!account) return reply.code(404).send({ error: 'Not Found' });

    return app.db.select().from(accountFeatures).where(eq(accountFeatures.accountId, accountId)).all();
  });

  // PUT /api/accounts/:id/features/:key
  app.put('/:id/features/:key', async (request, reply) => {
    const { id, key } = request.params as { id: string; key: string };
    const accountId = parseInt(id, 10);

    if (!VALID_KEYS.includes(key as any)) {
      return reply.code(400).send({ error: 'Invalid feature key' });
    }

    const [account] = app.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();
    if (!account) return reply.code(404).send({ error: 'Not Found' });

    const result = updateFeatureSchema.safeParse(request.body);
    if (!result.success) {
      return reply.code(400).send({ error: 'Bad Request', message: result.error.message });
    }

    const existing = app.db
      .select({ configJson: accountFeatures.configJson })
      .from(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.featureKey, key as any)))
      .limit(1)
      .all()[0];

    const newConfig = result.data.config !== undefined
      ? { ...(existing?.configJson || {}), ...result.data.config }
      : existing?.configJson || {};

    app.db
      .insert(accountFeatures)
      .values({ accountId, featureKey: key as any, enabled: result.data.enabled, configJson: newConfig })
      .onConflictDoUpdate({
        target: [accountFeatures.accountId, accountFeatures.featureKey],
        set: { enabled: result.data.enabled, configJson: newConfig },
      })
      .run();

    return { ok: true };
  });
}
