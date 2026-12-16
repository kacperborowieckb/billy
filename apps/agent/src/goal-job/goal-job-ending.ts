import { DateTime, Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { urlsInText } from "../approval/found-urls.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import type { HelpCalendarEvent } from "../quiet-look/help-calendar-event.ts";
import { toldBefore } from "../quiet-look/told-before.ts";
import { decodeFinishGoalJob } from "./goal-job-tools.ts";
import type { FinishGoalJob, FoundEvent } from "./goal-job-tools.ts";

export const incompleteAnswerRefusal =
  "The answer was not taken. A result needs text and result, in the fixed form. Finish again with both, or with the outcome nothing_useful.";

export const sourceNeededRefusal =
  "The answer was not taken. Name in sources at least one URL of a search result or a page of this job, exactly as the tool gave it. With no such URL, finish with the outcome nothing_useful.";

export const unknownUrlRefusal =
  "The answer was not taken. It holds a URL that no search result and no page of this job gave. Finish again without it.";

export type GoalJobEnding =
  | { readonly _tag: "Refused"; readonly reason: string }
  | { readonly _tag: "NothingUseful" }
  | { readonly _tag: "Help"; readonly help: NewGoalHelp };

interface GoalJobAnswer {
  readonly input: string;
  readonly goalPlanId: string;
  readonly lookEventId: string;
  readonly timeZone: string;
  readonly trust: TurnTrust;
  readonly kind: GoalJobKind;
}

const refused = (reason: string): GoalJobEnding => ({
  _tag: "Refused",
  reason,
});

const nothingUseful: GoalJobEnding = { _tag: "NothingUseful" };

const calendarEventOf = Effect.fnUntraced(function* calendarEventOf(
  { title, start, end, location }: FoundEvent,
  timeZone: string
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
        timeZone,
        ...(location === undefined
          ? {}
          : { location: unmarkUntrustedContent(location) }),
      } satisfies HelpCalendarEvent)
    : undefined;
});

const offeredEventOf = (
  services: OwnerMessageToolServices,
  { event }: FinishGoalJob,
  timeZone: string
) =>
  event === undefined || services.mcp.states.get("google_calendar") !== "ready"
    ? Effect.undefined
    : calendarEventOf(event, timeZone);

const withSources = (text: string, sources: readonly string[]) =>
  [unmarkUntrustedContent(text), ...sources].join("\n");

export const goalJobEndingOf = Effect.fnUntraced(function* goalJobEndingOf(
  services: OwnerMessageToolServices,
  { input, goalPlanId, lookEventId, timeZone, trust, kind }: GoalJobAnswer
) {
  const decoded = decodeFinishGoalJob(input);
  if (Option.isNone(decoded)) {
    return refused(incompleteAnswerRefusal);
  }
  const answer = decoded.value;
  if (answer.outcome === "nothing_useful") {
    return nothingUseful;
  }
  const { text, result } = answer;
  if (text === undefined || result === undefined) {
    return refused(incompleteAnswerRefusal);
  }
  const sources = [
    ...new Set(
      (answer.sources ?? []).map((url) => unmarkUntrustedContent(url).trim())
    ),
  ];
  if (kind === "research" && sources.length === 0) {
    return refused(sourceNeededRefusal);
  }
  if (
    ![...sources, ...urlsInText(text), ...urlsInText(result)].every((url) =>
      trust.isFoundUrl(url)
    )
  ) {
    return refused(unknownUrlRefusal);
  }
  if (holdsOperatorSecret(services.redactor, answer)) {
    return nothingUseful;
  }
  const calendarEvent = yield* offeredEventOf(services, answer, timeZone);
  const help: NewGoalHelp = {
    goalPlanId,
    lookEventId,
    kind: "result",
    selfStartedKind: kind,
    text: withSources(text, sources),
    result: withSources(result, sources),
    ...(calendarEvent === undefined ? {} : { calendarEvent }),
    trustLevel: trust.current(),
    sourceIds: [goalPlanId],
    urgent: answer.urgent ?? false,
  };
  const earlier = (yield* services.goalHelps.all).filter(
    (told) => told.goalPlanId === goalPlanId
  );
  return toldBefore(earlier, help)
    ? nothingUseful
    : ({ _tag: "Help", help } satisfies GoalJobEnding);
});
