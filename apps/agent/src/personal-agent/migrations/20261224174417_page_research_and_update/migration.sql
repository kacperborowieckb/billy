ALTER TABLE `background_jobs` ADD `page_update` text;--> statement-breakpoint
ALTER TABLE `billy_page_values` ADD `own_accounts` text DEFAULT '[]' NOT NULL;