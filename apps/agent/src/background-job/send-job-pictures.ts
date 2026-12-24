import { Effect, Option } from "effect";

import { Files } from "../file/files.ts";
import type { ownerChat } from "../personal-agent/owner-chat.ts";
import type { MessagePicture } from "./job-message-items.ts";

type OwnerChat = NonNullable<Effect.Success<typeof ownerChat>>;

const outgoingPictureOf = Effect.fnUntraced(function* outgoingPictureOf(
  { conversationId }: OwnerChat,
  { fileId, caption }: MessagePicture
) {
  const files = yield* Files;
  const file = yield* files.byId(fileId);
  if (Option.isNone(file)) {
    return Option.none();
  }
  const { name, mediaType, version } = file.value;
  const bytes = yield* files.bytesOf(fileId, version);
  return Option.map(bytes, (picture) => ({
    conversationId,
    fileId,
    name,
    caption,
    mediaType,
    bytes: picture,
  }));
});

const readPicture = (chat: OwnerChat, picture: MessagePicture) =>
  outgoingPictureOf(chat, picture).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("A picture of a Background Job was not read", cause).pipe(
        Effect.as(Option.none())
      )
    )
  );

const captionsText = (pictures: readonly MessagePicture[]) =>
  pictures.map(({ caption }) => caption).join("\n\n");

export const sendJobPictures = Effect.fnUntraced(function* sendJobPictures(
  chat: OwnerChat,
  pictures: readonly MessagePicture[]
) {
  const { channel, conversationId } = chat;
  const read = (yield* Effect.forEach(pictures, (picture) =>
    readPicture(chat, picture)
  )).flatMap(Option.toArray);
  const notRead = pictures.filter(({ fileId }) =>
    read.every((picture) => picture.fileId !== fileId)
  );
  const [first, second, ...others] = read;
  if (first !== undefined) {
    const sent =
      second === undefined
        ? yield* channel.sendPicture(first)
        : yield* channel.sendAlbum([first, second, ...others]);
    if (sent._tag === "Confirmed") {
      return notRead.length === 0
        ? sent
        : yield* channel.send({ conversationId, text: captionsText(notRead) });
    }
    yield* Effect.logWarning("The pictures of a Background Job were not sent", {
      reason: sent.reason,
    });
  }
  return yield* channel.send({
    conversationId,
    text: captionsText(pictures),
  });
});
