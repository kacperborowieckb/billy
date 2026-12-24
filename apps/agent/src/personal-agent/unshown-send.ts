import { Effect } from "effect";

import type { OutboxSend, SendResult } from "../approval/outbox.ts";
import { queuedSendOfferIdOf } from "../channels/undo-offer.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { mcpSpokenChangeOf } from "../mcp/mcp-spoken-change.ts";
import type { McpCallInput } from "../mcp/mcp-tool-services.ts";
import {
  failedSentenceOf,
  unconfirmedSentenceOf,
} from "../receipt/spoken-change.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import { ownerChat } from "./owner-chat.ts";

export const mcpCallOfSend = (send: OutboxSend): McpCallInput => ({
  connection: send.catalogId,
  tool: send.tool,
  arguments: send.arguments,
});

const sentenceOf = {
  failed: failedSentenceOf,
  unconfirmed: unconfirmedSentenceOf,
} as const;

const noticeAttempts = 3;

export const tellUnshownSend = Effect.fnUntraced(function* tellUnshownSend(
  send: OutboxSend,
  state: Exclude<SendResult, "sent">
) {
  const messages = yield* (yield* UndoMessages).offering(
    queuedSendOfferIdOf(send.sendId)
  );
  const chat = yield* ownerChat;
  if (messages.length > 0 || chat === undefined) {
    return;
  }
  const { catalog } = yield* McpConnections;
  const text = sentenceOf[state](
    mcpSpokenChangeOf({ catalog }, mcpCallOfSend(send))
  );
  const { channel, conversationId } = chat;
  const sent = yield* channel.send({ conversationId, text }).pipe(
    Effect.repeat({
      times: noticeAttempts - 1,
      while: (delivery) =>
        delivery._tag === "Failed" && delivery.mayBeInChat !== true,
    })
  );
  if (sent._tag !== "Confirmed") {
    yield* Effect.logWarning("The end of an Outbox send was not told", {
      sendId: send.sendId,
      reason: sent.reason,
    });
  }
}, inPrimaryChannel);
