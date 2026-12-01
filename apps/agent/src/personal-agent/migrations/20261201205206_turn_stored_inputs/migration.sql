CREATE TABLE `turn_stored_inputs` (
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`input` text NOT NULL,
	CONSTRAINT `turn_stored_inputs_pk` PRIMARY KEY(`event_id`, `tool_call_id`)
);
