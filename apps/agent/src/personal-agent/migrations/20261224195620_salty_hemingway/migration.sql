ALTER TABLE `billy_page_versions` ADD `undone_at` text;--> statement-breakpoint
ALTER TABLE `billy_pages` ADD `last_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `billy_pages` ADD `deleted_at` text;