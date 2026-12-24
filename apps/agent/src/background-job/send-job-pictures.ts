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

const readPictures = (chat: OwnerChat, pictures: readonly MessagePicture[]) =>
  Effect.forEach(pictures, (picture) => outgoingPictureOf(chat, picture)).pipe(
    Effect.map((read) => read.flatMap(Option.toArray)),
    Effect.catchCause((cause) =>
      Effect.logError(
        "The pictures of a Background Job were not read",
        cause
      ).pipe(Effect.as([]))
    )
  );

export const sendJobPictures = Effect.fnUntraced(function* sendJobPictures(
  chat: OwnerChat,
  pictures: readonly MessagePicture[]
) {
  const { channel, conversationId } = chat;
  const read = yield* readPictures(chat, pictures);
  const [first, second, ...others] = read;
  if (first !== undefined && read.length === pictures.length) {
    const sent =
      second === undefined
        ? yield* channel.sendPicture(first)
        : yield* channel.sendAlbum([first, second, ...others]);
    if (sent._tag === "Confirmed") {
      return sent;
    }
    yield* Effect.logWarning("The pictures of a Background Job were not sent", {
      reason: sent.reason,
    });
  }
  return yield* channel.send({
    conversationId,
    text: pictures.map(({ caption }) => caption).join("\n\n"),
  });
});
