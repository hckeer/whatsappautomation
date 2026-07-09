import { describe, it, expect } from 'vitest';
import { createTestDb } from '../db/test-utils';
import {
  clients, accounts, accountFeatures, followUpConfig, conversations,
} from '../db/schema';
import { getEligibleFollowUps } from './follow-up';

function makeDb(delayDays = 14) {
  const db = createTestDb();

  const [client] = db.insert(clients).values({ email: 'c@x.com', passwordHash: 'x' }).returning().all();
  const [account] = db
    .insert(accounts)
    .values({ clientId: client.id, phoneLabel: 'test', status: 'connected', sessionPath: 'auth/test' })
    .returning()
    .all();

  db.insert(accountFeatures).values({
    accountId: account.id,
    featureKey: 'follow_up',
    enabled: true,
    configJson: { delay_days: delayDays },
  }).run();

  db.insert(followUpConfig).values({
    accountId: account.id,
    messageText: 'Just checking in!',
    delayDays,
  }).run();

  return { db, accountId: account.id };
}

describe('getEligibleFollowUps', () => {
  it('returns conversations silent for >= delay_days where followup_sent=false', () => {
    const { db, accountId } = makeDb(14);

    const past = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000); // 15 days ago

    db.insert(conversations).values({
      accountId,
      jid: 'silent@s.whatsapp.net',
      lastInboundAt: past,
      followupSent: false,
    }).run();

    const results = getEligibleFollowUps(db, new Date());
    expect(results).toHaveLength(1);
    expect(results[0].jid).toBe('silent@s.whatsapp.net');
  });

  it('excludes conversations that received a message within delay window', () => {
    const { db, accountId } = makeDb(14);

    const recent = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000); // 3 days ago
    db.insert(conversations).values({
      accountId,
      jid: 'recent@s.whatsapp.net',
      lastInboundAt: recent,
      followupSent: false,
    }).run();

    const results = getEligibleFollowUps(db, new Date());
    expect(results).toHaveLength(0);
  });

  it('excludes conversations where followup_sent=true', () => {
    const { db, accountId } = makeDb(14);

    const past = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    db.insert(conversations).values({
      accountId,
      jid: 'already@s.whatsapp.net',
      lastInboundAt: past,
      followupSent: true,
    }).run();

    const results = getEligibleFollowUps(db, new Date());
    expect(results).toHaveLength(0);
  });

  it('excludes accounts where follow_up feature is disabled', () => {
    const { db, accountId } = makeDb(14);

    // Disable follow_up for this account
    db.update(accountFeatures)
      .set({ enabled: false })
      .run();

    const past = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    db.insert(conversations).values({
      accountId,
      jid: 'disabled@s.whatsapp.net',
      lastInboundAt: past,
      followupSent: false,
    }).run();

    const results = getEligibleFollowUps(db, new Date());
    expect(results).toHaveLength(0);
  });

  it('respects custom delay_days from config', () => {
    const { db, accountId } = makeDb(7);

    // 8 days ago — eligible under 7-day delay
    const past = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    db.insert(conversations).values({
      accountId,
      jid: 'eligible@s.whatsapp.net',
      lastInboundAt: past,
      followupSent: false,
    }).run();

    const results = getEligibleFollowUps(db, new Date());
    expect(results).toHaveLength(1);
  });

  it('returns { jid, accountId, config } for each eligible conversation', () => {
    const { db, accountId } = makeDb(14);

    const past = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
    db.insert(conversations).values({
      accountId,
      jid: 'check@s.whatsapp.net',
      lastInboundAt: past,
      followupSent: false,
    }).run();

    const results = getEligibleFollowUps(db, new Date());
    expect(results[0]).toMatchObject({
      jid: 'check@s.whatsapp.net',
      accountId,
    });
    expect(results[0].config).toBeTruthy();
    expect(results[0].config.messageText).toBe('Just checking in!');
  });
});
