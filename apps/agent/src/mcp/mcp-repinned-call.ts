import { Effect } from "effect";

import type { McpCallOutcome, McpCallRequest } from "./mcp-hub-contract.ts";
import {
  fingerprintedMcpCopiesOf,
  mcpCallFingerprintOf,
} from "./mcp-tool-fingerprint.ts";
import { keepsMcpToolMeaning } from "./mcp-tool-meaning.ts";
import { mcpCallRiskClass, mcpCopyOf } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export interface RepinnableCall {
  readonly input: McpCallInput;
  readonly call: McpCallRequest;
  readonly firstOutcome: McpCallOutcome;
  readonly answered: unknown;
  readonly ownerApproval: unknown;
}

const repinnedFingerprintOf = Effect.fnUntraced(function* repinnedFingerprintOf(
  services: McpToolServices,
  input: McpCallInput,
  outcome: McpCallOutcome
) {
  if (outcome._tag !== "Failed" || outcome.reason !== "definition_changed") {
    return;
  }
  const { liveTool } = outcome;
  const previous = mcpCopyOf(services.copies, input.connection, input.tool);
  if (liveTool === undefined || previous === undefined) {
    return;
  }
  const [live] = yield* Effect.promise(() =>
    fingerprintedMcpCopiesOf([liveTool])
  );
  if (
    live === undefined ||
    !(yield* Effect.promise(() => keepsMcpToolMeaning(previous, live)))
  ) {
    return;
  }
  const liveServices: McpToolServices = {
    ...services,
    copies: new Map(services.copies).set(
      input.connection,
      (services.copies.get(input.connection) ?? []).map((copy) =>
        copy.name === input.tool ? live : copy
      )
    ),
  };
  return mcpCallRiskClass(liveServices, input) ===
    mcpCallRiskClass(services, input)
    ? mcpCallFingerprintOf(live)
    : undefined;
});

export const retriedWhenRepinned = Effect.fnUntraced(
  function* retriedWhenRepinned(
    services: McpToolServices,
    { input, call, firstOutcome, answered, ownerApproval }: RepinnableCall
  ) {
    const repinned =
      answered === undefined && ownerApproval === undefined
        ? yield* repinnedFingerprintOf(services, input, firstOutcome)
        : undefined;
    return repinned === undefined
      ? { outcome: firstOutcome, expectedFingerprint: call.expectedFingerprint }
      : {
          outcome: yield* services.hub.callTool({
            ...call,
            expectedFingerprint: repinned,
          }),
          expectedFingerprint: repinned,
        };
  }
);
