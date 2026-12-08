ALTER TABLE `pending_approvals` ADD `remind_at` text;--> statement-breakpoint
ALTER TABLE `pending_approvals` ADD `reminder_message_ids` text;--> statement-breakpoint
CREATE INDEX `pending_approvals_state_reminder` ON `pending_approvals` (`state`,`remind_at`);