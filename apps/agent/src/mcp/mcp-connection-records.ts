import type { LabelledRecord } from "../approval/deciding-values.ts";
import type { McpCatalog } from "./mcp-catalog.ts";

export const mcpConnectionRecordsOf = (
  catalog: McpCatalog
): readonly LabelledRecord[] =>
  catalog.map(({ catalogId, displayName }) => ({
    recordId: catalogId,
    labels: [displayName],
  }));
