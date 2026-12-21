import { Clock, Effect, Option } from "effect";

import { journalMcpCall } from "./mcp-call-journal.ts";
import { isPinnedMcpTool, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import type { McpResultContent } from "./mcp-result-path.ts";
import { mcpCallFingerprintOf } from "./mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";
import { callRefusalOf, mcpCallKind, mcpCopyOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export interface McpOwnerReading {
  readonly services: McpToolServices;
  readonly eventId: string;
  readonly deadlineMillis: number;
}

const reviewedReadOf = (
  services: McpToolServices,
  call: McpCallInput
): Option.Option<FingerprintedMcpToolCopy> => {
  const entry = mcpEntryOf(services.catalog, call.connection);
  return Option.fromNullishOr(
    mcpCopyOf(services.copies, call.connection, call.tool)
  ).pipe(
    Option.filter(
      (copy) =>
        entry !== undefined &&
        isPinnedMcpTool(entry, copy) &&
        copy.annotations.readOnlyHint === true &&
        callRefusalOf(services, call) === undefined &&
        mcpCallKind(services, call) === "read"
    )
  );
};

const statusOfRead = (outcome: Option.Option<McpCallOutcome>) => {
  if (Option.isNone(outcome)) {
    return "timed_out";
  }
  switch (outcome.value._tag) {
    case "Failed": {
      return outcome.value.reason === "timed_out" ? "timed_out" : "failed";
    }
    case "InputRequired": {
      return "failed";
    }
    default: {
      return outcome.value.isError ? "failed" : "done";
    }
  }
};

export const readResultForOwner = Effect.fnUntraced(
  function* readForOwnerEffect(
    { services, eventId, deadlineMillis }: McpOwnerReading,
    call: McpCallInput
  ) {
    const copy = reviewedReadOf(services, call);
    const millisLeft = deadlineMillis - (yield* Clock.currentTimeMillis);
    if (Option.isNone(copy) || millisLeft <= 0) {
      return Option.none<McpResultContent>();
    }
    const outcome = yield* services.hub
      .callTool({
        catalogId: call.connection,
        tool: call.tool,
        arguments: call.arguments ?? {},
        expectedFingerprint: mcpCallFingerprintOf(copy.value),
        connectTimeoutMillis: services.behavior.mcpConnectTimeoutMillis,
        callTimeoutMillis: services.behavior.mcpCallTimeoutMillis,
      })
      .pipe(Effect.timeoutOption(millisLeft));
    yield* journalMcpCall(services.journal, {
      _tag: "McpToolCalled",
      eventId,
      catalogId: call.connection,
      tool: call.tool,
      callClass: "Read",
      status: statusOfRead(outcome),
    });
    return outcome.pipe(
      Option.flatMap((result) =>
        result._tag === "Result" && !result.isError
          ? Option.some<McpResultContent>(result)
          : Option.none()
      )
    );
  }
);

export const readForOwner = (reading: McpOwnerReading, call: McpCallInput) =>
  readResultForOwner(reading, call).pipe(
    Effect.map(Option.map(({ text }) => text))
  );
