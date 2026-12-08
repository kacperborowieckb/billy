import type { Effect } from "effect";

import { quoted, shortenedTo } from "../approval/approval-summary.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import { quotedInLine } from "./quoted-in-line.ts";

export interface TargetLabel {
  readonly ran?: string;
  readonly notRun?: string;
  readonly allowedAlwaysTo?: string;
  readonly sendsInSeconds?: number;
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

export const sameTarget = (label: string): TargetLabel => ({
  ran: label,
  notRun: label,
});
