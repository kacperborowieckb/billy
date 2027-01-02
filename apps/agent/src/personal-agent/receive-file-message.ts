import { Effect } from "effect";

import type { Event, OwnerMessage } from "../event.ts";
import type { SentFeedback } from "../feedback/sent-feedback.ts";
import { Files } from "../file/files.ts";
import { pdfPageCountOf } from "../file/pdf-page-count.ts";
import type { ReceivedBytes, ReceivedFile } from "../file/received-file.ts";
import type { OwnerId } from "../owner-id.ts";
import { sha256Hex } from "../sha256-hex.ts";
import { Inbox } from "./inbox.ts";
import { receiveEvent } from "./receive-event.ts";

const eventIdOfFileMessage = (
  ownerId: OwnerId,
  { channel, channelUpdateId }: OwnerMessage
) => sha256Hex(`file-event:${ownerId}:${channel}:${channelUpdateId}`);

const keepFile = Effect.fnUntraced(function* keepFile(
  message: OwnerMessage,
  eventId: string,
  {
    kind,
    bytes,
    mediaType,
    name,
    durationSeconds,
    ownerRecorded,
  }: ReceivedBytes
) {
  const files = yield* Files;
  const forwarded = message.forwardOrigin !== undefined;
  return yield* files.keep({
    kind,
    pageCount: kind === "pdf" ? yield* pdfPageCountOf(bytes) : undefined,
    mediaType,
    name,
    ownerCaption:
      forwarded || message.text.trim() === "" ? undefined : message.text,
    bytes,
    durationSeconds,
    sourceEventId: eventId,
    channel: message.channel,
    origin: forwarded ? "forwarded" : "owner_sent",
    trustLevel: ownerRecorded && !forwarded ? "owner" : "untrusted",
  });
});

const receiveFileMessage = Effect.fnUntraced(function* receiveFileMessage(
  ownerId: OwnerId,
  message: OwnerMessage,
  file: ReceivedFile
) {
  const inbox = yield* Inbox;
  if (yield* inbox.hasOwnerMessage(message)) {
    return false;
  }
  if (file._tag === "Refused") {
    return yield* receiveEvent({ ...message, fileRefusal: file.reason });
  }
  const eventId = yield* eventIdOfFileMessage(ownerId, message);
  const kept = yield* keepFile(message, eventId, file);
  return yield* receiveEvent(message, {
    file: { eventId, fileId: kept.fileId },
  });
});

export const receiveMessage = (
  ownerId: OwnerId,
  {
    event,
    file,
    isHandledByCode,
    feedback,
  }: {
    readonly event: Event;
    readonly file: ReceivedFile | undefined;
    readonly isHandledByCode: boolean;
    readonly feedback: SentFeedback | undefined;
  }
) =>
  file === undefined || event._tag !== "OwnerMessage"
    ? receiveEvent(event, { isHandledByCode, feedback })
    : receiveFileMessage(ownerId, event, file);
