import { Effect, Option } from "effect";

import { Channel } from "../channels/channel.ts";
import { Files } from "../file/files.ts";
import type { StoredFile } from "../file/files.ts";
import { destinationOf } from "../personal-agent/delivery-send.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { BillyPages } from "./billy-pages.ts";

export const pageCopyNotSentText =
  "I could not send the file of the page. Ask me for it again.";

const sendCopy = Effect.fnUntraced(function* sendCopy(
  conversationId: string,
  { fileId, version, name, mediaType }: StoredFile
) {
  const bytes = yield* (yield* Files).bytesOf(fileId, version);
  if (Option.isNone(bytes)) {
    return "The bytes of the File are gone";
  }
  const delivery = yield* (yield* Channel).sendFile({
    conversationId,
    fileId,
    filename: name,
    mediaType,
    bytes: bytes.value,
  });
  return delivery._tag === "Failed" ? delivery.reason : undefined;
});

export const sendPageCopies = Effect.fnUntraced(function* sendPageCopies(
  event: InboxEvent,
  replyTo: InboxEvent,
  delivery: "Confirmed" | "Failed" | "Unconfirmed"
) {
  if (delivery !== "Confirmed") {
    return;
  }
  const copies = yield* (yield* BillyPages).copiesMadeIn(event.eventId);
  const destination =
    copies.length === 0 ? undefined : yield* destinationOf(replyTo);
  if (destination === undefined) {
    return;
  }
  const { conversationId } = destination;
  for (const copy of copies) {
    const problem = yield* sendCopy(conversationId, copy).pipe(
      Effect.catchCause((cause) =>
        Effect.as(
          Effect.logError("The bytes of a page copy were not read", cause),
          "The File was not read"
        )
      )
    );
    if (problem !== undefined) {
      yield* Effect.logWarning("The copy of a page was not sent", {
        reason: problem,
      });
      const channel = yield* Channel;
      yield* channel.send({ conversationId, text: pageCopyNotSentText });
    }
  }
});
