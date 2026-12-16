import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  helpIdOfAddEventOfferId,
  helpIdOfNoOfferId,
  helpIdOfNotNowOfferId,
  helpIdOfShowOfferId,
  helpIdOfYesOfferId,
} from "../channels/undo-offer.ts";
import type { GoalWebSearchAnswer } from "../goal-plan/goal-plan-values.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { Journal } from "../journal/journal.ts";
import { textForModel } from "../notes/recalled-note.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { GoalHelpAnswer } from "../quiet-look/quiet-look-values.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Conversation } from "./conversation.ts";
import { deliveryStateOf, mayHaveReachedOwner, send } from "./delivery.ts";
import { sendHelpEventCard } from "./help-event-card.ts";
import type { UndoPressedEvent } from "./inbox.ts";
import { recordOutcomeMetric } from "./outcome-records.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";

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

const pressNo = Effect.fnUntraced(function* pressNo(
  press: HelpPress,
  help: GoalHelp
) {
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

export const goalHelpPressOf = (press: HelpPress) => {
  const { receiptItemId } = press.event;
  return helpIdOfShowOfferId(receiptItemId).pipe(
    Option.map((helpId) => pressHelp(helpId, (help) => pressShow(press, help))),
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
