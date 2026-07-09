DROP INDEX `outbound_queue_status_scheduled_idx`;--> statement-breakpoint
CREATE INDEX `outbound_queue_account_status_scheduled_idx` ON `outbound_queue` (`account_id`,`status`,`scheduled_at`);