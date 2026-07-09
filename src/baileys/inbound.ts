import type { WASocket } from '@whiskeysockets/baileys';
import { eq, and } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  accountFeatures,
  fixedReplyConfig,
  keywordRules,
  conversations,
  outboundQueue,
} from '../db/schema';
import { buildPayloads } from '../engine/payloads';

/**
 * Pure business logic for inbound messages.
 * Does not call sock.sendMessage directly — all sends go through outbound_queue → sender-loop.
 * Testable without any Baileys mock.
 */
export async function handleInbound(
  db: Db,
  sock: WASocket, // kept in signature for future direct-send needs; unused here
  accountId: number,
  jid: string,
  text: string,
): Promise<void> {
  const now = new Date();

  // ── Load feature flags ────────────────────────────────────────────────────
  const features = db
    .select()
    .from(accountFeatures)
    .where(eq(accountFeatures.accountId, accountId))
    .all();

  const autoReplyOn = features.find((f) => f.featureKey === 'auto_reply')?.enabled ?? false;
  const keywordOn   = features.find((f) => f.featureKey === 'keyword_reply')?.enabled ?? false;

  if (!autoReplyOn) return;

  // ── Upsert conversation row ───────────────────────────────────────────────
  const existing = db
    .select()
    .from(conversations)
    .where(and(eq(conversations.accountId, accountId), eq(conversations.jid, jid)))
    .limit(1)
    .all()[0];

  if (!existing) {
    db.insert(conversations)
      .values({ accountId, jid, lastInboundAt: now, followupSent: false })
      .run();
  } else {
    db.update(conversations)
      .set({ lastInboundAt: now, followupSent: false })
      .where(and(eq(conversations.accountId, accountId), eq(conversations.jid, jid)))
      .run();
  }

  const fixedReplySent = existing?.fixedReplySent ?? false;

  // ── Two-tier auto-reply logic (plan §6.1) ─────────────────────────────────
  if (!fixedReplySent) {
    // First ever contact — send fixed reply
    const fixed = db
      .select()
      .from(fixedReplyConfig)
      .where(eq(fixedReplyConfig.accountId, accountId))
      .limit(1)
      .all()[0];

    if (fixed) {
      const payloads = buildPayloads(fixed.replyText, fixed.mediaUrl, fixed.mediaType, fixed.mediaItemsJson);
      for (const payloadJson of payloads) {
        db.insert(outboundQueue)
          .values({ accountId, jid, sourceFeature: 'auto_reply', payloadJson, priority: 1 })
          .run();
      }
    }

    // Mark fixed reply sent — keyword check skipped on this message (plan §6.1)
    db.update(conversations)
      .set({ fixedReplySent: true })
      .where(and(eq(conversations.accountId, accountId), eq(conversations.jid, jid)))
      .run();

    return;
  }

  // ── Keyword matching (only when fixed reply already sent) ─────────────────
  if (!keywordOn) return;

  const rules = db
    .select()
    .from(keywordRules)
    .where(eq(keywordRules.accountId, accountId))
    .all();

  const lowerText = text.toLowerCase();
  const matched = rules.find((r) => {
    const kw = r.triggerKeyword.toLowerCase();
    return r.matchType === 'exact' ? lowerText === kw : lowerText.includes(kw);
  });

  if (!matched) return;

  const payloads = buildPayloads(matched.replyText, matched.mediaUrl, matched.mediaType, matched.mediaItemsJson);
  for (const payloadJson of payloads) {
    db.insert(outboundQueue)
      .values({ accountId, jid, sourceFeature: 'keyword_reply', payloadJson, priority: 2 })
      .run();
  }
}
