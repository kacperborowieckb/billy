DROP INDEX IF EXISTS `allow_rules_expiry`;--> statement-breakpoint
DROP TABLE `allow_rules`;--> statement-breakpoint
ALTER TABLE `pending_approvals` DROP COLUMN `allow_rule_fingerprint`;