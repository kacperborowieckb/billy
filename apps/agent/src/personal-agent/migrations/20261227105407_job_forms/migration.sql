CREATE TABLE `background_job_forms` (
	`job_id` text NOT NULL,
	`form_number` integer NOT NULL,
	`prepared_in_event_id` text NOT NULL,
	`report` text NOT NULL,
	CONSTRAINT `background_job_forms_pk` PRIMARY KEY(`job_id`, `form_number`)
);
