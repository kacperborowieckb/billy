CREATE TABLE `entry_revisions` (
	`revision_id` text PRIMARY KEY,
	`entry_id` text NOT NULL,
	`routine_id` text NOT NULL,
	`tracker_id` text NOT NULL,
	`values` text NOT NULL,
	`source_event_id` text NOT NULL,
	`revised_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `routines` ADD `held_until` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_routines` (
	`routine_id` text PRIMARY KEY,
	`name` text NOT NULL,
	`state` text NOT NULL,
	`held_until` text,
	`current_version` integer NOT NULL,
	`origin` text NOT NULL,
	`trust_level` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT "routines_state_check" CHECK("state" IN ('active', 'paused', 'held')),
	CONSTRAINT "routines_held_until_check" CHECK(("state" = 'held') = ("held_until" IS NOT NULL)),
	CONSTRAINT "routines_origin_check" CHECK("origin" IN ('owner_asked')),
	CONSTRAINT "routines_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_routines`(`routine_id`, `name`, `state`, `current_version`, `origin`, `trust_level`, `source_event_id`, `created_at`, `changed_at`) SELECT `routine_id`, `name`, `state`, `current_version`, `origin`, `trust_level`, `source_event_id`, `created_at`, `changed_at` FROM `routines`;--> statement-breakpoint
DROP TABLE `routines`;--> statement-breakpoint
ALTER TABLE `__new_routines` RENAME TO `routines`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_tracker_entries` (
	`entry_id` text PRIMARY KEY,
	`routine_id` text NOT NULL,
	`tracker_id` text NOT NULL,
	`tracker_version` integer NOT NULL,
	`period` text NOT NULL,
	`values` text NOT NULL,
	`origin` text NOT NULL,
	`record_state` text NOT NULL,
	`trust_level` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "tracker_entries_origin_check" CHECK("origin" IN ('check_in', 'words')),
	CONSTRAINT "tracker_entries_record_state_check" CHECK("record_state" IN ('confirmed', 'draft')),
	CONSTRAINT "tracker_entries_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_tracker_entries`(`entry_id`, `routine_id`, `tracker_id`, `tracker_version`, `period`, `values`, `origin`, `record_state`, `trust_level`, `source_event_id`, `created_at`) SELECT `entry_id`, `routine_id`, `tracker_id`, `tracker_version`, `period`, `values`, `origin`, `record_state`, `trust_level`, `source_event_id`, `created_at` FROM `tracker_entries`;--> statement-breakpoint
DROP TABLE `tracker_entries`;--> statement-breakpoint
ALTER TABLE `__new_tracker_entries` RENAME TO `tracker_entries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `tracker_entries_tracker_period` ON `tracker_entries` (`tracker_id`,`period`);--> statement-breakpoint
CREATE INDEX `entry_revisions_entry` ON `entry_revisions` (`entry_id`);