CREATE TABLE `turn_receipts` (
	`event_id` text PRIMARY KEY,
	`receipt` text NOT NULL,
	`recorded_at` text NOT NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_conversation_messages` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`trust_level` text NOT NULL,
	`source_connections` text DEFAULT '[]' NOT NULL,
	`recorded_at` text NOT NULL,
	`compacted_at` text,
	CONSTRAINT "conversation_messages_kind_check" CHECK("kind" IN ('input', 'step', 'reply', 'write_back', 'approval_status', 'receipt', 'summary')),
	CONSTRAINT "conversation_messages_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_conversation_messages`(`sequence`, `event_id`, `kind`, `message`, `trust_level`, `source_connections`, `recorded_at`, `compacted_at`) SELECT `sequence`, `event_id`, `kind`, `message`, `trust_level`, `source_connections`, `recorded_at`, `compacted_at` FROM `conversation_messages`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_conversation_messages';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_conversation_messages', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'conversation_messages';--> statement-breakpoint
DROP TABLE `conversation_messages`;--> statement-breakpoint
ALTER TABLE `__new_conversation_messages` RENAME TO `conversation_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `conversation_messages_event` ON `conversation_messages` (`event_id`);--> statement-breakpoint
CREATE INDEX `conversation_messages_compacted` ON `conversation_messages` (`compacted_at`);