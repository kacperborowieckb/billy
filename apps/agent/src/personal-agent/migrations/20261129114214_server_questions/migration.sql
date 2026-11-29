ALTER TABLE `inbox_events` ADD `choice` integer;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `kind` text DEFAULT 'approval' NOT NULL;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `server_question` text;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `server_answer` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_inbox_events` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL UNIQUE,
	`kind` text DEFAULT 'OwnerMessage' NOT NULL,
	`channel` text,
	`channel_update_id` text,
	`conversation_id` text,
	`channel_message_id` text,
	`text` text,
	`forward_origin` text,
	`sent_at` text,
	`schedule_id` text,
	`due_at` text,
	`press_id` text,
	`pending_approval_id` text,
	`answer` text,
	`choice` integer,
	`received_at` text NOT NULL,
	`state` text NOT NULL,
	CONSTRAINT `inbox_events_channel_channel_update_id_unique` UNIQUE(`channel`,`channel_update_id`),
	CONSTRAINT `inbox_events_schedule_id_due_at_unique` UNIQUE(`schedule_id`,`due_at`),
	CONSTRAINT `inbox_events_channel_press_id_unique` UNIQUE(`channel`,`press_id`),
	CONSTRAINT "inbox_events_state_check" CHECK("state" IN ('pending', 'done', 'failed')),
	CONSTRAINT "inbox_events_kind_check" CHECK("kind" IN ('OwnerMessage', 'ScheduleFired', 'ApprovalAnswered')),
	CONSTRAINT "inbox_events_answer_check" CHECK("answer" IN ('approve', 'reject', 'choose', 'decline')),
	CONSTRAINT "inbox_events_choice_check" CHECK(("answer" IS 'choose' AND "choice" IS NOT NULL) OR ("answer" IS NOT 'choose' AND "choice" IS NULL)),
	CONSTRAINT "inbox_events_fields_check" CHECK(("kind" = 'OwnerMessage' AND "channel" IS NOT NULL AND "channel_update_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "text" IS NOT NULL AND "sent_at" IS NOT NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL) OR ("kind" = 'ScheduleFired' AND "schedule_id" IS NOT NULL AND "due_at" IS NOT NULL AND "channel" IS NULL AND "channel_update_id" IS NULL AND "conversation_id" IS NULL AND "channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL) OR ("kind" = 'ApprovalAnswered' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "pending_approval_id" IS NOT NULL AND "answer" IS NOT NULL AND "channel_update_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_inbox_events`(`sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `text`, `forward_origin`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `received_at`, `state`) SELECT `sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `text`, `forward_origin`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `received_at`, `state` FROM `inbox_events`;--> statement-breakpoint
DROP TABLE `inbox_events`;--> statement-breakpoint
ALTER TABLE `__new_inbox_events` RENAME TO `inbox_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_pending_approvals` (
	`pending_approval_id` text PRIMARY KEY,
	`kind` text DEFAULT 'approval' NOT NULL,
	`position` integer NOT NULL,
	`turn_event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`tool_name` text NOT NULL,
	`frozen_input` text NOT NULL,
	`summary` text NOT NULL,
	`trust_level` text DEFAULT 'untrusted' NOT NULL,
	`state` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`channel_message_id` text,
	`result` text,
	`reviewer_reason` text,
	`expected_fingerprint` text,
	`owner_summary` text,
	`server_question` text,
	`server_answer` text,
	CONSTRAINT "pending_approvals_state_check" CHECK("state" IN ('draft', 'pending', 'approved', 'rejected', 'expired', 'executed', 'failed', 'unconfirmed', 'asked')),
	CONSTRAINT "pending_approvals_kind_check" CHECK("kind" IN ('approval', 'server_question')),
	CONSTRAINT "pending_approvals_server_question_check" CHECK(("kind" = 'server_question') = ("server_question" IS NOT NULL) AND ("kind" = 'server_question' OR "server_answer" IS NULL)),
	CONSTRAINT "pending_approvals_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "pending_approvals_draft_check" CHECK("state" <> 'draft' OR ("channel_message_id" IS NULL AND "result" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_pending_approvals`(`pending_approval_id`, `position`, `turn_event_id`, `tool_call_id`, `tool_name`, `frozen_input`, `summary`, `trust_level`, `state`, `created_at`, `expires_at`, `channel_message_id`, `result`, `reviewer_reason`, `expected_fingerprint`, `owner_summary`) SELECT `pending_approval_id`, `position`, `turn_event_id`, `tool_call_id`, `tool_name`, `frozen_input`, `summary`, `trust_level`, `state`, `created_at`, `expires_at`, `channel_message_id`, `result`, `reviewer_reason`, `expected_fingerprint`, `owner_summary` FROM `pending_approvals`;--> statement-breakpoint
DROP TABLE `pending_approvals`;--> statement-breakpoint
ALTER TABLE `__new_pending_approvals` RENAME TO `pending_approvals`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `inbox_events_state` ON `inbox_events` (`state`,`received_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `pending_approvals_position` ON `pending_approvals` (`position`);--> statement-breakpoint
CREATE INDEX `pending_approvals_turn` ON `pending_approvals` (`turn_event_id`,`state`);--> statement-breakpoint
CREATE INDEX `pending_approvals_state_expiry` ON `pending_approvals` (`state`,`expires_at`);