CREATE TABLE `undo_messages` (
	`channel` text NOT NULL,
	`channel_message_id` text NOT NULL,
	`conversation_id` text NOT NULL,
	`event_id` text NOT NULL,
	`text` text NOT NULL,
	`offers` text NOT NULL,
	`recorded_at` text NOT NULL,
	CONSTRAINT `undo_messages_pk` PRIMARY KEY(`channel`, `channel_message_id`)
);
--> statement-breakpoint
ALTER TABLE `inbox_events` ADD `receipt_item_id` text;--> statement-breakpoint
ALTER TABLE `display_transcript_items` ADD `undo_buttons` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_inbox_events` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL UNIQUE,
	`kind` text DEFAULT 'OwnerMessage' NOT NULL,
	`channel` text,
	`channel_update_id` text,
	`conversation_id` text,
	`channel_message_id` text,
	`replied_to_channel_message_id` text,
	`text` text,
	`forward_origin` text,
	`sent_at` text,
	`schedule_id` text,
	`due_at` text,
	`press_id` text,
	`pending_approval_id` text,
	`answer` text,
	`choice` integer,
	`receipt_item_id` text,
	`received_at` text NOT NULL,
	`state` text NOT NULL,
	CONSTRAINT `inbox_events_channel_channel_update_id_unique` UNIQUE(`channel`,`channel_update_id`),
	CONSTRAINT `inbox_events_schedule_id_due_at_unique` UNIQUE(`schedule_id`,`due_at`),
	CONSTRAINT `inbox_events_channel_press_id_unique` UNIQUE(`channel`,`press_id`),
	CONSTRAINT "inbox_events_state_check" CHECK("state" IN ('pending', 'done', 'failed')),
	CONSTRAINT "inbox_events_kind_check" CHECK("kind" IN ('OwnerMessage', 'ScheduleFired', 'ApprovalAnswered', 'UndoPressed')),
	CONSTRAINT "inbox_events_answer_check" CHECK("answer" IN ('approve', 'reject', 'choose', 'decline')),
	CONSTRAINT "inbox_events_choice_check" CHECK(("answer" IS 'choose' AND "choice" IS NOT NULL) OR ("answer" IS NOT 'choose' AND "choice" IS NULL)),
	CONSTRAINT "inbox_events_fields_check" CHECK(("kind" = 'OwnerMessage' AND "channel" IS NOT NULL AND "channel_update_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "text" IS NOT NULL AND "sent_at" IS NOT NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL) OR ("kind" = 'ScheduleFired' AND "schedule_id" IS NOT NULL AND "due_at" IS NOT NULL AND "channel" IS NULL AND "channel_update_id" IS NULL AND "conversation_id" IS NULL AND "channel_message_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL) OR ("kind" = 'ApprovalAnswered' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "pending_approval_id" IS NOT NULL AND "answer" IS NOT NULL AND "channel_update_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "receipt_item_id" IS NULL) OR ("kind" = 'UndoPressed' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "receipt_item_id" IS NOT NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "channel_update_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_inbox_events`(`sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `replied_to_channel_message_id`, `text`, `forward_origin`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `choice`, `received_at`, `state`) SELECT `sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `replied_to_channel_message_id`, `text`, `forward_origin`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `choice`, `received_at`, `state` FROM `inbox_events`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_inbox_events';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_inbox_events', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'inbox_events';--> statement-breakpoint
DROP TABLE `inbox_events`;--> statement-breakpoint
ALTER TABLE `__new_inbox_events` RENAME TO `inbox_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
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
	`undo_buttons` text,
	`event_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "display_transcript_items_kind_check" CHECK("kind" IN ('OwnerText', 'BillyText', 'BillyReaction', 'BillyOwnerProofLink', 'BillyDocument', 'BillyApprovals', 'ApprovalsEdited', 'BillyTextEdited')),
	CONSTRAINT "display_transcript_items_edge_path_check" CHECK(("kind" = 'BillyOwnerProofLink') = ("edge_path" IS NOT NULL)),
	CONSTRAINT "display_transcript_items_filename_check" CHECK(("kind" = 'BillyDocument') = ("filename" IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO `__new_display_transcript_items`(`cursor`, `item_id`, `kind`, `channel`, `channel_message_id`, `text`, `edge_path`, `replied_to_channel_message_id`, `filename`, `event_id`, `recorded_at`) SELECT `cursor`, `item_id`, `kind`, `channel`, `channel_message_id`, `text`, `edge_path`, `replied_to_channel_message_id`, `filename`, `event_id`, `recorded_at` FROM `display_transcript_items`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_display_transcript_items';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_display_transcript_items', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'display_transcript_items';--> statement-breakpoint
DROP TABLE `display_transcript_items`;--> statement-breakpoint
ALTER TABLE `__new_display_transcript_items` RENAME TO `display_transcript_items`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `inbox_events_state` ON `inbox_events` (`state`,`received_at`);--> statement-breakpoint
CREATE INDEX `display_transcript_items_channel_message_idx` ON `display_transcript_items` (`channel`,`channel_message_id`);