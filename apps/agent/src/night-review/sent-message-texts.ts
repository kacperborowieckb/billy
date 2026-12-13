import { DateTime, Effect } from "effect";

import { markUntrustedContent } from "../notes/note.ts";
import { deliveryStateOf } from "../personal-agent/delivery.ts";
import { trustLevelOfEvent } from "../personal-agent/event-trust.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { localTimeOf } from "../time/local-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { NextOwnerMessage } from "./outcome-review-request.ts";

export const sentTextOf = Effect.fnUntraced(function* sentTextOf(
  eventId: string
) {
  const { redact } = yield* Redactor;
  const delivery = yield* deliveryStateOf(eventId);
  return delivery._tag === "Sent" && delivery.text !== undefined
    ? { text: markUntrustedContent(redact(delivery.text)) }
    : {};
});

interface MessagesAfter {
  readonly sentAt: string;
  readonly timeZone: DateTime.TimeZone;
  readonly limit: number;
}

export const nextOwnerMessagesOf = Effect.fnUntraced(
  function* nextOwnerMessagesOf({ sentAt, timeZone, limit }: MessagesAfter) {
    const inbox = yield* Inbox;
    const { redact } = yield* Redactor;
    const events = yield* inbox.ownerMessagesReceivedAfter(sentAt, limit);
    return events.map((event): NextOwnerMessage => {
      const text = redact(event.text);
      return {
        sentAt: localTimeOf(DateTime.makeUnsafe(event.sentAt), timeZone),
        text:
          trustLevelOfEvent(event) === "owner"
            ? text
            : markUntrustedContent(text),
      };
    });
  }
);
