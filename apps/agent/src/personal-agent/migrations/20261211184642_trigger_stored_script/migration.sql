ALTER TABLE `trigger_versions` ADD `stored_script_id` text;--> statement-breakpoint
ALTER TABLE `trigger_versions` ADD `stored_script_version` integer;--> statement-breakpoint
ALTER TABLE `stored_scripts` ADD `trigger_id` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_stored_script_versions` (
	`stored_script_id` text NOT NULL,
	`version` integer NOT NULL,
	`label` text NOT NULL,
	`goal` text NOT NULL,
	`script` text NOT NULL,
	`sources` text NOT NULL,
	`read` text,
	`manifest` text NOT NULL,
	`rhythm` text,
	`dry_run_intents` integer NOT NULL,
	`awaits_look` integer DEFAULT false NOT NULL,
	`proposal_id` text,
	`created_at` text NOT NULL,
	CONSTRAINT `stored_script_versions_pk` PRIMARY KEY(`stored_script_id`, `version`)
);
--> statement-breakpoint
INSERT INTO `__new_stored_script_versions`(`stored_script_id`, `version`, `label`, `goal`, `script`, `sources`, `read`, `manifest`, `rhythm`, `dry_run_intents`, `awaits_look`, `proposal_id`, `created_at`) SELECT `stored_script_id`, `version`, `label`, `goal`, `script`, `sources`, `read`, `manifest`, `rhythm`, `dry_run_intents`, `awaits_look`, `proposal_id`, `created_at` FROM `stored_script_versions`;--> statement-breakpoint
DROP TABLE `stored_script_versions`;--> statement-breakpoint
ALTER TABLE `__new_stored_script_versions` RENAME TO `stored_script_versions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;