CREATE TABLE `first_owner_claim` (
	`singleton` integer PRIMARY KEY,
	`code_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`claimed_at` text,
	`owner_id` text,
	CONSTRAINT `fk_first_owner_claim_owner_id_owners_owner_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `owners`(`owner_id`),
	CONSTRAINT "first_owner_claim_singleton_check" CHECK("singleton" = 1),
	CONSTRAINT "first_owner_claim_claimed_check" CHECK(("owner_id" IS NULL) = ("claimed_at" IS NULL))
);
