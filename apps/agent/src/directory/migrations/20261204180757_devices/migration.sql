CREATE TABLE `devices` (
	`device_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`secret_hash` text NOT NULL,
	`device_name` text NOT NULL,
	`paired_at` text NOT NULL,
	CONSTRAINT `fk_devices_owner_id_owners_owner_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `owners`(`owner_id`)
);
--> statement-breakpoint
CREATE TABLE `pairing_codes` (
	`code_hash` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`expires_at` text NOT NULL,
	CONSTRAINT `fk_pairing_codes_owner_id_owners_owner_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `owners`(`owner_id`)
);
--> statement-breakpoint
CREATE INDEX `devices_owner` ON `devices` (`owner_id`);--> statement-breakpoint
CREATE INDEX `pairing_codes_owner` ON `pairing_codes` (`owner_id`);--> statement-breakpoint
CREATE INDEX `pairing_codes_expiry` ON `pairing_codes` (`expires_at`);