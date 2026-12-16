CREATE TABLE `invites` (
	`invite_id` text PRIMARY KEY,
	`code_hash` text NOT NULL,
	`friend_label` text NOT NULL,
	`inviter_name` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`cancelled_at` text,
	`joined_at` text,
	`owner_id` text,
	CONSTRAINT `fk_invites_owner_id_owners_owner_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `owners`(`owner_id`),
	CONSTRAINT "invites_joined_check" CHECK(("owner_id" IS NULL) = ("joined_at" IS NULL)),
	CONSTRAINT "invites_one_end_check" CHECK("owner_id" IS NULL OR "cancelled_at" IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invites_code_hash` ON `invites` (`code_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `invites_owner` ON `invites` (`owner_id`);