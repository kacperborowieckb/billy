ALTER TABLE `inbox_events` ADD `file_refusal` text;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `from_file_text` integer DEFAULT false NOT NULL;