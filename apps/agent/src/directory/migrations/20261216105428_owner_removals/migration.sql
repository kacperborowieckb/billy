CREATE TABLE `owner_removals` (
	`owner_id` text PRIMARY KEY,
	`removed_at` text NOT NULL,
	`delete_at` text NOT NULL,
	`told_at` text,
	`deletion_started_at` text,
	`failed_attempts` integer DEFAULT 0 NOT NULL,
	`last_failed_step` text,
	`last_failed_at` text,
	CONSTRAINT `fk_owner_removals_owner_id_owners_owner_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `owners`(`owner_id`),
	CONSTRAINT "owner_removals_last_failed_step_check" CHECK("last_failed_step" IS NULL OR "last_failed_step" IN ('devices', 'connected_services', 'personal_agent', 'files', 'directory'))
);
--> statement-breakpoint
CREATE INDEX `owner_removals_delete_at` ON `owner_removals` (`delete_at`);