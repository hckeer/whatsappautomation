export interface Client {
  id: number;
  email: string;
  createdAt: number;
}

export interface Account {
  id: number;
  clientId: number;
  phoneLabel: string;
  status: 'pending' | 'connected' | 'disconnected' | 'banned';
  sessionPath: string;
  createdAt: number;
}

export interface Feature {
  accountId: number;
  featureKey: 'auto_reply' | 'keyword_reply' | 'follow_up' | 'bulk_message';
  enabled: boolean;
  configJson: Record<string, unknown>;
}

export interface KeywordRule {
  id: number;
  accountId: number;
  triggerKeyword: string;
  matchType: 'exact' | 'contains';
  replyText: string | null;
  mediaUrl: string | null;
  mediaType: 'image' | 'audio' | 'video' | null;
}

export interface BulkContact {
  id: number;
  accountId: number;
  phoneNumber: string;
  name: string | null;
  addedAt: number;
  status: 'pending' | 'sending' | 'sent' | 'failed';
}

export interface AccountStats {
  messages_today: number;
  bulk_sent_today: number;
  bulk_daily_limit: number;
  bulk_pending: number;
  followups_sent: number;
  queue_depth: number;
}
