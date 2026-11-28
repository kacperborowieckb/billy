CREATE TABLE `allow_rules` (
	`catalog_id` text NOT NULL,
	`tool` text NOT NULL,
	`fingerprint` text NOT NULL,
	`allow_rule_id` text NOT NULL,
	`expires_at` text NOT NULL,
	CONSTRAINT `allow_rules_pk` PRIMARY KEY(`catalog_id`, `tool`)
);
--> statement-breakpoint
CREATE INDEX `allow_rules_expiry` ON `allow_rules` (`expires_at`);