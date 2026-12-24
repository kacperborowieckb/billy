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

const SpokenMomentSchema = Schema.Struct({
  days: Schema.Array(Schema.String),
  clocks: Schema.Array(Schema.String),
});

export type SpokenMoment = typeof SpokenMomentSchema.Type;

export const SpokenNameSchema = Schema.Union([
  Schema.String,
  SpokenMomentSchema,
]);

export type SpokenName = typeof SpokenNameSchema.Type;

export const SpokenChangeSchema = Schema.Struct({
  verb: Schema.Literals(spokenVerbs),
  what: Schema.String,
  names: Schema.Array(SpokenNameSchema),
});

export type SpokenChange = typeof SpokenChangeSchema.Type;

export const spokenChange = (
  verb: SpokenVerb,
  what: string,
  names: readonly SpokenName[] = []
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

const halfDayPattern =
  /\b(?<hour>1[0-2]|0?[1-9])(?::(?<minute>[0-5]\d))?\s?(?<half>[ap])\.?m\b\.?/giu;

const in24Hours = (text: string) =>
  text.replaceAll(halfDayPattern, (...match) => {
    const {
      hour,
      minute = "00",
      half,
    } = match.at(-1) as {
      readonly hour: string;
      readonly minute?: string;
      readonly half: string;
    };
    const start = half.toLowerCase() === "a" ? 0 : hoursOnClock;
    return `${(Number(hour) % hoursOnClock) + start}:${minute}`;
  });

const clockPattern = /\b(?<hour>\d{2}):(?<minute>\d{2})\b/gu;

export const clockNamesOf = (localTimeText: string): readonly string[] =>
  [...localTimeText.matchAll(clockPattern)].flatMap(([time, hour, minute]) => [
    ...new Set([time, `${Number(hour)}:${minute}`]),
  ]);

const comparable = (text: string) => in24Hours(text.replaceAll(/\s+/gu, " "));

const holdsAnyOf = (words: string, names: readonly string[]) =>
  names.some((name) => textFoundInWords(comparable(name), words));

const sentenceEndPattern =
  /\n|(?<=[.!?])(?<!\b[apAP]\.[mM]\.)\s+|(?<=\b[apAP]\.[mM]\.)\s+(?=\p{Lu})(?!Sun|Mon|Tue|Wed|Thu|Fri|Sat)/u;

const sentencesOf = (text: string) =>
  text.split(sentenceEndPattern).map(comparable);

const namesMoment = (text: string, { days, clocks }: SpokenMoment) =>
  sentencesOf(text).some(
    (sentence) => holdsAnyOf(sentence, days) && holdsAnyOf(sentence, clocks)
  );

export const namesChange = (text: string, names: readonly SpokenName[]) =>
  names.some((name) =>
    typeof name === "string"
      ? holdsAnyOf(comparable(text), [name])
      : namesMoment(text, name)
  );
