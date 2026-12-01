export const notDoneLines = (...changes: readonly string[]) =>
  changes.map((change) => `Not done: 1 ${change}`);

export const withReceipt = (text: string, ...changes: readonly string[]) =>
  [text, "", ...notDoneLines(...changes)].join("\n");
