CREATE TABLE `wake_reasons` (
	`event_id` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`reason` text NOT NULL,
	`woke_at` text NOT NULL,
	CONSTRAINT `wake_reasons_pk` PRIMARY KEY(`event_id`, `subject_kind`, `subject_id`),
	CONSTRAINT "wake_reasons_subject_kind_check" CHECK("subject_kind" IN ('goal_plan', 'schedule', 'trigger', 'chat')),
	CONSTRAINT "wake_reasons_reason_check" CHECK("reason" IN ('unfinished', 'job_started', 'work_done', 'help_ready', 'nothing_useful', 'nothing_new', 'nothing_due', 'other_goal_chosen', 'quiet_week', 'waits_for_owner', 'budget', 'cost_limit', 'message_limit', 'daily_limit', 'quiet_hours', 'muted', 'joined_brief', 'paused', 'already_running', 'no_free_place', 'job_not_started', 'no_consent', 'not_trusted', 'too_late', 'no_time_zone', 'subject_changed', 'owner_first', 'interrupted', 'failed'))
);
--> statement-breakpoint
CREATE INDEX `wake_reasons_woke_at` ON `wake_reasons` (`woke_at`);--> statement-breakpoint
CREATE INDEX `wake_reasons_subject` ON `wake_reasons` (`subject_kind`,`subject_id`);