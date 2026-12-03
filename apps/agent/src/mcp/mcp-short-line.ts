import { Effect, Option, Result } from "effect";

import type { CallMcpToolInput } from "./call-mcp-tool-input.ts";
import { mcpShortLineOf } from "./mcp-approval-summary.ts";
import { chosenMcpCallOf } from "./mcp-call-connection.ts";
import { mcpEntryOf } from "./mcp-catalog.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

export const mcpShortLineOfInput = (
  services: McpToolServices,
  input: typeof CallMcpToolInput.Type
) =>
  Result.match(chosenMcpCallOf(services, input), {
    onFailure: () => Effect.succeedNone,
    onSuccess: Effect.fnUntraced(function* shortLineOfCall(call) {
      const entry = mcpEntryOf(services.catalog, call.connection);
      return entry === undefined
        ? Option.none<string>()
        : mcpShortLineOf({
            entry,
            toolName: call.tool,
            args: call.arguments ?? {},
            ownerZone: yield* services.ownerTimeZone,
          });
    }),
  });
