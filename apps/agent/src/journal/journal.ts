import { and, asc, desc, eq, gte, like, lt } from "drizzle-orm";
import { Context, Effect, Layer, Schema } from "effect";

import { jobTurnEventIdPrefixOf } from "../background-job/job-turn-event-id.ts";
import { storedContactDetailMask } from "../contact-details/contact-detail-mask.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { journalEntries } from "../personal-agent/storage-schema.ts";
import { journalRecordWithChangedContent } from "./journal-content.ts";
import { JournalRecordSchema } from "./journal-record.ts";
import type { JournalRecord } from "./journal-record.ts";

export { JournalRecordSchema, RestartRecordSchema } from "./journal-record.ts";
export type { JournalRecord } from "./journal-record.ts";

export interface JournalEntry {
  readonly sequence: number;
  readonly ownerId: OwnerId;
  readonly recordedAt: string;
  readonly record: JournalRecord;
}

export const answeringTurnEventIdOf = (entries: readonly JournalEntry[]) => {
  const link = entries.find((entry) => entry.record._tag === "AnsweredByTurn");
  return link?.record._tag === "AnsweredByTurn"
    ? link.record.turnEventId
    : undefined;
};

export const isRestartRecord = (record: JournalRecord) =>
  record._tag === "EventReceived" && record.restart !== undefined;

export const restartCountOf = (entries: readonly JournalEntry[]) =>
  entries.filter((entry) => isRestartRecord(entry.record)).length;

const RecordJsonSchema = Schema.fromJsonString(JournalRecordSchema);

const encodeRecord = Schema.encodeUnknownSync(RecordJsonSchema);

const decodeRecord = Schema.decodeUnknownSync(RecordJsonSchema);

const toJournalEntry = (
  row: typeof journalEntries.$inferSelect
): JournalEntry => ({
  sequence: row.sequence,
  ownerId: row.ownerId,
  recordedAt: row.recordedAt,
  record: decodeRecord(row.record),
});

const makeJournal = (ownerId: OwnerId) =>
  Effect.gen(function* makeJournalEffect() {
    const { database } = yield* AgentStorage;

    const append = Effect.fnUntraced(function* append(record: JournalRecord) {
      const mask = yield* storedContactDetailMask(database);
      yield* database.insert(journalEntries).values({
        ownerId,
        recordedAt: new Date().toISOString(),
        kind: record._tag,
        eventId: record.eventId,
        record: encodeRecord(
          mask === undefined
            ? record
            : journalRecordWithChangedContent(record, mask)
        ),
      });
    });

    const read = database
      .select()
      .from(journalEntries)
      .orderBy(asc(journalEntries.sequence))
      .pipe(Effect.map((rows) => rows.map(toJournalEntry)));

    const readForEvent = (eventId: string) =>
      database
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.eventId, eventId))
        .orderBy(asc(journalEntries.sequence))
        .pipe(Effect.map((rows) => rows.map(toJournalEntry)));

    const readForJob = (jobId: string) =>
      database
        .select()
        .from(journalEntries)
        .where(
          like(journalEntries.eventId, `${jobTurnEventIdPrefixOf(jobId)}%`)
        )
        .orderBy(asc(journalEntries.sequence))
        .pipe(Effect.map((rows) => rows.map(toJournalEntry)));

    const hasEntryOfKind = (kind: JournalRecord["_tag"]) =>
      database
        .select({ sequence: journalEntries.sequence })
        .from(journalEntries)
        .where(eq(journalEntries.kind, kind))
        .limit(1)
        .pipe(Effect.map((rows) => rows.length > 0));

    const readOfKind = (kind: JournalRecord["_tag"]) =>
      database
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.kind, kind))
        .orderBy(asc(journalEntries.sequence))
        .pipe(Effect.map((rows) => rows.map(toJournalEntry)));

    const readNewestOfKind = ({
      kind,
      since,
      limit,
    }: {
      readonly kind: JournalRecord["_tag"];
      readonly since: string | undefined;
      readonly limit: number;
    }) =>
      database
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.kind, kind),
            since === undefined
              ? undefined
              : gte(journalEntries.recordedAt, since)
          )
        )
        .orderBy(desc(journalEntries.sequence))
        .limit(limit)
        .pipe(Effect.map((rows) => rows.map(toJournalEntry)));

    const readRecordedBetween = ({
      from,
      before,
    }: {
      readonly from: string | undefined;
      readonly before: string | undefined;
    }) =>
      database
        .select()
        .from(journalEntries)
        .where(
          and(
            from === undefined
              ? undefined
              : gte(journalEntries.recordedAt, from),
            before === undefined
              ? undefined
              : lt(journalEntries.recordedAt, before)
          )
        )
        .orderBy(asc(journalEntries.sequence))
        .pipe(Effect.map((rows) => rows.map(toJournalEntry)));

    const eventIdsAnsweredByTurn = (turnEventId: string) =>
      readOfKind("AnsweredByTurn").pipe(
        Effect.map((entries) =>
          entries.flatMap(({ record }) =>
            record._tag === "AnsweredByTurn" &&
            record.turnEventId === turnEventId
              ? [record.eventId]
              : []
          )
        )
      );

    return {
      ownerId,
      append,
      read,
      readForEvent,
      readForJob,
      hasEntryOfKind,
      readOfKind,
      readNewestOfKind,
      readRecordedBetween,
      eventIdsAnsweredByTurn,
    };
  });

export class Journal extends Context.Service<
  Journal,
  Effect.Success<ReturnType<typeof makeJournal>>
>()("Journal") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(Journal, makeJournal(ownerId));
}
