import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  helpIdOfAddEventOfferId,
  helpIdOfNoOfferId,
  helpIdOfNotNowOfferId,
  helpIdOfShowOfferId,
  helpIdOfStartWatchOfferId,
  helpIdOfWatchDetailsOfferId,
  helpIdOfYesOfferId,
} from "../channels/undo-offer.ts";
import type { GoalWebSearchAnswer } from "../goal-plan/goal-plan-values.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { dropWatchSuggestion } from "../goal-watch/goal-watch-rows.ts";
import { Journal } from "../journal/journal.ts";
import { textForModel } from "../notes/recalled-note.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { GoalHelpAnswer } from "../quiet-look/quiet-look-values.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Conversation } from "./conversation.ts";
import { deliveryStateOf, mayHaveReachedOwner, send } from "./delivery.ts";
import { sendHelpEventCard } from "./help-event-card.ts";
import type { UndoPressedEvent } from "./inbox.ts";
import { recordOutcomeMetric } from "./outcome-records.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";
import {
  closedWatchPressNotice,
  openSuggestionOf,
  refusedWatchPressNotice,
  startedWatchPressNotice,
  startSuggestedWatch,
  suggestedWatchDetails,
  suggestedWatchStarted,
} from "./watch-suggestion-press.ts";

export const shownHelpPressNotice = "Here it is";

export const helpNotSentPressNotice =
  "I could not send it. Tap again to retry.";

export const acceptedHelpPressNotice = "OK, I go on with it";

export const eventCardPressNotice = "Check the event and approve it";

export const eventNotOfferedPressNotice =
  "I cannot make this event now. Ask me for it in a message.";

export const putOffHelpPressNotice = "OK, not now";

export const webSearchAllowedPressNotice = "OK, I can search for this goal";

export const webSearchRefusedPressNotice = "OK, no web search for this goal";

export const closedHelpPressNotice = "This is already answered";

interface HelpPress {
  readonly behavior: BehaviorConfig;
  readonly event: UndoPressedEvent;
}

const recordOutcomeOfPress = Effect.fnUntraced(function* recordOutcomeOfPress(
  { behavior, event }: HelpPress,
  { messageEventId }: GoalHelp,
  accepts: boolean
) {
  if (messageEventId === undefined) {
    return;
  }
  yield* recordDeliveredProactiveMessage({
    eventId: messageEventId,
    responseWindowMillis: behavior.proactiveResponseWindowMillis,
    tappedMessageId: event.channelMessageId,
  });
  const proactiveMessages = yield* ProactiveMessages;
  const recorded = yield* proactiveMessages.recordOutcomeOfProposalAnswer(
    messageEventId,
    accepts
  );
  if (Option.isSome(recorded)) {
    const { ownerId } = yield* Journal;
    yield* recordOutcomeMetric(ownerId, recorded.value);
  }
});

const recordAnswer = Effect.fnUntraced(function* recordAnswer(
  press: HelpPress,
  help: GoalHelp,
  {
    answer,
    content,
  }: { readonly answer: GoalHelpAnswer; readonly content: string }
) {
  yield* recordOutcomeOfPress(
    press,
    help,
    answer === "shown" || answer === "yes"
  );
  yield* (yield* GoalHelps).answer(help.helpId, answer, press.event.eventId);
  yield* (yield* Conversation).append({
    eventId: press.event.eventId,
    recordedAs: `${press.event.eventId}:goal-help`,
    rows: [
      {
        kind: "receipt",
        message: { role: "assistant", content },
        trustLevel: help.trustLevel,
        sourceConnections: [],
      },
    ],
  });
});

const takesAnswer = ({ answer, goalPlanId, kind }: GoalHelp) =>
  answer === undefined
    ? GoalPlans.pipe(
        Effect.flatMap((plans) => plans.byId(goalPlanId)),
        Effect.map(
          Option.exists(
            ({ state, webSearch }) =>
              state === "active" &&
              (kind !== "web_search" || webSearch === "asked")
          )
        )
      )
    : Effect.succeed(false);

const pressShow = Effect.fnUntraced(function* pressShow(
  press: HelpPress,
  help: GoalHelp
) {
  const { event } = press;
  if (help.result === undefined || help.answer !== undefined) {
    return closedHelpPressNotice;
  }
  const state = yield* deliveryStateOf(event.eventId);
  if (state._tag === "Unsent") {
    yield* send(event, help.result);
  }
  if (!mayHaveReachedOwner(yield* deliveryStateOf(event.eventId))) {
    return helpNotSentPressNotice;
  }
  yield* recordAnswer(press, help, {
    answer: "shown",
    content: `(The Owner tapped Show me. Code sent this result for the Goal Plan ${help.goalPlanId}:)\n${textForModel({ text: help.result, trustLevel: help.trustLevel })}`,
  });
  return shownHelpPressNotice;
});

const pressAddEvent = Effect.fnUntraced(function* pressAddEvent(
  press: HelpPress,
  help: GoalHelp
) {
  const { behavior, event } = press;
  if (help.calendarEvent === undefined || !(yield* takesAnswer(help))) {
    return closedHelpPressNotice;
  }
  if ((yield* deliveryStateOf(event.eventId))._tag === "Unsent") {
    const offered = yield* sendHelpEventCard({
      behavior,
      event,
      trustLevel: help.trustLevel,
      calendarEvent: help.calendarEvent,
    });
    if (!offered) {
      return eventNotOfferedPressNotice;
    }
  }
  if (!mayHaveReachedOwner(yield* deliveryStateOf(event.eventId))) {
    return helpNotSentPressNotice;
  }
  yield* recordAnswer(press, help, {
    answer: "yes",
    content: `(The Owner tapped Add to calendar for the Goal Plan ${help.goalPlanId}. Code sent a card with the event. The event is in the calendar only after the Owner approves the card.)`,
  });
  return eventCardPressNotice;
});

const answerWebSearch = Effect.fnUntraced(function* answerWebSearch(
  press: HelpPress,
  help: GoalHelp,
  webSearch: GoalWebSearchAnswer
) {
  yield* (yield* GoalPlans).edit({
    goalPlanId: help.goalPlanId,
    content: { webSearch },
    change: "changed",
    eventId: press.event.eventId,
  });
  yield* recordAnswer(press, help, {
    answer: webSearch === "allowed" ? "yes" : "no",
    content: `(The Owner tapped ${webSearch === "allowed" ? "Yes" : "No"}. Web search is ${webSearch} for the Goal Plan ${help.goalPlanId}.)`,
  });
  return webSearch === "allowed"
    ? webSearchAllowedPressNotice
    : webSearchRefusedPressNotice;
});

const pressYes = Effect.fnUntraced(function* pressYes(
  press: HelpPress,
  help: GoalHelp
) {
  if (!(yield* takesAnswer(help))) {
    return closedHelpPressNotice;
  }
  if (help.kind === "web_search") {
    return yield* answerWebSearch(press, help, "allowed");
  }
  yield* recordAnswer(press, help, {
    answer: "yes",
    content: `(The Owner tapped Yes under a question about the Goal Plan ${help.goalPlanId}. A later Quiet Look goes on with it. This is no permission to send, book, or pay.)`,
  });
  return acceptedHelpPressNotice;
});

const pressNotNow = Effect.fnUntraced(function* pressNotNow(
  press: HelpPress,
  help: GoalHelp
) {
  if (help.answer !== undefined) {
    return closedHelpPressNotice;
  }
  yield* recordAnswer(press, help, {
    answer: "not_now",
    content: `(The Owner tapped Not now under a message about the Goal Plan ${help.goalPlanId}.)`,
  });
  return putOffHelpPressNotice;
});

const refuseWatch = Effect.fnUntraced(function* refuseWatch(
  press: HelpPress,
  help: GoalHelp
) {
  if (Option.isNone(yield* openSuggestionOf(press.behavior, help))) {
    return closedWatchPressNotice;
  }
  yield* recordAnswer(press, help, {
    answer: "no",
    content: `(The Owner tapped No under a suggested watch for the Goal Plan ${help.goalPlanId}. Nothing is watched.)`,
  });
  yield* dropWatchSuggestion((yield* AgentStorage).database, help);
  return refusedWatchPressNotice;
});

const pressNo = Effect.fnUntraced(function* pressNo(
  press: HelpPress,
  help: GoalHelp
) {
  if (help.kind === "watch") {
    return yield* refuseWatch(press, help);
  }
  return (yield* takesAnswer(help))
    ? yield* answerWebSearch(press, help, "refused")
    : closedHelpPressNotice;
});

const pressHelp = Effect.fnUntraced(function* pressHelp<Failure, Services>(
  helpId: string,
  press: (help: GoalHelp) => Effect.Effect<string, Failure, Services>
) {
  const help = yield* (yield* GoalHelps).byId(helpId);
  return Option.isNone(help) ? closedHelpPressNotice : yield* press(help.value);
});

const inTransaction = <Value, Failure, Services>(
  work: Effect.Effect<Value, Failure, Services>
) =>
  AgentStorage.pipe(
    Effect.flatMap(({ database }) => database.transaction(() => work))
  );

const startWatch = Effect.fnUntraced(function* startWatch(
  press: HelpPress,
  help: GoalHelp
) {
  const started = yield* startSuggestedWatch(press.behavior, help);
  if (started._tag === "Started") {
    yield* recordAnswer(press, help, {
      answer: "yes",
      content: `(The Owner tapped Start. Code started the watch ${started.trigger.triggerId} for the Goal Plan ${help.goalPlanId}. The tool triggers lists, changes, pauses, and stops it.)`,
    });
  }
  return started;
});

const watchStartedBy = Effect.fnUntraced(function* watchStartedBy(
  { event }: HelpPress,
  { answer, answerEventId, triggerId }: GoalHelp
) {
  return answer === "yes" &&
    answerEventId === event.eventId &&
    triggerId !== undefined
    ? yield* (yield* Triggers).byId(triggerId)
    : Option.none<StoredTrigger>();
});

const pressStartWatch = Effect.fnUntraced(function* pressStartWatch(
  press: HelpPress,
  help: GoalHelp
) {
  const { behavior, event } = press;
  const startedBefore = yield* watchStartedBy(press, help);
  const started = Option.isSome(startedBefore)
    ? ({ _tag: "Started", trigger: startedBefore.value } as const)
    : yield* inTransaction(startWatch(press, help));
  if (started._tag === "NotStarted") {
    return started.notice;
  }
  if ((yield* deliveryStateOf(event.eventId))._tag === "Unsent") {
    yield* send(event, yield* suggestedWatchStarted(behavior, started.trigger));
  }
  return startedWatchPressNotice;
});

const pressWatchDetails = Effect.fnUntraced(function* pressWatchDetails(
  press: HelpPress,
  help: GoalHelp
) {
  const { behavior, event } = press;
  const trigger = yield* openSuggestionOf(behavior, help);
  if (Option.isNone(trigger)) {
    return closedWatchPressNotice;
  }
  const details = yield* suggestedWatchDetails(behavior, trigger.value);
  if ((yield* deliveryStateOf(event.eventId))._tag === "Unsent") {
    yield* send(event, details);
  }
  if (!mayHaveReachedOwner(yield* deliveryStateOf(event.eventId))) {
    return helpNotSentPressNotice;
  }
  yield* (yield* Conversation).append({
    eventId: event.eventId,
    recordedAs: `${event.eventId}:watch-details`,
    rows: [
      {
        kind: "receipt",
        message: {
          role: "assistant",
          content: `(The Owner tapped Details under a suggested watch for the Goal Plan ${help.goalPlanId}. Nothing is watched yet. Code sent:)\n${textForModel({ text: details, trustLevel: help.trustLevel })}`,
        },
        trustLevel: help.trustLevel,
        sourceConnections: [],
      },
    ],
  });
  return shownHelpPressNotice;
});

export const goalHelpPressOf = (press: HelpPress) => {
  const { receiptItemId } = press.event;
  return helpIdOfShowOfferId(receiptItemId).pipe(
    Option.map((helpId) => pressHelp(helpId, (help) => pressShow(press, help))),
    Option.orElse(() =>
      Option.map(helpIdOfStartWatchOfferId(receiptItemId), (helpId) =>
        pressHelp(helpId, (help) => pressStartWatch(press, help))
      )
    ),
    Option.orElse(() =>
      Option.map(helpIdOfWatchDetailsOfferId(receiptItemId), (helpId) =>
        pressHelp(helpId, (help) => pressWatchDetails(press, help))
      )
    ),
    Option.orElse(() =>
      Option.map(helpIdOfAddEventOfferId(receiptItemId), (helpId) =>
        pressHelp(helpId, (help) => pressAddEvent(press, help))
      )
    ),
    Option.orElse(() =>
      Option.map(helpIdOfYesOfferId(receiptItemId), (helpId) =>
        pressHelp(helpId, (help) => inTransaction(pressYes(press, help)))
      )
    ),
    Option.orElse(() =>
      Option.map(helpIdOfNotNowOfferId(receiptItemId), (helpId) =>
        pressHelp(helpId, (help) => inTransaction(pressNotNow(press, help)))
      )
    ),
    Option.orElse(() =>
      Option.map(helpIdOfNoOfferId(receiptItemId), (helpId) =>
        pressHelp(helpId, (help) => inTransaction(pressNo(press, help)))
      )
    )
  );
};
