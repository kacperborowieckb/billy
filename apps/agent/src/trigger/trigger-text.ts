import { DateTime, Option } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import type { CodeCard } from "../approval/approval-summary.ts";
import { localPeriodOf, periodText } from "../routine/routine-period.ts";
import type { MatchValues, TriggerMatch } from "./trigger-matches.ts";
import type { StoredTrigger } from "./triggers.ts";

export const matchValuesText = (values: MatchValues) =>
  Object.entries(values)
    .map(([key, value]) => `${key.replaceAll("_", " ")} ${String(value)}`)
    .join(", ");

const shownMatches = 5;

const matchLinesOf = (matches: readonly TriggerMatch[]) => [
  ...matches
    .slice(0, shownMatches)
    .map(({ key, values }) => `- ${matchValuesText(values) || key}`),
  ...(matches.length > shownMatches
    ? [`- and ${matches.length - shownMatches} more`]
    : []),
];

const rightNowLinesOf = (matches: readonly TriggerMatch[]) =>
  matches.length === 0
    ? ["Right now: no match."]
    : [
        `Right now: ${matches.length === 1 ? "1 match" : `${matches.length} matches`}. These send no message:`,
        ...matchLinesOf(matches),
      ];

const readsTextOf = (
  { sources }: StoredTrigger,
  trackerNames: readonly string[]
) =>
  [
    ...(sources.notes === true ? ["your Notes"] : []),
    ...(sources.fileExtracts === true ? ["the text of your files"] : []),
    ...trackerNames.map((name) => `your Tracker ${quoted(name)}`),
  ].join(", ");

export const endDayText = (
  { endsAt }: Pick<StoredTrigger, "endsAt">,
  timeZone: Option.Option<DateTime.TimeZone>
) =>
  periodText(
    localPeriodOf(
      DateTime.makeUnsafe(endsAt),
      Option.getOrElse(timeZone, (): DateTime.TimeZone =>
        DateTime.zoneMakeOffset(0)
      )
    )
  );

export const triggerSummaryOf = ({ label, whenLine }: StoredTrigger) =>
  `Watch ${quoted(label)}: tell the Owner when ${whenLine}`;

export const triggerCardOf = (
  trigger: StoredTrigger,
  trackerNames: readonly string[],
  timeZone: Option.Option<DateTime.TimeZone>
): CodeCard => ({
  line: `Watch ${quoted(trigger.label)}: tell you when ${trigger.whenLine}?`,
  details: [
    "Nothing is watched before your tap.",
    `Billy reads: ${readsTextOf(trigger, trackerNames)}.`,
    "It checks each time one of these changes.",
    `Until: ${endDayText(trigger, timeZone)}.`,
    "When it finds something new: you get one message. It changes nothing without your tap.",
    ...rightNowLinesOf(trigger.dryRunMatches),
  ].join("\n"),
  answerLabels: { approve: "Start", reject: "No" },
});

export const triggerAlertText = ({
  label,
  whenLine,
}: Pick<StoredTrigger, "label" | "whenLine">) =>
  `Heads up: you asked to hear when ${whenLine}, and it happened (${quoted(label)}).`;
