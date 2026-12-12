CREATE TABLE `display_transcript_revision` (
	`slot` integer PRIMARY KEY,
	`revision` text NOT NULL,
	`raised_at` text NOT NULL,
	CONSTRAINT "display_transcript_revision_one_row" CHECK("slot" = 0)
);
