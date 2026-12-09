import { Directory, File, Paths } from "expo-file-system";

import { isTooLargeToUpload, pendingFileOf } from "./pending-file";
import type { PendingFile, PickedAttachment } from "./pending-file";

const outboxFiles = () => new Directory(Paths.document, "outbox-files");

const extensionOf = (name: string) => /\.[a-z0-9]+$/iu.exec(name)?.[0] ?? "";

export const storedFileOf = (storedName: string) =>
  new File(outboxFiles(), storedName);

export const byteSizeOf = (uri: string) => new File(uri).size;

export const storedUriOf = (storedName: string) => storedFileOf(storedName).uri;

export const keepAttachment = async (
  clientMessageId: string,
  attachment: PickedAttachment
): Promise<PendingFile> => {
  if (isTooLargeToUpload(attachment)) {
    return pendingFileOf(attachment, undefined);
  }
  outboxFiles().create({ intermediates: true, idempotent: true });
  const storedName = `${clientMessageId}${extensionOf(attachment.uri)}`;
  await new File(attachment.uri).copy(storedFileOf(storedName));
  return pendingFileOf(attachment, storedName);
};

const removeStoredFile = (storedName: string) => {
  const file = storedFileOf(storedName);
  if (file.exists) {
    file.delete();
  }
};

export const removeStoredFiles = (storedNames: readonly string[]) => {
  for (const storedName of storedNames) {
    removeStoredFile(storedName);
  }
};

export const clearOutboxFiles = () => {
  const directory = outboxFiles();
  if (directory.exists) {
    directory.delete();
  }
};
