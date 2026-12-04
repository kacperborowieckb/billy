ALTER TABLE `display_transcript_items` ADD `replied_to_channel_message_id` text;--> statement-breakpoint
ALTER TABLE `display_transcript_items` ADD `filename` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_display_transcript_items` (
	`cursor` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` text NOT NULL UNIQUE,
	`kind` text NOT NULL,
	`channel` text NOT NULL,
	`channel_message_id` text NOT NULL,
	`text` text NOT NULL,
	`edge_path` text,
	`replied_to_channel_message_id` text,
	`filename` text,
	`event_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "display_transcript_items_kind_check" CHECK("kind" IN ('OwnerText', 'BillyText', 'BillyReaction', 'BillyOwnerProofLink', 'BillyDocument')),
	CONSTRAINT "display_transcript_items_edge_path_check" CHECK(("kind" = 'BillyOwnerProofLink') = ("edge_path" IS NOT NULL)),
	CONSTRAINT "display_transcript_items_filename_check" CHECK(("kind" = 'BillyDocument') = ("filename" IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO `__new_display_transcript_items`(`cursor`, `item_id`, `kind`, `channel`, `channel_message_id`, `text`, `edge_path`, `event_id`, `recorded_at`) SELECT `cursor`, `item_id`, `kind`, `channel`, `channel_message_id`, `text`, `edge_path`, `event_id`, `recorded_at` FROM `display_transcript_items`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_display_transcript_items';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_display_transcript_items', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'display_transcript_items';--> statement-breakpoint
DROP TABLE `display_transcript_items`;--> statement-breakpoint
ALTER TABLE `__new_display_transcript_items` RENAME TO `display_transcript_items`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `display_transcript_items_channel_message_idx` ON `display_transcript_items` (`channel`,`channel_message_id`);