ALTER TABLE `turn_context_blocks` ADD `own_trust_level` text DEFAULT 'owner' NOT NULL;--> statement-breakpoint
ALTER TABLE `turn_context_blocks` ADD `start_reason` text;