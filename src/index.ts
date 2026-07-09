import { db } from './db/client';
import { buildApp } from './api/app';
import { config } from './config';
import { logger } from './logger';
import { outboundQueue, bulkContacts } from './db/schema';
import { eq } from 'drizzle-orm';
import { restoreConnectedAccounts } from './baileys/manager';
import { startSenderLoop } from './engine/sender-loop';
import { startFollowUpScheduler } from './engine/follow-up';
import { startBulkDripScheduler } from './engine/bulk-drip';

async function main() {
  logger.info('Starting WhatsApp SaaS Bot...');

  // Startup cleanup: reset rows stuck at 'sending' from a previous crash
  db.update(outboundQueue).set({ status: 'pending' }).where(eq(outboundQueue.status, 'sending')).run();
  db.update(bulkContacts).set({ status: 'pending' }).where(eq(bulkContacts.status, 'sending')).run();
  logger.info('Startup cleanup done');

  const app = buildApp(db);

  // Restore all WhatsApp sessions that were connected before restart
  await restoreConnectedAccounts();

  // Start background engines (after Fastify is ready)
  app.ready().then(() => {
    startSenderLoop(db);
    startFollowUpScheduler(db);
    startBulkDripScheduler(db);
  });

  try {
    await app.listen({ port: config.PORT, host: '0.0.0.0' });
  } catch (err) {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
  }
}

main();

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down');
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down');
  process.exit(0);
});

/*
 * Old single-account Baileys code — replaced in Block 3 by src/baileys/manager.ts
 *
 * import { validateMediaFiles, config } from './config';
 * import { startBot } from './bot';
 *
 * async function main() {
 *   validateMediaFiles();
 *   const sessions = config.SESSIONS;
 *   for (const sessionName of sessions) {
 *     startBot(sessionName).catch(error => logger.error({ error, session: sessionName }, 'Failed to start bot'));
 *   }
 * }
 */
