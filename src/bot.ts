// @ts-nocheck — legacy reference, replaced in new architecture
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import { config } from './config';
import { logger } from './logger';
import { historyTracker } from './history-tracker';
import { sendAutoReply } from './sender';
import pino from 'pino';
import path from 'path';
import qrcode from 'qrcode-terminal';

// Baileys needs its own logger instance, we adapt ours to be silent so it doesn't clutter
const baileysLogger = pino({ level: 'silent' });

export async function startBot(sessionName: string) {
  const { state, saveCreds } = await useMultiFileAuthState(path.join(config.AUTH_DIR, sessionName));
  logger.info({ session: sessionName }, 'Initializing WA connection...');

  const sock = makeWASocket({
    logger: baileysLogger as any,
    printQRInTerminal: true,
    auth: state,
    markOnlineOnConnect: true,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info({ session: sessionName }, `[${sessionName}] Scan this QR code:`);
      qrcode.generate(qr, { small: true });
    }
    
    if (connection === 'close') {
      const shouldReconnect = (lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
      logger.warn({ reason: lastDisconnect?.error }, 'Connection closed');
      
      if (shouldReconnect) {
        logger.info({ session: sessionName }, 'Reconnecting...');
        setTimeout(() => startBot(sessionName), 5000); // 5s backoff
      } else {
        logger.error('Logged out! You need to scan the QR code again. Delete the auth folder and restart.');
        process.exit(1); // Exit so PM2 can eventually restart or admin can intervene
      }
    } else if (connection === 'open') {
      logger.info({ session: sessionName }, 'Connected to WhatsApp successfully');
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      if (!msg.message) continue; // No message content

      const jid = msg.key.remoteJid;
      if (!jid) continue;

      // Track outgoing messages (including those sent from phone or bot itself)
      if (msg.key.fromMe) {
        historyTracker.recordOutgoing(sessionName, jid);
        continue;
      }

      // Ignore group messages
      if (jid.endsWith('@g.us')) {
        continue;
      }

      // It's a private inbound message. Should we reply?
      if (historyTracker.shouldReply(sessionName, jid)) {
        await sendAutoReply(sock, sessionName, jid);
      } else {
        logger.debug({ jid, session: sessionName }, 'Skipping auto-reply (cooldown active)');
      }
    }
  });
  
  return sock;
}
