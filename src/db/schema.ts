import {
  sqliteTable,
  integer,
  text,
  index,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/sqlite-core';

// ── Payload shapes ─────────────────────────────────────────────────────────

export type OutboundPayload = {
  type: 'text' | 'image' | 'audio' | 'video' | 'location';
  text?: string;
  url?: string;
  lat?: number;
  lng?: number;
};

export type MediaItem = {
  url: string;
  type: 'image' | 'audio' | 'video';
};

export type FeatureConfig = Record<string, unknown>;

// ── Tables ─────────────────────────────────────────────────────────────────

export const clients = sqliteTable('clients', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  refreshToken: text('refresh_token'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const accounts = sqliteTable(
  'accounts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    clientId: integer('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    phoneLabel: text('phone_label').notNull(),
    status: text('status', {
      enum: ['pending', 'connected', 'disconnected', 'banned'],
    })
      .notNull()
      .default('pending'),
    sessionPath: text('session_path').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index('accounts_client_id_idx').on(t.clientId)],
);

export const accountFeatures = sqliteTable(
  'account_features',
  {
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    featureKey: text('feature_key', {
      enum: ['auto_reply', 'keyword_reply', 'follow_up', 'bulk_message'],
    }).notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    configJson: text('config_json', { mode: 'json' })
      .$type<FeatureConfig>()
      .default({}),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.featureKey] })],
);

export const fixedReplyConfig = sqliteTable('fixed_reply_config', {
  accountId: integer('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  replyText: text('reply_text'),
  mediaUrl: text('media_url'),
  mediaType: text('media_type', { enum: ['image', 'audio', 'video'] }),
  mediaItemsJson: text('media_items_json', { mode: 'json' }).$type<MediaItem[]>(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const keywordRules = sqliteTable(
  'keyword_rules',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    triggerKeyword: text('trigger_keyword').notNull(),
    matchType: text('match_type', { enum: ['exact', 'contains'] }).notNull(),
    replyText: text('reply_text'),
    mediaUrl: text('media_url'),
    mediaType: text('media_type', { enum: ['image', 'audio', 'video'] }),
    mediaItemsJson: text('media_items_json', { mode: 'json' }).$type<MediaItem[]>(),
  },
  (t) => [index('keyword_rules_account_id_idx').on(t.accountId)],
);

export const followUpConfig = sqliteTable('follow_up_config', {
  accountId: integer('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  messageText: text('message_text'),
  mediaUrl: text('media_url'),
  mediaType: text('media_type', { enum: ['image', 'audio', 'video'] }),
  mediaItemsJson: text('media_items_json', { mode: 'json' }).$type<MediaItem[]>(),
  delayDays: integer('delay_days').notNull().default(14),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const conversations = sqliteTable(
  'conversations',
  {
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    jid: text('jid').notNull(),
    fixedReplySent: integer('fixed_reply_sent', { mode: 'boolean' })
      .notNull()
      .default(false),
    followupSent: integer('followup_sent', { mode: 'boolean' })
      .notNull()
      .default(false),
    lastInboundAt: integer('last_inbound_at', { mode: 'timestamp_ms' }),
    lastOutboundAt: integer('last_outbound_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.jid] }),
    index('conversations_inbound_idx').on(t.accountId, t.lastInboundAt),
  ],
);

export const waChats = sqliteTable(
  'wa_chats',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    jid: text('jid').notNull(),
    name: text('name'),
    lastConversationAt: integer('last_conversation_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    uniqueIndex('wa_chats_account_jid_uidx').on(t.accountId, t.jid),
    index('wa_chats_account_ts_idx').on(t.accountId, t.lastConversationAt),
  ],
);

export const bulkContacts = sqliteTable(
  'bulk_contacts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    phoneNumber: text('phone_number').notNull(),
    name: text('name'),
    addedAt: integer('added_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
    status: text('status', {
      enum: ['pending', 'sending', 'sent', 'failed'],
    })
      .notNull()
      .default('pending'),
  },
  (t) => [
    uniqueIndex('bulk_contacts_account_phone_uidx').on(
      t.accountId,
      t.phoneNumber,
    ),
    index('bulk_contacts_status_idx').on(t.accountId, t.status),
  ],
);

export const outboundQueue = sqliteTable(
  'outbound_queue',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    jid: text('jid').notNull(),
    sourceFeature: text('source_feature', {
      enum: ['auto_reply', 'keyword_reply', 'follow_up', 'bulk'],
    }).notNull(),
    payloadJson: text('payload_json', { mode: 'json' })
      .$type<OutboundPayload>()
      .notNull(),
    priority: integer('priority').notNull().default(1),
    scheduledAt: integer('scheduled_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
    status: text('status', {
      enum: ['pending', 'sending', 'sent', 'failed'],
    })
      .notNull()
      .default('pending'),
    retryCount: integer('retry_count').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index('outbound_queue_account_status_scheduled_idx').on(t.accountId, t.status, t.scheduledAt),
  ],
);

export const messageLog = sqliteTable(
  'message_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    accountId: integer('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    jid: text('jid').notNull(),
    direction: text('direction', { enum: ['inbound', 'outbound'] }).notNull(),
    contentType: text('content_type').notNull(),
    contentRef: text('content_ref'),
    timestamp: integer('timestamp', { mode: 'timestamp_ms' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index('message_log_account_timestamp_idx').on(t.accountId, t.timestamp),
  ],
);
