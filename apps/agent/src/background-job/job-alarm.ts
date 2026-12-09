import { and, eq, isNotNull, isNull, ne, or } from "drizzle-orm";
import { DateTime, Duration, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { earliestOf } from "../schedule/outcome-alarm-queries.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";

export const jobRetryMinutes = 5;

type Database = AgentStorage["Service"]["database"];

const retryMillis = Duration.toMillis(Duration.minutes(jobRetryMinutes));

export const instanceDeleteDueAt = (
  endedAt: DateTime.Utc,
  delayMillis: number
) => DateTime.add(endedAt, { milliseconds: delayMillis });

const nextDeleteAttempt = (
  endedAt: DateTime.Utc,
  delayMillis: number,
  now: DateTime.Utc
) => {
  const firstAt = instanceDeleteDueAt(endedAt, delayMillis);
  const late = DateTime.toEpochMillis(now) - DateTime.toEpochMillis(firstAt);
  if (late < 0) {
    return firstAt;
  }
  const attempts = Math.floor(late / retryMillis) + 1;
  return DateTime.add(firstAt, { milliseconds: attempts * retryMillis });
};

export const backgroundJobAlarmAt = Effect.fnUntraced(
  function* backgroundJobAlarmAt(
    database: Database,
    deleteDelayMillis: number
  ) {
    const now = yield* DateTime.now;
    const waiting = yield* database
      .select({ sendAt: backgroundJobMessages.sendAt })
      .from(backgroundJobMessages)
      .where(
        or(
          eq(backgroundJobMessages.state, "waiting"),
          isNotNull(backgroundJobMessages.approvalsEventId)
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
    return earliestOf([
      ...waiting.map(({ sendAt }) => DateTime.make(sendAt)),
      ...undeleted.map(({ endedAt }) =>
        Option.fromNullishOr(endedAt).pipe(
          Option.flatMap((ended) => DateTime.make(ended)),
          Option.map((ended) =>
            nextDeleteAttempt(ended, deleteDelayMillis, now)
          )
        )
      ),
    ]);
  }
);
