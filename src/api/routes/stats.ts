import type { FastifyInstance } from 'fastify';
import { eq, and, gte, count, sql } from 'drizzle-orm';
import {
  accounts,
  messageLog,
  outboundQueue,
  bulkContacts,
  conversations,
  accountFeatures,
} from '../../db/schema';
import { authenticate } from '../hooks/authenticate';
import { getAntibanStats } from '../../baileys/manager';

export async function statsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  // GET /api/accounts/:id/stats
  app.get('/:id/stats', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);

    const [account] = app.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();
    if (!account) return reply.code(404).send({ error: 'Not Found' });

    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);

    // Messages received today
    const [{ messages_today }] = app.db
      .select({ messages_today: count() })
      .from(messageLog)
      .where(
        and(
          eq(messageLog.accountId, accountId),
          eq(messageLog.direction, 'inbound'),
          gte(messageLog.timestamp, midnight),
        ),
      )
      .all() as any;

    // Bulk sent today
    const [{ bulk_sent_today }] = app.db
      .select({ bulk_sent_today: count() })
      .from(outboundQueue)
      .where(
        and(
          eq(outboundQueue.accountId, accountId),
          eq(outboundQueue.sourceFeature, 'bulk'),
          eq(outboundQueue.status, 'sent'),
          gte(outboundQueue.scheduledAt, midnight),
        ),
      )
      .all() as any;

    // Bulk daily limit from config
    const featureRow = app.db
      .select({ configJson: accountFeatures.configJson })
      .from(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.featureKey, 'bulk_message')))
      .limit(1)
      .all()[0];

    const bulkCfg = (featureRow?.configJson || {}) as Record<string, unknown>;
    const bulk_daily_limit = typeof bulkCfg.daily_limit === 'number' ? bulkCfg.daily_limit : 30;

    // Pending contacts
    const [{ bulk_pending }] = app.db
      .select({ bulk_pending: count() })
      .from(bulkContacts)
      .where(and(eq(bulkContacts.accountId, accountId), eq(bulkContacts.status, 'pending')))
      .all() as any;

    // Follow-ups sent (all time)
    const [{ followups_sent }] = app.db
      .select({ followups_sent: count() })
      .from(outboundQueue)
      .where(and(eq(outboundQueue.accountId, accountId), eq(outboundQueue.sourceFeature, 'follow_up'), eq(outboundQueue.status, 'sent')))
      .all() as any;

    // Queue depth (pending)
    const [{ queue_depth }] = app.db
      .select({ queue_depth: count() })
      .from(outboundQueue)
      .where(and(eq(outboundQueue.accountId, accountId), eq(outboundQueue.status, 'pending')))
      .all() as any;

    const rawStats = getAntibanStats(accountId);
    const health = rawStats
      ? {
          risk: (rawStats as any).health?.risk ?? 'unknown',
          score: (rawStats as any).health?.score ?? null,
          recommendation: (rawStats as any).health?.recommendation ?? null,
        }
      : null;

    return {
      messages_today: Number(messages_today),
      bulk_sent_today: Number(bulk_sent_today),
      bulk_daily_limit,
      bulk_pending: Number(bulk_pending),
      followups_sent: Number(followups_sent),
      queue_depth: Number(queue_depth),
      antiban_health: health,
    };
  });

  // GET /api/stats/overview — client-level stats across all accounts
  app.get('/overview', async (request) => {
    const clientAccounts = app.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.clientId, request.clientId))
      .all();

    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);

    let total_messages_today = 0;
    let total_bulk_sent_today = 0;
    let total_queue_depth = 0;
    const connected_accounts = clientAccounts.filter((a) => {
      const [acc] = app.db.select({ status: accounts.status }).from(accounts).where(eq(accounts.id, a.id)).all();
      return acc?.status === 'connected';
    }).length;

    for (const { id: accountId } of clientAccounts) {
      const [msgs] = app.db
        .select({ n: count() })
        .from(messageLog)
        .where(and(eq(messageLog.accountId, accountId), eq(messageLog.direction, 'inbound'), gte(messageLog.timestamp, midnight)))
        .all() as any;

      const [bulk] = app.db
        .select({ n: count() })
        .from(outboundQueue)
        .where(and(eq(outboundQueue.accountId, accountId), eq(outboundQueue.sourceFeature, 'bulk'), eq(outboundQueue.status, 'sent'), gte(outboundQueue.scheduledAt, midnight)))
        .all() as any;

      const [queue] = app.db
        .select({ n: count() })
        .from(outboundQueue)
        .where(and(eq(outboundQueue.accountId, accountId), eq(outboundQueue.status, 'pending')))
        .all() as any;

      total_messages_today += Number(msgs.n);
      total_bulk_sent_today += Number(bulk.n);
      total_queue_depth += Number(queue.n);
    }

    return {
      total_accounts: clientAccounts.length,
      connected_accounts,
      total_messages_today,
      total_bulk_sent_today,
      total_queue_depth,
    };
  });
}
