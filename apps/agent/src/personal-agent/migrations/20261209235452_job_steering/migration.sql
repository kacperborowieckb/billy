CREATE TABLE `background_job_steering` (
	`job_id` text NOT NULL,
	`event_id` text NOT NULL,
	`text` text NOT NULL,
	`received_at` text NOT NULL,
	CONSTRAINT `background_job_steering_pk` PRIMARY KEY(`job_id`, `event_id`)
);
