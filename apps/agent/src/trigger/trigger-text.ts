import { DateTime, Duration, Option } from "effect";

import { quoted, shortenedTo } from "../approval/approval-summary.ts";
import type { CodeCard } from "../approval/approval-summary.ts";
import { withVisibleCharacters } from "../approval/visible-characters.ts";
import { invisibleCharacters, shownLineTextOf } from "../mcp/mcp-line-text.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import { localPeriodOf, periodText } from "../routine/routine-period.ts";
import {
  authorityLines,
  changeCountText,
  manifestLinesOf,
} from "../stored-script/manifest-lines.ts";
import { manifestWords } from "../stored-script/script-manifest.ts";
import type { ScriptManifest } from "../stored-script/script-manifest.ts";
import type { MatchValues, TriggerMatch } from "./trigger-matches.ts";
import type { PageWatchRead, ServiceRead } from "./trigger-read.ts";
import { pageWatchPollSeconds, triggerDays } from "./trigger-values.ts";
import type { TriggerPauseReason } from "./trigger-values.ts";
import type { StoredTrigger } from "./triggers.ts";

export const matchValuesText = (values: MatchValues) =>
  Object.entries(values)
    .map(([key, value]) => `${key.replaceAll("_", " ")} ${String(value)}`)
    .join(", ");

const shownMatches = 5;

const maxServiceMatchCharacters = 200;

const matchLinesOf = (
  matches: readonly TriggerMatch[],
  shownText: (text: string) => string
) => [
  ...matches
    .slice(0, shownMatches)
    .map(({ key, values }) => `- ${shownText(matchValuesText(values) || key)}`),
  ...(matches.length > shownMatches
    ? [`- and ${matches.length - shownMatches} more`]
    : []),
];

const rightNowLinesOf = ({ dryRunMatches, read }: StoredTrigger) => {
  const count = dryRunMatches.length;
  if (count === 0) {
    return ["Right now: no match."];
  }
  return [
    `Right now: ${count === 1 ? "1 match" : `${count} matches`}. These send no message:`,
    ...matchLinesOf(
      dryRunMatches,
      read === undefined
        ? (text) => text
        : (text) =>
            shortenedTo(maxServiceMatchCharacters, shownLineTextOf(text))
    ),
  ];
};

export const recordsReadText = (
  { sources }: Pick<StoredTrigger, "sources">,
  trackerNames: readonly string[]
) =>
  [
    ...(sources.notes === true ? ["your Notes"] : []),
    ...(sources.fileExtracts === true ? ["the text of your files"] : []),
    ...trackerNames.map((name) => `your Tracker ${quoted(name)}`),
  ].join(", ");

const escapedInvisibleCharacters = (text: string) =>
  text.replaceAll(
    invisibleCharacters,
    (character) => `\\u{${character.codePointAt(0)?.toString(16)}}`
  );

const toolTitleOf = (toolName: string) =>
  toolName.replaceAll(/[^A-Za-z0-9]+/gu, " ").trim();

const argumentTextsOf = ({ arguments: args }: ServiceRead) =>
  Object.entries(args).map(([name, value]) =>
    escapedInvisibleCharacters(`${name}: ${JSON.stringify(value)}`)
  );

export const readLinesOf = (read: ServiceRead) => [
  `- Action: ${toolTitleOf(read.tool)}`,
  ...argumentTextsOf(read).map((text) => `- ${text}`),
];

const secondsInMinute = 60;

const minutesInHour = 60;

export const rhythmText = (pollSeconds: number) => {
  const minutes = Math.ceil(pollSeconds / secondsInMinute);
  if (minutes === minutesInHour) {
    return "about every hour";
  }
  return minutes <= 1 ? "about every minute" : `about every ${minutes} minutes`;
};

export interface WatchedService {
  readonly name: string;
  readonly pollSeconds: number;
}

export const serviceReadText = (read: ServiceRead, { name }: WatchedService) =>
  `${name} (${[toolTitleOf(read.tool), ...argumentTextsOf(read)].join(", ")})`;

export const serviceReadLines = (
  read: ServiceRead,
  { name, pollSeconds }: WatchedService
) => [
  `Billy reads from ${name}:`,
  ...readLinesOf(read),
  `It checks ${rhythmText(pollSeconds)}.`,
];

const visiblePageOf = ({ url }: PageWatchRead) => ({
  host: withVisibleCharacters(pageHostOf(url)),
  url: withVisibleCharacters(url),
});

export const pageReadText = (read: PageWatchRead) =>
  `the page ${visiblePageOf(read).url}`;

export const pageReadLines = (read: PageWatchRead) => {
  const { host, url } = visiblePageOf(read);
  return [
    `Billy reads a page from ${host}:`,
    `- ${url}`,
    `It checks ${rhythmText(pageWatchPollSeconds)}.`,
    "When the page cannot be read or the check finds no value, nothing is told.",
  ];
};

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

export const triggerSummaryOf = ({
  label,
  whenLine,
}: Pick<StoredTrigger, "label" | "whenLine">) =>
  `Watch ${quoted(label)}: tell the Owner when ${whenLine}`;

const onFireLine =
  "When it finds something new: you get one message. It changes nothing without your tap.";

export interface ShownAction {
  readonly script: string;
  readonly manifest: ScriptManifest;
  readonly dryRunIntents: number;
}

export interface ShownWatch {
  readonly trigger: StoredTrigger;
  readonly readText: string;
  readonly readLines: readonly string[];
  readonly action: ShownAction | undefined;
}

const actionQuestionOf = ({ trigger, action }: ShownWatch) =>
  action === undefined
    ? `tell you when ${trigger.whenLine}`
    : `when ${trigger.whenLine}, change ${manifestWords(action.manifest)}`;

const watchQuestionOf = (shown: ShownWatch) =>
  `Watch ${quoted(shown.trigger.label)}: ${actionQuestionOf(shown)}?`;

const dryRunLinesOf = ({ trigger }: ShownWatch, action: ShownAction) =>
  trigger.dryRunMatches.length === 0
    ? []
    : [
        `On the first match now, it would ask for ${changeCountText(action.dryRunIntents)}.`,
      ];

const onFireLinesOf = (shown: ShownWatch) =>
  shown.action === undefined
    ? [onFireLine]
    : [
        "When it finds something new: code runs a Stored Script on it, with no AI model, and you get one message.",
        ...manifestLinesOf(shown.action.manifest),
        ...authorityLines,
      ];

const rightNowAndDryRunLinesOf = (shown: ShownWatch) => [
  ...rightNowLinesOf(shown.trigger),
  ...(shown.action === undefined ? [] : dryRunLinesOf(shown, shown.action)),
];

export const triggerCardOf = (
  shown: ShownWatch,
  timeZone: Option.Option<DateTime.TimeZone>
): CodeCard => ({
  line: watchQuestionOf(shown),
  details: [
    "Nothing is watched before your tap.",
    ...shown.readLines,
    `Until: ${endDayText(shown.trigger, timeZone)}.`,
    ...onFireLinesOf(shown),
    ...rightNowAndDryRunLinesOf(shown),
  ].join("\n"),
  answerLabels: { approve: "Start", reject: "No" },
});

const changedLineOf = (name: string, before: string, after: string) =>
  before === after ? [] : [`- ${name}: was ${before}, now ${after}.`];

const actionWordsOf = (action: ShownAction | undefined) =>
  action === undefined ? "a message" : manifestWords(action.manifest);

const actionChangeLinesOf = (
  current: ShownAction | undefined,
  next: ShownAction | undefined
) => [
  ...changedLineOf(
    "On a match it changes",
    actionWordsOf(current),
    actionWordsOf(next)
  ),
  ...(next !== undefined &&
  current !== undefined &&
  current.script !== next.script
    ? ["- The Stored Script itself is new."]
    : []),
];

const changeLinesOf = (
  current: ShownWatch,
  next: ShownWatch,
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
  ...changedLineOf("Reads", current.readText, next.readText),
  ...changedLineOf(
    "Until",
    endDayText(current.trigger, timeZone),
    endDayText(next.trigger, timeZone)
  ),
  ...(current.trigger.script === next.trigger.script
    ? []
    : ["- The check itself is new."]),
  ...actionChangeLinesOf(current.action, next.action),
];

export const changeCardOf = (
  current: ShownWatch,
  next: ShownWatch,
  timeZone: Option.Option<DateTime.TimeZone>
): CodeCard => ({
  line: `Change the watch ${quoted(current.trigger.label)}: ${actionQuestionOf(next)}?`,
  details: [
    current.trigger.state === "active"
      ? "The watch goes on as it is until your tap."
      : "The watch does not run now. It starts again with the change on your tap.",
    "What changes:",
    ...changeLinesOf(current, next, timeZone),
    ...next.readLines,
    `Until: ${endDayText(next.trigger, timeZone)}.`,
    ...onFireLinesOf(next),
    ...rightNowAndDryRunLinesOf(next),
  ].join("\n"),
  answerLabels: { approve: "Change", reject: "No" },
});

export const resumeCardOf = (
  shown: ShownWatch,
  timeZone: Option.Option<DateTime.TimeZone>,
  {
    hasEnded,
    isNewSignIn,
  }: { readonly hasEnded: boolean; readonly isNewSignIn: boolean }
): CodeCard => ({
  line: watchQuestionOf(shown),
  details: [
    "Nothing is checked before your tap.",
    ...shown.readLines,
    ...(isNewSignIn
      ? [
          "The service was connected again after your last OK. Billy reads the account that is connected now.",
        ]
      : []),
    hasEnded
      ? `Until: ${triggerDays} days from your tap.`
      : `Until: ${endDayText(shown.trigger, timeZone)}.`,
    ...onFireLinesOf(shown),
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

const lostWatchLineOf = (reason: TriggerPauseReason, serviceName: string) => {
  switch (reason) {
    case "lost_access": {
      return `I lost access to ${serviceName}.`;
    }
    case "account_changed": {
      return `${serviceName} was connected again, and it can be a different account. Ask me to resume it if this account is right.`;
    }
    case "tracker_deleted": {
      return "a Tracker it watches was deleted.";
    }
    case "broken_check": {
      return "my check stopped working.";
    }
    default: {
      return reason satisfies never;
    }
  }
};

export const pausedWatchText = (
  { label }: Pick<StoredTrigger, "label">,
  reason: TriggerPauseReason,
  serviceName: string
) =>
  `I stopped watching ${quoted(label)}: ${lostWatchLineOf(reason, serviceName)}`;

export const uncheckedWatchText = ({ label }: Pick<StoredTrigger, "label">) =>
  `I could not check ${quoted(label)} since yesterday. I keep trying.`;

export const fixWatchText = ({ label }: Pick<StoredTrigger, "label">) =>
  `To fix ${quoted(label)}, reply "fix it". I write a new check, and you get a card before it runs.`;

export const stillPausedWatchesText = (labels: readonly string[]) =>
  labels.length === 1
    ? `The watch ${quoted(labels[0] ?? "")} is still paused. Ask me to resume it.`
    : `These watches are still paused: ${labels.map(quoted).join(", ")}. Ask me to resume them.`;

export const triggerAlertText = ({
  label,
  whenLine,
}: Pick<StoredTrigger, "label" | "whenLine">) =>
  `Heads up: you asked to hear when ${whenLine}, and it happened (${quoted(label)}).`;

export interface WatchLook {
  readonly sourceName: string;
  readonly readLines: readonly string[];
}

export const serviceLookOf = (
  read: ServiceRead,
  service: WatchedService
): WatchLook => ({
  sourceName: service.name,
  readLines: [`Billy reads from ${service.name}, once:`, ...readLinesOf(read)],
});

export const pageLookOf = (read: PageWatchRead): WatchLook => {
  const { host, url } = visiblePageOf(read);
  return {
    sourceName: host,
    readLines: [`Billy reads a page from ${host}, once:`, `- ${url}`],
  };
};

export const lookCardOf = (
  { label }: Pick<StoredTrigger, "label">,
  { sourceName, readLines }: WatchLook,
  isChange: boolean
): CodeCard => ({
  line: `Look at ${sourceName} now, to ${isChange ? "change" : "set up"} the watch ${quoted(label)}?`,
  details: [
    "Nothing is read before your tap.",
    ...readLines,
    isChange
      ? "Then you get a card with what changes. The watch stays as it is until you tap Change on it."
      : "Then you get a card with what Billy found. Nothing is watched before you tap Start on it.",
  ].join("\n"),
  answerLabels: { approve: "Look", reject: "No" },
});

export const lookedText = (isChange: boolean) =>
  `I looked. Tap ${isChange ? "Change" : "Start"} on the card.`;

export const watchStartedText = (label: string, untilDay: string) =>
  `I watch ${quoted(label)} now, until ${untilDay}.`;

export const watchNotSetUpText =
  "I could not set up or change that watch, so nothing changed. Ask me again to retry.";

export const lookFailedText = (
  label: string,
  service: string,
  isChange: boolean
) =>
  `I could not look at ${service}, so ${isChange ? `the watch ${quoted(label)} did not change` : `I did not set up the watch ${quoted(label)}`}. Ask me again to retry.`;

export const lookedCheckFailedText = (
  label: string,
  service: string,
  isChange: boolean
) =>
  `I looked at ${service}, but my check did not work, so ${isChange ? `the watch ${quoted(label)} did not change` : `I did not set up the watch ${quoted(label)}`}. Ask me again to retry.`;
