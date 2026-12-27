import { and, eq, gt, isNotNull, isNull, ne, or } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { earliestOf } from "../schedule/outcome-alarm-queries.ts";
import {
  backgroundJobMessages,
  backgroundJobParts,
  backgroundJobs,
} from "./background-job-schema.ts";
import { outsideHeldJobsIn } from "./held-job-messages.ts";
import { formCodeAlarmsAt } from "./job-form-codes.ts";
import { jobWaitAlarmsAt } from "./job-waits.ts";

export const jobRetryMinutes = 5;

type Database = AgentStorage["Service"]["database"];

export const instanceDeleteDueAt = (
  endedAt: DateTime.Utc,
  delayMillis: number
) => DateTime.add(endedAt, { milliseconds: delayMillis });

const notBefore = (
  dueAt: DateTime.Utc,
  retryNotBefore: Option.Option<DateTime.Utc>
) =>
  Option.match(retryNotBefore, {
    onNone: () => dueAt,
    onSome: (retryAt) => DateTime.max(dueAt, retryAt),
  });

export const backgroundJobAlarmAt = Effect.fnUntraced(
  function* backgroundJobAlarmAt(
    database: Database,
    deleteDelayMillis: number,
    retryNotBefore: Option.Option<DateTime.Utc>
  ) {
    const waiting = yield* database
      .select({ sendAt: backgroundJobMessages.sendAt })
      .from(backgroundJobMessages)
      .where(
        and(
          or(
            eq(backgroundJobMessages.state, "waiting"),
            isNotNull(backgroundJobMessages.approvalsEventId),
            gt(backgroundJobMessages.itemsSent, 0)
          ),
          yield* outsideHeldJobsIn(database)
        )
      );
    const undeleted = yield* database
      .select({ endedAt: backgroundJobs.endedAt })
      .from(backgroundJobs)
      .where(
        and(
          ne(backgroundJobs.status, "running"),
          ne(backgroundJobs.status, "forgotten"),
          isNull(backgroundJobs.instanceDeletedAt)
        )
      );
    const partsToStart = yield* database
      .select({ runnerDueAt: backgroundJobParts.runnerDueAt })
      .from(backgroundJobParts)
      .where(isNotNull(backgroundJobParts.runnerDueAt));
    return earliestOf([
      ...(yield* jobWaitAlarmsAt(database)),
      ...(yield* formCodeAlarmsAt(database)),
      ...partsToStart.map(({ runnerDueAt }) =>
        Option.fromNullishOr(runnerDueAt).pipe(
          Option.flatMap((dueAt) => DateTime.make(dueAt))
        )
      ),
      ...waiting.map(({ sendAt }) => DateTime.make(sendAt)),
      ...undeleted.map(({ endedAt }) =>
        Option.fromNullishOr(endedAt).pipe(
          Option.flatMap((ended) => DateTime.make(ended)),
          Option.map((ended) =>
            notBefore(
              instanceDeleteDueAt(ended, deleteDelayMillis),
              retryNotBefore
            )
          )
        )
      ),
    ]);
  }
);
