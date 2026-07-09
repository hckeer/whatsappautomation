import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { accounts, accountFeatures } from '../../db/schema';
import { authenticate } from '../hooks/authenticate';
import {
  startAccount,
  stopAccount,
  purgeAccount,
  restartAccount,
  addQRListener,
  requestPairingCode,
} from '../../baileys/manager';
import { logger } from '../../logger';

const createAccountSchema = z.object({
  phoneLabel: z.string().min(1).max(100),
});

const pairSchema = z.object({
  phone: z.string().min(7),
});

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  // All account routes require auth
  app.addHook('onRequest', authenticate);

  // GET /api/accounts — list client's accounts
  app.get('/', async (request) => {
    return app.db
      .select()
      .from(accounts)
      .where(eq(accounts.clientId, request.clientId))
      .all();
  });

  // POST /api/accounts — create account + start Baileys socket
  app.post('/', async (request, reply) => {
    const result = createAccountSchema.safeParse(request.body);
    if (!result.success) {
      return reply.code(400).send({ error: 'Bad Request', message: result.error.message });
    }
    const { phoneLabel } = result.data;

    const [account] = app.db
      .insert(accounts)
      .values({
        clientId: request.clientId,
        phoneLabel,
        status: 'pending',
        sessionPath: '', // set after we know the id
      })
      .returning()
      .all();

    // Update session_path to auth/account-<id>
    const sessionPath = `auth/account-${account.id}`;
    app.db.update(accounts).set({ sessionPath }).where(eq(accounts.id, account.id)).run();

    // Seed default feature rows
    const featureDefaults = [
      { featureKey: 'auto_reply' as const,    enabled: false, configJson: {} },
      { featureKey: 'keyword_reply' as const, enabled: false, configJson: {} },
      { featureKey: 'follow_up' as const,     enabled: false, configJson: { delay_days: 14 } },
      { featureKey: 'bulk_message' as const,  enabled: false, configJson: { daily_limit: 30 } },
    ];
    app.db.insert(accountFeatures)
      .values(featureDefaults.map((f) => ({ accountId: account.id, ...f })))
      .run();

    // Start Baileys (non-blocking — QR comes via SSE)
    startAccount(account.id).catch((err) =>
      logger.error({ err, accountId: account.id }, 'Failed to start account'),
    );

    reply.code(201);
    return { ...account, sessionPath };
  });

  // DELETE /api/accounts/:id — disconnect + keep logs
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const accountId = parseInt(id, 10);

    const [account] = app.db
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();

    if (!account) {
      return reply.code(404).send({ error: 'Not Found' });
    }

    await stopAccount(accountId).catch(() => {});
    app.db.update(accounts).set({ status: 'disconnected' }).where(eq(accounts.id, accountId)).run();

    return { ok: true };
  });

  // DELETE /api/accounts/:id/purge — permanently delete account + all data + session files
  app.delete('/:id/purge', async (request, reply) => {
    const { id } = request.params as { id: string };
    const accountId = parseInt(id, 10);

    const [account] = app.db
      .select({ id: accounts.id, sessionPath: accounts.sessionPath })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();

    if (!account) return reply.code(404).send({ error: 'Not Found' });

    await purgeAccount(accountId, account.sessionPath);
    app.db.delete(accounts).where(eq(accounts.id, accountId)).run();

    return { ok: true };
  });

  // POST /api/accounts/:id/reconnect — reset status and restart socket (e.g. after accidental logout)
  app.post('/:id/reconnect', async (request, reply) => {
    const { id } = request.params as { id: string };
    const accountId = parseInt(id, 10);

    const [account] = app.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();

    if (!account) return reply.code(404).send({ error: 'Not Found' });

    app.db.update(accounts).set({ status: 'pending' }).where(eq(accounts.id, accountId)).run();
    restartAccount(accountId).catch(() => {});
    return { ok: true };
  });

  // GET /api/accounts/:id/status
  app.get('/:id/status', async (request, reply) => {
    const { id } = request.params as { id: string };

    const [account] = app.db
      .select({ status: accounts.status, phoneLabel: accounts.phoneLabel })
      .from(accounts)
      .where(and(eq(accounts.id, parseInt(id, 10)), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();

    if (!account) return reply.code(404).send({ error: 'Not Found' });
    return account;
  });

  // GET /api/accounts/:id/qr — SSE stream
  // Fastify SSE pattern: reply.raw + reply.hijack() per fastify-best-practices skill
  app.get('/:id/qr', async (request, reply) => {
    const { id } = request.params as { id: string };
    const accountId = parseInt(id, 10);

    const [account] = app.db
      .select({ id: accounts.id, clientId: accounts.clientId })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();

    if (!account) {
      return reply.code(404).send({ error: 'Not Found' });
    }

    // Take over the raw response — Fastify must not close it automatically
    reply.hijack();
    const raw = reply.raw;

    raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': request.headers.origin || '*',
    });
    raw.write(':\n\n'); // SSE comment to open the stream

    addQRListener(accountId, raw);

    // Clean up when client disconnects
    request.socket.on('close', () => {
      raw.end();
    });
  });

  // POST /api/accounts/:id/pair — request pairing code
  app.post('/:id/pair', async (request, reply) => {
    const { id } = request.params as { id: string };
    const result = pairSchema.safeParse(request.body);
    if (!result.success) {
      return reply.code(400).send({ error: 'Bad Request', message: result.error.message });
    }

    const [account] = app.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, parseInt(id, 10)), eq(accounts.clientId, request.clientId)))
      .limit(1)
      .all();

    if (!account) return reply.code(404).send({ error: 'Not Found' });

    try {
      const code = await requestPairingCode(account.id, result.data.phone);
      return { code };
    } catch (err: any) {
      return reply.code(500).send({ error: 'Failed to get pairing code', message: err.message });
    }
  });
}
