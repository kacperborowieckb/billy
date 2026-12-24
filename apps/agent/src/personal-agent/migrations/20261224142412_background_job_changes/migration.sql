CREATE TABLE `background_job_changes` (
	`change_id` text PRIMARY KEY,
	`job_id` text NOT NULL,
	`event_id` text NOT NULL,
	`receipt` text NOT NULL,
	`recorded_at` text NOT NULL,
	`brief_event_id` text,
	`shown_at` text
);
--> statement-breakpoint
CREATE INDEX `background_job_changes_job` ON `background_job_changes` (`job_id`);--> statement-breakpoint
ALTER TABLE `night_review_changes` DROP COLUMN `brief_event_id`;--> statement-breakpoint
ALTER TABLE `night_review_changes` DROP COLUMN `shown_at`;