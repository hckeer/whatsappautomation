import { eq, and, lt, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  accountFeatures,
  followUpConfig,
  conversations,
  outboundQueue,
  accounts,
} from '../db/schema';
import { buildPayloads } from './payloads';
import { logger } from '../logger';

export interface FollowUpTarget {
  jid: string;
  accountId: number;
  config: {
    messageText: string | null;
    mediaUrl: string | null;
    mediaType: 'image' | 'audio' | 'video' | null;
    mediaItems: import('../db/schema').MediaItem[] | null;
    delayDays: number;
  };
}

/**
 * Pure function — no side effects, no I/O beyond DB reads.
 * Returns all conversations eligible for a follow-up as of `now`.
 */
export function getEligibleFollowUps(db: Db, now: Date): FollowUpTarget[] {
  // Get all accounts with follow_up enabled
  const enabledAccounts = db
    .select({ accountId: accountFeatures.accountId })
    .from(accountFeatures)
    .where(
      and(
        eq(accountFeatures.featureKey, 'follow_up'),
        eq(accountFeatures.enabled, true),
      ),
    )
    .all();

  if (enabledAccounts.length === 0) return [];

  const results: FollowUpTarget[] = [];

  for (const { accountId } of enabledAccounts) {
    // Get follow-up config for this account
    const config = db
      .select()
      .from(followUpConfig)
      .where(eq(followUpConfig.accountId, accountId))
      .limit(1)
      .all()[0];

    if (!config) continue;

    const cutoff = new Date(now.getTime() - config.delayDays * 24 * 60 * 60 * 1000);

    // Find conversations silent for >= delay_days and no follow-up sent yet
    const eligible = db
      .select({ jid: conversations.jid })
      .from(conversations)
      .where(
        and(
          eq(conversations.accountId, accountId),
          eq(conversations.followupSent, false),
          isNotNull(conversations.lastInboundAt),
          lt(conversations.lastInboundAt, cutoff),
        ),
      )
      .all();

    for (const { jid } of eligible) {
      results.push({
        jid,
        accountId,
        config: {
          messageText: config.messageText,
          mediaUrl: config.mediaUrl,
          mediaType: config.mediaType,
          mediaItems: config.mediaItemsJson ?? null,
          delayDays: config.delayDays,
        },
      });
    }
  }

  return results;
}

/** Scheduler — runs getEligibleFollowUps and enqueues sends */
export function startFollowUpScheduler(db: Db): void {
  const ONE_HOUR = 3_600_000;

  setInterval(() => {
    const now = new Date();
    const targets = getEligibleFollowUps(db, now);
    logger.info({ count: targets.length }, 'Follow-up scheduler run');

    for (const { jid, accountId, config } of targets) {
      const payloads = buildPayloads(config.messageText, config.mediaUrl, config.mediaType, config.mediaItems);
      for (const payloadJson of payloads) {
        db.insert(outboundQueue)
          .values({ accountId, jid, sourceFeature: 'follow_up', payloadJson, priority: 3 })
          .run();
      }

      // Mark followup_sent to prevent duplicates
      db.update(conversations)
        .set({ followupSent: true })
        .where(and(eq(conversations.accountId, accountId), eq(conversations.jid, jid)))
        .run();
    }
  }, ONE_HOUR);

  logger.info('Follow-up scheduler started (1h interval)');
}
