import { DateTime, Duration, Option } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import type { CodeCard } from "../approval/approval-summary.ts";
import { localPeriodOf, periodText } from "../routine/routine-period.ts";
import type { MatchValues, TriggerMatch } from "./trigger-matches.ts";
import { triggerDays } from "./trigger-values.ts";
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

const onFireLine =
  "When it finds something new: you get one message. It changes nothing without your tap.";

const watchQuestionOf = ({ label, whenLine }: StoredTrigger) =>
  `Watch ${quoted(label)}: tell you when ${whenLine}?`;

export const triggerCardOf = (
  trigger: StoredTrigger,
  trackerNames: readonly string[],
  timeZone: Option.Option<DateTime.TimeZone>
): CodeCard => ({
  line: watchQuestionOf(trigger),
  details: [
    "Nothing is watched before your tap.",
    `Billy reads: ${readsTextOf(trigger, trackerNames)}.`,
    "It checks each time one of these changes.",
    `Until: ${endDayText(trigger, timeZone)}.`,
    onFireLine,
    ...rightNowLinesOf(trigger.dryRunMatches),
  ].join("\n"),
  answerLabels: { approve: "Start", reject: "No" },
});

export interface WatchWithNames {
  readonly trigger: StoredTrigger;
  readonly trackerNames: readonly string[];
}

const changedLineOf = (name: string, before: string, after: string) =>
  before === after ? [] : [`- ${name}: was ${before}, now ${after}.`];

const changeLinesOf = (
  current: WatchWithNames,
  next: WatchWithNames,
  timeZone: Option.Option<DateTime.TimeZone>
) => [
  ...changedLineOf(
    "Name",
    quoted(current.trigger.label),
    quoted(next.trigger.label)
  ),
  ...changedLineOf(
    "Tells you when",
    quoted(current.trigger.whenLine),
    quoted(next.trigger.whenLine)
  ),
  ...changedLineOf(
    "Reads",
    readsTextOf(current.trigger, current.trackerNames),
    readsTextOf(next.trigger, next.trackerNames)
  ),
  ...changedLineOf(
    "Until",
    endDayText(current.trigger, timeZone),
    endDayText(next.trigger, timeZone)
  ),
  ...(current.trigger.script === next.trigger.script
    ? []
    : ["- The check itself is new."]),
];

export const changeCardOf = (
  current: WatchWithNames,
  next: WatchWithNames,
  timeZone: Option.Option<DateTime.TimeZone>
): CodeCard => ({
  line: `Change the watch ${quoted(current.trigger.label)}: tell you when ${next.trigger.whenLine}?`,
  details: [
    current.trigger.state === "active"
      ? "The watch goes on as it is until your tap."
      : "The watch does not run now. It starts again with the change on your tap.",
    "What changes:",
    ...changeLinesOf(current, next, timeZone),
    `Billy reads: ${readsTextOf(next.trigger, next.trackerNames)}.`,
    `Until: ${endDayText(next.trigger, timeZone)}.`,
    onFireLine,
    ...rightNowLinesOf(next.trigger.dryRunMatches),
  ].join("\n"),
  answerLabels: { approve: "Change", reject: "No" },
});

export const resumeCardOf = (
  { trigger, trackerNames }: WatchWithNames,
  timeZone: Option.Option<DateTime.TimeZone>,
  hasEnded: boolean
): CodeCard => ({
  line: watchQuestionOf(trigger),
  details: [
    "Nothing is checked before your tap.",
    `Billy reads: ${readsTextOf(trigger, trackerNames)}.`,
    "It checks each time one of these changes.",
    hasEnded
      ? `Until: ${triggerDays} days from your tap.`
      : `Until: ${endDayText(trigger, timeZone)}.`,
    onFireLine,
    "What appeared while it did not run counts as new.",
  ].join("\n"),
  answerLabels: { approve: "Resume", reject: "No" },
});

const watchedDaysOf = ({
  watchedSince,
  endsAt,
}: Pick<StoredTrigger, "watchedSince" | "endsAt">) =>
  Math.max(
    1,
    Math.round(
      Duration.toDays(
        DateTime.distance(
          DateTime.makeUnsafe(watchedSince),
          DateTime.makeUnsafe(endsAt)
        )
      )
    )
  );

export const endedWatchText = (trigger: StoredTrigger) => {
  const days = watchedDaysOf(trigger);
  return `I stopped watching ${quoted(trigger.label)} after ${days === 1 ? "1 day" : `${days} days`}.`;
};

export const triggerAlertText = ({
  label,
  whenLine,
}: Pick<StoredTrigger, "label" | "whenLine">) =>
  `Heads up: you asked to hear when ${whenLine}, and it happened (${quoted(label)}).`;
