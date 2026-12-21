import {
  check,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import { mcpConnectionStates } from "../personal-agent/storage-values.ts";

export const mcpConnections = sqliteTable(
  "mcp_connections",
  {
    catalogId: text("catalog_id").primaryKey().notNull(),
    state: text("state", { enum: mcpConnectionStates }).notNull(),
    updatedAt: text("updated_at").notNull(),
    signInId: text("sign_in_id"),
  },
  (table) => [
    check(
      "mcp_connections_state_check",
      valueIn(table.state, mcpConnectionStates)
    ),
  ]
);

export const mcpConnectRequests = sqliteTable(
  "mcp_connect_requests",
  {
    eventId: text("event_id").notNull(),
    catalogId: text("catalog_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.catalogId] })]
);

export const mcpTools = sqliteTable(
  "mcp_tools",
  {
    catalogId: text("catalog_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    inputSchema: text("input_schema").notNull(),
    annotations: text("annotations").notNull(),
  },
  (table) => [primaryKey({ columns: [table.catalogId, table.name] })]
);

export const mcpOwnItems = sqliteTable(
  "mcp_own_items",
  {
    catalogId: text("catalog_id").notNull(),
    itemId: text("item_id").notNull(),
    version: text("version").notNull(),
  },
  (table) => [primaryKey({ columns: [table.catalogId, table.itemId] })]
);

export const mcpReadIds = sqliteTable(
  "mcp_read_ids",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    catalogId: text("catalog_id").notNull(),
    resultId: text("result_id").notNull(),
    eventId: text("event_id"),
  },
  (table) => [
    uniqueIndex("mcp_read_ids_of_connection").on(
      table.catalogId,
      table.resultId
    ),
  ]
);
