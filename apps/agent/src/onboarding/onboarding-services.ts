import { Effect } from "effect";

import { isConnectedOrWasBefore } from "../first-look/first-look-schedule.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";

const offeredCatalogIds = ["google_calendar", "gmail", "notion"] as const;

export const requestConnectOfOnboardingServices = Effect.fnUntraced(
  function* requestConnectOfOnboardingServices(eventId: string) {
    const connections = yield* McpConnections;
    for (const catalogId of offeredCatalogIds) {
      const entry = mcpEntryOf(connections.catalog, catalogId);
      if (
        entry !== undefined &&
        connections.isSetUp(entry) &&
        !(yield* isConnectedOrWasBefore(catalogId))
      ) {
        yield* connections.requestConnect(eventId, catalogId);
      }
    }
  }
);
