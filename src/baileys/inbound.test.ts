import { describe, it, expect, beforeEach, vi } from 'vitest';
import argon2 from 'argon2';
import { createTestDb } from '../db/test-utils';
import {
  clients,
  accounts,
  accountFeatures,
  fixedReplyConfig,
  keywordRules,
  conversations,
  outboundQueue,
} from '../db/schema';
import { handleInbound } from './inbound';

function makeDb() {
  const db = createTestDb();

  // Seed: client → account → features ON
  const [client] = db.insert(clients).values({ email: 'test@x.com', passwordHash: 'x' }).returning().all();
  const [account] = db
    .insert(accounts)
    .values({ clientId: client.id, phoneLabel: 'test', status: 'connected', sessionPath: 'auth/test' })
    .returning()
    .all();

  db.insert(accountFeatures).values([
    { accountId: account.id, featureKey: 'auto_reply',    enabled: true,  configJson: {} },
    { accountId: account.id, featureKey: 'keyword_reply', enabled: true,  configJson: {} },
    { accountId: account.id, featureKey: 'follow_up',     enabled: false, configJson: { delay_days: 14 } },
    { accountId: account.id, featureKey: 'bulk_message',  enabled: false, configJson: { daily_limit: 30 } },
  ]).run();

  db.insert(fixedReplyConfig).values({
    accountId: account.id,
    replyText: 'Hello from fixed reply',
  }).run();

  db.insert(keywordRules).values([
    { accountId: account.id, triggerKeyword: 'price', matchType: 'exact',    replyText: 'Our price is $99' },
    { accountId: account.id, triggerKeyword: 'help',  matchType: 'contains', replyText: 'How can I help?' },
  ]).run();

  return { db, accountId: account.id };
}

// Mock WASocket — sender-loop does the actual send, not handleInbound
const mockSock = {} as any;

describe('handleInbound', () => {
  it('enqueues fixed reply when fixed_reply_sent=false (first contact)', async () => {
    const { db, accountId } = makeDb();
    await handleInbound(db, mockSock, accountId, 'jid1@s.whatsapp.net', 'hi');

    const queued = db.select().from(outboundQueue).all();
    expect(queued).toHaveLength(1);
    expect(queued[0].sourceFeature).toBe('auto_reply');
    expect(queued[0].priority).toBe(1);

    const conv = db.select().from(conversations).all();
    expect(conv[0].fixedReplySent).toBe(true);
  });

  it('does NOT enqueue keyword reply on first contact even if keyword matches', async () => {
    const { db, accountId } = makeDb();
    await handleInbound(db, mockSock, accountId, 'jid1@s.whatsapp.net', 'price');

    const queued = db.select().from(outboundQueue).all();
    expect(queued).toHaveLength(1); // only fixed reply
    expect(queued[0].sourceFeature).toBe('auto_reply');
  });

  it('enqueues keyword reply (exact) on second contact when keyword matches', async () => {
    const { db, accountId } = makeDb();
    await handleInbound(db, mockSock, accountId, 'jid2@s.whatsapp.net', 'hello'); // first — fixed reply
    await handleInbound(db, mockSock, accountId, 'jid2@s.whatsapp.net', 'price'); // second — keyword

    const queued = db.select().from(outboundQueue).all();
    expect(queued).toHaveLength(2);
    const keyword = queued.find((q) => q.sourceFeature === 'keyword_reply');
    expect(keyword).toBeDefined();
    expect(keyword!.priority).toBe(2);
  });

  it('enqueues keyword reply (contains) on second contact when text contains keyword', async () => {
    const { db, accountId } = makeDb();
    await handleInbound(db, mockSock, accountId, 'jid3@s.whatsapp.net', 'hello');
    await handleInbound(db, mockSock, accountId, 'jid3@s.whatsapp.net', 'I need help please');

    const queued = db.select().from(outboundQueue).all();
    const keyword = queued.find((q) => q.sourceFeature === 'keyword_reply');
    expect(keyword).toBeDefined();
  });

  it('enqueues nothing on second contact when no keyword matches', async () => {
    const { db, accountId } = makeDb();
    await handleInbound(db, mockSock, accountId, 'jid4@s.whatsapp.net', 'hi');   // first
    await handleInbound(db, mockSock, accountId, 'jid4@s.whatsapp.net', 'random message'); // second — no match

    const queued = db.select().from(outboundQueue).all();
    expect(queued).toHaveLength(1); // only the first fixed reply
  });

  it('updates last_inbound_at and resets followup_sent on every message', async () => {
    const { db, accountId } = makeDb();
    await handleInbound(db, mockSock, accountId, 'jid5@s.whatsapp.net', 'hello');

    const conv = db.select().from(conversations).all();
    expect(conv[0].lastInboundAt).toBeTruthy();
    expect(conv[0].followupSent).toBe(false);
  });
});
