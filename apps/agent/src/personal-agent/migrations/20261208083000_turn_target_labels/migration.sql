CREATE TABLE `turn_target_labels` (
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`label` text NOT NULL,
	CONSTRAINT `turn_target_labels_pk` PRIMARY KEY(`event_id`, `tool_call_id`)
);
