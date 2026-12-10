CREATE TABLE `trigger_fire_keys` (
	`trigger_id` text NOT NULL,
	`fire_key` text NOT NULL,
	CONSTRAINT `trigger_fire_keys_pk` PRIMARY KEY(`trigger_id`, `fire_key`)
);
--> statement-breakpoint
CREATE TABLE `trigger_fires` (
	`fire_id` text PRIMARY KEY,
	`trigger_id` text NOT NULL,
	`version` integer NOT NULL,
	`fire_key` text NOT NULL,
	`match_values` text NOT NULL,
	`trust_level` text NOT NULL,
	`read_untrusted_file_text` integer NOT NULL,
	`record_ids` text NOT NULL,
	`fired_at` text NOT NULL,
	`held_until` text,
	CONSTRAINT "trigger_fires_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `trigger_versions` (
	`trigger_id` text NOT NULL,
	`version` integer NOT NULL,
	`label` text NOT NULL,
	`when_line` text NOT NULL,
	`goal` text NOT NULL,
	`script` text NOT NULL,
	`sources` text NOT NULL,
	`dry_run_matches` text NOT NULL,
	`ends_at` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `trigger_versions_pk` PRIMARY KEY(`trigger_id`, `version`)
);
--> statement-breakpoint
CREATE TABLE `triggers` (
	`trigger_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`state` text NOT NULL,
	`version` integer NOT NULL,
	`trust_level` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	`watched_tracker_ids` text NOT NULL,
	`watches_notes` integer NOT NULL,
	`watches_file_extracts` integer NOT NULL,
	`wake_sequence` integer DEFAULT 0 NOT NULL,
	`checked_sequence` integer DEFAULT 0 NOT NULL,
	`check_count` integer DEFAULT 0 NOT NULL,
	`usage_day` text,
	`last_checked_at` text,
	`last_failure` text,
	CONSTRAINT "triggers_state_check" CHECK("state" IN ('proposed', 'active')),
	CONSTRAINT "triggers_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
ALTER TABLE `inbox_events` ADD `fire_id` text;--> statement-breakpoint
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
	`file_refusal` text,
	`sent_at` text,
	`schedule_id` text,
	`due_at` text,
	`fire_id` text UNIQUE,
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
	CONSTRAINT "inbox_events_kind_check" CHECK("kind" IN ('OwnerMessage', 'ScheduleFired', 'ApprovalAnswered', 'UndoPressed', 'TriggerFired')),
	CONSTRAINT "inbox_events_answer_check" CHECK("answer" IN ('approve', 'always', 'reject', 'choose', 'decline')),
	CONSTRAINT "inbox_events_choice_check" CHECK(("answer" IS 'choose' AND "choice" IS NOT NULL) OR ("answer" IS NOT 'choose' AND "choice" IS NULL)),
	CONSTRAINT "inbox_events_fields_check" CHECK(("kind" = 'OwnerMessage' AND "channel" IS NOT NULL AND "channel_update_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "text" IS NOT NULL AND "sent_at" IS NOT NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL AND "fire_id" IS NULL) OR ("kind" = 'ScheduleFired' AND "schedule_id" IS NOT NULL AND "due_at" IS NOT NULL AND "channel" IS NULL AND "channel_update_id" IS NULL AND "conversation_id" IS NULL AND "channel_message_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL AND "fire_id" IS NULL) OR ("kind" = 'ApprovalAnswered' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "pending_approval_id" IS NOT NULL AND "answer" IS NOT NULL AND "channel_update_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "receipt_item_id" IS NULL AND "fire_id" IS NULL) OR ("kind" = 'UndoPressed' AND "channel" IS NOT NULL AND "press_id" IS NOT NULL AND "conversation_id" IS NOT NULL AND "channel_message_id" IS NOT NULL AND "receipt_item_id" IS NOT NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "channel_update_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "fire_id" IS NULL) OR ("kind" = 'TriggerFired' AND "fire_id" IS NOT NULL AND "channel" IS NULL AND "channel_update_id" IS NULL AND "conversation_id" IS NULL AND "channel_message_id" IS NULL AND "replied_to_channel_message_id" IS NULL AND "text" IS NULL AND "forward_origin" IS NULL AND "sent_at" IS NULL AND "schedule_id" IS NULL AND "due_at" IS NULL AND "press_id" IS NULL AND "pending_approval_id" IS NULL AND "answer" IS NULL AND "receipt_item_id" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_inbox_events`(`sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `replied_to_channel_message_id`, `text`, `forward_origin`, `file_refusal`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `choice`, `receipt_item_id`, `line_selection`, `received_at`, `state`) SELECT `sequence`, `event_id`, `kind`, `channel`, `channel_update_id`, `conversation_id`, `channel_message_id`, `replied_to_channel_message_id`, `text`, `forward_origin`, `file_refusal`, `sent_at`, `schedule_id`, `due_at`, `press_id`, `pending_approval_id`, `answer`, `choice`, `receipt_item_id`, `line_selection`, `received_at`, `state` FROM `inbox_events`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_inbox_events';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_inbox_events', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'inbox_events';--> statement-breakpoint
DROP TABLE `inbox_events`;--> statement-breakpoint
ALTER TABLE `__new_inbox_events` RENAME TO `inbox_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_turn_traces` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`owner_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	`event_id` text NOT NULL,
	`result` text NOT NULL,
	`record` text NOT NULL,
	CONSTRAINT "turn_traces_result_check" CHECK("result" IN ('model_replied', 'model_failed', 'reminder_delivered', 'reminder_delivery_failed', 'scheduled_task_replied', 'scheduled_task_failed', 'scheduled_task_skipped', 'proactive_message_sent', 'proactive_message_failed', 'proactive_message_held', 'proactive_message_folded', 'proactive_message_skipped', 'trigger_replied', 'trigger_failed', 'trigger_check_fired', 'trigger_check_failed'))
);
--> statement-breakpoint
INSERT INTO `__new_turn_traces`(`sequence`, `owner_id`, `recorded_at`, `event_id`, `result`, `record`) SELECT `sequence`, `owner_id`, `recorded_at`, `event_id`, `result`, `record` FROM `turn_traces`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_turn_traces';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_turn_traces', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'turn_traces';--> statement-breakpoint
CREATE TABLE `__kept_trace_request_part_uses` AS SELECT `trace_sequence`, `kind`, `task`, `hash` FROM `trace_request_part_uses`;--> statement-breakpoint
DROP TABLE `turn_traces`;--> statement-breakpoint
ALTER TABLE `__new_turn_traces` RENAME TO `turn_traces`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_write_back_markers` (
	`event_id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`local_time` text NOT NULL,
	`recorded_at` text NOT NULL,
	CONSTRAINT "write_back_markers_kind_check" CHECK("kind" IN ('Brief', 'Follow-up', 'Scheduled Task', 'Reminder', 'Schedule', 'Check-in', 'Coaching', 'Trigger'))
);
--> statement-breakpoint
INSERT INTO `__new_write_back_markers`(`event_id`, `kind`, `local_time`, `recorded_at`) SELECT `event_id`, `kind`, `local_time`, `recorded_at` FROM `write_back_markers`;--> statement-breakpoint
DROP TABLE `write_back_markers`;--> statement-breakpoint
ALTER TABLE `__new_write_back_markers` RENAME TO `write_back_markers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_prefix_cache_sessions` (
	`task` text PRIMARY KEY,
	`last_call_at_millis` integer NOT NULL,
	`system_hash` text NOT NULL,
	`tools_hash` text NOT NULL,
	`owner_context_hash` text NOT NULL,
	`history_break` text,
	CONSTRAINT "prefix_cache_sessions_task_check" CHECK("task" IN ('reply', 'scheduled_task', 'proactive', 'trigger', 'compaction')),
	CONSTRAINT "prefix_cache_sessions_history_break_check" CHECK("history_break" IS NULL OR "history_break" IN ('compaction', 'stub_in_turn_before'))
);
--> statement-breakpoint
INSERT INTO `__new_prefix_cache_sessions`(`task`, `last_call_at_millis`, `system_hash`, `tools_hash`, `owner_context_hash`, `history_break`) SELECT `task`, `last_call_at_millis`, `system_hash`, `tools_hash`, `owner_context_hash`, `history_break` FROM `prefix_cache_sessions`;--> statement-breakpoint
DROP TABLE `prefix_cache_sessions`;--> statement-breakpoint
ALTER TABLE `__new_prefix_cache_sessions` RENAME TO `prefix_cache_sessions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_trace_request_part_uses` (
	`trace_sequence` integer NOT NULL,
	`kind` text NOT NULL,
	`task` text NOT NULL,
	`hash` text NOT NULL,
	CONSTRAINT `trace_request_part_uses_pk` PRIMARY KEY(`trace_sequence`, `kind`),
	CONSTRAINT `fk_trace_request_part_uses_trace_sequence_turn_traces_sequence_fk` FOREIGN KEY (`trace_sequence`) REFERENCES `turn_traces`(`sequence`) ON DELETE CASCADE,
	CONSTRAINT "trace_request_part_uses_kind_check" CHECK("kind" IN ('system', 'tool_definitions', 'owner_context')),
	CONSTRAINT "trace_request_part_uses_task_check" CHECK("task" IN ('reply', 'scheduled_task', 'proactive', 'trigger'))
);
--> statement-breakpoint
INSERT INTO `__new_trace_request_part_uses`(`trace_sequence`, `kind`, `task`, `hash`) SELECT `trace_sequence`, `kind`, `task`, `hash` FROM `__kept_trace_request_part_uses`;--> statement-breakpoint
DROP TABLE `__kept_trace_request_part_uses`;--> statement-breakpoint
DROP TABLE `trace_request_part_uses`;--> statement-breakpoint
ALTER TABLE `__new_trace_request_part_uses` RENAME TO `trace_request_part_uses`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_trace_request_parts` (
	`kind` text NOT NULL,
	`task` text NOT NULL,
	`hash` text NOT NULL,
	`content` text NOT NULL,
	`last_used_at` text NOT NULL,
	`removed_by_forget` integer DEFAULT false NOT NULL,
	CONSTRAINT `trace_request_parts_pk` PRIMARY KEY(`kind`, `task`, `hash`),
	CONSTRAINT "trace_request_parts_kind_check" CHECK("kind" IN ('system', 'tool_definitions', 'owner_context')),
	CONSTRAINT "trace_request_parts_task_check" CHECK("task" IN ('reply', 'scheduled_task', 'proactive', 'trigger'))
);
--> statement-breakpoint
INSERT INTO `__new_trace_request_parts`(`kind`, `task`, `hash`, `content`, `last_used_at`, `removed_by_forget`) SELECT `kind`, `task`, `hash`, `content`, `last_used_at`, `removed_by_forget` FROM `trace_request_parts`;--> statement-breakpoint
DROP TABLE `trace_request_parts`;--> statement-breakpoint
ALTER TABLE `__new_trace_request_parts` RENAME TO `trace_request_parts`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `inbox_events_state` ON `inbox_events` (`state`,`received_at`);--> statement-breakpoint
CREATE INDEX `turn_traces_event` ON `turn_traces` (`event_id`);--> statement-breakpoint
CREATE INDEX `trace_request_part_uses_part` ON `trace_request_part_uses` (`kind`,`task`,`hash`);--> statement-breakpoint
CREATE INDEX `trigger_fires_trigger` ON `trigger_fires` (`trigger_id`);--> statement-breakpoint
CREATE INDEX `triggers_state` ON `triggers` (`state`);