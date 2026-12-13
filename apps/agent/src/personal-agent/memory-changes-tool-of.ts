import { Effect } from "effect";

import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { pinnedMcpCopyOf } from "../mcp/mcp-tool-services.ts";
import { listMemoryChangesTool } from "../night-review/list-memory-changes-tool.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { scheduleToolServicesOf } from "./schedule-tool-services-of.ts";

export const memoryChangesToolOf = (
  eventId: string,
  services: OwnerMessageToolServices
) => {
  const mcp = mcpToolServicesOf(services);
  return listMemoryChangesTool({
    ...services,
    mcp,
    eventId,
    ownerTimeZone: scheduleToolServicesOf(services, "owner-message")
      .ownerTimeZone,
    isPinnedServiceTool: (catalogId, tool) => {
      const entry = mcpEntryOf(mcp.catalog, catalogId);
      return Effect.succeed(
        entry !== undefined && pinnedMcpCopyOf(mcp, entry, tool) !== undefined
      );
    },
  });
};
