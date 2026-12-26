CREATE TABLE `contact_details` (
	`detail_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`value` text NOT NULL,
	`source` text NOT NULL,
	`source_event_id` text NOT NULL,
	`profile_entry_id` text,
	`set_at` text NOT NULL,
	`ended_at` text,
	CONSTRAINT "contact_details_name_check" CHECK("name" IN ('name', 'email', 'phone', 'address')),
	CONSTRAINT "contact_details_source_check" CHECK(("source" = 'owner_words' AND "profile_entry_id" IS NULL) OR ("source" = 'profile' AND "profile_entry_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contact_details_one_current` ON `contact_details` (`name`) WHERE "contact_details"."ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX `contact_details_profile_entry` ON `contact_details` (`profile_entry_id`);