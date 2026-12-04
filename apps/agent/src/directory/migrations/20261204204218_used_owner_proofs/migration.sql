CREATE TABLE `used_owner_proofs` (
	`proof_hash` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`expires_at` text NOT NULL,
	CONSTRAINT `fk_used_owner_proofs_owner_id_owners_owner_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `owners`(`owner_id`)
);
--> statement-breakpoint
CREATE INDEX `used_owner_proofs_owner` ON `used_owner_proofs` (`owner_id`);--> statement-breakpoint
CREATE INDEX `used_owner_proofs_expiry` ON `used_owner_proofs` (`expires_at`);