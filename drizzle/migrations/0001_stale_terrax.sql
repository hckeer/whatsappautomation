CREATE TABLE `wa_chats` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`jid` text NOT NULL,
	`name` text,
	`last_conversation_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wa_chats_account_jid_uidx` ON `wa_chats` (`account_id`,`jid`);--> statement-breakpoint
CREATE INDEX `wa_chats_account_ts_idx` ON `wa_chats` (`account_id`,`last_conversation_at`);