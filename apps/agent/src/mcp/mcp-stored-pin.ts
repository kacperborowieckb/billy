import { Effect } from "effect";

import { isPinnedMcpTool, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpConnections } from "./mcp-connections.ts";
import { fingerprintedMcpCopiesOf } from "./mcp-tool-fingerprint.ts";

export const isPinnedStoredTool = Effect.fnUntraced(
  function* isPinnedStoredTool(
    connections: McpConnections["Service"],
    catalogId: string,
    toolName: string
  ) {
    const entry = mcpEntryOf(connections.catalog, catalogId);
    const stored = yield* connections.tools(catalogId);
    const copies = yield* Effect.promise(() =>
      fingerprintedMcpCopiesOf(stored.filter(({ name }) => name === toolName))
    );
    return (
      entry !== undefined && copies.some((copy) => isPinnedMcpTool(entry, copy))
    );
  }
);
