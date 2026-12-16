import { normalizeNoteText } from "../notes/note.ts";
import type { GoalHelp } from "./goal-help.ts";

type HelpText = Pick<GoalHelp, "text" | "result">;

const textsOf = ({ text, result }: HelpText) =>
  [text, ...(result === undefined ? [] : [result])].map(normalizeNoteText);

export const toldBefore = (earlier: readonly HelpText[], help: HelpText) => {
  const told = new Set(earlier.flatMap(textsOf));
  return textsOf(help).some((text) => told.has(text));
};
