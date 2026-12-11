import { Clock, Effect, Option } from "effect";

import { mcpEntryOf } from "./mcp-catalog.ts";
import {
  mcpEarlierReadArgumentsOf,
  mcpEarlierStateKeyOf,
  mcpEarlierStateOf,
} from "./mcp-earlier-read.ts";
import { allowsEachMcpArgument } from "./mcp-inverse-call.ts";
import { readForOwner } from "./mcp-owner-read.ts";
import { usableMcpInverseOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

const earlierReadOf = (services: McpToolServices, call: McpCallInput) => {
  const entry = mcpEntryOf(services.catalog, call.connection);
  const inverse =
    entry === undefined
      ? undefined
      : usableMcpInverseOf(services, entry, call.tool);
  const args = call.arguments ?? {};
  if (
    inverse?.earlierRead === undefined ||
    !allowsEachMcpArgument(inverse, args)
  ) {
    return;
  }
  const readArguments = mcpEarlierReadArgumentsOf(inverse.earlierRead, args);
  return readArguments === undefined
    ? undefined
    : { read: inverse.earlierRead, readArguments };
};

interface EarlierStateRead {
  readonly call: McpCallInput;
  readonly reading: "again" | "whenMissing";
}

const keepMcpEarlierState = Effect.fnUntraced(
  function* keepMcpEarlierState(
    services: McpToolServices,
    eventId: string,
    { call, reading }: EarlierStateRead
  ) {
    const key = mcpEarlierStateKeyOf(call);
    const earlier = earlierReadOf(services, call);
    if (
      earlier === undefined ||
      (reading === "whenMissing" && services.earlierStates.has(key))
    ) {
      return;
    }
    services.earlierStates.delete(key);
    const now = yield* Clock.currentTimeMillis;
    const text = yield* readForOwner(
      {
        services,
        eventId,
        deadlineMillis: now + services.behavior.mcpApprovalReadTimeoutMillis,
      },
      {
        connection: call.connection,
        tool: earlier.read.tool,
        arguments: earlier.readArguments,
      }
    );
    const state = Option.flatMap(text, (result) =>
      mcpEarlierStateOf(earlier.read, result)
    );
    if (Option.isSome(state)) {
      services.earlierStates.set(key, state.value);
    }
  },
  Effect.catchCause((cause) =>
    Effect.logError("The earlier values of an MCP change were not read", cause)
  )
);

export const readMcpEarlierStateAgain = (
  services: McpToolServices,
  eventId: string,
  call: McpCallInput
) => keepMcpEarlierState(services, eventId, { call, reading: "again" });

export const readMcpEarlierStateWhenMissing = (
  services: McpToolServices,
  eventId: string,
  call: McpCallInput
) => keepMcpEarlierState(services, eventId, { call, reading: "whenMissing" });

export const forgetMcpEarlierState = (
  services: McpToolServices,
  call: McpCallInput
) =>
  Effect.sync(() => {
    services.earlierStates.delete(mcpEarlierStateKeyOf(call));
  });
