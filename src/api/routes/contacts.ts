import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and, gt, gte, desc } from 'drizzle-orm';
import * as XLSX from 'xlsx';
import { accounts, bulkContacts, accountFeatures, waChats } from '../../db/schema';
import { authenticate } from '../hooks/authenticate';
import { rePairForChatHistorySync } from '../../baileys/manager';

const addContactSchema = z.object({
  phoneNumber: z.string().min(7).max(20),
  name: z.string().optional(),
});

const mediaItemSchema = z.object({
  url: z.string().url(),
  type: z.enum(['image', 'audio', 'video']),
});

const bulkConfigSchema = z.object({
  messageText: z.string().optional(),
  mediaUrl: z.string().url().optional().nullable(),
  mediaType: z.enum(['image', 'audio', 'video']).optional().nullable(),
  mediaItems: z.array(mediaItemSchema).optional().nullable(),
  dailyLimit: z.number().int().min(1).max(200).optional(),
});

function parseSince(since: string | undefined): Date | null {
  const now = Date.now();
  if (since === '6m') return new Date(now - 183 * 86400_000);
  if (since === '1y') return new Date(now - 365 * 86400_000);
  if (since === '2y') return new Date(now - 730 * 86400_000);
  return null; // all time
}

async function checkOwner(app: FastifyInstance, accountId: number, clientId: number) {
  return app.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), eq(accounts.clientId, clientId)))
    .limit(1)
    .all()[0];
}

export async function contactRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  // GET /api/accounts/:id/contacts — cursor-paginated
  app.get('/:id/contacts', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const { cursor, limit } = request.query as { cursor?: string; limit?: string };
    const take = Math.min(parseInt(limit || '50', 10), 200);

    const rows = app.db
      .select()
      .from(bulkContacts)
      .where(
        cursor
          ? and(eq(bulkContacts.accountId, accountId), gt(bulkContacts.id, parseInt(cursor, 10)))
          : eq(bulkContacts.accountId, accountId),
      )
      .orderBy(desc(bulkContacts.id))
      .limit(take + 1)
      .all();

    const hasMore = rows.length > take;
    const items = rows.slice(0, take);
    const nextCursor = hasMore ? String(items[items.length - 1].id) : null;

    return { items, nextCursor };
  });

  // POST /api/accounts/:id/contacts — add single contact
  app.post('/:id/contacts', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const result = addContactSchema.safeParse(request.body);
    if (!result.success) return reply.code(400).send({ error: 'Bad Request', message: result.error.message });

    const [contact] = app.db
      .insert(bulkContacts)
      .values({ accountId, phoneNumber: result.data.phoneNumber, name: result.data.name ?? null })
      .onConflictDoNothing()
      .returning()
      .all();

    reply.code(201);
    return contact || { ok: true, message: 'Contact already exists' };
  });

  // DELETE /api/accounts/:id/contacts/:cid
  app.delete('/:id/contacts/:cid', async (request, reply) => {
    const { id, cid } = request.params as { id: string; cid: string };
    const accountId = parseInt(id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    app.db
      .delete(bulkContacts)
      .where(and(eq(bulkContacts.id, parseInt(cid, 10)), eq(bulkContacts.accountId, accountId)))
      .run();

    return { ok: true };
  });

  // POST /api/accounts/:id/contacts/import — CSV or Excel upload
  app.post('/:id/contacts/import', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const data = await request.file();
    if (!data) return reply.code(400).send({ error: 'No file uploaded' });

    const chunks: Buffer[] = [];
    for await (const chunk of data.file) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);

    const isExcel = data.mimetype.includes('spreadsheet') || data.filename?.endsWith('.xlsx') || data.filename?.endsWith('.xls');
    const isCsv = data.mimetype.includes('csv') || data.filename?.endsWith('.csv');

    if (!isExcel && !isCsv) {
      return reply.code(400).send({ error: 'Unsupported file type. Use CSV or Excel.' });
    }

    let rows: { phone?: string; name?: string }[] = [];

    try {
      const wb = XLSX.read(buffer, { type: 'buffer' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, string>>(ws, { defval: '' });

      const norm = (k: string) => k.toLowerCase().replace(/[\s_\-]/g, '');
      const PHONE_KEYS = new Set(['phone', 'phonenumber', 'mobile', 'mobilenumber', 'number', 'tel', 'telephone', 'contact', 'contactnumber']);
      const NAME_KEYS = new Set(['name', 'fullname', 'contactname', 'customername']);

      rows = raw.map((r) => {
        const keys = Object.keys(r);
        const phoneKey = keys.find(k => PHONE_KEYS.has(norm(k)));
        const nameKey  = keys.find(k => NAME_KEYS.has(norm(k)));
        const phone = phoneKey ? String(r[phoneKey]).replace(/\s+/g, '').trim() : '';
        const name  = nameKey  ? String(r[nameKey]).trim() : '';
        return { phone, name };
      });
    } catch (err: any) {
      return reply.code(400).send({ error: 'Failed to parse file', message: err.message });
    }

    const valid = rows.filter(
      (r): r is { phone: string; name?: string } =>
        typeof r.phone === 'string' && r.phone.length >= 7,
    );
    if (valid.length === 0) {
      return reply.code(400).send({ error: 'No valid phone numbers found. Ensure a "phone" column exists.' });
    }

    // Bulk upsert (onConflictDoNothing for duplicates per plan §13)
    let imported = 0;
    for (const { phone, name } of valid) {
      const result = app.db
        .insert(bulkContacts)
        .values({ accountId, phoneNumber: phone, name: name ?? null })
        .onConflictDoNothing()
        .run();
      if (result.changes > 0) imported++;
    }

    return { imported, total: valid.length, skipped: valid.length - imported };
  });

  // POST /api/accounts/:id/wa-chats/sync — logout + wipe session + re-pair so WhatsApp
  // pushes history on first registration. Frontend must show QR and wait for connected.
  app.post('/:id/wa-chats/sync', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    rePairForChatHistorySync(accountId).catch((err) => {
      // logged inside manager; surface nothing here — client polls status / SSE
      void err;
    });
    return {
      ok: true,
      requiresQr: true,
      message: 'Session reset — scan the QR code to re-link WhatsApp. Chat history syncs after connect.',
    };
  });

  // GET /api/accounts/:id/wa-chats/count?since=6m|1y|2y
  app.get('/:id/wa-chats/count', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const { since } = request.query as { since?: string };
    const cutoff = parseSince(since);

    const rows = app.db
      .select()
      .from(waChats)
      .where(cutoff
        ? and(eq(waChats.accountId, accountId), gte(waChats.lastConversationAt, cutoff))
        : eq(waChats.accountId, accountId))
      .all();

    return { count: rows.length };
  });

  // POST /api/accounts/:id/wa-chats/import?since=6m|1y|2y
  app.post('/:id/wa-chats/import', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const { since } = request.query as { since?: string };
    const cutoff = parseSince(since);

    const chats = app.db
      .select()
      .from(waChats)
      .where(cutoff
        ? and(eq(waChats.accountId, accountId), gte(waChats.lastConversationAt, cutoff))
        : eq(waChats.accountId, accountId))
      .all();

    if (chats.length === 0) return reply.code(400).send({ error: 'No contacts found for that time range.' });

    let imported = 0;
    for (const chat of chats) {
      // JID format: 977XXXXXXXXX@s.whatsapp.net — strip the suffix for storage
      const phone = chat.jid.replace(/@.*$/, '');
      const result = app.db
        .insert(bulkContacts)
        .values({ accountId, phoneNumber: phone, name: chat.name ?? null })
        .onConflictDoNothing()
        .run();
      if (result.changes > 0) imported++;
    }

    return { imported, total: chats.length, skipped: chats.length - imported };
  });

  // GET /api/accounts/:id/bulk-config
  app.get('/:id/bulk-config', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const feature = app.db
      .select({ enabled: accountFeatures.enabled, configJson: accountFeatures.configJson })
      .from(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.featureKey, 'bulk_message')))
      .limit(1)
      .all()[0];

    return feature || { enabled: false, configJson: { daily_limit: 30 } };
  });

  // PUT /api/accounts/:id/bulk-config
  app.put('/:id/bulk-config', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const parsed = bulkConfigSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Bad Request', message: parsed.error.message });

    const { dailyLimit, mediaItems, ...rest } = parsed.data;

    const existing = app.db
      .select({ configJson: accountFeatures.configJson })
      .from(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.featureKey, 'bulk_message')))
      .limit(1)
      .all()[0];

    const mergedConfig = {
      ...(existing?.configJson || {}),
      ...(dailyLimit !== undefined ? { daily_limit: dailyLimit } : {}),
      ...(rest.messageText !== undefined ? { message_text: rest.messageText } : {}),
      ...(rest.mediaUrl !== undefined ? { media_url: rest.mediaUrl } : {}),
      ...(rest.mediaType !== undefined ? { media_type: rest.mediaType } : {}),
      ...(mediaItems !== undefined ? { media_items: mediaItems } : {}),
    };

    app.db
      .insert(accountFeatures)
      .values({ accountId, featureKey: 'bulk_message', enabled: false, configJson: mergedConfig })
      .onConflictDoUpdate({
        target: [accountFeatures.accountId, accountFeatures.featureKey],
        set: { configJson: mergedConfig },
      })
      .run();

    return { ok: true };
  });

  // PUT /api/accounts/:id/bulk-toggle
  app.put('/:id/bulk-toggle', async (request, reply) => {
    const accountId = parseInt((request.params as { id: string }).id, 10);
    if (!await checkOwner(app, accountId, request.clientId)) return reply.code(404).send({ error: 'Not Found' });

    const { enabled } = request.body as { enabled: boolean };
    app.db
      .insert(accountFeatures)
      .values({ accountId, featureKey: 'bulk_message', enabled })
      .onConflictDoUpdate({
        target: [accountFeatures.accountId, accountFeatures.featureKey],
        set: { enabled },
      })
      .run();

    return { ok: true };
  });
}
