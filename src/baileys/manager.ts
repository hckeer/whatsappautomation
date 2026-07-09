import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import type { WASocket } from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import path from 'path';
import { eq } from 'drizzle-orm';
import {
  wrapSocket,
  classifyDisconnect,
  getStealthSocketConfig,
  rampPresenceAfterConnect,
  AbortError,
} from 'baileys-antiban';
import { db } from '../db/client';
import { accounts, accountFeatures, waChats } from '../db/schema';
import { config } from '../config';
import { logger } from '../logger';
import { handleInbound } from './inbound';

// Pino instance for Baileys — silent to avoid cluttering app logs
const baileysLogger = pino({ level: 'silent' });

// Per-account antiban state lives alongside the SQLite DB
const ANTIBAN_DIR = path.resolve(path.dirname(config.DB_PATH));
const antibanStatePath = (id: number) => path.join(ANTIBAN_DIR, `antiban-${id}.json`);

interface SocketEntry {
  sock: WASocket;
}

const sockets = new Map<number, SocketEntry>();
// Lives independently of the socket so listeners can be registered before the socket is ready
const qrListeners = new Map<number, Set<import('http').ServerResponse>>();
// Accounts being manually stopped — close handler skips auto-reconnect for these
const manuallyStopping = new Set<number>();

export async function startAccount(
  accountId: number,
  opts: { usePairingCode?: boolean; syncFullHistory?: boolean } = {},
): Promise<void> {
  const [account] = db
    .select()
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1)
    .all();

  if (!account) {
    logger.error({ accountId }, 'startAccount: account not found');
    return;
  }

  const sessionPath = path.resolve(config.AUTH_DIR, path.basename(account.sessionPath));
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const { version } = await fetchLatestBaileysVersion();

  const rawSock = makeWASocket({
    ...(getStealthSocketConfig() as any),
    logger: baileysLogger as any,
    printQRInTerminal: false,
    auth: state,
    version,
    // Only true on fresh re-pair for chat import — normal reconnects stay false
    syncFullHistory: opts.syncFullHistory ?? false,
    ...(opts.usePairingCode ? { usePairingCode: true } : {}),
  } as any);

  const sock = wrapSocket(rawSock as any, {
    preset: 'conservative',
    autoPauseAt: 'high',
    persist: antibanStatePath(accountId),
    logging: false,
    // Rate-ramp after reconnect — don't blast at full speed immediately
    reconnectThrottle: { enabled: true, rampDurationMs: 60_000, initialRateMultiplier: 0.1, rampSteps: 6 },
    // Detect retry spirals (same message failing repeatedly)
    retryTracker: { enabled: true, maxRetries: 5, spiralThreshold: 3 },
    // Strangers get 2.5× delay — critical for bulk sends to cold contacts
    contactGraph: { enabled: true },
    // Detect Bad MAC degradation before it causes bans
    sessionStability: { enabled: true, healthMonitoring: true, badMacThreshold: 3, badMacWindowMs: 60_000 },
    // Block sends to contacts with <10% reply rate after 5 outbound messages
    replyRatio: { enabled: true, minRatio: 0.10, minMessagesBeforeEnforce: 5, cooldownHoursOnViolation: 24 },
    // Resolve LID↔PN form mismatches — prevents Bad MAC / No Session decrypt errors
    jidCanonicalizer: { enabled: true, canonical: 'pn' },
    // Day/night multiplier — 3am sends wait longer, 10am-6pm sends are faster
    presence: { enabled: true, enableCircadianRhythm: true, timezone: config.TIMEZONE, activityCurve: 'office' },
  } as any) as unknown as WASocket;

  const ac = new AbortController();

  sockets.set(accountId, { sock });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      const listenerCount = qrListeners.get(accountId)?.size ?? 0;
      logger.info({ accountId, listenerCount }, 'QR code generated');
      broadcastSSE(accountId, { type: 'qr', data: qr });
    }

    if (connection === 'open') {
      logger.info({ accountId }, 'WhatsApp connected');
      db.update(accounts)
        .set({ status: 'connected' })
        .where(eq(accounts.id, accountId))
        .run();
      broadcastSSE(accountId, { type: 'connected' });
      closeSSEListeners(accountId);
      // Delay presence broadcast 45–120s — looks like a human unlocking their phone
      rampPresenceAfterConnect(sock as any, { minDelayMs: 45_000, maxDelayMs: 120_000, signal: ac.signal })
        .catch((err: unknown) => {
          if (!(err instanceof AbortError)) logger.warn({ accountId }, 'Presence ramp error');
        });
    }

    if (connection === 'close') {
      ac.abort(); // cancel any in-flight presence ramp before we tear down

      // Stale close: a newer socket already replaced this one (restart / re-pair).
      // Ignore entirely — do not touch DB status or the sockets map.
      if (sockets.get(accountId)?.sock !== sock) {
        manuallyStopping.delete(accountId);
        return;
      }

      // Manual stop (restartAccount / re-pair called sock.end()) —
      // the caller handles reconnection directly; skip the auto-reconnect path.
      if (manuallyStopping.has(accountId)) {
        manuallyStopping.delete(accountId);
        sockets.delete(accountId);
        return;
      }

      const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;

      // 515 = DisconnectReason.restartRequired — always reconnect; antiban misclassifies it as permanent
      const classification = statusCode === 515
        ? { shouldReconnect: true, backoffMs: 3_000 }
        : classifyDisconnect(statusCode as number);

      if (!classification.shouldReconnect) {
        logger.warn({ accountId, statusCode }, 'Account disconnected permanently — marking banned');
        db.update(accounts)
          .set({ status: 'banned' })
          .where(eq(accounts.id, accountId))
          .run();
        broadcastSSE(accountId, { type: 'error', message: 'Account logged out from WhatsApp' });
        closeSSEListeners(accountId);
        sockets.delete(accountId);
      } else {
        const backoff = classification.backoffMs ?? 5_000;
        logger.warn({ accountId, statusCode, backoff }, 'Connection closed — reconnecting');
        db.update(accounts)
          .set({ status: 'disconnected' })
          .where(eq(accounts.id, accountId))
          .run();
        sockets.delete(accountId);
        // SSE listeners are kept alive so browser receives the next QR automatically
        setTimeout(() => startAccount(accountId), backoff);
      }
    }
  });

  const upsertChats = (chats: Array<{ id?: string; name?: string; conversationTimestamp?: unknown }>) => {
    let saved = 0;
    for (const chat of chats) {
      // skip groups, broadcasts, and LID-format JIDs (not real phone numbers)
      if (!chat.id || chat.id.endsWith('@g.us') || chat.id.endsWith('@broadcast') || chat.id.endsWith('@lid')) continue;
      const rawTs = chat.conversationTimestamp;
      if (!rawTs) continue;
      const tsMs = (typeof rawTs === 'object' && rawTs !== null && 'toNumber' in rawTs)
        ? (rawTs as { toNumber(): number }).toNumber() * 1000
        : Number(rawTs) * 1000;
      if (isNaN(tsMs) || tsMs <= 0) continue;

      db.insert(waChats)
        .values({ accountId, jid: chat.id, name: chat.name ?? null, lastConversationAt: new Date(tsMs) })
        .onConflictDoUpdate({
          target: [waChats.accountId, waChats.jid],
          set: { name: chat.name ?? null, lastConversationAt: new Date(tsMs) },
        })
        .run();
      saved++;
    }
    return saved;
  };

  // fires once on initial account registration — populates wa_chats with recent chat list
  sock.ev.on('messaging-history.set', ({ chats }) => {
    const saved = upsertChats(chats as Parameters<typeof upsertChats>[0]);
    if (saved > 0) logger.info({ accountId, received: chats.length, saved }, 'wa_chats: history sync');
  });

  // fires incrementally as conversations happen — keeps wa_chats current
  sock.ev.on('chats.upsert', (chats) => {
    const saved = upsertChats(chats as Parameters<typeof upsertChats>[0]);
    if (saved > 0) logger.info({ accountId, saved }, 'wa_chats: incremental upsert');
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      if (!msg.message || msg.key.fromMe) continue;
      const jid = msg.key.remoteJid;
      if (!jid || jid.endsWith('@g.us')) continue; // skip groups

      const text =
        msg.message.conversation ||
        msg.message.extendedTextMessage?.text ||
        '';

      await handleInbound(db, sock, accountId, jid, text);
    }
  });
}

export async function stopAccount(accountId: number): Promise<void> {
  const entry = sockets.get(accountId);
  if (!entry) return;

  manuallyStopping.add(accountId);
  try {
    await entry.sock.logout();
  } catch {
    try { entry.sock.end(undefined); } catch { /* ignore */ }
  }

  sockets.delete(accountId);
  qrListeners.delete(accountId);
  manuallyStopping.delete(accountId);
  db.update(accounts).set({ status: 'disconnected' }).where(eq(accounts.id, accountId)).run();
}

/** Soft restart — closes socket without sending logout to WhatsApp, then reconnects */
export async function restartAccount(accountId: number): Promise<void> {
  const entry = sockets.get(accountId);
  if (entry) {
    manuallyStopping.add(accountId);
    try { entry.sock.end(undefined); } catch { /* ignore */ }
    sockets.delete(accountId);
    qrListeners.delete(accountId);
  }
  db.update(accounts).set({ status: 'disconnected' }).where(eq(accounts.id, accountId)).run();
  await startAccount(accountId);
}

/**
 * Force a fresh WhatsApp pairing so history sync can run.
 * WhatsApp only pushes chat history on first registration of a session —
 * reconnecting an existing session never re-sends it.
 * Flow: logout → wipe auth files → clear wa_chats → start with syncFullHistory.
 * Frontend must show QR and wait for connected + messaging-history.set.
 */
export async function rePairForChatHistorySync(accountId: number): Promise<void> {
  const [account] = db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1).all();
  if (!account) return;

  const entry = sockets.get(accountId);
  if (entry) {
    manuallyStopping.add(accountId);
    try {
      await entry.sock.logout();
    } catch {
      try { entry.sock.end(undefined); } catch { /* ignore */ }
    }
    sockets.delete(accountId);
  }
  // Keep qrListeners alive so the frontend SSE stream receives the new QR

  const absPath = path.resolve(config.AUTH_DIR, path.basename(account.sessionPath));
  const { rm } = await import('fs/promises');
  await rm(absPath, { recursive: true, force: true }).catch(() => {});

  // Clear stale chat rows so count reflects the new sync only
  db.delete(waChats).where(eq(waChats.accountId, accountId)).run();

  db.update(accounts).set({ status: 'pending' }).where(eq(accounts.id, accountId)).run();
  logger.info({ accountId }, 'rePairForChatHistorySync: session wiped, awaiting QR scan');

  await startAccount(accountId, { syncFullHistory: true });
}

export async function purgeAccount(accountId: number, sessionPath: string): Promise<void> {
  await stopAccount(accountId).catch(() => {});
  const absPath = path.resolve(config.AUTH_DIR, path.basename(sessionPath));
  const { rm } = await import('fs/promises');
  await rm(absPath, { recursive: true, force: true }).catch(() => {});
}

export function getSocket(accountId: number): WASocket | undefined {
  return sockets.get(accountId)?.sock;
}

/** Returns the antiban health/stats for an account — use in the stats API route */
export function getAntibanStats(accountId: number): Record<string, unknown> | null {
  const entry = sockets.get(accountId);
  if (!entry) return null;
  return (entry.sock as any).antiban?.getStats() ?? null;
}

/** Attach an SSE response to receive QR / connected / error events */
export function addQRListener(accountId: number, res: import('http').ServerResponse): void {
  if (!qrListeners.has(accountId)) {
    qrListeners.set(accountId, new Set());
  }
  qrListeners.get(accountId)!.add(res);
}

/** Fastify: pairing code request — restarts socket in pairing mode */
export async function requestPairingCode(accountId: number, phone: string): Promise<string> {
  const existing = sockets.get(accountId);
  if (existing) {
    manuallyStopping.add(accountId);
    try { existing.sock.end(undefined); } catch { /* ignore */ }
    sockets.delete(accountId);
  }

  await startAccount(accountId, { usePairingCode: true });

  const entry = sockets.get(accountId);
  if (!entry) throw new Error('Failed to start socket for pairing');

  const code = await entry.sock.requestPairingCode(phone.replace(/\D/g, ''));
  return code;
}

function broadcastSSE(accountId: number, data: Record<string, unknown>): void {
  const listeners = qrListeners.get(accountId);
  if (!listeners) return;

  const chunk = `data: ${JSON.stringify(data)}\n\n`;
  for (const res of listeners) {
    try {
      res.write(chunk);
    } catch {
      listeners.delete(res);
    }
  }
}

function closeSSEListeners(accountId: number): void {
  const listeners = qrListeners.get(accountId);
  if (!listeners) return;

  for (const res of listeners) {
    try {
      res.end();
    } catch {
      // already closed
    }
  }
  qrListeners.delete(accountId);
}

/** On startup: restore all connected accounts */
export async function restoreConnectedAccounts(): Promise<void> {
  const connectedAccounts = db
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.status, 'connected'))
    .all();

  logger.info({ count: connectedAccounts.length }, 'Restoring connected accounts');

  for (let i = 0; i < connectedAccounts.length; i++) {
    const { id } = connectedAccounts[i];
    if (i > 0) await new Promise((r) => setTimeout(r, 3_000));
    startAccount(id).catch((err) =>
      logger.error({ err, accountId: id }, 'Failed to restore account'),
    );
  }
}
