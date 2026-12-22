import { Effect, Option } from "effect";

import { Files } from "../file/files.ts";
import type { StoredFile } from "../file/files.ts";
import type { ownerChat } from "../personal-agent/owner-chat.ts";

type OwnerChat = NonNullable<Effect.Success<typeof ownerChat>>;

const newestOfEachName = (pictures: readonly StoredFile[]) => [
  ...new Map(pictures.map((picture) => [picture.name, picture])).values(),
];

const sendJobPicture = Effect.fnUntraced(function* sendJobPicture(
  { channel, conversationId }: OwnerChat,
  { fileId, version, name, mediaType, extract }: StoredFile
) {
  const caption = extract ?? name;
  const files = yield* Files;
  const bytes = yield* files
    .bytesOf(fileId, version)
    .pipe(Effect.orElseSucceed(() => Option.none()));
  const sent = Option.isNone(bytes)
    ? undefined
    : yield* channel.sendPicture({
        conversationId,
        fileId,
        name,
        caption,
        mediaType,
        bytes: bytes.value,
      });
  if (sent?._tag !== "Confirmed") {
    yield* Effect.logWarning("A picture of a Background Job was not sent", {
      reason: sent?.reason ?? "The picture was not read",
    });
    yield* channel.send({ conversationId, text: caption });
  }
});

export const sendPicturesOfJob = (chat: OwnerChat, jobId: string) =>
  Files.use((files) => files.picturesOfJob(jobId)).pipe(
    Effect.flatMap((pictures) =>
      Effect.forEach(
        newestOfEachName(pictures),
        (picture) => sendJobPicture(chat, picture),
        { discard: true }
      )
    ),
    Effect.catchCause((cause) =>
      Effect.logError("The pictures of a Background Job were not sent", cause)
    )
  );
