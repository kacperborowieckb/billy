import type { OutboxSendState } from "../personal-agent/storage-values.ts";

export const queuedLinePrefix = (seconds: number) => `Sends in ${seconds} s`;

export type SettledSendState = Exclude<OutboxSendState, "waiting" | "sending">;

const settledPrefixes: Readonly<Record<SettledSendState, string>> = {
  sent: "Sent",
  cancelled: "Not sent",
  failed: "Not sent, it failed",
  unconfirmed: "Not confirmed",
};

export const restOfLine = (line: string) => {
  const separator = line.indexOf(": ");
  return separator === -1 ? line : line.slice(separator + 2);
};

export const settledSendLineOf = (state: SettledSendState, line: string) =>
  `${settledPrefixes[state]}: ${restOfLine(line)}`;

export const isSettledSendState = (
  state: OutboxSendState
): state is SettledSendState => state !== "waiting" && state !== "sending";
