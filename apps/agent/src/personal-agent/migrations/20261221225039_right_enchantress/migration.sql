CREATE TABLE `mcp_own_items` (
	`catalog_id` text NOT NULL,
	`item_id` text NOT NULL,
	`version` text NOT NULL,
	CONSTRAINT `mcp_own_items_pk` PRIMARY KEY(`catalog_id`, `item_id`)
);
