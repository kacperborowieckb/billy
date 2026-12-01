import { Effect } from "effect";

import type { McpCallOutput } from "./mcp-call-output.ts";
import { mcpCallRiskClass } from "./mcp-tool-services.ts";
import type {
  CallServices,
  McpCallInput,
  McpToolServices,
} from "./mcp-tool-services.ts";

export const rememberResultIds = (
  services: CallServices & Pick<McpToolServices, "rememberReadIds">,
  call: McpCallInput,
  { status, resultIds }: McpCallOutput
) =>
  mcpCallRiskClass(services, call) !== "read" ||
  status !== "done" ||
  resultIds === undefined
    ? Effect.void
    : services
        .rememberReadIds(
          call.connection,
          resultIds.map(({ id }) => String(id))
        )
        .pipe(
          Effect.catchCause((cause) =>
            Effect.logError("The ids of the MCP result were not kept", cause)
          )
        );
