ALTER TABLE `tracker_versions` ADD `day_meaning` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_model_usage` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`owner_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	`task` text NOT NULL,
	`event_id` text,
	`model_id` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cached_input_tokens` integer,
	`cost_usd` real
);
--> statement-breakpoint
INSERT INTO `__new_model_usage`(`sequence`, `owner_id`, `recorded_at`, `task`, `event_id`, `model_id`, `input_tokens`, `output_tokens`, `cached_input_tokens`, `cost_usd`) SELECT `sequence`, `owner_id`, `recorded_at`, `task`, `event_id`, `model_id`, `input_tokens`, `output_tokens`, `cached_input_tokens`, `cost_usd` FROM `model_usage`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_model_usage';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_model_usage', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'model_usage';--> statement-breakpoint
DROP TABLE `model_usage`;--> statement-breakpoint
ALTER TABLE `__new_model_usage` RENAME TO `model_usage`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `model_usage_budget` ON `model_usage` (`owner_id`,`task`,`recorded_at`);--> statement-breakpoint
CREATE INDEX `model_usage_event` ON `model_usage` (`event_id`);