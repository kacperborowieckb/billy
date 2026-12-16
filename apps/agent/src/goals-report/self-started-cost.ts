import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { selfStartedUsageIn } from "../model-gateway/self-started-usage.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { SelfStartedBudgetBehavior } from "../personal-agent/self-started-budget.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import { selfStartedWorkKinds } from "./goals-report-schema.ts";
import type {
  SelfStartedCost,
  SelfStartedWork,
} from "./goals-report-schema.ts";
import type { ReportPeriod } from "./report-period.ts";

type UsageRow = Effect.Success<ReturnType<typeof selfStartedUsageIn>>[number];

interface DatedUsage extends UsageRow {
  readonly day: string;
  readonly work: SelfStartedWork;
}

const workOfTask = {
  quiet_look: "quiet_looks",
  reminder_check: "reminder_checks",
  goal_planning: "goal_plans",
  memory_review: "night_review",
  outcome_review: "night_review",
} as const;

const isTaskOfOneWork = (task: string): task is keyof typeof workOfTask =>
  Object.hasOwn(workOfTask, task);

const briefEventIds = Effect.fnUntraced(function* briefEventIds() {
  const { database } = yield* AgentStorage;
  const briefId = yield* briefScheduleIdOf({ journal: yield* Journal });
  if (Option.isNone(briefId)) {
    return new Set<string | null>();
  }
  const rows = yield* database
    .select({ eventId: inboxEvents.eventId })
    .from(inboxEvents)
    .where(eq(inboxEvents.scheduleId, briefId.value));
  return new Set<string | null>(rows.map(({ eventId }) => eventId));
});

const workByEventOf = (
  rows: readonly UsageRow[]
): ReadonlyMap<string | null, SelfStartedWork> =>
  new Map(
    rows.flatMap(({ task, eventId }) =>
      isTaskOfOneWork(task) ? [[eventId, workOfTask[task]] as const] : []
    )
  );

const countOfLocalDays = (
  { from, before }: ReportPeriod,
  timeZone: DateTime.TimeZone
) => {
  let count = 0;
  let day = DateTime.setZone(startOfLocalDay(from, timeZone), timeZone);
  while (DateTime.isLessThan(day, before)) {
    count += 1;
    day = DateTime.add(day, { days: 1 });
  }
  return count;
};

const roundedToMicroUsd = (usd: number) => Math.round(usd * 1e6) / 1e6;

const usdByDayOf = (rows: readonly DatedUsage[]) => {
  const usdByDay = new Map<string, number>();
  for (const { day, costUsd } of rows) {
    usdByDay.set(day, (usdByDay.get(day) ?? 0) + costUsd);
  }
  return [...usdByDay.values()].map(roundedToMicroUsd);
};

const costOf = (rows: readonly DatedUsage[], days: number) => {
  const totalOf = (valueOf: (row: DatedUsage) => number | null) =>
    rows.reduce((total, row) => total + (valueOf(row) ?? 0), 0);
  const totalUsd = totalOf(({ costUsd }) => costUsd);
  return {
    modelCalls: rows.filter(({ modelId }) => modelId !== null).length,
    inputTokens: totalOf(({ inputTokens }) => inputTokens),
    cachedInputTokens: totalOf(({ cachedInputTokens }) => cachedInputTokens),
    outputTokens: totalOf(({ outputTokens }) => outputTokens),
    totalUsd: roundedToMicroUsd(totalUsd),
    averageUsdPerDay: roundedToMicroUsd(days === 0 ? 0 : totalUsd / days),
    highestUsdPerDay: Math.max(0, ...usdByDayOf(rows)),
  };
};

export const selfStartedCostIn = Effect.fnUntraced(function* selfStartedCostIn(
  { from, before }: ReportPeriod,
  behavior: SelfStartedBudgetBehavior
) {
  const period = {
    from,
    before: DateTime.min(before, yield* DateTime.now),
  };
  const rows = yield* selfStartedUsageIn(period, behavior);
  const timeZone = (yield* ownerTimeZone(behavior)).pipe(
    Option.getOrElse(() => DateTime.zoneMakeOffset(0))
  );
  const workByEvent = workByEventOf(rows);
  const briefs = yield* briefEventIds();
  const dated = rows.map((row): DatedUsage => ({
    ...row,
    day: DateTime.formatIsoDate(
      DateTime.setZone(DateTime.makeUnsafe(row.recordedAt), timeZone)
    ),
    work: isTaskOfOneWork(row.task)
      ? workOfTask[row.task]
      : (workByEvent.get(row.eventId) ??
        (briefs.has(row.eventId) ? "briefs" : "follow_ups_and_coaching")),
  }));
  const days = countOfLocalDays(period, timeZone);
  const budgetUsd = behavior.selfStartedDailyCostBudgetUsd;
  return {
    days,
    byWork: selfStartedWorkKinds.map((work) => ({
      work,
      ...costOf(
        dated.filter((row) => row.work === work),
        days
      ),
    })),
    all: costOf(dated, days),
    budgetUsd,
    daysAtBudget: usdByDayOf(dated).filter((usd) => usd >= budgetUsd).length,
  } satisfies SelfStartedCost;
});
