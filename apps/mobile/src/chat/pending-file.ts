import type { ClientMessageId } from "@repo/contracts/transcript";
import { maxTakenFileBytes } from "@repo/contracts/upload";
import type { UploadMetadata } from "@repo/contracts/upload";

import type { Attachment } from "./messages";

export interface PickedAttachment {
  readonly uri: string;
  readonly name: string;
  readonly mediaType: string;
  readonly byteSize: number;
  readonly recordedByOwner: boolean;
  readonly durationSeconds?: number;
  readonly width?: number;
  readonly height?: number;
}

export type PendingFile = Omit<PickedAttachment, "uri"> & {
  readonly storedName?: string;
};

export const isTooLargeToUpload = ({ byteSize }: { byteSize: number }) =>
  byteSize > maxTakenFileBytes;

export const pendingFileOf = (
  { uri: _, ...attachment }: PickedAttachment,
  storedName: string | undefined
): PendingFile => ({
  ...attachment,
  ...(storedName === undefined ? {} : { storedName }),
});

interface NewUpload {
  readonly clientMessageId: ClientMessageId;
  readonly text: string;
  readonly file: PendingFile;
  readonly replyTarget?: { readonly channelMessageId: string };
}

export const uploadMetadataOf = ({
  clientMessageId,
  text,
  file,
  replyTarget,
}: NewUpload): UploadMetadata => ({
  clientMessageId,
  mediaType: file.mediaType,
  byteSize: file.byteSize,
  recordedByOwner: file.recordedByOwner,
  ...(file.durationSeconds === undefined
    ? {}
    : { durationSeconds: Math.ceil(file.durationSeconds) }),
  ...(text === "" ? {} : { caption: text }),
  ...(replyTarget === undefined
    ? {}
    : { repliedToChannelMessageId: replyTarget.channelMessageId }),
});

const unknownPhotoSize = { width: 4, height: 3 };

export const attachmentOfPending = (
  file: PendingFile,
  localUriOf: (storedName: string) => string
): Attachment => {
  const uri =
    file.storedName === undefined ? undefined : localUriOf(file.storedName);
  if (uri !== undefined && file.mediaType.startsWith("image/")) {
    return {
      kind: "photo",
      uri,
      width: file.width ?? unknownPhotoSize.width,
      height: file.height ?? unknownPhotoSize.height,
    };
  }
  if (uri !== undefined && file.durationSeconds !== undefined) {
    return { kind: "voice", uri, durationSeconds: file.durationSeconds };
  }
  return { kind: "file", name: file.name, sizeBytes: file.byteSize };
};
