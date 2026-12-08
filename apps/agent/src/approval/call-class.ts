export const callClasses = [
  "Read",
  "Undoable",
  "Lasting",
  "AlwaysAsk",
  "Blocked",
] as const;

export type CallClass = (typeof callClasses)[number];
