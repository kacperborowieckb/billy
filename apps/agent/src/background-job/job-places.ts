import { and, asc, count, eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import { originsOfOwnJobs } from "./background-job-values.ts";
import type { JobOrigin, OriginOfOwnJob } from "./background-job-values.ts";
import { isRunningOutsideWait } from "./job-wait-conditions.ts";
import { SubjectHasRunningJob } from "./subject-has-running-job.ts";
import { TooManyRunningJobs } from "./too-many-running-jobs.ts";

type Database = AgentStorage["Service"]["database"];

interface ChatPlace {
  readonly origin: "owner_message";
  readonly subjectId?: string;
  readonly maxRunningJobs: number;
}

interface OwnPlace {
  readonly origin: OriginOfOwnJob;
  readonly subjectId: string;
  readonly maxRunningJobs: number;
}

export type JobPlace = ChatPlace | OwnPlace;

const isFrom = (origins: readonly JobOrigin[]) =>
  inArray(backgroundJobs.origin, [...origins]);

const needsPlace = (origins: readonly JobOrigin[]) =>
  and(isRunningOutsideWait, isFrom(origins));

export const jobPlacesOf = (database: Database) => {
  const countThatNeedPlace = (origins: readonly JobOrigin[]) =>
    database
      .select({ running: count() })
      .from(backgroundJobs)
      .where(needsPlace(origins))
      .pipe(Effect.map(([counted]) => counted?.running ?? 0));

  const hasRunningJob = (origin: JobOrigin, subjectId: string) =>
    database
      .select({ jobId: backgroundJobs.jobId })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.status, "running"),
          isFrom([origin]),
          eq(backgroundJobs.subjectId, subjectId)
        )
      )
      .limit(1)
      .pipe(Effect.map((rows) => rows.length > 0));

  const takeChatPlace = Effect.fnUntraced(function* takeChatPlace({
    origin,
    subjectId,
    maxRunningJobs,
  }: ChatPlace) {
    if (subjectId !== undefined && (yield* hasRunningJob(origin, subjectId))) {
      return yield* new SubjectHasRunningJob({ subjectId });
    }
    if ((yield* countThatNeedPlace([origin])) >= maxRunningJobs) {
      return yield* new TooManyRunningJobs({ maxRunningJobs });
    }
    return { origin, subjectId: subjectId ?? null, waitsForPlace: false };
  });

  const takeOwnPlace = Effect.fnUntraced(function* takeOwnPlace(
    place: OwnPlace
  ) {
    const { origin, subjectId, maxRunningJobs } = place;
    if (yield* hasRunningJob(origin, subjectId)) {
      return yield* new SubjectHasRunningJob({ subjectId });
    }
    const running = yield* countThatNeedPlace(originsOfOwnJobs);
    return { origin, subjectId, waitsForPlace: running >= maxRunningJobs };
  });

  const take = Effect.fnUntraced(function* take(place: JobPlace) {
    return place.origin === "owner_message"
      ? yield* takeChatPlace(place)
      : yield* takeOwnPlace(place);
  });

  const giveFree = (origins: readonly JobOrigin[], maxRunningJobs: number) =>
    database.transaction(() =>
      Effect.gen(function* giveFreeEffect() {
        const running = yield* database
          .select({
            jobId: backgroundJobs.jobId,
            waitsForPlace: backgroundJobs.waitsForPlace,
          })
          .from(backgroundJobs)
          .where(needsPlace(origins))
          .orderBy(asc(backgroundJobs.startedAt), asc(backgroundJobs.jobId));
        const waiting = running.filter(({ waitsForPlace }) => waitsForPlace);
        const freePlaces = maxRunningJobs - (running.length - waiting.length);
        const next = waiting
          .slice(0, Math.max(0, freePlaces))
          .map(({ jobId }) => jobId);
        if (next.length > 0) {
          yield* database
            .update(backgroundJobs)
            .set({ waitsForPlace: false })
            .where(inArray(backgroundJobs.jobId, next));
        }
        return next;
      })
    );

  const ofStartEvent = (startEventId: string) =>
    database
      .select({ jobId: backgroundJobs.jobId, status: backgroundJobs.status })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.startEventId, startEventId),
          inArray(backgroundJobs.origin, [...originsOfOwnJobs])
        )
      )
      .limit(1)
      .pipe(Effect.map(([job]) => Option.fromNullishOr(job)));

  return { take, giveFree, ofStartEvent };
};
