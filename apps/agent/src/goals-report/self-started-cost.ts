import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { backgroundJobs } from "../background-job/background-job-schema.ts";
import { jobIdOfTurnEventId } from "../background-job/job-turn-event-id.ts";
import { Journal } from "../journal/journal.ts";
import { selfStartedUsageIn } from "../model-gateway/self-started-usage.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { SelfStartedBudgetBehavior } from "../personal-agent/self-started-budget.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { selfStartedWorkKinds } from "./goals-report-schema.ts";
import type {
  SelfStartedCost,
  SelfStartedWork,
} from "./goals-report-schema.ts";
import { daysIn, periodUntil } from "./report-period.ts";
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

const goalJobIds = Effect.fnUntraced(function* goalJobIds() {
  const { database } = yield* AgentStorage;
  const rows = yield* database
    .select({ jobId: backgroundJobs.jobId })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.origin, "goal_plan"));
  return new Set(rows.map(({ jobId }) => jobId));
});

const workByEventOf = (
  rows: readonly UsageRow[]
): ReadonlyMap<string | null, SelfStartedWork> =>
  new Map(
    rows.flatMap(({ task, eventId }) =>
      isTaskOfOneWork(task) ? [[eventId, workOfTask[task]] as const] : []
    )
  );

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
  measured: ReportPeriod,
  behavior: SelfStartedBudgetBehavior
) {
  const period = periodUntil(measured, yield* DateTime.now);
  const rows = yield* selfStartedUsageIn(period, behavior);
  const timeZone = (yield* ownerTimeZone(behavior)).pipe(
    Option.getOrElse(() => DateTime.zoneMakeOffset(0))
  );
  const workByEvent = workByEventOf(rows);
  const briefs = yield* briefEventIds();
  const goalJobs = yield* goalJobIds();
  const workOf = ({ task, eventId }: UsageRow): SelfStartedWork => {
    if (eventId !== null && goalJobs.has(jobIdOfTurnEventId(eventId))) {
      return "goal_jobs";
    }
    return isTaskOfOneWork(task)
      ? workOfTask[task]
      : (workByEvent.get(eventId) ??
          (briefs.has(eventId) ? "briefs" : "follow_ups_and_coaching"));
  };
  const dated = rows.map((row): DatedUsage => ({
    ...row,
    day: DateTime.formatIsoDate(
      DateTime.setZone(DateTime.makeUnsafe(row.recordedAt), timeZone)
    ),
    work: workOf(row),
  }));
  const days = daysIn(period);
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
