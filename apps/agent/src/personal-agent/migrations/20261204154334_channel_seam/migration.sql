ALTER TABLE `pending_approvals` ADD `channel` text DEFAULT 'telegram' NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_owner_channel_conversations` (
	`channel` text PRIMARY KEY,
	`conversation_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	`newest_message_id` text,
	`latest_owner_sent_at` text
);
--> statement-breakpoint
INSERT INTO `__new_owner_channel_conversations`(`channel`, `conversation_id`, `recorded_at`, `newest_message_id`, `latest_owner_sent_at`) SELECT `channel`, `conversation_id`, `recorded_at`, `newest_message_id`, `latest_owner_sent_at` FROM `owner_channel_conversations`;--> statement-breakpoint
DROP TABLE `owner_channel_conversations`;--> statement-breakpoint
ALTER TABLE `__new_owner_channel_conversations` RENAME TO `owner_channel_conversations`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_owner_preferences` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`source` text DEFAULT 'owner' NOT NULL,
	`source_event_id` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT "owner_preferences_key_check" CHECK("key" IN ('time_zone', 'quiet_hours', 'muted_proactive_messages', 'proactive_message_budget', 'identity_preset', 'primary_channel'))
);
--> statement-breakpoint
INSERT INTO `__new_owner_preferences`(`key`, `value`, `source`, `source_event_id`, `changed_at`) SELECT `key`, `value`, `source`, `source_event_id`, `changed_at` FROM `owner_preferences`;--> statement-breakpoint
DROP TABLE `owner_preferences`;--> statement-breakpoint
ALTER TABLE `__new_owner_preferences` RENAME TO `owner_preferences`;--> statement-breakpoint
PRAGMA foreign_keys=ON;