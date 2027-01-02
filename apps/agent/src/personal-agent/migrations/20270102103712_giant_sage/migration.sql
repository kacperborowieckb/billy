CREATE TABLE `feedback` (
	`feedback_id` text PRIMARY KEY,
	`sent_at` text NOT NULL,
	`words` text,
	`event_ids` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feedback_sent` ON `feedback` (`sent_at`);