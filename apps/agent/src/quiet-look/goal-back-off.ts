import { and, eq, isNull } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { GoalHelp } from "./goal-help.ts";
import { goalHelps } from "./quiet-look-schema.ts";
import {
  ignoredMessagesBeforeQuiet,
  quietDaysAfterIgnored,
} from "./quiet-look-values.ts";

export type GoalBackOff =
  | { readonly _tag: "None" }
  | { readonly _tag: "QuietUntil"; readonly until: DateTime.Utc }
  | { readonly _tag: "IgnoredAgain" };

const isCounted = ({ kind, outcome }: GoalHelp) =>
  kind !== "plan_paused" && (outcome === "answered" || outcome === "ignored");

const messageOf = ({ messageEventId, helpId }: GoalHelp) =>
  messageEventId ?? helpId;

const lastOfEachMessage = (oldestFirst: readonly GoalHelp[]) => [
  ...new Map(oldestFirst.map((help) => [messageOf(help), help])).values(),
];

const ignoredSinceLastAnswer = (oldestFirst: readonly GoalHelp[]) => {
  const counted = oldestFirst.filter(isCounted);
  const lastAnswer = counted.findLastIndex(
    ({ outcome }) => outcome === "answered"
  );
  const answeredMessages = new Set(
    counted.filter(({ outcome }) => outcome === "answered").map(messageOf)
  );
  return lastOfEachMessage(counted.slice(lastAnswer + 1)).filter(
    (help) => !answeredMessages.has(messageOf(help))
  );
};

export const goalBackOffOf = (
  oldestFirst: readonly GoalHelp[]
): GoalBackOff => {
  const ignored = ignoredSinceLastAnswer(oldestFirst);
  if (ignored.length > ignoredMessagesBeforeQuiet) {
    return { _tag: "IgnoredAgain" };
  }
  const last = ignored.at(-1);
  return ignored.length < ignoredMessagesBeforeQuiet ||
    last?.settledAt === undefined
    ? { _tag: "None" }
    : {
        _tag: "QuietUntil",
        until: DateTime.add(DateTime.makeUnsafe(last.settledAt), {
          days: quietDaysAfterIgnored,
        }),
      };
};

export const endGoalBackOff = (
  database: AgentStorage["Service"]["database"],
  goalPlanId: string
) =>
  database
    .update(goalHelps)
    .set({ outcome: "answered" })
    .where(
      and(
        eq(goalHelps.goalPlanId, goalPlanId),
        eq(goalHelps.outcome, "ignored")
      )
    )
    .pipe(Effect.asVoid);

export const dropWaitingPauseLines = (
  database: AgentStorage["Service"]["database"],
  goalPlanId: string
) =>
  database
    .update(goalHelps)
    .set({ outcome: "passed" })
    .where(
      and(
        eq(goalHelps.goalPlanId, goalPlanId),
        eq(goalHelps.kind, "plan_paused"),
        isNull(goalHelps.toldAt),
        isNull(goalHelps.outcome)
      )
    )
    .pipe(Effect.asVoid);

export const isInQuietWeek = (backOff: GoalBackOff, now: DateTime.Utc) =>
  backOff._tag === "QuietUntil" && DateTime.isLessThan(now, backOff.until);
