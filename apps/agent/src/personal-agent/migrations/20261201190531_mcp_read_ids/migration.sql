CREATE TABLE `mcp_read_ids` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`catalog_id` text NOT NULL,
	`result_id` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_read_ids_of_connection` ON `mcp_read_ids` (`catalog_id`,`result_id`);