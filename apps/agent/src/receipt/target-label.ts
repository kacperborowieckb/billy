import type { Effect } from "effect";

import { quoted, shortenedTo } from "../approval/approval-summary.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import type { QueuedEffect } from "./queued-send-line.ts";
import { quotedInLine } from "./quoted-in-line.ts";
import type { SpokenChange } from "./spoken-change.ts";

export interface SpokenLabel {
  readonly ran?: SpokenChange;
  readonly notRun?: SpokenChange;
}

export interface TargetLabel {
  readonly ran?: string;
  readonly notRun?: string;
  readonly spoken?: SpokenLabel;
  readonly sendsInSeconds?: number;
  readonly queuedEffect?: QueuedEffect;
}

export type TargetLabelOf = (
  input: unknown
) => Effect.Effect<TargetLabel | undefined>;

const maxTitleLength = 60;

export const titleLineOf = (text: string) => {
  const [firstLine = ""] = unmarkUntrustedContent(text).trim().split("\n");
  return firstLine;
};

export const targetTitle = (text: string) =>
  quoted(shortenedTo(maxTitleLength, quotedInLine(titleLineOf(text))));

export const targetTitles = (texts: readonly string[]) =>
  texts.map(targetTitle).join(", ");

export const sameTarget = (
  label: string,
  spoken: SpokenChange
): TargetLabel => ({
  ran: label,
  notRun: label,
  spoken: { ran: spoken, notRun: spoken },
});
