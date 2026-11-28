ALTER TABLE `conversation_messages` ADD `source_connections` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `turn_context_blocks` ADD `source_connections` text DEFAULT '[]' NOT NULL;