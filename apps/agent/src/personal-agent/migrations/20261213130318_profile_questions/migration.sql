CREATE TABLE `profile_questions` (
	`entry_id` text PRIMARY KEY,
	`turn_event_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`brief_event_id` text,
	`asked_at` text
);
