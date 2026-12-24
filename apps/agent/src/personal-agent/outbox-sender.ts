import { Effect, Option } from "effect";

import { Grants } from "../approval/grants.ts";
import { Outbox } from "../approval/outbox.ts";
import type { OutboxSend, SendResult } from "../approval/outbox.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  queuedSendOfferIdOf,
  sendIdOfOfferId,
} from "../channels/undo-offer.ts";
import type { UndoPressed } from "../event.ts";
import { mcpShortLineOf } from "../mcp/mcp-approval-summary.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import { reasonsOfCallsNotMade, statusOf } from "../mcp/mcp-call-result.ts";
import { mcpEntryOf } from "../mcp/mcp-catalog.ts";
import { readMcpEarlierStateAgain } from "../mcp/mcp-earlier-state.ts";
import { mcpOutcomeResultOf } from "../mcp/mcp-grant-bounds.ts";
import type { McpOutcome, McpOutcomeResult } from "../mcp/mcp-grant-bounds.ts";
import type { McpCallOutcome } from "../mcp/mcp-hub-contract.ts";
import {
  mcpOutcomeDeclarationOf,
  mcpQueuedEffectOf,
} from "../mcp/mcp-queued-effect.ts";
import { keepServiceChangeUndo } from "../mcp/mcp-service-undo.ts";
import { mcpCallClass } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { doneLabel } from "../receipt/done-prefix.ts";
import { doneLineOf } from "../receipt/queued-send-line.ts";
import { serviceChangeText } from "../receipt/service-change-text.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { mcpToolServicesOf } from "./mcp-tool-services-of.ts";
import { withdrawHeldSendsWhenPaused } from "./own-work-control.ts";
import { showSettled } from "./settled-offers.ts";
import { mcpCallOfSend, tellUnshownSend } from "./unshown-send.ts";

const sendResultOfOutcome: Readonly<Record<McpOutcomeResult, SendResult>> = {
  confirmed: "sent",
  failed: "failed",
  unconfirmed: "unconfirmed",
};

const settledStateOf = (
  outcome: McpCallOutcome,
  declaration: McpOutcome | undefined
): SendResult => {
  switch (outcome._tag) {
    case "Result": {
      return sendResultOfOutcome[mcpOutcomeResultOf(declaration, outcome)];
    }
    case "InputRequired": {
      return "failed";
    }
    default: {
      return reasonsOfCallsNotMade.has(outcome.reason)
        ? "failed"
        : "unconfirmed";
    }
  }
};

interface ServiceSend {
  readonly services: McpToolServices;
  readonly send: OutboxSend;
}

const doneLineOfSend = Effect.fnUntraced(function* doneLineOfSend({
  services,
  send,
}: ServiceSend) {
  const entry = mcpEntryOf(services.catalog, send.catalogId);
  const shortLine =
    entry === undefined
      ? Option.none<string>()
      : mcpShortLineOf({
          entry,
          toolName: send.tool,
          args: send.arguments,
          ownerZone: yield* services.ownerTimeZone,
        });
  return doneLineOf(
    mcpQueuedEffectOf(services.catalog, send),
    Option.getOrElse(shortLine, () => send.target)
  );
});

const keepUndoOfSend = Effect.fnUntraced(function* keepUndoOfSend(
  { services, send }: ServiceSend,
  outcome: McpCallOutcome
) {
  const entry = mcpEntryOf(services.catalog, send.catalogId);
  if (entry === undefined) {
    return;
  }
  yield* keepServiceChangeUndo(services, {
    entry,
    input: mcpCallOfSend(send),
    outcome,
    turnEventId: send.eventId,
    ownerApproval: undefined,
    toolCallId: send.toolCallId,
  });
  const doneLine = yield* doneLineOfSend({ services, send });
  yield* (yield* ChangeUndos).list(send.eventId, {
    callId: send.toolCallId,
    ownerLine: `${doneLabel}: ${serviceChangeText(send.catalogId, send.tool)}`,
    change: markUntrustedContent(doneLine),
  });
});

const callService = Effect.fnUntraced(function* callService({
  services,
  send,
}: ServiceSend) {
  yield* readMcpEarlierStateAgain(services, send.eventId, mcpCallOfSend(send));
  const outcome = yield* services.hub.callTool({
    catalogId: send.catalogId,
    tool: send.tool,
    arguments: send.arguments,
    expectedFingerprint: send.expectedFingerprint,
    connectTimeoutMillis: services.behavior.mcpConnectTimeoutMillis,
    callTimeoutMillis: services.behavior.mcpCallTimeoutMillis,
  });
  yield* journalMcpCall(services.journal, {
    _tag: "McpToolCalled",
    eventId: send.eventId,
    catalogId: send.catalogId,
    tool: send.tool,
    callClass: mcpCallClass(services, mcpCallOfSend(send)),
    status: statusOf(outcome),
  });
  const state = settledStateOf(
    outcome,
    mcpOutcomeDeclarationOf(services.catalog, send)
  );
  if (state === "sent") {
    yield* keepUndoOfSend({ services, send }, outcome).pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The undo of an Outbox send was not kept", cause)
      )
    );
  }
  return state;
});

const sendClaimed = Effect.fnUntraced(function* sendClaimed(
  sending: ServiceSend
) {
  if (!(yield* (yield* Grants).isLiveId(sending.send.grantId))) {
    return "failed" as const;
  }
  return yield* callService(sending).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The Outbox send ended with no result", cause).pipe(
        Effect.as("unconfirmed" as const)
      )
    )
  );
});

const settledSentences: Readonly<Record<SendResult, string>> = {
  sent: "Code sent",
  failed: "Code could not send",
  unconfirmed: "Code cannot confirm that it sent",
};

const settledRowOf = (
  { tool, catalogId, target }: OutboxSend,
  state: SendResult
): ConversationRow => ({
  kind: "receipt",
  message: {
    role: "assistant",
    content: `(${settledSentences[state]} ${tool} (${catalogId}) under the Grant for ${target}, which waited in the Outbox.)`,
  },
  trustLevel: "owner",
  sourceConnections: [],
});

const showSettledSend = Effect.fnUntraced(function* showSettledSend(
  send: OutboxSend,
  state: SendResult
) {
  yield* (yield* Conversation).append({
    eventId: send.eventId,
    recordedAs: `${send.eventId}:outbox:${send.sendId}`,
    rows: [settledRowOf(send, state)],
  });
  if (state !== "sent") {
    yield* tellUnshownSend(send, state);
  }
  yield* showSettled(queuedSendOfferIdOf(send.sendId));
});

const settleLostSends = Effect.fnUntraced(function* settleLostSends() {
  const outbox = yield* Outbox;
  for (const sendId of yield* outbox.lostSendIds) {
    const settled = yield* outbox.settleLost(sendId);
    if (Option.isSome(settled)) {
      yield* showSettledSend(settled.value, "unconfirmed");
    }
  }
});

const sendDue = Effect.fnUntraced(function* sendDue(behavior: BehaviorConfig) {
  const outbox = yield* Outbox;
  const dueSendIds = yield* outbox.dueSendIds;
  if (dueSendIds.length === 0) {
    return;
  }
  const services = mcpToolServicesOf({
    ...(yield* agentToolServices),
    behavior,
  });
  for (const sendId of dueSendIds) {
    const claimed = yield* outbox.claim(sendId);
    if (Option.isNone(claimed)) {
      continue;
    }
    const state = yield* sendClaimed({ services, send: claimed.value });
    const settled = yield* outbox.settle(sendId, state);
    if (Option.isSome(settled)) {
      yield* showSettledSend(settled.value, state);
    }
  }
});

export const sendDueOutbox = (behavior: BehaviorConfig) =>
  settleLostSends().pipe(
    Effect.andThen(withdrawHeldSendsWhenPaused),
    Effect.andThen(sendDue(behavior))
  );

export const cancelQueuedSendOfPress = ({
  receiptItemId,
  pressId,
}: Pick<UndoPressed, "receiptItemId" | "pressId">) =>
  Option.match(sendIdOfOfferId(receiptItemId), {
    onNone: () => Effect.void,
    onSome: (sendId) =>
      Outbox.pipe(
        Effect.flatMap((outbox) => outbox.cancel(sendId, pressId)),
        Effect.asVoid
      ),
  });
