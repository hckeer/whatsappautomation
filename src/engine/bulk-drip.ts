import { eq, and, gte, count, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  accountFeatures,
  bulkContacts,
  outboundQueue,
  accounts,
  type MediaItem,
} from '../db/schema';
import { buildPayloads } from './payloads';
import { logger } from '../logger';

const DEFAULT_BATCH_SIZE = 3;
const INTERVAL_MS = 2 * 60 * 1000; // 2 minutes

export interface BulkTarget {
  id: number;
  phoneNumber: string;
  accountId: number;
  config: {
    messageText: string;
    mediaUrl: string | null;
    mediaType: 'image' | 'audio' | 'video' | null;
    mediaItems: MediaItem[] | null;
    dailyLimit: number;
  };
}

/**
 * Pure function — returns the next batch of pending contacts eligible for bulk send.
 * Respects daily_limit by counting outbound_queue rows sent today per account.
 */
export function getBulkBatch(db: Db, now: Date, batchSize: number = DEFAULT_BATCH_SIZE): BulkTarget[] {
  // Get all accounts with bulk_message enabled (connected)
  const enabledFeatures = db
    .select({ accountId: accountFeatures.accountId, configJson: accountFeatures.configJson })
    .from(accountFeatures)
    .where(
      and(
        eq(accountFeatures.featureKey, 'bulk_message'),
        eq(accountFeatures.enabled, true),
      ),
    )
    .all();

  if (enabledFeatures.length === 0) return [];

  // Midnight today in local time
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);

  const results: BulkTarget[] = [];

  for (const { accountId, configJson } of enabledFeatures) {
    const cfg = (configJson || {}) as Record<string, unknown>;
    const dailyLimit = typeof cfg.daily_limit === 'number' ? cfg.daily_limit : 30;
    const messageText = typeof cfg.message_text === 'string' ? cfg.message_text : '';
    const mediaUrl = typeof cfg.media_url === 'string' ? cfg.media_url : null;
    const mediaType = (cfg.media_type as 'image' | 'audio' | 'video' | null) || null;
    const mediaItems = Array.isArray(cfg.media_items) ? (cfg.media_items as MediaItem[]) : null;

    // Count how many bulk messages we've sent today (no counter column — midnight resets automatically)
    const [{ total }] = db
      .select({ total: count() })
      .from(outboundQueue)
      .where(
        and(
          eq(outboundQueue.accountId, accountId),
          eq(outboundQueue.sourceFeature, 'bulk'),
          eq(outboundQueue.status, 'sent'),
          gte(outboundQueue.scheduledAt, midnight),
        ),
      )
      .all();

    const remaining = dailyLimit - Number(total);
    if (remaining <= 0) continue;

    const take = Math.min(batchSize, remaining);

    // ORDER BY RANDOM() for human-paced drip (plan §13)
    const pending = db
      .select({ id: bulkContacts.id, phoneNumber: bulkContacts.phoneNumber })
      .from(bulkContacts)
      .where(
        and(
          eq(bulkContacts.accountId, accountId),
          eq(bulkContacts.status, 'pending'),
        ),
      )
      .orderBy(sql`RANDOM()`)
      .limit(take)
      .all();

    for (const contact of pending) {
      results.push({
        id: contact.id,
        phoneNumber: contact.phoneNumber,
        accountId,
        config: { messageText, mediaUrl, mediaType, mediaItems, dailyLimit },
      });
    }
  }

  return results;
}

let bulkIsRunning = false;

export function startBulkDripScheduler(db: Db): void {
  setInterval(async () => {
    if (bulkIsRunning) return;
    bulkIsRunning = true;
    try {
      const now = new Date();
      const batch = getBulkBatch(db, now, DEFAULT_BATCH_SIZE);
      if (batch.length === 0) return;

      logger.info({ count: batch.length }, 'Bulk drip scheduler — enqueuing batch');

      for (const { id, phoneNumber, accountId, config } of batch) {
        const jid = `${phoneNumber}@s.whatsapp.net`;
        const payloads = buildPayloads(config.messageText, config.mediaUrl, config.mediaType, config.mediaItems);

        db.update(bulkContacts)
          .set({ status: 'sending' })
          .where(eq(bulkContacts.id, id))
          .run();

        for (const payloadJson of payloads) {
          db.insert(outboundQueue)
            .values({ accountId, jid, sourceFeature: 'bulk', payloadJson, priority: 4 })
            .run();
        }
      }
    } catch (err) {
      logger.error({ err }, 'Bulk drip scheduler error');
    } finally {
      bulkIsRunning = false;
    }
  }, INTERVAL_MS);

  logger.info('Bulk drip scheduler started (2min interval)');
}
