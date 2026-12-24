import { Effect } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { FrozenRead } from "./frozen-read.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import { argumentsWithOwnerConfirmation } from "./mcp-owner-confirmation.ts";
import {
  callRefusalOf,
  expectedMcpFingerprintOf,
  mcpCallKind,
  mcpCopyOf,
} from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export interface ReadToFreeze {
  readonly call: McpCallInput;
  readonly eventId: string;
  readonly notAReadMessage: string;
}

const failed = (message: string) => Effect.fail(new ToolFailed({ message }));

export const freezeMcpRead = Effect.fnUntraced(function* freezeMcpRead(
  mcp: McpToolServices,
  { call, eventId, notAReadMessage }: ReadToFreeze
) {
  const refusal = callRefusalOf(mcp, call);
  const entry = mcpEntryOf(mcp.catalog, call.connection);
  const expectedFingerprint = expectedMcpFingerprintOf(mcp, call);
  if (
    refusal !== undefined ||
    entry === undefined ||
    expectedFingerprint === undefined
  ) {
    if (mcp.states.get(call.connection) === "needs_sign_in") {
      yield* mcp.requestConnect(eventId, call.connection).pipe(Effect.orDie);
    }
    return yield* failed(refusal ?? notAReadMessage);
  }
  if (mcpCallKind(mcp, call) !== "read") {
    return yield* failed(notAReadMessage);
  }
  const read: FrozenRead = {
    connection: call.connection,
    tool: call.tool,
    arguments: argumentsWithOwnerConfirmation({
      confirmationArgument: mcpCatalogToolOf(entry, call.tool)
        ?.confirmationArgument,
      inputSchema: mcpCopyOf(mcp.copies, call.connection, call.tool)
        ?.inputSchema,
      args: call.arguments ?? {},
      approvedByOwner: false,
    }) as FrozenRead["arguments"],
    expectedFingerprint,
  };
  return { entry, read };
});
