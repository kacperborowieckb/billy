PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_owner_preferences` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`source` text DEFAULT 'owner' NOT NULL,
	`source_event_id` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT "owner_preferences_key_check" CHECK("key" IN ('time_zone', 'quiet_hours', 'muted_proactive_messages', 'proactive_message_budget', 'identity_preset', 'primary_channel', 'coaching_level', 'muted_coaching_signals', 'own_work', 'detail_level'))
);
--> statement-breakpoint
INSERT INTO `__new_owner_preferences`(`key`, `value`, `source`, `source_event_id`, `changed_at`) SELECT `key`, `value`, `source`, `source_event_id`, `changed_at` FROM `owner_preferences`;--> statement-breakpoint
DROP TABLE `owner_preferences`;--> statement-breakpoint
ALTER TABLE `__new_owner_preferences` RENAME TO `owner_preferences`;--> statement-breakpoint
PRAGMA foreign_keys=ON;