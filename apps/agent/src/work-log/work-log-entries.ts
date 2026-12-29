import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
} from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { shortenedTo } from "../approval/approval-summary.ts";
import { backgroundJobs } from "../background-job/background-job-schema.ts";
import type { JobTrust } from "../background-job/job-trust.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { trustOfOwnerWords, workLogEntryOf } from "./work-log-entry.ts";
import { handOverRecordIdsOf } from "./work-log-hand-over.ts";
import type { WorkLogChange } from "./work-log-row-state.ts";
import { workLogEntries } from "./work-log-schema.ts";
import { kindOfEnding, maxEntryTextCharacters } from "./work-log-values.ts";
import type {
  RunEnding,
  WorkLogEntryKind,
  WorkLogSubject,
} from "./work-log-values.ts";

type Database = AgentStorage["Service"]["database"];

export interface WorkLogRun {
  readonly subject: WorkLogSubject;
  readonly runId: string;
  readonly jobId?: string | undefined;
}

export interface WrittenBy {
  readonly run: WorkLogRun;
  readonly eventId: string;
  readonly trust: JobTrust;
  readonly recordIds: readonly string[];
}

export interface WrittenEntry {
  readonly kind: WorkLogEntryKind;
  readonly text: string;
  readonly findingKey?: string | undefined;
}

export interface EndedRun {
  readonly run: WorkLogRun;
  readonly eventId: string;
  readonly ending: RunEnding;
  readonly text?: string | undefined;
  readonly costUsd: number;
  readonly trust: JobTrust;
  readonly recordIds: readonly string[];
}

export interface EntriesBefore {
  readonly subjectId?: string | undefined;
  readonly exceptEndOf?: string | undefined;
  readonly olderThan?: number | undefined;
  readonly limit: number;
}

export const storedKeyOf = (findingKey: string) => findingKey.trim();

export const onOneLine = (text: string) => text.trim().replaceAll(/\s+/gu, " ");

export const trustColumnsOf = (trust: JobTrust) => ({
  trustLevel: trust.trustLevel,
  sourceConnections: trust.sourceConnections,
  ownAccountsRead: trust.ownAccountsRead,
  gotUntrustedFileText: trust.gotUntrustedFileText,
  mayHoldPrivateText: trust.mayHoldPrivateText,
  knowsPrivateText: trust.knowsPrivateText,
});

const isEndOfRun = (runId: string) =>
  and(eq(workLogEntries.runId, runId), isNotNull(workLogEntries.outcome));

export const workLogEntriesOf = (database: Database) => {
  const insert = Effect.fnUntraced(function* insert(
    { run: { subject, runId, jobId }, eventId, trust, recordIds }: WrittenBy,
    columns: Pick<typeof workLogEntries.$inferInsert, "kind"> &
      Partial<
        Pick<
          typeof workLogEntries.$inferInsert,
          "costUsd" | "findingKey" | "isNew" | "outcome" | "text"
        >
      >
  ) {
    const entryId = crypto.randomUUID();
    yield* database.insert(workLogEntries).values({
      ...columns,
      ...trustColumnsOf(trust),
      entryId,
      subjectKind: subject.kind,
      subjectId: subject.id,
      runId,
      jobId: jobId ?? null,
      eventId,
      recordIds,
      recordedAt: DateTime.formatIso(yield* DateTime.now),
    });
    return entryId;
  });

  const findingOf = (
    { subject }: WorkLogRun,
    findingKey: string,
    ofRun: ReturnType<typeof eq>
  ) =>
    database
      .select()
      .from(workLogEntries)
      .where(
        and(
          eq(workLogEntries.subjectId, subject.id),
          eq(workLogEntries.findingKey, findingKey),
          ofRun
        )
      )
      .limit(1)
      .pipe(Effect.map(([row]) => Option.fromNullishOr(row)));

  const addFinding = Effect.fnUntraced(function* addFinding(
    writer: WrittenBy,
    text: string,
    findingKey: string
  ) {
    const { run, eventId, trust, recordIds } = writer;
    const inThisRun = yield* findingOf(
      run,
      findingKey,
      eq(workLogEntries.runId, run.runId)
    );
    if (Option.isSome(inThisRun)) {
      const { entryId, isNew } = inThisRun.value;
      yield* database
        .update(workLogEntries)
        .set({
          ...trustColumnsOf(trust),
          text,
          eventId,
          recordIds,
          correctedAt: null,
        })
        .where(eq(workLogEntries.entryId, entryId));
      return { entryId, isNew: isNew === true };
    }
    const earlier = yield* findingOf(
      run,
      findingKey,
      ne(workLogEntries.runId, run.runId)
    );
    const isNew = Option.isNone(earlier);
    const entryId = yield* insert(writer, {
      kind: "found",
      text,
      findingKey,
      isNew,
    });
    return { entryId, isNew };
  });

  const add = Effect.fnUntraced(function* add(
    writer: WrittenBy,
    { kind, text, findingKey }: WrittenEntry
  ) {
    const line = onOneLine(text);
    if (kind === "found" && findingKey !== undefined) {
      const { entryId, isNew } = yield* addFinding(
        writer,
        line,
        storedKeyOf(findingKey)
      );
      return { entryId, finding: isNew ? ("new" as const) : ("seen" as const) };
    }
    return { entryId: yield* insert(writer, { kind, text: line }) };
  });

  const hasJobOfEarlierRun = ({ subject, runId }: WorkLogRun) =>
    database
      .select({ jobId: backgroundJobs.jobId })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.subjectId, subject.id),
          eq(backgroundJobs.status, "running"),
          ne(backgroundJobs.startEventId, runId)
        )
      )
      .limit(1)
      .pipe(Effect.map((rows) => rows.length > 0));

  const endEntryOf = (runId: string) =>
    database
      .select()
      .from(workLogEntries)
      .where(isEndOfRun(runId))
      .limit(1)
      .pipe(Effect.map(([row]) => Option.fromNullishOr(row)));

  const openRun = Effect.fnUntraced(function* openRun(run: WorkLogRun) {
    if (Option.isSome(yield* endEntryOf(run.runId))) {
      return;
    }
    yield* insert(
      { run, eventId: run.runId, trust: trustOfOwnerWords, recordIds: [] },
      {
        kind: "next",
        outcome: (yield* hasJobOfEarlierRun(run))
          ? "earlier_job_still_ran"
          : "unfinished",
      }
    );
  });

  const endRun = Effect.fnUntraced(function* endRun({
    run,
    eventId,
    ending,
    text,
    costUsd,
    trust,
    recordIds,
  }: EndedRun) {
    const line = shortenedTo(maxEntryTextCharacters, onOneLine(text ?? ""));
    const holdsText = line !== "";
    const writer = {
      run,
      eventId,
      trust: holdsText ? trust : trustOfOwnerWords,
      recordIds: holdsText ? recordIds : [],
    };
    const columns = {
      kind: kindOfEnding[ending],
      text: holdsText ? line : null,
      costUsd,
    };
    const opened = yield* endEntryOf(run.runId);
    if (Option.isNone(opened)) {
      yield* insert(writer, { ...columns, outcome: ending });
      return;
    }
    const { entryId, outcome } = opened.value;
    yield* database
      .update(workLogEntries)
      .set({
        ...columns,
        ...trustColumnsOf(writer.trust),
        outcome: outcome === "earlier_job_still_ran" ? outcome : ending,
        jobId: run.jobId ?? null,
        eventId,
        recordIds: writer.recordIds,
        correctedAt: null,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(eq(workLogEntries.entryId, entryId));
  });

  const newestFirst = ({
    subjectId,
    exceptEndOf,
    olderThan,
    limit,
  }: EntriesBefore) =>
    database
      .select()
      .from(workLogEntries)
      .where(
        and(
          subjectId === undefined
            ? undefined
            : eq(workLogEntries.subjectId, subjectId),
          exceptEndOf === undefined
            ? undefined
            : or(
                ne(workLogEntries.runId, exceptEndOf),
                isNull(workLogEntries.outcome)
              ),
          olderThan === undefined
            ? undefined
            : lt(workLogEntries.sequence, olderThan)
        )
      )
      .orderBy(desc(workLogEntries.sequence))
      .limit(limit)
      .pipe(Effect.map((rows) => rows.map(workLogEntryOf)));

  const newestEndsOf = (subjectId: string, limit: number) =>
    database
      .select()
      .from(workLogEntries)
      .where(
        and(
          eq(workLogEntries.subjectId, subjectId),
          isNotNull(workLogEntries.outcome)
        )
      )
      .orderBy(desc(workLogEntries.sequence))
      .limit(limit)
      .pipe(Effect.map((rows) => rows.map(workLogEntryOf)));

  const newestOfKinds = (
    subjectId: string,
    kinds: readonly WorkLogEntryKind[],
    limit: number
  ) =>
    database
      .select()
      .from(workLogEntries)
      .where(
        and(
          eq(workLogEntries.subjectId, subjectId),
          inArray(workLogEntries.kind, [...kinds])
        )
      )
      .orderBy(desc(workLogEntries.sequence))
      .limit(limit)
      .pipe(Effect.map((rows) => rows.map(workLogEntryOf)));

  const byIds = (entryIds: readonly string[]) =>
    database
      .select()
      .from(workLogEntries)
      .where(inArray(workLogEntries.entryId, [...entryIds]))
      .orderBy(desc(workLogEntries.sequence))
      .pipe(Effect.map((rows) => rows.map(workLogEntryOf)));

  const texts = database
    .select({
      entryId: workLogEntries.entryId,
      text: workLogEntries.text,
    })
    .from(workLogEntries);

  const rowsOf = (entryIds: readonly string[]) =>
    database
      .select()
      .from(workLogEntries)
      .where(inArray(workLogEntries.entryId, [...entryIds]))
      .orderBy(workLogEntries.sequence);

  const correct = Effect.fnUntraced(function* correct(
    entryId: string,
    ownerWords: string
  ) {
    const earlier = yield* rowsOf([entryId]);
    const correctedAt = DateTime.formatIso(yield* DateTime.now);
    yield* database
      .update(workLogEntries)
      .set({
        ...trustColumnsOf(trustOfOwnerWords),
        text: onOneLine(ownerWords),
        correctedAt,
      })
      .where(eq(workLogEntries.entryId, entryId));
    return { earlier, correctedAt } satisfies WorkLogChange;
  });

  const remove = (entryIds: readonly string[]) =>
    database.transaction(() =>
      Effect.gen(function* removeEffect() {
        const earlier = yield* rowsOf(entryIds);
        for (const { entryId } of earlier) {
          yield* handOverRecordIdsOf(database, entryId);
          yield* database
            .delete(workLogEntries)
            .where(eq(workLogEntries.entryId, entryId));
        }
        return { earlier } satisfies WorkLogChange;
      })
    );

  const isUnchangedSince = ({ earlier, correctedAt }: WorkLogChange) =>
    rowsOf(earlier.map(({ entryId }) => entryId)).pipe(
      Effect.map((rows) =>
        correctedAt === undefined
          ? rows.length === 0
          : rows.length === earlier.length &&
            rows.every((row) => row.correctedAt === correctedAt)
      )
    );

  const restoreIfUnchanged = (change: WorkLogChange) =>
    database.transaction(() =>
      Effect.gen(function* restoreIfUnchangedEffect() {
        if (!(yield* isUnchangedSince(change))) {
          return false;
        }
        yield* remove(change.earlier.map(({ entryId }) => entryId));
        yield* Effect.forEach(
          change.earlier,
          (row) => database.insert(workLogEntries).values(row),
          { discard: true }
        );
        return true;
      })
    );

  return {
    add,
    openRun,
    endRun,
    newestFirst,
    newestEndsOf,
    newestOfKinds,
    byIds,
    texts,
    correct,
    remove,
    isUnchangedSince,
    restoreIfUnchanged,
  };
};
