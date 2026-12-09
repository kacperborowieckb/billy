import { maxTakenFileBytes } from "@repo/contracts/upload";
import type { UploadMetadata } from "@repo/contracts/upload";

import type { OwnerMessage } from "../../event.ts";
import { fileNameOf } from "../../file/file-name.ts";
import type { ReceivedFileKind } from "../../file/file.ts";
import type { ReceivedFile } from "../../file/received-file.ts";
import { appChannelName, appConversationId } from "./mobile-channel.ts";

const photoMediaTypes: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const pdfMediaType = "application/pdf";

const kindOf = (mediaType: string): ReceivedFileKind | undefined => {
  if (photoMediaTypes.has(mediaType)) {
    return "photo";
  }
  if (mediaType === pdfMediaType) {
    return "pdf";
  }
  return mediaType.startsWith("audio/") ? "voice" : undefined;
};

const labelOf = (kind: ReceivedFileKind, ownerRecorded: boolean) => {
  if (kind === "voice") {
    return ownerRecorded ? "Voice message" : "Audio file";
  }
  return kind === "photo" ? "Photo" : "PDF";
};

export const appFileMessageOf = (
  metadata: UploadMetadata,
  sentAt: string
): OwnerMessage => ({
  _tag: "OwnerMessage",
  channel: appChannelName,
  channelUpdateId: metadata.clientMessageId,
  conversationId: appConversationId,
  channelMessageId: metadata.clientMessageId,
  ...(metadata.repliedToChannelMessageId === undefined
    ? {}
    : { repliedToChannelMessageId: metadata.repliedToChannelMessageId }),
  text: metadata.caption ?? "",
  sentAt,
});

export const appReceivedFileOf = (
  { mediaType, byteSize, recordedByOwner, durationSeconds }: UploadMetadata,
  bytes: Uint8Array,
  sentAt: string
): ReceivedFile => {
  if (Math.max(byteSize, bytes.byteLength) > maxTakenFileBytes) {
    return { _tag: "Refused", reason: "too_large_to_take" };
  }
  const kind = kindOf(mediaType);
  if (kind === undefined) {
    return { _tag: "Refused", reason: "not_supported" };
  }
  const ownerRecorded = kind === "voice" && recordedByOwner;
  return {
    _tag: "Bytes",
    kind,
    bytes,
    mediaType,
    name: fileNameOf(labelOf(kind, ownerRecorded), sentAt),
    durationSeconds: kind === "voice" ? durationSeconds : undefined,
    ownerRecorded,
  };
};
