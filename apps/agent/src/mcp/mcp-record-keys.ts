import { serviceRecordKey } from "../approval/record-keys.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalog } from "./mcp-catalog.ts";

interface ChosenCall {
  readonly connection: string;
  readonly tool: string;
  readonly arguments?: Readonly<Record<string, unknown>> | undefined;
}

export const mcpRecordKeysOf = (
  catalog: McpCatalog,
  { connection, tool, arguments: args }: ChosenCall
): readonly string[] => {
  const entry = mcpEntryOf(catalog, connection);
  const read =
    entry === undefined
      ? undefined
      : mcpCatalogToolOf(entry, tool)?.approvalRead;
  if (read?._tag !== "Name") {
    return [];
  }
  const target = args?.[read.targetArgument];
  return typeof target === "string"
    ? [serviceRecordKey(connection, target)]
    : [];
};
