CREATE TABLE `turn_granted_calls` (
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`target` text NOT NULL,
	CONSTRAINT `turn_granted_calls_pk` PRIMARY KEY(`event_id`, `tool_call_id`)
);
--> statement-breakpoint
CREATE TABLE `grants` (
	`created_from` text PRIMARY KEY,
	`kind` text NOT NULL,
	`target` text NOT NULL,
	`created_at` text NOT NULL,
	`uses` integer DEFAULT 0 NOT NULL,
	`last_used_at` text,
	`revoked_at` text
);
--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `grant_kind` text;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `grant_target` text;--> statement-breakpoint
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
	`line_selection` integer,
	`received_at` text NOT NULL,
	`state` text NOT NULL,
	CONSTRAINT `inbox_events_channel_channel_update_id_unique` UNIQUE(`channel`,`channel_update_id`),
	CONSTRAINT `inbox_events_schedule_id_due_at_unique` UNIQUE(`schedule_id`,`due_at`),
	CONSTRAINT `inbox_events_channel_press_id_unique` UNIQUE(`channel`,`press_id`),
	CONSTRAINT "inbox_events_state_check" CHECK("state" IN ('pending', 'done', 'failed')),
	CONSTRAINT "inbox_events_kind_check" CHECK("kind" IN ('OwnerMessage', 'ScheduleFired', 'ApprovalAnswered', 'UndoPressed')),
	CONSTRAINT "inbox_events_answer_check" CHECK("answer" IN ('approve', 'always', 'reject', 'choose', 'decline')),
	CONSTRAINT "inbox_events_choice_check" CHECK(("answer" IS 'choose' AND "choice" IS NOT NULL) OR ("answer" IS NOT 'choose' AND "choice" IS NULL)),
	CONSTRAINT "inbox_events_fields_check" CHECK(("kind" = 'OwnerMessage' AND "channel" IS NOT NULL AND "channel_update_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "text" IS NOT NULL AND "sent_at" IS NOT NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL) OR ("kind" = 'ScheduleFired' AND "schedule_id" IS NOT NULL AND "due_at" IS NOT NULL AND "channel" IS NULL AND "channel_update_id" IS NULL AND "conversation_id" IS NULL AND "channel_message_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL) OR ("kind" = 'ApprovalAnswered' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "pending_approval_id" IS NOT NULL AND "answer" IS NOT NULL AND "channel_update_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "receipt_item_id" IS NULL) OR ("kind" = 'UndoPressed' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "receipt_item_id" IS NOT NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "channel_update_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_inbox_events`(`sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `replied_to_channel_message_id`, `text`, `forward_origin`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `choice`, `receipt_item_id`, `line_selection`, `received_at`, `state`) SELECT `sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `replied_to_channel_message_id`, `text`, `forward_origin`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `choice`, `receipt_item_id`, `line_selection`, `received_at`, `state` FROM `inbox_events`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_inbox_events';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_inbox_events', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'inbox_events';--> statement-breakpoint
DROP TABLE `inbox_events`;--> statement-breakpoint
ALTER TABLE `__new_inbox_events` RENAME TO `inbox_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `inbox_events_state` ON `inbox_events` (`state`,`received_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `grants_live_kind_target` ON `grants` (`kind`,`target`) WHERE "grants"."revoked_at" IS NULL;