import { and, eq, inArray } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { encodeConnections } from "../background-job/background-job-row.ts";
import { backgroundJobs } from "../background-job/background-job-schema.ts";
import { atStep, endedContent } from "../background-job/job-rows.ts";
import {
  decodeStartContext,
  encodeStartContext,
} from "../background-job/job-start-context.ts";
import { jobTurnEventIdsUpTo } from "../background-job/job-turn-event-id.ts";
import type { SelfStartedKind } from "../goal-lesson/goal-lesson-values.ts";
import { goalPlans } from "../goal-plan/goal-plan-schema.ts";
import type { GoalResearchNote } from "../goal-plan/goal-plan-values.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { kindOfGoalWork } from "./goal-work.ts";
import type { GoalWork } from "./goal-work.ts";

type Database = AgentStorage["Service"]["database"];

export interface NewGoalJob {
  readonly goalPlanId: string;
  readonly goal: string;
  readonly work: GoalWork;
}

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

export const insertGoalJob = Effect.fnUntraced(function* insertGoalJob(
  database: Database,
  {
    ownerId,
    startEventId,
    job: { goalPlanId, goal, work },
  }: {
    readonly ownerId: OwnerId;
    readonly startEventId: string;
    readonly job: NewGoalJob;
  }
) {
  const jobId = crypto.randomUUID();
  yield* database.insert(backgroundJobs).values({
    jobId,
    ownerId,
    origin: "goal_plan",
    status: "running",
    workflowInstanceId: jobId,
    startEventId,
    goalPlanId,
    startContext: encodeStartContext({
      goal,
      forwards: [],
      fileIds: [],
      goalWork: work,
    }),
    trustLevel: "owner",
    sourceConnections: encodeConnections([]),
    ownAccountsRead: encodeConnections([]),
    gotUntrustedFileText: false,
    notepad: null,
    stepsDone: 0,
    startedAt: yield* nowIso,
  });
});

export const goalJobsNotBegun = (database: Database, startEventId: string) =>
  database
    .select({ jobId: backgroundJobs.jobId })
    .from(backgroundJobs)
    .where(
      and(
        eq(backgroundJobs.startEventId, startEventId),
        eq(backgroundJobs.origin, "goal_plan"),
        eq(backgroundJobs.status, "running"),
        eq(backgroundJobs.stepsDone, 0)
      )
    )
    .pipe(Effect.map((rows) => rows.map(({ jobId }) => jobId)));

export const stopGoalJobsOf = Effect.fnUntraced(function* stopGoalJobsOf(
  database: Database,
  goalPlanId: string
) {
  yield* database
    .update(backgroundJobs)
    .set({ ...endedContent, status: "stopped", endedAt: yield* nowIso })
    .where(
      and(
        eq(backgroundJobs.goalPlanId, goalPlanId),
        eq(backgroundJobs.status, "running")
      )
    );
});

const kindOfStoredJob = (startContext: string) => {
  const { goalWork } = decodeStartContext(startContext);
  return goalWork === undefined ? undefined : kindOfGoalWork(goalWork);
};

export const stopGoalJobsOfKinds = Effect.fnUntraced(
  function* stopGoalJobsOfKinds(
    database: Database,
    goalPlanId: string,
    kinds: readonly SelfStartedKind[]
  ) {
    const running = yield* database
      .select({
        jobId: backgroundJobs.jobId,
        startContext: backgroundJobs.startContext,
      })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.goalPlanId, goalPlanId),
          eq(backgroundJobs.status, "running")
        )
      );
    const stopped = running.filter(
      ({ startContext }) =>
        startContext !== null &&
        kinds.some((kind) => kind === kindOfStoredJob(startContext))
    );
    yield* database
      .update(backgroundJobs)
      .set({ ...endedContent, status: "stopped", endedAt: yield* nowIso })
      .where(
        inArray(
          backgroundJobs.jobId,
          stopped.map(({ jobId }) => jobId)
        )
      );
  }
);

export const markGoalJobDone = Effect.fnUntraced(function* markGoalJobDone(
  database: Database,
  jobId: string,
  stepNumber: number
) {
  const ended = yield* database
    .update(backgroundJobs)
    .set({
      ...endedContent,
      status: "done",
      stepsDone: stepNumber,
      endedAt: yield* nowIso,
    })
    .where(atStep(jobId, stepNumber))
    .returning({ jobId: backgroundJobs.jobId });
  return ended.length > 0;
});

export const markGoalJobFailed = Effect.fnUntraced(function* markGoalJobFailed(
  database: Database,
  jobId: string
) {
  const [failed] = yield* database
    .update(backgroundJobs)
    .set({ ...endedContent, status: "failed", endedAt: yield* nowIso })
    .where(
      and(eq(backgroundJobs.jobId, jobId), eq(backgroundJobs.status, "running"))
    )
    .returning({ goalPlanId: backgroundJobs.goalPlanId });
  return Option.fromNullishOr(failed?.goalPlanId);
});

export const keepResearchNote = Effect.fnUntraced(function* keepResearchNote(
  database: Database,
  goalPlanId: string,
  researchNote: GoalResearchNote | null
) {
  yield* database
    .update(goalPlans)
    .set({
      researchNote,
      researchNotedAt: researchNote === null ? null : yield* nowIso,
    })
    .where(eq(goalPlans.goalPlanId, goalPlanId));
});

export const keepFailedResearchNote = Effect.fnUntraced(
  function* keepFailedResearchNote(database: Database, goalPlanId: string) {
    const [plan] = yield* database
      .select({ researchNote: goalPlans.researchNote })
      .from(goalPlans)
      .where(eq(goalPlans.goalPlanId, goalPlanId));
    yield* keepResearchNote(
      database,
      goalPlanId,
      plan?.researchNote === "retry" ? "failed" : "retry"
    );
  }
);

export const forgetGoalJobs = Effect.fnUntraced(function* forgetGoalJobs(
  database: Database,
  forgetId: string,
  goalPlanIds: readonly string[]
) {
  if (goalPlanIds.length === 0) {
    return [];
  }
  const forgotten = yield* database
    .update(backgroundJobs)
    .set({ ...endedContent, status: "forgotten", forgetId })
    .where(inArray(backgroundJobs.goalPlanId, [...goalPlanIds]))
    .returning({
      jobId: backgroundJobs.jobId,
      stepsDone: backgroundJobs.stepsDone,
    });
  return forgotten.flatMap(({ jobId, stepsDone }) =>
    jobTurnEventIdsUpTo(jobId, stepsDone + 1)
  );
});
