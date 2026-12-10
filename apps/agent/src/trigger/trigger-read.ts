import { Effect, Option, Schema } from "effect";

import type { ServiceReadResult } from "../code-mode/script-runner.ts";
import { statusOf } from "../mcp/mcp-call-result.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { callRefusalOf, mcpCallKind } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import type { McpCallStatus } from "../personal-agent/storage-values.ts";
import { maxTriggerReadCharacters } from "./trigger-values.ts";

export const TriggerReadSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  arguments: Schema.Record(Schema.String, Schema.Json),
  expectedFingerprint: Schema.String,
});

export type TriggerRead = typeof TriggerReadSchema.Type;

const ReadJsonSchema = Schema.fromJsonString(TriggerReadSchema);

export const encodeTriggerRead = Schema.encodeSync(ReadJsonSchema);

export const decodeTriggerRead = Schema.decodeUnknownSync(ReadJsonSchema);

export type ServiceReadServices = Pick<
  McpToolServices,
  "catalog" | "copies" | "states" | "hub" | "behavior"
>;

export type ServiceReadOutcome =
  | {
      readonly _tag: "Read";
      readonly result: ServiceReadResult;
      readonly status: McpCallStatus;
    }
  | {
      readonly _tag: "Unread";
      readonly failureKind: string;
      readonly status: McpCallStatus | undefined;
    };

const unread = (
  failureKind: string,
  status?: McpCallStatus
): ServiceReadOutcome => ({ _tag: "Unread", failureKind, status });

const decodeJsonText = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

const blockedBeforeSending = (
  services: ServiceReadServices,
  { connection, tool, arguments: args }: TriggerRead
) => {
  const call = { connection, tool, arguments: args };
  if (mcpEntryOf(services.catalog, connection)?.pollSeconds === undefined) {
    return "not_a_source";
  }
  const state = services.states.get(connection);
  if (state !== "ready") {
    return state === "needs_sign_in" ? "needs_sign_in" : "not_connected";
  }
  if (callRefusalOf(services, call) !== undefined) {
    return "definition_changed";
  }
  return mcpCallKind(services, call) === "read" ? undefined : "not_a_read";
};

export const runTriggerRead = Effect.fnUntraced(function* runTriggerRead(
  services: ServiceReadServices,
  read: TriggerRead
) {
  const blocked = blockedBeforeSending(services, read);
  if (blocked !== undefined) {
    return unread(blocked);
  }
  const outcome = yield* services.hub.callTool({
    catalogId: read.connection,
    tool: read.tool,
    arguments: read.arguments,
    expectedFingerprint: read.expectedFingerprint,
    connectTimeoutMillis: services.behavior.mcpConnectTimeoutMillis,
    callTimeoutMillis: services.behavior.mcpCallTimeoutMillis,
  });
  const status = statusOf(outcome);
  if (outcome._tag === "Failed") {
    return unread(outcome.reason, status);
  }
  if (outcome._tag === "InputRequired") {
    return unread("input_unsupported", status);
  }
  if (outcome.isError) {
    return unread("service_error", status);
  }
  if (outcome.text.length > maxTriggerReadCharacters) {
    return unread("result_too_large", status);
  }
  return {
    _tag: "Read",
    status,
    result: {
      text: outcome.text,
      data:
        outcome.structured ?? Option.getOrNull(decodeJsonText(outcome.text)),
    },
  } satisfies ServiceReadOutcome;
});
