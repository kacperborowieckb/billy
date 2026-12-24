import type { OutboxSendState } from "../personal-agent/storage-values.ts";

export const queuedEffects = ["send", "add", "change"] as const;

export type QueuedEffect = (typeof queuedEffects)[number];

interface EffectWords {
  readonly waiting: string;
  readonly done: string;
}

const effectWords: Readonly<Record<QueuedEffect, EffectWords>> = {
  send: { waiting: "Sends", done: "Sent" },
  add: { waiting: "Adds", done: "Added" },
  change: { waiting: "Changes", done: "Changed" },
};

const waitingPrefixOf = (effect: QueuedEffect) =>
  `${effectWords[effect].waiting} in `;

export const queuedLinePrefix = (
  seconds: number,
  effect: QueuedEffect = "send"
) => `${waitingPrefixOf(effect)}${seconds} s`;

export const doneLineOf = (effect: QueuedEffect, rest: string) =>
  `${effectWords[effect].done}: ${rest}`;

export type SettledSendState = Exclude<OutboxSendState, "waiting" | "sending">;

const effectOfLine = (line: string): QueuedEffect =>
  queuedEffects.find((effect) => line.startsWith(waitingPrefixOf(effect))) ??
  "send";

const settledPrefixOf = (state: SettledSendState, effect: QueuedEffect) => {
  const { done } = effectWords[effect];
  const notDone = `Not ${done.toLowerCase()}`;
  switch (state) {
    case "sent": {
      return done;
    }
    case "cancelled": {
      return notDone;
    }
    case "failed": {
      return `${notDone}, it failed`;
    }
    case "unconfirmed": {
      return "I cannot confirm that this went out";
    }
    default: {
      return state satisfies never;
    }
  }
};

export const restOfLine = (line: string) => {
  const separator = line.indexOf(": ");
  return separator === -1 ? line : line.slice(separator + 2);
};

export const settledSendLineOf = (state: SettledSendState, line: string) =>
  `${settledPrefixOf(state, effectOfLine(line))}: ${restOfLine(line)}`;

export const isSettledSendState = (
  state: OutboxSendState
): state is SettledSendState => state !== "waiting" && state !== "sending";
