import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTestDb } from '../db/test-utils';
import {
  clients, accounts, accountFeatures, bulkContacts, outboundQueue,
} from '../db/schema';
import { getBulkBatch } from './bulk-drip';

function makeDb(dailyLimit = 30) {
  const db = createTestDb();

  const [client] = db.insert(clients).values({ email: 'b@x.com', passwordHash: 'x' }).returning().all();
  const [account] = db
    .insert(accounts)
    .values({ clientId: client.id, phoneLabel: 'bulk-test', status: 'connected', sessionPath: 'auth/bulk' })
    .returning()
    .all();

  db.insert(accountFeatures).values({
    accountId: account.id,
    featureKey: 'bulk_message',
    enabled: true,
    configJson: { daily_limit: dailyLimit, message_text: 'Check this out!', delay_ms: 0 },
  }).run();

  return { db, accountId: account.id };
}

describe('getBulkBatch', () => {
  it('returns up to batchSize pending contacts for enabled bulk accounts', () => {
    const { db, accountId } = makeDb(30);

    db.insert(bulkContacts).values([
      { accountId, phoneNumber: '111', status: 'pending' },
      { accountId, phoneNumber: '222', status: 'pending' },
      { accountId, phoneNumber: '333', status: 'pending' },
    ]).run();

    const batch = getBulkBatch(db, new Date(), 3);
    expect(batch).toHaveLength(3);
  });

  it('respects daily_limit — does not return more than (limit - sent_today)', () => {
    const { db, accountId } = makeDb(5);

    // Simulate 4 sent today
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      db.insert(outboundQueue).values({
        accountId,
        jid: `${i}@s.whatsapp.net`,
        sourceFeature: 'bulk',
        payloadJson: { type: 'text', text: 'x' },
        status: 'sent',
        scheduledAt: new Date(),
      }).run();
    }

    db.insert(bulkContacts).values([
      { accountId, phoneNumber: '100', status: 'pending' },
      { accountId, phoneNumber: '200', status: 'pending' },
      { accountId, phoneNumber: '300', status: 'pending' },
    ]).run();

    const batch = getBulkBatch(db, new Date(), 3);
    // Only 1 slot remaining (5 - 4 = 1) — capped at min(3, 1)
    expect(batch.length).toBeLessThanOrEqual(1);
  });

  it('does not return contacts with status=sent or failed', () => {
    const { db, accountId } = makeDb(30);

    db.insert(bulkContacts).values([
      { accountId, phoneNumber: '111', status: 'sent' },
      { accountId, phoneNumber: '222', status: 'failed' },
      { accountId, phoneNumber: '333', status: 'pending' },
    ]).run();

    const batch = getBulkBatch(db, new Date(), 10);
    expect(batch).toHaveLength(1);
    expect(batch[0].phoneNumber).toBe('333');
  });

  it('returns empty array when bulk_message feature is disabled', () => {
    const { db, accountId } = makeDb(30);

    db.update(accountFeatures).set({ enabled: false }).run();

    db.insert(bulkContacts).values({ accountId, phoneNumber: '111', status: 'pending' }).run();

    const batch = getBulkBatch(db, new Date(), 10);
    expect(batch).toHaveLength(0);
  });

  it('returns { phoneNumber, accountId, config } per contact', () => {
    const { db, accountId } = makeDb(30);

    db.insert(bulkContacts).values({ accountId, phoneNumber: '999', status: 'pending' }).run();

    const batch = getBulkBatch(db, new Date(), 10);
    expect(batch[0]).toMatchObject({ phoneNumber: '999', accountId });
    expect(batch[0].config).toBeTruthy();
  });
});
