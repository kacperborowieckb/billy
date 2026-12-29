CREATE TABLE `trace_step_responses` (
	`trace_sequence` integer NOT NULL,
	`step` integer NOT NULL,
	`event_id` text NOT NULL,
	`hash` text NOT NULL,
	`messages` text NOT NULL,
	`removed_by_forget` integer DEFAULT false NOT NULL,
	CONSTRAINT `trace_step_responses_pk` PRIMARY KEY(`trace_sequence`, `step`),
	CONSTRAINT `fk_trace_step_responses_trace_sequence_turn_traces_sequence_fk` FOREIGN KEY (`trace_sequence`) REFERENCES `turn_traces`(`sequence`) ON DELETE CASCADE
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_trace_request_part_uses` (
	`trace_sequence` integer NOT NULL,
	`kind` text NOT NULL,
	`task` text NOT NULL,
	`hash` text NOT NULL,
	CONSTRAINT `trace_request_part_uses_pk` PRIMARY KEY(`trace_sequence`, `kind`),
	CONSTRAINT `fk_trace_request_part_uses_trace_sequence_turn_traces_sequence_fk` FOREIGN KEY (`trace_sequence`) REFERENCES `turn_traces`(`sequence`) ON DELETE CASCADE,
	CONSTRAINT "trace_request_part_uses_kind_check" CHECK("kind" IN ('system', 'tool_definitions', 'owner_context')),
	CONSTRAINT "trace_request_part_uses_task_check" CHECK("task" IN ('file_extract', 'reply', 'scheduled_task', 'proactive', 'eval_judge', 'compaction', 'auto_review', 'style_writer', 'memory_review', 'outcome_review', 'goal_planning', 'reminder_check', 'quiet_look', 'background_job', 'trigger', 'page_look'))
);
--> statement-breakpoint
INSERT INTO `__new_trace_request_part_uses`(`trace_sequence`, `kind`, `task`, `hash`) SELECT `trace_sequence`, `kind`, `task`, `hash` FROM `trace_request_part_uses`;--> statement-breakpoint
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
	CONSTRAINT "trace_request_parts_task_check" CHECK("task" IN ('file_extract', 'reply', 'scheduled_task', 'proactive', 'eval_judge', 'compaction', 'auto_review', 'style_writer', 'memory_review', 'outcome_review', 'goal_planning', 'reminder_check', 'quiet_look', 'background_job', 'trigger', 'page_look'))
);
--> statement-breakpoint
INSERT INTO `__new_trace_request_parts`(`kind`, `task`, `hash`, `content`, `last_used_at`, `removed_by_forget`) SELECT `kind`, `task`, `hash`, `content`, `last_used_at`, `removed_by_forget` FROM `trace_request_parts`;--> statement-breakpoint
DROP TABLE `trace_request_parts`;--> statement-breakpoint
ALTER TABLE `__new_trace_request_parts` RENAME TO `trace_request_parts`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `trace_request_part_uses_part` ON `trace_request_part_uses` (`kind`,`task`,`hash`);--> statement-breakpoint
CREATE INDEX `trace_step_responses_event` ON `trace_step_responses` (`event_id`);