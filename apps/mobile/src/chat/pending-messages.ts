import type { ClientMessageId } from "@repo/contracts/transcript";

import type { ChatMessage, ReplyTarget } from "./messages";
import type { PendingFile } from "./pending-file";
import { attachmentOfPending } from "./pending-file.ts";

export interface PendingMessage {
  readonly clientMessageId: ClientMessageId;
  readonly text: string;
  readonly stored: boolean;
  readonly replyTarget?: ReplyTarget;
  readonly file?: PendingFile;
}

export type PendingUpload = PendingMessage & { readonly file: PendingFile };

export const isUpload = (message: PendingMessage): message is PendingUpload =>
  message.file !== undefined;

export const unstoredUploads = (pending: readonly PendingMessage[]) =>
  pending.filter(isUpload).filter(({ stored }) => !stored);

export const droppedStoredNames = (
  before: readonly PendingMessage[],
  after: readonly PendingMessage[]
) => {
  const kept = new Set(after.map(({ clientMessageId }) => clientMessageId));
  return before.flatMap(({ clientMessageId, file }) =>
    kept.has(clientMessageId) || file?.storedName === undefined
      ? []
      : [file.storedName]
  );
};

export const pendingEntriesOf = (
  pending: readonly PendingMessage[],
  localUriOf: (storedName: string) => string
): ChatMessage[] =>
  pending.map(({ clientMessageId, text, replyTarget, file }) => ({
    kind: "message",
    id: clientMessageId,
    sender: "you",
    text,
    isPending: true,
    ...(replyTarget === undefined ? {} : { quote: replyTarget.quote }),
    ...(file === undefined
      ? {}
      : { attachment: attachmentOfPending(file, localUriOf) }),
  }));
