CREATE TABLE `script_run_reads` (
	`event_id` text NOT NULL,
	`record_id` text NOT NULL,
	CONSTRAINT `script_run_reads_pk` PRIMARY KEY(`record_id`, `event_id`)
);
