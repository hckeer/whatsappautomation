import { eq, lte, asc, and } from 'drizzle-orm';
import type { Db } from '../db/client';
import { outboundQueue, messageLog, accounts, bulkContacts } from '../db/schema';
import { getSocket } from '../baileys/manager';
import { logger } from '../logger';
import { ContentVariator } from 'baileys-antiban';

// Single shared instance — ContentVariator is stateless (pure text transforms)
const variator = new ContentVariator({ zeroWidthChars: true, punctuationVariation: true, synonyms: true });

const BATCH_PER_ACCOUNT = 5;
const JITTER_MIN_MS = 3_000;
const JITTER_MAX_MS = 12_000;
const MAX_RETRIES = 3;
const BACKOFF_BASE_MS = 30_000;

function jitter(): Promise<void> {
  const ms = JITTER_MIN_MS + Math.random() * (JITTER_MAX_MS - JITTER_MIN_MS);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// isRunning prevents overlap if a batch takes > 5s (plan edge-case §22)
let isRunning = false;

export function startSenderLoop(db: Db): void {
  setInterval(async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      await runSenderBatch(db);
    } catch (err) {
      logger.error({ err }, 'Sender loop error');
    } finally {
      isRunning = false;
    }
  }, 5_000);

  logger.info('Sender loop started');
}

async function runSenderBatch(db: Db): Promise<void> {
  const now = new Date();

  // Get connected accounts
  const connectedAccounts = db
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.status, 'connected'))
    .all();

  for (const { id: accountId } of connectedAccounts) {
    const sock = getSocket(accountId);
    if (!sock) continue;

    const rows = db
      .select()
      .from(outboundQueue)
      .where(
        and(
          eq(outboundQueue.status, 'pending'),
          eq(outboundQueue.accountId, accountId),
          lte(outboundQueue.scheduledAt, now),
        ),
      )
      .orderBy(asc(outboundQueue.priority), asc(outboundQueue.scheduledAt))
      .limit(BATCH_PER_ACCOUNT)
      .all();

    for (const row of rows) {
      // Mark sending
      db.update(outboundQueue)
        .set({ status: 'sending' })
        .where(eq(outboundQueue.id, row.id))
        .run();

      await jitter();

      try {
        const payload = row.payloadJson;

        switch (payload.type) {
          case 'text':
            await sock.sendMessage(row.jid, { text: variator.vary(payload.text || '') }, {});
            break;
          case 'image':
            await sock.sendMessage(row.jid, { image: { url: payload.url! }, caption: payload.text ? variator.vary(payload.text) : undefined }, {});
            break;
          case 'audio':
            await sock.sendMessage(row.jid, { audio: { url: payload.url! }, mimetype: 'audio/mp4' }, {});
            break;
          case 'video':
            await sock.sendMessage(row.jid, { video: { url: payload.url! }, caption: payload.text ? variator.vary(payload.text) : undefined }, {});
            break;
          case 'location':
            await sock.sendMessage(row.jid, { location: { degreesLatitude: payload.lat!, degreesLongitude: payload.lng! } }, {});
            break;
        }

        db.update(outboundQueue).set({ status: 'sent' }).where(eq(outboundQueue.id, row.id)).run();

        // Audit log
        db.insert(messageLog).values({
          accountId,
          jid: row.jid,
          direction: 'outbound',
          contentType: payload.type,
          contentRef: payload.url || payload.text || '',
        }).run();

        // Update bulk_contacts if this was a bulk send
        if (row.sourceFeature === 'bulk') {
          db.update(bulkContacts)
            .set({ status: 'sent' })
            .where(and(eq(bulkContacts.accountId, accountId), eq(bulkContacts.phoneNumber, row.jid.replace('@s.whatsapp.net', ''))))
            .run();
        }
      } catch (err) {
        // Antiban intentionally blocked the send (auto-pause, rate limit, timelock).
        // Escalate re-queue delay based on message age — older stalled messages
        // wait longer to prevent hammering a sustained high-risk state:
        //   age < 2h  → 30min  (first block, normal pause)
        //   age 2–6h  → 2hr    (account has been unhealthy a while)
        //   age > 6h  → 4hr    (sustained problem; back off hard)
        if (err instanceof Error && err.message.startsWith('[baileys-antiban]')) {
          const ageMs = Date.now() - new Date(row.createdAt).getTime();
          const delayMs =
            ageMs > 6 * 3_600_000 ? 4 * 3_600_000 :
            ageMs > 2 * 3_600_000 ? 2 * 3_600_000 :
            30 * 60_000;
          const retryAt = new Date(Date.now() + delayMs);
          db.update(outboundQueue)
            .set({ status: 'pending', scheduledAt: retryAt })
            .where(eq(outboundQueue.id, row.id))
            .run();
          logger.warn({ queueId: row.id, ageMs, delayMs }, 'Antiban blocked send — rescheduled');
          continue;
        }

        logger.error({ err, queueId: row.id, jid: row.jid }, 'Send failed');

        const retryCount = row.retryCount + 1;
        if (retryCount >= MAX_RETRIES) {
          db.update(outboundQueue).set({ status: 'failed' }).where(eq(outboundQueue.id, row.id)).run();
          // Mark bulk contact as failed
          if (row.sourceFeature === 'bulk') {
            db.update(bulkContacts)
              .set({ status: 'failed' })
              .where(and(eq(bulkContacts.accountId, accountId), eq(bulkContacts.phoneNumber, row.jid.replace('@s.whatsapp.net', ''))))
              .run();
          }
        } else {
          const backoffMs = BACKOFF_BASE_MS * Math.pow(2, retryCount - 1);
          const retryAt = new Date(Date.now() + backoffMs);
          db.update(outboundQueue)
            .set({ status: 'pending', retryCount, scheduledAt: retryAt })
            .where(eq(outboundQueue.id, row.id))
            .run();
        }
      }
    }
  }
}
