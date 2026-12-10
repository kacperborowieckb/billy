import { Effect } from "effect";

import { unmarkUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { Conversation } from "./conversation.ts";
import { deliveryStateOf, send } from "./delivery.ts";
import { Inbox } from "./inbox.ts";
import type { InboxEvent } from "./inbox.ts";

interface CodeReply<Failure, Requirements> {
  readonly event: InboxEvent;
  readonly recordedAs: string;
  readonly text: Effect.Effect<string, Failure, Requirements>;
  readonly trustLevel?: TrustLevel;
}

export const replyWithCodeLine = Effect.fnUntraced(function* replyWithCodeLine<
  Failure,
  Requirements,
>({
  event,
  recordedAs,
  text,
  trustLevel = "owner",
}: CodeReply<Failure, Requirements>) {
  const inbox = yield* Inbox;
  const conversation = yield* Conversation;
  const earlier = yield* deliveryStateOf(event.eventId);
  if (earlier._tag !== "Unsent" && earlier._tag !== "Sent") {
    yield* inbox.markDone([event]);
    return;
  }
  const line = yield* text;
  const delivery =
    earlier._tag === "Sent"
      ? earlier
      : yield* send(event, unmarkUntrustedContent(line));
  if (delivery._tag === "Failed") {
    yield* inbox.markFailed([event]);
    return;
  }
  yield* conversation.append({
    eventId: event.eventId,
    recordedAs: `${event.eventId}:${recordedAs}`,
    rows: [
      {
        kind: "receipt",
        message: { role: "assistant", content: line },
        trustLevel,
        sourceConnections: [],
      },
    ],
  });
  yield* inbox.markDone([event]);
});
