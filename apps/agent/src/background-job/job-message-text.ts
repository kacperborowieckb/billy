import { Effect, Option } from "effect";

import { readFileToolName } from "../file/file-tool-names.ts";
import {
  changesBeforeMessage,
  messageWithChanges,
} from "../receipt/message-with-changes.ts";
import type { backgroundJobMessages } from "./background-job-schema.ts";
import { isTextItem } from "./job-message-items.ts";
import type { JobMessageItem } from "./job-message-items.ts";
import { untoldChangesOfJob } from "./untold-job-changes.ts";
import type { UntoldJobChanges } from "./untold-job-changes.ts";

export type JobMessageRow = typeof backgroundJobMessages.$inferSelect;

const resultFileLineOf = (fileId: string) =>
  `[The full result is the File ${fileId}. Read it with ${readFileToolName}.]`;

export const untrustedResultStubOf = (fileId: string) =>
  `[Result of a Background Job that read Untrusted Content, removed from the history. The full result is the File ${fileId}. Read it with ${readFileToolName} when the Owner asks about it.]`;

const writeBackBodyOf = ({ text, trustLevel, fileId }: JobMessageRow) => {
  if (fileId === null) {
    return text;
  }
  return trustLevel === "untrusted"
    ? untrustedResultStubOf(fileId)
    : `${text}\n${resultFileLineOf(fileId)}`;
};

export const writeBackText = (message: JobMessageRow, localTime: string) =>
  `[Background Job, ${localTime}] ${writeBackBodyOf(message)}`;

export const itemsOf = ({
  items,
  text,
}: JobMessageRow): readonly JobMessageItem[] => items ?? [{ text }];

export const textItemIndexOf = (message: JobMessageRow) =>
  itemsOf(message).findLastIndex(isTextItem);

const noChanges: UntoldJobChanges = {
  changeIds: [],
  jobIds: [],
  receipt: Option.none(),
};

const asksTheOwner = ({ kind, approvalsEventId }: JobMessageRow) =>
  kind === "keep_going" || approvalsEventId !== null;

export const textWithJobChanges = (
  message: JobMessageRow,
  text: string,
  { receipt }: UntoldJobChanges
) =>
  asksTheOwner(message)
    ? changesBeforeMessage(text, receipt)
    : messageWithChanges(text, receipt);

export const changesToTellIn = (message: JobMessageRow) =>
  textItemIndexOf(message) === -1
    ? Effect.succeed(noChanges)
    : untoldChangesOfJob(message.jobId);
