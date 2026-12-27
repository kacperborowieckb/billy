CREATE TABLE `background_job_form_codes` (
	`job_id` text NOT NULL,
	`form_number` integer NOT NULL,
	`host` text NOT NULL,
	`url` text NOT NULL,
	`until` text NOT NULL,
	`questions` integer DEFAULT 1 NOT NULL,
	`entered_at` text,
	`ended_at` text,
	CONSTRAINT `background_job_form_codes_pk` PRIMARY KEY(`job_id`, `form_number`)
);
