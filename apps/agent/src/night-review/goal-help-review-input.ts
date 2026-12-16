import { DateTime, Effect } from "effect";

import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type {
  HelpToLabel,
  HelpWindowRange,
} from "../quiet-look/goal-help-labels.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { GoalHelpAnswer } from "../quiet-look/quiet-look-values.ts";
import { localTimeOf } from "../time/local-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { ReviewedGoalHelp } from "./goal-help-review-request.ts";
import { nextOwnerMessagesOf } from "./sent-message-texts.ts";

interface InputLimits {
  readonly range: HelpWindowRange;
  readonly timeZone: DateTime.TimeZone;
  readonly tokenLimit: number;
  readonly nextOwnerMessageLimit: number;
}

export interface ReviewedHelp {
  readonly reviewed: ReviewedGoalHelp;
  readonly help: HelpToLabel;
}

const helpButtonNames = {
  shown: "Show me",
  yes: "Add to calendar",
  not_now: "Not now",
  no: "No",
} as const satisfies Record<GoalHelpAnswer, string>;

const tappedButtonOf = ({ selfStartedKind, answer }: HelpToLabel) => {
  if (answer === undefined) {
    return {};
  }
  return {
    tapped:
      selfStartedKind === "watch" && answer === "yes"
        ? "Start"
        : helpButtonNames[answer],
  };
};

const reviewedHelpOf = Effect.fnUntraced(function* reviewedHelpOf(
  help: HelpToLabel,
  { timeZone, nextOwnerMessageLimit }: InputLimits
) {
  const { redact } = yield* Redactor;
  const goals = yield* (yield* GoalPlans).list;
  return {
    kind: help.selfStartedKind,
    goal:
      goals.find(({ goalPlanId }) => goalPlanId === help.goalPlanId)?.goal ??
      "",
    sentAt: localTimeOf(DateTime.makeUnsafe(help.sentAt), timeZone),
    text: markUntrustedContent(redact(help.text)),
    ...tappedButtonOf(help),
    nextOwnerMessages: yield* nextOwnerMessagesOf({
      sentAt: help.sentAt,
      timeZone,
      limit: nextOwnerMessageLimit,
    }),
  };
});

const hasNothingToJudge = ({
  tapped,
  nextOwnerMessages,
}: Pick<ReviewedGoalHelp, "tapped" | "nextOwnerMessages">) =>
  tapped === undefined && nextOwnerMessages.length === 0;

export const goalHelpInputOf = Effect.fnUntraced(function* goalHelpInputOf(
  limits: InputLimits
) {
  const helps = yield* GoalHelps;
  const toJudge: ReviewedHelp[] = [];
  let tokens = 0;
  for (const help of yield* helps.unlabelledWithEndedWindow(limits.range)) {
    const reviewed = {
      id: `h${toJudge.length + 1}`,
      ...(yield* reviewedHelpOf(help, limits)),
    };
    if (hasNothingToJudge(reviewed)) {
      yield* helps.recordLabel(help.helpId, "unclear");
      continue;
    }
    tokens += estimatedTokensOf(JSON.stringify(reviewed));
    if (tokens > limits.tokenLimit && toJudge.length > 0) {
      break;
    }
    toJudge.push({ reviewed, help });
  }
  return toJudge;
});
