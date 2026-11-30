CREATE TABLE `proposal_action_runs` (
	`pending_approval_id` text NOT NULL,
	`action_index` integer NOT NULL,
	`state` text NOT NULL,
	`result` text,
	`started_at` text NOT NULL,
	CONSTRAINT `proposal_action_runs_pk` PRIMARY KEY(`pending_approval_id`, `action_index`),
	CONSTRAINT "proposal_action_runs_state_check" CHECK("state" IN ('started', 'executed', 'failed', 'unconfirmed', 'asked'))
);
--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `proposal` text;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `selected_choice` integer;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_pending_approvals` (
	`pending_approval_id` text PRIMARY KEY,
	`kind` text DEFAULT 'approval' NOT NULL,
	`position` integer NOT NULL,
	`turn_event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`tool_name` text,
	`frozen_input` text,
	`summary` text,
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
	`origin` text DEFAULT '{"_tag":"OwnerMessageBurst"}' NOT NULL,
	`proposal` text,
	`selected_choice` integer,
	CONSTRAINT "pending_approvals_state_check" CHECK("state" IN ('draft', 'pending', 'approved', 'rejected', 'expired', 'executed', 'failed', 'unconfirmed', 'asked', 'withdrawn')),
	CONSTRAINT "pending_approvals_kind_check" CHECK("kind" IN ('approval', 'server_question', 'choice_proposal')),
	CONSTRAINT "pending_approvals_server_question_check" CHECK(("kind" = 'server_question') = ("server_question" IS NOT NULL) AND ("kind" = 'server_question' OR "server_answer" IS NULL)),
	CONSTRAINT "pending_approvals_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "pending_approvals_draft_check" CHECK("state" <> 'draft' OR ("channel_message_id" IS NULL AND "result" IS NULL AND "selected_choice" IS NULL)),
	CONSTRAINT "pending_approvals_call_check" CHECK(("kind" = 'choice_proposal') = ("tool_name" IS NULL) AND ("tool_name" IS NULL) = ("frozen_input" IS NULL) AND ("tool_name" IS NULL) = ("summary" IS NULL)),
	CONSTRAINT "pending_approvals_proposal_check" CHECK(("kind" = 'choice_proposal') = ("proposal" IS NOT NULL) AND ("kind" = 'choice_proposal' OR "selected_choice" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_pending_approvals`(`pending_approval_id`, `kind`, `position`, `turn_event_id`, `tool_call_id`, `tool_name`, `frozen_input`, `summary`, `trust_level`, `state`, `created_at`, `expires_at`, `channel_message_id`, `result`, `reviewer_reason`, `expected_fingerprint`, `owner_summary`, `server_question`, `server_answer`, `origin`) SELECT `pending_approval_id`, `kind`, `position`, `turn_event_id`, `tool_call_id`, `tool_name`, `frozen_input`, `summary`, `trust_level`, `state`, `created_at`, `expires_at`, `channel_message_id`, `result`, `reviewer_reason`, `expected_fingerprint`, `owner_summary`, `server_question`, `server_answer`, `origin` FROM `pending_approvals`;--> statement-breakpoint
DROP TABLE `pending_approvals`;--> statement-breakpoint
ALTER TABLE `__new_pending_approvals` RENAME TO `pending_approvals`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `pending_approvals_position` ON `pending_approvals` (`position`);--> statement-breakpoint
CREATE INDEX `pending_approvals_turn` ON `pending_approvals` (`turn_event_id`,`state`);--> statement-breakpoint
CREATE INDEX `pending_approvals_state_expiry` ON `pending_approvals` (`state`,`expires_at`);