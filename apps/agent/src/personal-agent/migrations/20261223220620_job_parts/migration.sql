CREATE TABLE `background_job_parts` (
	`job_id` text NOT NULL,
	`part_number` integer NOT NULL,
	`started_in_step` integer NOT NULL,
	`tool_call_id` text NOT NULL,
	`brief` text NOT NULL,
	`status` text NOT NULL,
	`result` text,
	`reported_in_step` integer,
	`runner_due_at` text,
	CONSTRAINT `background_job_parts_pk` PRIMARY KEY(`job_id`, `part_number`),
	CONSTRAINT "background_job_parts_status_check" CHECK("status" IN ('running', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `last_part_number` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `background_job_parts_call` ON `background_job_parts` (`job_id`,`started_in_step`,`tool_call_id`);