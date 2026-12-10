ALTER TABLE `trigger_versions` ADD `read` text;--> statement-breakpoint
ALTER TABLE `trigger_versions` ADD `awaits_look` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `triggers` ADD `next_poll_at` text;