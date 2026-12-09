ALTER TABLE `background_job_messages` ADD `approvals_event_id` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_background_job_messages` (
	`message_id` text PRIMARY KEY,
	`job_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`approvals_event_id` text,
	`trust_level` text NOT NULL,
	`send_at` text NOT NULL,
	`state` text NOT NULL,
	CONSTRAINT "background_job_messages_kind_check" CHECK("kind" IN ('result', 'failure', 'cards')),
	CONSTRAINT "background_job_messages_state_check" CHECK("state" IN ('waiting', 'sending')),
	CONSTRAINT "background_job_messages_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_background_job_messages`(`message_id`, `job_id`, `kind`, `text`, `trust_level`, `send_at`, `state`) SELECT `message_id`, `job_id`, `kind`, `text`, `trust_level`, `send_at`, `state` FROM `background_job_messages`;--> statement-breakpoint
DROP TABLE `background_job_messages`;--> statement-breakpoint
ALTER TABLE `__new_background_job_messages` RENAME TO `background_job_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `background_job_messages_job` ON `background_job_messages` (`job_id`);