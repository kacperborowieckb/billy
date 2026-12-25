import { readFileToolName } from "../file/file-tool-names.ts";
import {
  changesBeforeMessage,
  changesNotNamedIn,
  messageWithChanges,
} from "../receipt/message-with-changes.ts";
import type { backgroundJobMessages } from "./background-job-schema.ts";
import { isTextItem } from "./job-message-items.ts";
import type { JobMessageItem } from "./job-message-items.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";
import type { UntoldJobChanges } from "./untold-job-changes.ts";

export type JobMessageRow = typeof backgroundJobMessages.$inferSelect;

const resultFileLineOf = (fileId: string) =>
  `[The full result is the File ${fileId}. Read it with ${readFileToolName}.]`;

export const untrustedResultStubOf = (fileId: string) =>
  `[Result of a Background Job that read Untrusted Content, removed from the history. The full result is the File ${fileId}. When the Owner wants work on it, such as a comparison or more facts, call ${startBackgroundJobToolName}: the job gets this File. Read it with ${readFileToolName} when they only ask what it says.]`;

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

export const withTextForChanges = (
  message: JobMessageRow,
  { changeIds }: UntoldJobChanges
): JobMessageRow =>
  changeIds.length === 0 || textItemIndexOf(message) !== -1
    ? message
    : { ...message, items: [...itemsOf(message), { text: "" }] };

const asksTheOwner = ({ kind, approvalsEventId }: JobMessageRow) =>
  kind === "keep_going" || approvalsEventId !== null;

const textsOf = (message: JobMessageRow) =>
  itemsOf(message)
    .filter(isTextItem)
    .map(({ text }) => text)
    .join("\n\n");

export const textWithJobChanges = (
  message: JobMessageRow,
  text: string,
  changes: UntoldJobChanges
) => {
  const receipt = changesNotNamedIn(textsOf(message), changes.receipt);
  return asksTheOwner(message)
    ? changesBeforeMessage(text, receipt)
    : messageWithChanges(text, receipt);
};
