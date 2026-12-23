CREATE TABLE `work_log_entries` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`entry_id` text NOT NULL UNIQUE,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`run_id` text NOT NULL,
	`job_id` text,
	`event_id` text NOT NULL,
	`kind` text NOT NULL,
	`outcome` text,
	`text` text,
	`finding_key` text,
	`is_new` integer,
	`cost_usd` real,
	`trust_level` text NOT NULL,
	`source_connections` text NOT NULL,
	`own_accounts_read` text NOT NULL,
	`got_untrusted_file_text` integer NOT NULL,
	`may_hold_private_text` integer NOT NULL,
	`knows_private_text` integer NOT NULL,
	`record_ids` text NOT NULL,
	`recorded_at` text NOT NULL,
	`corrected_at` text,
	CONSTRAINT "work_log_entries_subject_kind_check" CHECK("subject_kind" IN ('goal_plan', 'schedule', 'trigger')),
	CONSTRAINT "work_log_entries_kind_check" CHECK("kind" IN ('done', 'found', 'failed', 'next')),
	CONSTRAINT "work_log_entries_outcome_check" CHECK("outcome" IN ('unfinished', 'earlier_job_still_ran', 'message_sent', 'nothing_to_say', 'job_finished', 'stopped', 'failed')),
	CONSTRAINT "work_log_entries_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `knows_private_text` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `record_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE INDEX `work_log_entries_subject` ON `work_log_entries` (`subject_id`,`sequence`);--> statement-breakpoint
CREATE INDEX `work_log_entries_finding` ON `work_log_entries` (`subject_id`,`finding_key`);--> statement-breakpoint
CREATE INDEX `work_log_entries_run` ON `work_log_entries` (`run_id`);