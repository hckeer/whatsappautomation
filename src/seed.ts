/**
 * Run once after first migration:
 *   SEED_EMAIL=your@email.com SEED_PASSWORD=yourpass npx tsx src/seed.ts
 */
import { db } from './db/client';
import { clients, accounts, accountFeatures } from './db/schema';
import argon2 from 'argon2';

const email = process.env.SEED_EMAIL;
const password = process.env.SEED_PASSWORD;

if (!email || !password) {
  console.error('Set SEED_EMAIL and SEED_PASSWORD in .env (or export them)');
  process.exit(1);
}

async function run() {
  const passwordHash = await argon2.hash(password!);

  const [client] = db
    .insert(clients)
    .values({ email: email!, passwordHash })
    .returning()
    .all();

  console.log(`Created client: ${client.email} (id=${client.id})`);

  const [account] = db
    .insert(accounts)
    .values({
      clientId: client.id,
      phoneLabel: 'bot2 (imported)',
      status: 'connected',
      sessionPath: 'auth/bot2',
    })
    .returning()
    .all();

  console.log(`Created account: "${account.phoneLabel}" (id=${account.id})`);

  const featureDefaults = [
    { featureKey: 'auto_reply' as const,    enabled: false, configJson: {} },
    { featureKey: 'keyword_reply' as const, enabled: false, configJson: {} },
    { featureKey: 'follow_up' as const,     enabled: false, configJson: { delay_days: 14 } },
    { featureKey: 'bulk_message' as const,  enabled: false, configJson: { daily_limit: 30 } },
  ];

  db.insert(accountFeatures)
    .values(featureDefaults.map((f) => ({ accountId: account.id, ...f })))
    .run();

  console.log('Seeded 4 feature defaults for the account.');
  console.log('Remove SEED_EMAIL and SEED_PASSWORD from .env after this run.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
