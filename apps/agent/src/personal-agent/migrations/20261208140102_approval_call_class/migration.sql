ALTER TABLE `pending_approvals` ADD `call_class` text;--> statement-breakpoint
ALTER TABLE `pending_approvals` DROP COLUMN `risk_class`;