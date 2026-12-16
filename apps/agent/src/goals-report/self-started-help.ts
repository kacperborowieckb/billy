import { and, gte, isNotNull, lt } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { selfStartedKinds } from "../goal-lesson/goal-lesson-values.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { goalHelps } from "../quiet-look/quiet-look-schema.ts";
import type {
  SelfStartedHelp,
  SelfStartedHelpCounts,
} from "./goals-report-schema.ts";
import type { ReportPeriod } from "./report-period.ts";

const usedPercentTarget = 50;

type ToldHelp = Pick<
  typeof goalHelps.$inferSelect,
  "answer" | "label" | "lookEventId" | "messageEventId" | "selfStartedKind"
>;

const isUsed = ({ answer, label }: ToldHelp) =>
  label === "useful" ||
  (label !== "not_useful" && (answer === "shown" || answer === "yes"));

const countsOf = (helps: readonly ToldHelp[]): SelfStartedHelpCounts => {
  const countWhere = (matches: (help: ToldHelp) => boolean) =>
    helps.filter(matches).length;
  const used = countWhere(isUsed);
  return {
    told: helps.length,
    used,
    usedPercent:
      helps.length === 0 ? null : Math.round((used / helps.length) * 1000) / 10,
    useful: countWhere(({ label }) => label === "useful"),
    notUseful: countWhere(({ label }) => label === "not_useful"),
    unclear: countWhere(({ label }) => label === "unclear"),
    notLabelled: countWhere(({ label }) => label === null),
    ownMessages: countWhere(
      ({ messageEventId, lookEventId }) => messageEventId === lookEventId
    ),
  };
};

const resultOf = (
  { told, used }: SelfStartedHelpCounts,
  hasEnded: boolean
): SelfStartedHelp["result"] => {
  if (!hasEnded) {
    return "too_early";
  }
  if (told === 0) {
    return "no_results";
  }
  return used * 100 >= told * usedPercentTarget ? "met" : "not_met";
};

export const selfStartedHelpIn = Effect.fnUntraced(function* selfStartedHelpIn({
  from,
  before,
}: ReportPeriod) {
  const { database } = yield* AgentStorage;
  const helps = yield* database
    .select({
      answer: goalHelps.answer,
      label: goalHelps.label,
      lookEventId: goalHelps.lookEventId,
      messageEventId: goalHelps.messageEventId,
      selfStartedKind: goalHelps.selfStartedKind,
    })
    .from(goalHelps)
    .where(
      and(
        isNotNull(goalHelps.selfStartedKind),
        gte(goalHelps.toldAt, DateTime.formatIso(from)),
        lt(goalHelps.toldAt, DateTime.formatIso(before))
      )
    );
  const all = countsOf(helps);
  return {
    byKind: selfStartedKinds.map((kind) => ({
      kind,
      ...countsOf(helps.filter((help) => help.selfStartedKind === kind)),
    })),
    all,
    result: resultOf(all, !DateTime.isLessThan(yield* DateTime.now, before)),
  } satisfies SelfStartedHelp;
});
