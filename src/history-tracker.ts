// @ts-nocheck — legacy reference, replaced in new architecture
import fs from 'fs';
import path from 'path';
import { config } from './config';
import { logger } from './logger';

class HistoryTracker {
  private history: Record<string, number> = {};
  private saveTimeout: NodeJS.Timeout | null = null;
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.load();
  }

  private load() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.filePath)) {
        const data = fs.readFileSync(this.filePath, 'utf-8');
        this.history = JSON.parse(data);
      }
    } catch (error) {
      logger.error({ error }, 'Failed to load history tracker');
    }
  }

  private scheduleSave() {
    if (!this.saveTimeout) {
      this.saveTimeout = setTimeout(() => {
        try {
          fs.writeFileSync(this.filePath, JSON.stringify(this.history, null, 2));
        } catch (error) {
          logger.error({ error }, 'Failed to save history tracker');
        }
        this.saveTimeout = null;
      }, 2000); // Debounce save by 2 seconds
    }
  }

  public recordOutgoing(sessionId: string, jid: string) {
    this.history[`${sessionId}:${jid}`] = Date.now();
    this.scheduleSave();
  }

  public shouldReply(sessionId: string, jid: string): boolean {
    const lastSent = this.history[`${sessionId}:${jid}`];
    if (!lastSent) return true; // Never messaged this person

    const cooldownMs = config.REPLY_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
    const now = Date.now();

    return (now - lastSent) > cooldownMs;
  }
}

export const historyTracker = new HistoryTracker(config.HISTORY_FILE);
