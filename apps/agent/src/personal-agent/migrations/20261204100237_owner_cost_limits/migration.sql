CREATE TABLE `owner_cost_limits` (
	`window` text PRIMARY KEY,
	`limit_usd` real,
	`unlimited` integer DEFAULT false NOT NULL,
	`warned_window_start` text,
	`changed_at` text NOT NULL,
	CONSTRAINT "owner_cost_limits_window_check" CHECK("window" IN ('daily', 'monthly'))
);
