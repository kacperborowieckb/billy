import { Effect } from "effect";
import type { Schema } from "effect";

import { refused } from "./page-refused.ts";
import type { PageRefused } from "./page-refused.ts";
import type { DeclaredServiceSource } from "./page-source.ts";
import { leavesOf } from "./typed-script-values.ts";

const writtenDay =
  /(?<!\d)(?:\d{4}(?<separator>[-/.])\d{1,2}\k<separator>\d{1,2}(?!\d)|\d{8}(?=T\d{4}))/gu;

const epochSeconds = /(?<!\d)\d{10}(?!\d)/gu;

const secondsBetweenLocalMidnights = 15 * 60;

const canBeMidnight = (seconds: string) =>
  Number(seconds) % secondsBetweenLocalMidnights === 0;

const typedDaysIn = (text: string) => [
  ...(text.match(writtenDay) ?? []),
  ...(text.match(epochSeconds) ?? []).filter(canBeMidnight),
];

export const typedDaysOfArguments = (
  args: Readonly<Record<string, Schema.Json>>
): readonly string[] => [
  ...new Set(leavesOf(args).flatMap(([, value]) => typedDaysIn(String(value)))),
];

export const typedArgumentDaysMessageOf = (
  name: string,
  days: readonly string[]
) =>
  `The arguments of the source ${name} hold typed days: ${days.join(", ")}. A typed day stays the same at each open, so a page about this week stays in its first week. Write a relative date, such as {{week | instant}} to {{week + 1 week | instant}} for this week. Only when the Owner means exactly this day, say why in typedDaysBecause of the source.`;

export const refuseTypedArgumentDays = ({
  name,
  read,
  typedDaysBecause,
}: DeclaredServiceSource): Effect.Effect<void, PageRefused> => {
  const days =
    typedDaysBecause === undefined ? typedDaysOfArguments(read.arguments) : [];
  return days.length > 0
    ? Effect.fail(refused(typedArgumentDaysMessageOf(name, days)))
    : Effect.void;
};
