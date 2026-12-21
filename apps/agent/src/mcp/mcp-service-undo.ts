import { Effect } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { OwnerApproval } from "../model-gateway/agent-tool.ts";
import type { UndoInverse } from "../receipt/undo-inverse.ts";
import { journalMcpCall } from "./mcp-call-journal.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { outcomeAfterDeclaredConfirmation } from "./mcp-confirmation-answer.ts";
import { forgetMcpEarlierState } from "./mcp-earlier-state.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { mcpInverseCallsOf } from "./mcp-inverse-call.ts";
import type { InvertedCall } from "./mcp-inverse-call.ts";
import { argumentsWithOwnerConfirmation } from "./mcp-owner-confirmation.ts";
import { mcpCallFingerprintOf } from "./mcp-tool-fingerprint.ts";
import {
  callRefusalOf,
  mcpCallClass,
  pinnedMcpCopyOf,
  mcpEarlierStateOfCall,
  reconnectInstruction,
  reversibleMcpInverseOf,
} from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

type ServiceChange = Extract<UndoInverse, { _tag: "ReverseServiceChange" }>;

export const serviceUndoRefusedMessage =
  "The service did not reverse the change, so nothing was put back. Tell the Owner that you could not undo it.";

export const serviceUndoUnavailableMessage =
  "Code cannot reverse this change now, because the service is not connected or its tool changed, so nothing was put back. Tell the Owner that you could not undo it.";

export const serviceUndoSignInMessage = `The sign-in of the service is no longer valid, so nothing was put back. ${reconnectInstruction}`;

export const serviceUndoUnconfirmedMessage =
  "It is not confirmed that the service reversed the change. Tell the Owner that you cannot confirm it, and never say that it is undone.";

interface ServiceWrite {
  readonly entry: McpCatalogEntry;
  readonly input: McpCallInput;
  readonly outcome: McpCallOutcome;
  readonly turnEventId: string;
  readonly ownerApproval: OwnerApproval | undefined;
  readonly toolCallId: string;
}

const serviceChangeOf = (
  services: McpToolServices,
  { entry, input, outcome }: ServiceWrite
): ServiceChange | undefined => {
  const inverse = reversibleMcpInverseOf(services, entry, input);
  if (outcome._tag !== "Result" || outcome.isError || inverse === undefined) {
    return;
  }
  const [args, ...moreArguments] = mcpInverseCallsOf(inverse, {
    args: (input.arguments ?? {}) as InvertedCall["args"],
    result: outcome,
    earlier: mcpEarlierStateOfCall(services, input),
  });
  return args === undefined
    ? undefined
    : {
        _tag: "ReverseServiceChange",
        catalogId: entry.catalogId,
        changedBy: input.tool,
        tool: inverse.tool,
        arguments: args,
        ...(moreArguments.length === 0 ? {} : { moreArguments }),
      };
};

export const keepServiceChangeUndo = (
  services: McpToolServices,
  write: ServiceWrite
) => {
  const inverse = serviceChangeOf(services, write);
  const kept =
    inverse === undefined
      ? Effect.void
      : services
          .recordUndo({
            eventId:
              write.ownerApproval?.questionTurn.turnEventId ??
              write.turnEventId,
            toolCallId: write.toolCallId,
            inverse,
          })
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logError(
                "The undo of a service change was not kept",
                cause
              )
            )
          );
  return kept.pipe(
    Effect.ensuring(forgetMcpEarlierState(services, write.input))
  );
};

const refused = (message: string) => new ToolFailed({ message });

const unconfirmed = new ToolFailed({
  message: serviceUndoUnconfirmedMessage,
  unconfirmed: true,
});

interface UndoFailure {
  readonly failure: ToolFailed;
  readonly needsSignIn?: true;
}

const failureOf = (outcome: McpCallOutcome): UndoFailure | undefined => {
  switch (outcome._tag) {
    case "Result": {
      return outcome.isError
        ? { failure: refused(serviceUndoRefusedMessage) }
        : undefined;
    }
    case "InputRequired": {
      return { failure: refused(serviceUndoRefusedMessage) };
    }
    default: {
      switch (outcome.reason) {
        case "timed_out":
        case "failed": {
          return { failure: unconfirmed };
        }
        case "needs_sign_in":
        case "insufficient_scope": {
          return {
            failure: refused(serviceUndoSignInMessage),
            needsSignIn: true,
          };
        }
        default: {
          return { failure: refused(serviceUndoUnavailableMessage) };
        }
      }
    }
  }
};

const failureOfAll = (
  results: readonly (UndoFailure | undefined)[]
): UndoFailure | undefined => {
  const failures = results.filter((result) => result !== undefined);
  const [first] = failures;
  const partlyDone = failures.length < results.length;
  const needsSignIn = failures.some((failed) => failed.needsSignIn);
  return first !== undefined &&
    (partlyDone || failures.some(({ failure }) => failure.unconfirmed))
    ? { failure: unconfirmed, ...(needsSignIn ? { needsSignIn } : {}) }
    : first;
};

const concurrentInverseCalls = 5;

export const reverseServiceChange = Effect.fnUntraced(
  function* reverseServiceChange(
    services: McpToolServices,
    eventId: string,
    { catalogId, tool, arguments: args, moreArguments = [] }: ServiceChange
  ) {
    const entry = mcpEntryOf(services.catalog, catalogId);
    if (entry === undefined) {
      return yield* refused(serviceUndoUnavailableMessage);
    }
    const input = { connection: catalogId, tool, arguments: args };
    const copy = pinnedMcpCopyOf(services, entry, tool);
    if (copy === undefined || callRefusalOf(services, input) !== undefined) {
      if (services.states.get(catalogId) === "needs_sign_in") {
        yield* services.requestConnect(eventId, catalogId).pipe(Effect.orDie);
        return yield* refused(serviceUndoSignInMessage);
      }
      return yield* refused(serviceUndoUnavailableMessage);
    }
    const listed = mcpCatalogToolOf(entry, tool);
    const sendInverse = Effect.fnUntraced(function* sendInverse(
      inverseArguments: ServiceChange["arguments"]
    ) {
      const call = {
        catalogId,
        tool,
        arguments: argumentsWithOwnerConfirmation({
          confirmationArgument: listed?.confirmationArgument,
          inputSchema: copy.inputSchema,
          args: inverseArguments,
          approvedByOwner: true,
        }),
        expectedFingerprint: mcpCallFingerprintOf(copy),
        connectTimeoutMillis: services.behavior.mcpConnectTimeoutMillis,
        callTimeoutMillis: services.behavior.mcpCallTimeoutMillis,
      };
      const outcome = yield* outcomeAfterDeclaredConfirmation(services, {
        declared: listed?.confirmationAnswer,
        call,
        outcome: yield* services.hub.callTool(call),
      });
      const failure = failureOf(outcome);
      yield* journalMcpCall(services.journal, {
        _tag: "McpToolCalled",
        eventId,
        catalogId,
        tool,
        callClass: mcpCallClass(services, input),
        status: failure === undefined ? "done" : "failed",
      });
      return failure;
    });
    const failed = failureOfAll(
      yield* Effect.forEach([args, ...moreArguments], sendInverse, {
        concurrency: concurrentInverseCalls,
      })
    );
    if (failed?.needsSignIn) {
      yield* services.requestConnect(eventId, catalogId).pipe(Effect.orDie);
    }
    if (failed !== undefined) {
      return yield* failed.failure;
    }
  }
);
