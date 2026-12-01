export const notDoneLines = (...changes: readonly string[]) =>
  changes.map((change) => `Not done: 1 ${change}`);

export const doneLines = (...changes: readonly string[]) =>
  changes.map((change) => `Done: 1 ${change}`);

export const withReceipt = (text: string, ...changes: readonly string[]) =>
  [text, "", ...notDoneLines(...changes)].join("\n");

export const withDoneReceipt = (text: string, ...changes: readonly string[]) =>
  [text, "", ...doneLines(...changes)].join("\n");

export const withFollowUpAndDoneReceipt = (
  text: string,
  dueText: string,
  ...changes: readonly string[]
) =>
  [text, "", `Follow-up set: ${dueText}`, ...doneLines(...changes)].join("\n");
