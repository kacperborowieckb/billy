import { DateTime, Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { urlsInText } from "../approval/found-urls.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import type { HelpCalendarEvent } from "../quiet-look/help-calendar-event.ts";
import { toldBefore } from "../quiet-look/told-before.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { FoundEvent, GoalJobAnswer } from "./finish-goal-job-tool.ts";

export const incompleteAnswerRefusal =
  "The answer was not taken. A result needs text and result. Finish again with both, or with the outcome nothing_useful.";

export const sourceNeededRefusal =
  "The answer was not taken. This job read the web, so name in sources at least one URL of a search result or a page of this job, exactly as the tool gave it. With no such URL, finish with the outcome nothing_useful.";

export const unknownUrlRefusal =
  "The answer was not taken. It holds a URL that no search result and no page of this job gave. Finish again without it.";

const sourcesOf = ({ sources = [] }: GoalJobAnswer) => [
  ...new Set(sources.map((url) => unmarkUntrustedContent(url).trim())),
];

const isComplete = (
  answer: GoalJobAnswer
): answer is GoalJobAnswer & {
  readonly text: string;
  readonly result: string;
} => answer.text !== undefined && answer.result !== undefined;

export interface AnsweringJob {
  readonly usedWeb: boolean;
  readonly isKnownUrl: (url: string) => boolean;
}

export const refusalOfAnswer = (
  { usedWeb, isKnownUrl }: AnsweringJob,
  answer: GoalJobAnswer
): Option.Option<string> => {
  if (answer.outcome === "nothing_useful") {
    return Option.none();
  }
  if (!isComplete(answer)) {
    return Option.some(incompleteAnswerRefusal);
  }
  const sources = sourcesOf(answer);
  if (sources.length === 0 && usedWeb) {
    return Option.some(sourceNeededRefusal);
  }
  return [
    ...sources,
    ...urlsInText(answer.text),
    ...urlsInText(answer.result),
  ].every(isKnownUrl)
    ? Option.none()
    : Option.some(unknownUrlRefusal);
};

const calendarEventOf = Effect.fnUntraced(function* calendarEventOf(
  { title, start, end, location }: FoundEvent,
  timeZone: DateTime.TimeZone.Named
) {
  const instantOf = (local: string) =>
    DateTime.makeZoned(local, { timeZone, adjustForTimeZone: true });
  const startsAt = instantOf(start);
  const endsAt = instantOf(end);
  const now = yield* DateTime.now;
  return Option.isSome(startsAt) &&
    Option.isSome(endsAt) &&
    DateTime.isGreaterThan(startsAt.value, now) &&
    DateTime.isGreaterThan(endsAt.value, startsAt.value)
    ? ({
        title: unmarkUntrustedContent(title),
        start,
        end,
        timeZone: DateTime.zoneToString(timeZone),
        ...(location === undefined
          ? {}
          : { location: unmarkUntrustedContent(location) }),
      } satisfies HelpCalendarEvent)
    : undefined;
});

const offeredEventOf = Effect.fnUntraced(function* offeredEventOf(
  { mcp, behavior }: OwnerMessageToolServices,
  { event }: GoalJobAnswer
) {
  const timeZone = yield* ownerTimeZone(behavior);
  return event === undefined ||
    Option.isNone(timeZone) ||
    mcp.states.get("google_calendar") !== "ready"
    ? undefined
    : yield* calendarEventOf(event, timeZone.value);
});

const withSources = (text: string, sources: readonly string[]) =>
  [unmarkUntrustedContent(text), ...sources].join("\n");

export interface HelpSource {
  readonly goalPlanId: string;
  readonly lookEventId: string;
  readonly trustLevel: TrustLevel;
  readonly sourceIds: readonly string[];
}

export const helpOfAnswer = Effect.fnUntraced(function* helpOfAnswer(
  services: OwnerMessageToolServices,
  source: HelpSource & { readonly kind: GoalJobKind },
  answer: GoalJobAnswer
) {
  if (
    answer.outcome === "nothing_useful" ||
    !isComplete(answer) ||
    holdsOperatorSecret(services.redactor, answer)
  ) {
    return;
  }
  const { kind, ...from } = source;
  const sources = sourcesOf(answer);
  const calendarEvent = yield* offeredEventOf(services, answer);
  const help: NewGoalHelp = {
    ...from,
    kind: "result",
    selfStartedKind: kind,
    text: withSources(answer.text, sources),
    result: withSources(answer.result, sources),
    ...(calendarEvent === undefined ? {} : { calendarEvent }),
    urgent: answer.urgent ?? false,
  };
  const earlier = (yield* services.goalHelps.all).filter(
    ({ goalPlanId }) => goalPlanId === source.goalPlanId
  );
  return toldBefore(earlier, help) ? undefined : help;
});
