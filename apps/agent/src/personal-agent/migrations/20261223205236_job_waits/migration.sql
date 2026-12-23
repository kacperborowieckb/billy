ALTER TABLE `background_jobs` ADD `wait` text;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `runner_number` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `runner_due_at` text;