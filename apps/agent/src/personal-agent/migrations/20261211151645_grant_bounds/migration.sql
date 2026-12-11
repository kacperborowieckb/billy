ALTER TABLE `pending_approvals` ADD `grant_bounds` text;--> statement-breakpoint
ALTER TABLE `grants` ADD `bounds` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
UPDATE `grants` SET `revoked_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE `revoked_at` IS NULL;--> statement-breakpoint
DROP INDEX IF EXISTS `grants_live_kind_target`;--> statement-breakpoint
CREATE UNIQUE INDEX `grants_live_kind_bounds` ON `grants` (`kind`,`bounds`) WHERE "grants"."revoked_at" IS NULL;
