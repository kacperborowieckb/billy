import type { ModelMessage } from "ai";
import { DateTime, Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { urlsInText } from "../approval/found-urls.ts";
import { withVisibleCharacters } from "../approval/visible-characters.ts";
import { isKindOpen } from "../goal-lesson/open-help-kind.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolCallStatusOf,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import { triggerToolServicesOf } from "../personal-agent/trigger-tool-services-of.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import { daysBetweenWatchSuggestions } from "../quiet-look/quiet-look-values.ts";
import { toldBefore } from "../quiet-look/told-before.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { hasPageWatchRoom } from "../trigger/page-watch-limit.ts";
import type { ProposedTrigger } from "../trigger/trigger-drafts.ts";
import { dryRunOf } from "../trigger/trigger-dry-run.ts";
import { triggerDays } from "../trigger/trigger-values.ts";
import { trimmedWhen } from "../trigger/trimmed-when.ts";
import { frozenPageReadOf } from "../trigger/watched-read.ts";
import { watchSuggestedSince } from "./goal-watch-rows.ts";
import { decodeSuggestedWatch } from "./suggested-watch-input.ts";
import type { SuggestedWatch } from "./suggested-watch-input.ts";
import { isWatchedAlready } from "./watched-already.ts";

export interface WatchSuggestion {
  readonly help: NewGoalHelp;
  readonly trigger: ProposedTrigger;
}

export const maySuggestWatch = Effect.fnUntraced(function* maySuggestWatch(
  services: Pick<
    OwnerMessageToolServices,
    "goalHelps" | "goalPlans" | "triggers"
  >,
  goalPlanId: string
) {
  const { database } = yield* AgentStorage;
  const since = DateTime.subtract(yield* DateTime.now, {
    days: daysBetweenWatchSuggestions,
  });
  return (
    !(yield* watchSuggestedSince(database, since)) &&
    (yield* hasPageWatchRoom(services.triggers)) &&
    (yield* isKindOpen(services, goalPlanId, "watch"))
  );
});

const decodeReadInput = Schema.decodeUnknownOption(
  Schema.Struct({ url: Schema.String })
);

const pagesReadIn = (messages: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(messages);
  return new Set(
    messages
      .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
      .filter(
        ({ toolName, toolCallId }) =>
          toolName === readPageToolName &&
          toolCallStatusOf(outputs.get(toolCallId)) === "done"
      )
      .flatMap(({ input }) => Option.toArray(decodeReadInput(input)))
      .map(({ url }) => url)
  );
};

const shownLineOf = (text: string) =>
  withVisibleCharacters(
    unmarkUntrustedContent(text).replaceAll(/\s+/gu, " ").trim()
  );

const shownWatchOf = ({
  label,
  when,
  url,
  script,
  urgent = false,
}: SuggestedWatch) => ({
  label: shownLineOf(label),
  when: trimmedWhen(shownLineOf(when)),
  url: unmarkUntrustedContent(url).trim(),
  script,
  urgent,
});

const suggestionTextOf = (
  { goal }: Pick<GoalPlan, "goal">,
  { label, when }: Pick<SuggestedWatch, "label" | "when">
) =>
  `For your goal ${targetTitle(goal)}: do you want me to watch ${quoted(label)} and tell you when ${when}?`;

const hasLinkInWords = ({
  label,
  when,
}: Pick<SuggestedWatch, "label" | "when">) =>
  urlsInText(`${label} ${when}`).length > 0;

const dryRunOfPage = Effect.fnUntraced(function* dryRunOfPage(
  services: OwnerMessageToolServices,
  eventId: string,
  { url, script }: Pick<SuggestedWatch, "url" | "script">
) {
  const read = yield* frozenPageReadOf(url);
  const result = yield* dryRunOf(triggerToolServicesOf(services), {
    eventId,
    script,
    sources: {},
    read,
  });
  return result._tag === "Matched"
    ? Option.some({ read, matches: result.matches })
    : Option.none();
});

export interface SuggestionSource {
  readonly input: string;
  readonly goalPlanId: string;
  readonly lookEventId: string;
  readonly eventId: string;
  readonly trustLevel: TrustLevel;
  readonly sourceIds: readonly string[];
  readonly messages: readonly ModelMessage[];
}

const triedSuggestionOf = Effect.fnUntraced(function* triedSuggestionOf(
  services: OwnerMessageToolServices,
  {
    input,
    goalPlanId,
    lookEventId,
    eventId,
    trustLevel,
    sourceIds,
    messages,
  }: SuggestionSource
) {
  const { triggers, goalPlans, goalHelps, redactor } = services;
  const suggested = Option.map(decodeSuggestedWatch(input), shownWatchOf);
  const plan = yield* goalPlans.byId(goalPlanId);
  if (
    Option.isNone(suggested) ||
    Option.isNone(plan) ||
    !pagesReadIn(messages).has(suggested.value.url) ||
    hasLinkInWords(suggested.value) ||
    holdsOperatorSecret(redactor, suggested.value) ||
    !(yield* maySuggestWatch(services, goalPlanId)) ||
    isWatchedAlready(yield* triggers.listEveryWatch, suggested.value)
  ) {
    return Option.none<WatchSuggestion>();
  }
  const { label, when, script, urgent } = suggested.value;
  const { goal } = plan.value;
  const triggerId = `watch-${crypto.randomUUID().replaceAll("-", "")}`;
  const help: NewGoalHelp = {
    goalPlanId,
    lookEventId,
    kind: "watch",
    selfStartedKind: "watch",
    text: suggestionTextOf(plan.value, suggested.value),
    triggerId,
    trustLevel,
    sourceIds,
    urgent,
  };
  const earlierHelp = (yield* goalHelps.all).filter(
    (told) => told.goalPlanId === goalPlanId
  );
  if (toldBefore(earlierHelp, help)) {
    return Option.none<WatchSuggestion>();
  }
  const tried = yield* dryRunOfPage(services, eventId, suggested.value);
  const now = yield* DateTime.now;
  return Option.map(tried, ({ read, matches }): WatchSuggestion => ({
    help,
    trigger: {
      triggerId,
      sourceEventId: eventId,
      trustLevel,
      label,
      whenLine: when,
      goal,
      script,
      sources: {},
      read,
      awaitsLook: false,
      dryRunMatches: matches,
      endsAt: DateTime.formatIso(DateTime.add(now, { days: triggerDays })),
      fireAction: undefined,
      goalPlanId,
    },
  }));
});

export const watchSuggestionOf = (
  services: OwnerMessageToolServices,
  source: SuggestionSource
) =>
  triedSuggestionOf(services, source).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(
        "The watch that a job suggested was dropped",
        cause
      ).pipe(Effect.as(Option.none<WatchSuggestion>()))
    )
  );
