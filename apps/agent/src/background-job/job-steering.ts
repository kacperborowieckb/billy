import { asc, eq } from "drizzle-orm";
import type { EffectSQLiteDoDatabase } from "drizzle-orm/effect-sqlite-do";
import { DateTime, Effect } from "effect";

import {
  backgroundJobs,
  backgroundJobSteering,
} from "./background-job-schema.ts";
import { endOpenWait } from "./job-waits.ts";

export interface JobSteering {
  readonly eventId: string;
  readonly text: string;
}

export type JobSteeringOutcome =
  | "Steered"
  | "Ended"
  | "NotFound"
  | "StartedByBilly";

export const jobSteeringStore = (database: EffectSQLiteDoDatabase) => {
  const steer = (jobId: string, { eventId, text }: JobSteering) =>
    database.transaction(() =>
      Effect.gen(function* steerEffect() {
        const [job] = yield* database
          .select({
            status: backgroundJobs.status,
            origin: backgroundJobs.origin,
          })
          .from(backgroundJobs)
          .where(eq(backgroundJobs.jobId, jobId));
        if (job === undefined) {
          return "NotFound" satisfies JobSteeringOutcome;
        }
        if (job.origin === "goal_plan") {
          return "StartedByBilly" satisfies JobSteeringOutcome;
        }
        if (job.status !== "running") {
          return "Ended" satisfies JobSteeringOutcome;
        }
        yield* database
          .insert(backgroundJobSteering)
          .values({
            jobId,
            eventId,
            text,
            receivedAt: DateTime.formatIso(yield* DateTime.now),
          })
          .onConflictDoNothing();
        yield* endOpenWait(database, jobId, "steering");
        return "Steered" satisfies JobSteeringOutcome;
      })
    );

  const ofJob = (jobId: string) =>
    database
      .select({ text: backgroundJobSteering.text })
      .from(backgroundJobSteering)
      .where(eq(backgroundJobSteering.jobId, jobId))
      .orderBy(
        asc(backgroundJobSteering.receivedAt),
        asc(backgroundJobSteering.eventId)
      )
      .pipe(Effect.map((rows) => rows.map(({ text }) => text)));

  const deleteOfJob = (jobId: string) =>
    database
      .delete(backgroundJobSteering)
      .where(eq(backgroundJobSteering.jobId, jobId));

  return { steer, ofJob, deleteOfJob };
};
