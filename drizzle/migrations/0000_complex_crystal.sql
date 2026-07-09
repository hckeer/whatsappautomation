CREATE TABLE `account_features` (
	`account_id` integer NOT NULL,
	`feature_key` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`config_json` text DEFAULT '{}',
	PRIMARY KEY(`account_id`, `feature_key`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` integer NOT NULL,
	`phone_label` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`session_path` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `accounts_client_id_idx` ON `accounts` (`client_id`);--> statement-breakpoint
CREATE TABLE `bulk_contacts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`phone_number` text NOT NULL,
	`name` text,
	`added_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bulk_contacts_account_phone_uidx` ON `bulk_contacts` (`account_id`,`phone_number`);--> statement-breakpoint
CREATE INDEX `bulk_contacts_status_idx` ON `bulk_contacts` (`account_id`,`status`);--> statement-breakpoint
CREATE TABLE `clients` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`refresh_token` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clients_email_unique` ON `clients` (`email`);--> statement-breakpoint
CREATE TABLE `conversations` (
	`account_id` integer NOT NULL,
	`jid` text NOT NULL,
	`fixed_reply_sent` integer DEFAULT false NOT NULL,
	`followup_sent` integer DEFAULT false NOT NULL,
	`last_inbound_at` integer,
	`last_outbound_at` integer,
	PRIMARY KEY(`account_id`, `jid`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `conversations_inbound_idx` ON `conversations` (`account_id`,`last_inbound_at`);--> statement-breakpoint
CREATE TABLE `fixed_reply_config` (
	`account_id` integer PRIMARY KEY NOT NULL,
	`reply_text` text,
	`media_url` text,
	`media_type` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `follow_up_config` (
	`account_id` integer PRIMARY KEY NOT NULL,
	`message_text` text,
	`media_url` text,
	`media_type` text,
	`delay_days` integer DEFAULT 14 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `keyword_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`trigger_keyword` text NOT NULL,
	`match_type` text NOT NULL,
	`reply_text` text,
	`media_url` text,
	`media_type` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `keyword_rules_account_id_idx` ON `keyword_rules` (`account_id`);--> statement-breakpoint
CREATE TABLE `message_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`jid` text NOT NULL,
	`direction` text NOT NULL,
	`content_type` text NOT NULL,
	`content_ref` text,
	`timestamp` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `message_log_account_timestamp_idx` ON `message_log` (`account_id`,`timestamp`);--> statement-breakpoint
CREATE TABLE `outbound_queue` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`jid` text NOT NULL,
	`source_feature` text NOT NULL,
	`payload_json` text NOT NULL,
	`priority` integer DEFAULT 1 NOT NULL,
	`scheduled_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`retry_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `outbound_queue_status_scheduled_idx` ON `outbound_queue` (`status`,`scheduled_at`);