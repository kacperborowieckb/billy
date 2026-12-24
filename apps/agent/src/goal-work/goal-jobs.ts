import { eq, max, sql } from "drizzle-orm";
import { Effect } from "effect";

import { backgroundJobs } from "../background-job/background-job-schema.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";

export interface JobsOfGoal {
  readonly lastStartedAt: string;
  readonly isRunning: boolean;
}

export type JobsByGoal = ReadonlyMap<string, JobsOfGoal>;

export const jobsByGoalIn = (database: AgentStorage["Service"]["database"]) =>
  database
    .select({
      goalPlanId: backgroundJobs.subjectId,
      lastStartedAt: max(backgroundJobs.startedAt),
      running: sql<number>`max(${backgroundJobs.status} = 'running')`,
    })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.origin, "goal_plan"))
    .groupBy(backgroundJobs.subjectId)
    .pipe(
      Effect.map(
        (rows): JobsByGoal =>
          new Map(
            rows.flatMap(({ goalPlanId, lastStartedAt, running }) =>
              goalPlanId === null || lastStartedAt === null
                ? []
                : [[goalPlanId, { lastStartedAt, isRunning: running === 1 }]]
            )
          )
      )
    );

export const oldestJobFirst = <Goal extends { readonly goalPlanId: string }>(
  goals: readonly Goal[],
  jobs: JobsByGoal
): readonly Goal[] => {
  const lastStartOf = ({ goalPlanId }: Goal) =>
    jobs.get(goalPlanId)?.lastStartedAt ?? "";
  return goals.toSorted((left, right) =>
    lastStartOf(left).localeCompare(lastStartOf(right))
  );
};
