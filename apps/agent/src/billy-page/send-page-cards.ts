import { Effect, Option } from "effect";

import { Channel } from "../channels/channel.ts";
import type { OutgoingPageCard } from "../channels/channel.ts";
import { Files } from "../file/files.ts";
import { destinationOf } from "../personal-agent/delivery-send.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { BillyPages } from "./billy-pages.ts";
import type { StoredPage } from "./billy-pages.ts";

export const pageCardFailedText =
  "I could not send the card of the page. Ask me to send it again.";

const pictureOf = Effect.fnUntraced(function* pictureOf(page: StoredPage) {
  const files = yield* Files;
  const file = yield* (yield* BillyPages).cardPictureOf(page);
  if (Option.isNone(file)) {
    return {};
  }
  const { fileId, version, mediaType } = file.value;
  return Option.match(yield* files.bytesOf(fileId, version), {
    onNone: () => ({}),
    onSome: (bytes) => ({ picture: { fileId, mediaType, bytes } }),
  });
});

const cardOf = (conversationId: string, page: StoredPage) =>
  pictureOf(page).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logError("The picture of a page card was not read", cause),
        {}
      )
    ),
    Effect.map((picture): OutgoingPageCard => ({
      conversationId,
      pageId: page.pageId,
      name: page.name,
      ...picture,
    }))
  );

const sendCard = Effect.fnUntraced(function* sendCard(
  conversationId: string,
  page: StoredPage
) {
  const channel = yield* Channel;
  const sent = yield* channel.sendPageCard(yield* cardOf(conversationId, page));
  if (sent._tag !== "Failed") {
    return sent;
  }
  yield* Effect.logWarning("The card of a page was not sent", {
    reason: sent.reason,
  });
  return yield* channel.send({ conversationId, text: pageCardFailedText });
});

export const sendPageCardOf = Effect.fnUntraced(function* sendPageCardOf(
  { conversationId }: { readonly conversationId: string },
  pageId: string
) {
  const page = yield* (yield* BillyPages).byId(pageId);
  return Option.isNone(page)
    ? ({ _tag: "Confirmed" } as const)
    : yield* sendCard(conversationId, page.value);
});

export const sendPageCards = Effect.fnUntraced(function* sendPageCards(
  event: InboxEvent,
  replyTo: InboxEvent,
  delivery: "Confirmed" | "Failed" | "Unconfirmed"
) {
  const waiting = yield* (yield* BillyPages).takeCardRequests(event.eventId);
  if (waiting.length === 0 || delivery !== "Confirmed") {
    return;
  }
  const destination = yield* destinationOf(replyTo);
  if (destination === undefined) {
    return;
  }
  const { conversationId } = destination;
  for (const page of waiting) {
    yield* sendCard(conversationId, page);
  }
});
