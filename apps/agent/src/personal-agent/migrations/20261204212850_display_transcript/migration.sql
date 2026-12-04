CREATE TABLE `display_transcript_items` (
	`cursor` integer PRIMARY KEY AUTOINCREMENT,
	`item_id` text NOT NULL UNIQUE,
	`kind` text NOT NULL,
	`channel` text NOT NULL,
	`channel_message_id` text NOT NULL,
	`text` text NOT NULL,
	`event_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "display_transcript_items_kind_check" CHECK("kind" IN ('OwnerText', 'BillyText', 'BillyReaction'))
);
