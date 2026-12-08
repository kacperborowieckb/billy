CREATE TABLE `outbox_sends` (
	`send_id` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`grant_id` text NOT NULL,
	`catalog_id` text NOT NULL,
	`tool` text NOT NULL,
	`arguments` text NOT NULL,
	`expected_fingerprint` text NOT NULL,
	`target` text NOT NULL,
	`queued_at` text NOT NULL,
	`send_at` text NOT NULL,
	`state` text NOT NULL,
	`claimed_at` text,
	`cancelled_by_press` text,
	`settled_at` text,
	CONSTRAINT `outbox_sends_event_id_tool_call_id_unique` UNIQUE(`event_id`,`tool_call_id`)
);
