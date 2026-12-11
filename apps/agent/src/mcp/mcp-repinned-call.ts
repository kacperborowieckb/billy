import { Effect } from "effect";

import type { McpCallOutcome, McpCallRequest } from "./mcp-hub-contract.ts";
import {
  fingerprintedMcpCopiesOf,
  mcpCallFingerprintOf,
} from "./mcp-tool-fingerprint.ts";
import type { FingerprintedMcpToolCopy } from "./mcp-tool-fingerprint.ts";
import { keepsMcpToolMeaning, sameMcpToolHints } from "./mcp-tool-meaning.ts";
import {
  callRefusalOf,
  isBoundedMcpCall,
  mcpCallKind,
  mcpCopyOf,
} from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export interface RepinnableCall {
  readonly input: McpCallInput;
  readonly call: McpCallRequest;
  readonly firstOutcome: McpCallOutcome;
  readonly answered: unknown;
  readonly ownerApproval: unknown;
  readonly boundedRead: boolean;
}

const servicesWithLiveCopy = (
  services: McpToolServices,
  input: McpCallInput,
  live: FingerprintedMcpToolCopy
): McpToolServices => ({
  ...services,
  copies: new Map(services.copies).set(
    input.connection,
    (services.copies.get(input.connection) ?? []).map((copy) =>
      copy.name === input.tool ? live : copy
    )
  ),
});

interface LiveRead {
  readonly previous: FingerprintedMcpToolCopy;
  readonly live: FingerprintedMcpToolCopy;
  readonly services: McpToolServices;
  readonly liveServices: McpToolServices;
  readonly input: McpCallInput;
  readonly boundedRead: boolean;
}

const staysTheSameRead = ({
  previous,
  live,
  services,
  liveServices,
  input,
  boundedRead,
}: LiveRead) =>
  sameMcpToolHints(previous, live) &&
  mcpCallKind(services, input) === "read" &&
  callRefusalOf(liveServices, input) === undefined &&
  mcpCallKind(liveServices, input) === "read" &&
  (!boundedRead || isBoundedMcpCall(liveServices, input));

const repinnedFingerprintOf = Effect.fnUntraced(function* repinnedFingerprintOf(
  services: McpToolServices,
  { input, firstOutcome, boundedRead }: RepinnableCall
) {
  if (
    firstOutcome._tag !== "Failed" ||
    firstOutcome.reason !== "definition_changed"
  ) {
    return;
  }
  const { liveTool } = firstOutcome;
  const previous = mcpCopyOf(services.copies, input.connection, input.tool);
  if (liveTool === undefined || previous === undefined) {
    return;
  }
  const [live] = yield* Effect.promise(() =>
    fingerprintedMcpCopiesOf([liveTool])
  );
  if (live === undefined) {
    return;
  }
  const liveServices = servicesWithLiveCopy(services, input, live);
  if (
    staysTheSameRead({
      previous,
      live,
      services,
      liveServices,
      input,
      boundedRead,
    })
  ) {
    return mcpCallFingerprintOf(live);
  }
  const keepsMeaning = yield* Effect.promise(() =>
    keepsMcpToolMeaning(previous, live)
  );
  return keepsMeaning &&
    mcpCallKind(liveServices, input) === mcpCallKind(services, input)
    ? mcpCallFingerprintOf(live)
    : undefined;
});

export const retriedWhenRepinned = Effect.fnUntraced(
  function* retriedWhenRepinned(
    services: McpToolServices,
    repinnable: RepinnableCall
  ) {
    const { call, firstOutcome, answered, ownerApproval } = repinnable;
    const repinned =
      answered === undefined && ownerApproval === undefined
        ? yield* repinnedFingerprintOf(services, repinnable)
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
