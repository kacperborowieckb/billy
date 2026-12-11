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
import { Journal } from "../journal/journal.ts";
import { journalMcpCall } from "../mcp/mcp-call-journal.ts";
import { reasonsOfCallsNotMade, statusOf } from "../mcp/mcp-call-result.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "../mcp/mcp-catalog.ts";
import type { McpCatalog } from "../mcp/mcp-catalog.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { mcpOutcomeResultOf } from "../mcp/mcp-grant-bounds.ts";
import type { McpOutcome, McpOutcomeResult } from "../mcp/mcp-grant-bounds.ts";
import { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import type { McpCallOutcome } from "../mcp/mcp-hub-contract.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";
import { showSettled } from "./settled-offers.ts";

type SendTimeouts = Pick<
  BehaviorConfig,
  "mcpConnectTimeoutMillis" | "mcpCallTimeoutMillis"
>;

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

const outcomeDeclarationOf = (catalog: McpCatalog, send: OutboxSend) => {
  const entry = mcpEntryOf(catalog, send.catalogId);
  return entry === undefined
    ? undefined
    : mcpCatalogToolOf(entry, send.tool)?.outcome;
};

const callService = Effect.fnUntraced(function* callService(
  send: OutboxSend,
  timeouts: SendTimeouts
) {
  const { catalog } = yield* McpConnections;
  const hub = yield* McpHubPort;
  const outcome = yield* hub.callTool({
    catalogId: send.catalogId,
    tool: send.tool,
    arguments: send.arguments,
    expectedFingerprint: send.expectedFingerprint,
    connectTimeoutMillis: timeouts.mcpConnectTimeoutMillis,
    callTimeoutMillis: timeouts.mcpCallTimeoutMillis,
  });
  yield* journalMcpCall(yield* Journal, {
    _tag: "McpToolCalled",
    eventId: send.eventId,
    catalogId: send.catalogId,
    tool: send.tool,
    callClass: "Lasting",
    status: statusOf(outcome),
  });
  return settledStateOf(outcome, outcomeDeclarationOf(catalog, send));
});

const sendClaimed = Effect.fnUntraced(function* sendClaimed(
  send: OutboxSend,
  timeouts: SendTimeouts
) {
  if (!(yield* (yield* Grants).isLiveId(send.grantId))) {
    return "failed" as const;
  }
  return yield* callService(send, timeouts).pipe(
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

const sendDue = Effect.fnUntraced(function* sendDue(timeouts: SendTimeouts) {
  const outbox = yield* Outbox;
  for (const sendId of yield* outbox.dueSendIds) {
    const claimed = yield* outbox.claim(sendId);
    if (Option.isNone(claimed)) {
      continue;
    }
    const state = yield* sendClaimed(claimed.value, timeouts);
    const settled = yield* outbox.settle(sendId, state);
    if (Option.isSome(settled)) {
      yield* showSettledSend(settled.value, state);
    }
  }
});

export const sendDueOutbox = (timeouts: SendTimeouts) =>
  settleLostSends().pipe(Effect.andThen(sendDue(timeouts)));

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
