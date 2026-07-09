// @ts-nocheck — legacy reference, replaced in new architecture
import { WASocket } from '@whiskeysockets/baileys';
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { logger } from './logger';
import { historyTracker } from './history-tracker';

const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

// --- OPTIMIZATION: PRE-LOAD MEDIA INTO MEMORY ---
// This prevents the bot from reading the hard drive 11 times every time someone messages you.
const mediaCache: {
  images: { name: string, buffer: Buffer }[];
  audio: { name: string, buffer: Buffer }[];
  video: { name: string, buffer: Buffer }[];
  docs: { name: string, buffer: Buffer }[];
} = {
  images: [],
  audio: [],
  video: [],
  docs: []
};

function preloadMedia(folderPath: string | undefined, cacheArray: { name: string, buffer: Buffer }[]) {
  if (!folderPath) return;
  try {
    const stats = fs.statSync(folderPath);
    if (stats.isDirectory()) {
      const files = fs.readdirSync(folderPath);
      for (const file of files) {
        const filePath = path.join(folderPath, file);
        if (fs.statSync(filePath).isFile()) {
          cacheArray.push({ name: file, buffer: fs.readFileSync(filePath) });
        }
      }
    } else {
      cacheArray.push({ name: path.basename(folderPath), buffer: fs.readFileSync(folderPath) });
    }
  } catch (err) {
    logger.warn({ err, folderPath }, 'Failed to preload media');
  }
}

// Pre-load all media once when the server starts
preloadMedia(config.REPLY_IMAGE_PATH, mediaCache.images);
preloadMedia(config.REPLY_AUDIO_PATH, mediaCache.audio);
preloadMedia(config.REPLY_VIDEO_PATH, mediaCache.video);
preloadMedia(config.REPLY_DOC_PATH, mediaCache.docs);
// --------------------------------------------------

export async function sendAutoReply(sock: WASocket, sessionId: string, jid: string) {
  try {
    logger.info({ jid, sessionId }, 'Sending auto-reply');

    if (config.REPLY_TEXT) {
      await sock.sendMessage(jid, { text: config.REPLY_TEXT });
      await delay(500); // Small human-like delay
    }

    // Send pre-loaded images directly from RAM
    for (const img of mediaCache.images) {
      await sock.sendMessage(jid, { image: img.buffer });
      await delay(500);
    }

    // Send pre-loaded audio
    for (const aud of mediaCache.audio) {
      await sock.sendMessage(jid, { audio: aud.buffer, ptt: true });
      await delay(500);
    }

    // Send pre-loaded video
    for (const vid of mediaCache.video) {
      await sock.sendMessage(jid, { video: vid.buffer });
      await delay(500);
    }

    // Send pre-loaded documents
    for (const doc of mediaCache.docs) {
      await sock.sendMessage(jid, { 
        document: doc.buffer, 
        mimetype: 'application/octet-stream', 
        fileName: doc.name 
      });
      await delay(500);
    }

    if (config.REPLY_LOCATION_LAT && config.REPLY_LOCATION_LNG) {
      await sock.sendMessage(jid, { 
        location: { 
          degreesLatitude: parseFloat(config.REPLY_LOCATION_LAT),
          degreesLongitude: parseFloat(config.REPLY_LOCATION_LNG)
        } 
      });
      await delay(500);
    }

    // Record that we just sent a message to them
    historyTracker.recordOutgoing(sessionId, jid);
    logger.info({ jid }, 'Auto-reply sent successfully');
  } catch (error) {
    logger.error({ jid, error }, 'Failed to send auto-reply');
  }
}
