CREATE TABLE `reminder_checks` (
	`check_id` text PRIMARY KEY,
	`schedule_id` text NOT NULL,
	`due_at` text NOT NULL,
	`schedule_changed_at` text NOT NULL,
	`checked_at` text NOT NULL,
	`result` text NOT NULL,
	`help` text,
	`turn_event_id` text,
	`done_words` text,
	`owner_messages_through` integer,
	`skipped_at` text,
	`due_label` text,
	`brief_event_id` text,
	`shown_at` text,
	CONSTRAINT `reminder_checks_occurrence` UNIQUE(`schedule_id`,`due_at`),
	CONSTRAINT "reminder_checks_result_check" CHECK("result" IN ('checking', 'help', 'done', 'nothing', 'cost_limit', 'cost_budget', 'failed')),
	CONSTRAINT "reminder_checks_help_check" CHECK(("result" = 'help') = ("help" IS NOT NULL)),
	CONSTRAINT "reminder_checks_done_check" CHECK(("result" = 'done') = ("turn_event_id" IS NOT NULL) AND ("result" = 'done') = ("done_words" IS NOT NULL) AND ("result" = 'done') = ("owner_messages_through" IS NOT NULL)),
	CONSTRAINT "reminder_checks_skipped_check" CHECK(("skipped_at" IS NULL) = ("due_label" IS NULL) AND ("skipped_at" IS NULL OR "result" = 'done'))
);
--> statement-breakpoint
CREATE INDEX `reminder_checks_brief` ON `reminder_checks` (`brief_event_id`);