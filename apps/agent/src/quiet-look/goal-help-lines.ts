import { Effect } from "effect";

import {
  addHelpEventOfferOf,
  helpNoOfferOf,
  helpNotNowOfferOf,
  helpYesOfferOf,
  showHelpOfferOf,
  startSuggestedWatchOfferOf,
  watchDetailsOfferOf,
} from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { trustLevelOfParts } from "../notes/note.ts";
import { textForModel } from "../notes/recalled-note.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { isOwnMessage } from "./goal-help.ts";
import type { GoalHelp } from "./goal-help.ts";
import { GoalHelps } from "./goal-helps.ts";
import type { GoalHelpKind } from "./quiet-look-values.ts";

const offersOf = (
  { helpId, kind, calendarEvent }: GoalHelp,
  goal: string
): readonly UndoOffer[] => {
  switch (kind) {
    case "result": {
      return [
        calendarEvent === undefined
          ? showHelpOfferOf(helpId, goal)
          : addHelpEventOfferOf(helpId, goal),
        helpNotNowOfferOf(helpId, goal),
      ];
    }
    case "question": {
      return [helpYesOfferOf(helpId, goal), helpNotNowOfferOf(helpId, goal)];
    }
    case "web_search": {
      return [helpYesOfferOf(helpId, goal), helpNoOfferOf(helpId, goal)];
    }
    case "watch": {
      return [
        startSuggestedWatchOfferOf(helpId, goal),
        watchDetailsOfferOf(helpId, goal),
        helpNoOfferOf(helpId, goal),
      ];
    }
    case "plan_paused": {
      return [];
    }
    default: {
      return kind satisfies never;
    }
  }
};

export const goalHelpLinesOf = Effect.fnUntraced(function* goalHelpLinesOf(
  messageEventId: string
) {
  const helps = yield* (yield* GoalHelps).ofMessage(messageEventId);
  if (helps.length === 0) {
    return { lines: [], offers: [] };
  }
  const goals = new Map(
    (yield* (yield* GoalPlans).list).map(({ goalPlanId, goal }) => [
      goalPlanId,
      targetTitle(goal),
    ])
  );
  return {
    lines: helps.filter((help) => !isOwnMessage(help)).map(({ text }) => text),
    offers: helps.flatMap((help) =>
      offersOf(help, goals.get(help.goalPlanId) ?? "")
    ),
  };
});

const buttonsOf: Readonly<Record<GoalHelpKind, string>> = {
  result:
    "The buttons are Show me, which sends the finished result, and Not now.",
  question: "The buttons are Yes and Not now.",
  web_search:
    "The buttons are Yes and No. The answer is about web searches for this goal only.",
  watch:
    "It suggests a watch over a web page. The buttons are Start, which starts the watch, Details, which shows the page and the last day, and No. Nothing is watched before the tap on Start. When the Owner says yes in words, ask the Owner to tap Start.",
  plan_paused: "Code paused this Goal Plan. It has no button.",
};

const calendarButtonsText =
  "The buttons are Add to calendar, which shows the event on a card that the Owner approves first, and Not now.";

const helpForModel = (help: GoalHelp) =>
  [
    `(Goal message that code wrote about the Goal Plan ${help.goalPlanId}. ${help.calendarEvent === undefined ? buttonsOf[help.kind] : calendarButtonsText} It says:)`,
    textForModel(help),
  ].join("\n");

export const goalHelpTextForModel = Effect.fnUntraced(
  function* goalHelpTextForModel(messageEventId: string) {
    const helps = yield* (yield* GoalHelps).ofMessage(messageEventId);
    return {
      lines: helps.map(helpForModel),
      trustLevel: trustLevelOfParts(helps),
    };
  }
);
