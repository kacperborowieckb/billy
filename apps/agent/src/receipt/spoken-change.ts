import { Schema } from "effect";

import { unmarkUntrustedContent } from "../notes/note.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import { quotedInLine } from "./quoted-in-line.ts";

const pastOfVerb = {
  add: "added",
  change: "changed",
  delete: "deleted",
  disconnect: "disconnected",
  learn: "learned",
  log: "logged",
  make: "made",
  mark: "marked",
  move: "moved",
  cancel: "cancelled",
  pause: "paused",
  plan: "planned",
  remember: "remembered",
  remove: "removed",
  resume: "resumed",
  save: "saved",
  send: "sent",
  set: "set",
  "set up": "set up",
  start: "started",
  stop: "stopped",
  undo: "undid",
} as const;

type SpokenVerb = keyof typeof pastOfVerb;

const spokenVerbs = Object.keys(pastOfVerb) as [SpokenVerb, ...SpokenVerb[]];

export const SpokenChangeSchema = Schema.Struct({
  verb: Schema.Literals(spokenVerbs),
  what: Schema.String,
  names: Schema.Array(Schema.String),
});

export type SpokenChange = typeof SpokenChangeSchema.Type;

export const spokenChange = (
  verb: SpokenVerb,
  what: string,
  names: readonly string[] = []
): SpokenChange => ({ verb, what, names });

export const spokenNameOf = (text: string) => {
  const [firstLine = ""] = unmarkUntrustedContent(text).trim().split("\n");
  return quotedInLine(firstLine);
};

export const ranSentenceOf = ({ verb, what }: SpokenChange) =>
  `I ${pastOfVerb[verb]} ${what}.`;

export const failedSentenceOf = ({ verb, what }: SpokenChange) =>
  `I could not ${verb} ${what}.`;

export const unconfirmedSentenceOf = ({ verb, what }: SpokenChange) =>
  `I am not sure that I ${pastOfVerb[verb]} ${what}.`;

export const queuedSentenceOf = (
  { verb, what }: SpokenChange,
  seconds: number
) => `I will ${verb} ${what} in ${seconds} seconds.`;

const hoursOnClock = 12;

const clockPattern = /\b(?<hour>\d{2}):(?<minute>\d{2})\b/gu;

export const clockNamesOf = (localTimeText: string): readonly string[] =>
  [...localTimeText.matchAll(clockPattern)].flatMap(({ groups }) => {
    const hour = Number(groups?.["hour"]);
    const minute = groups?.["minute"] ?? "";
    const half = hour < hoursOnClock ? "am" : "pm";
    const hourOnClock = hour % hoursOnClock || hoursOnClock;
    const shortForms = minute === "00" ? [`${hourOnClock}`] : [];
    return [
      ...new Set([`${groups?.["hour"]}:${minute}`, `${hour}:${minute}`]),
      ...[`${hourOnClock}:${minute}`, ...shortForms].flatMap((form) => [
        `${form} ${half}`,
        `${form}${half}`,
      ]),
    ];
  });

const inOneLine = (text: string) => text.replaceAll(/\s+/gu, " ");

export const namesChange = (text: string, names: readonly string[]) => {
  const words = inOneLine(text);
  return names.some((name) => textFoundInWords(inOneLine(name), words));
};
