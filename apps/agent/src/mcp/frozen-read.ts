import { Effect, Schema } from "effect";

import { maxReadResultCharacters } from "../code-mode/script-runner.ts";
import type { ServiceReadResult } from "../code-mode/script-runner.ts";
import type { McpCallStatus } from "../personal-agent/storage-values.ts";
import { statusOf } from "./mcp-call-result.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { serviceReadResultOf } from "./mcp-script-read.ts";
import { callRefusalOf, mcpCallKind } from "./mcp-tool-services.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

export const FrozenReadSchema = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  arguments: Schema.Record(Schema.String, Schema.Json),
  expectedFingerprint: Schema.String,
});

export type FrozenRead = typeof FrozenReadSchema.Type;

export type FrozenReadServices = Pick<
  McpToolServices,
  "catalog" | "copies" | "states" | "hub" | "behavior"
>;

export type FrozenReadFailureKind =
  | Extract<McpCallOutcome, { readonly _tag: "Failed" }>["reason"]
  | "not_a_read"
  | "service_error"
  | "result_too_large";

export type FrozenReadOutcome<Kind extends string = FrozenReadFailureKind> =
  | {
      readonly _tag: "Read";
      readonly result: ServiceReadResult;
      readonly status: McpCallStatus;
    }
  | {
      readonly _tag: "Unread";
      readonly failureKind: Kind;
      readonly status: McpCallStatus | undefined;
    };

export const unread = <Kind extends string>(
  failureKind: Kind,
  status?: McpCallStatus
): FrozenReadOutcome<Kind> => ({ _tag: "Unread", failureKind, status });

const blockedBeforeSending = (
  services: FrozenReadServices,
  { connection, tool, arguments: args }: FrozenRead
): FrozenReadFailureKind | undefined => {
  const call = { connection, tool, arguments: args };
  const state = services.states.get(connection);
  if (state !== "ready") {
    return state === "needs_sign_in" ? "needs_sign_in" : "not_connected";
  }
  if (callRefusalOf(services, call) !== undefined) {
    return "definition_changed";
  }
  return mcpCallKind(services, call) === "read" ? undefined : "not_a_read";
};

export const runFrozenRead = Effect.fnUntraced(function* runFrozenRead(
  services: FrozenReadServices,
  read: FrozenRead
): Effect.fn.Return<FrozenReadOutcome> {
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
  if (outcome.text.length > maxReadResultCharacters) {
    return unread("result_too_large", status);
  }
  return {
    _tag: "Read",
    status,
    result: serviceReadResultOf(outcome.text, outcome.structured),
  };
});
