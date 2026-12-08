CREATE TABLE `file_record_copies` (
	`file_id` text NOT NULL,
	`record_id` text NOT NULL,
	CONSTRAINT `file_record_copies_pk` PRIMARY KEY(`file_id`, `record_id`)
);
--> statement-breakpoint
CREATE TABLE `file_text_reads` (
	`file_id` text NOT NULL,
	`event_id` text NOT NULL,
	CONSTRAINT `file_text_reads_pk` PRIMARY KEY(`file_id`, `event_id`)
);
--> statement-breakpoint
CREATE TABLE `files` (
	`file_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`media_type` text NOT NULL,
	`byte_size` integer NOT NULL,
	`page_count` integer,
	`duration_seconds` integer,
	`name` text NOT NULL,
	`source_event_id` text NOT NULL UNIQUE,
	`channel` text NOT NULL,
	`origin` text NOT NULL,
	`trust_level` text NOT NULL,
	`version` integer NOT NULL,
	`extract_state` text NOT NULL,
	`extract` text,
	`created_at` text NOT NULL,
	CONSTRAINT "files_kind_check" CHECK("kind" IN ('photo', 'pdf', 'voice')),
	CONSTRAINT "files_origin_check" CHECK("origin" IN ('owner_sent', 'forwarded')),
	CONSTRAINT "files_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "files_extract_state_check" CHECK("extract_state" IN ('pending', 'done', 'too_large', 'failed')),
	CONSTRAINT "files_extract_check" CHECK(("extract" IS NOT NULL) = ("extract_state" = 'done'))
);
