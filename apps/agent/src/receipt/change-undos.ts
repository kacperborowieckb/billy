import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  sql,
} from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import { isTappedCallId } from "../approval/proposal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { journalEntries } from "../personal-agent/storage-schema.ts";
import { turnProgress } from "../personal-agent/turn-progress-schema.ts";
import { changesWithoutUndo, receiptUndos } from "./receipt-undo-schema.ts";
import { UndoInverseJsonSchema } from "./undo-inverse.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export const nightReviewUndoCallId = "night-review";

export const receiptItemIdOf = (sequence: number) => `u${sequence}`;

const ItemIdSchema = Schema.TemplateLiteralParser([
  "u",
  Schema.NumberFromString,
]);

const decodeItemId = Schema.decodeUnknownOption(ItemIdSchema);

export const sequenceOfReceiptItemId = (itemId: string) =>
  decodeItemId(itemId.trim()).pipe(Option.map(([, sequence]) => sequence));

export interface UndoableItem {
  readonly itemId: string;
  readonly ownerLine: string;
}

export interface RecordedUndo extends UndoableItem {
  readonly itemSequence: number;
  readonly inverse: UndoInverse;
  readonly undone: boolean;
  readonly offered: boolean;
  readonly eventId: string;
  readonly recordedAt: string;
}

export interface PageRequest {
  readonly limit: number;
  readonly offset: number;
}

export interface UndoRecordRequest {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly inverse: UndoInverse;
}

export interface ListedCall {
  readonly callId: string;
  readonly ownerLine: string;
  readonly change: string;
}

const encodeInverse = Schema.encodeSync(UndoInverseJsonSchema);
const decodeInverse = Schema.decodeUnknownSync(UndoInverseJsonSchema);

type Database = AgentStorage["Service"]["database"];

const timeOfCall = Effect.fnUntraced(function* timeOfCall(
  database: Database,
  eventId: string,
  callId: string
) {
  const [step] = yield* database
    .select({ recordedAt: turnProgress.recordedAt })
    .from(turnProgress)
    .where(
      and(
        eq(turnProgress.eventId, eventId),
        sql`instr(${turnProgress.message}, ${JSON.stringify(callId)}) > 0`
      )
    )
    .orderBy(desc(turnProgress.sequence))
    .limit(1);
  return step?.recordedAt ?? DateTime.formatIso(yield* DateTime.now);
});

const isSameCall = (
  table: typeof receiptUndos | typeof changesWithoutUndo,
  eventId: string,
  callId: string
) =>
  isTappedCallId(callId)
    ? eq(table.toolCallId, callId)
    : and(eq(table.eventId, eventId), eq(table.toolCallId, callId));

const listCall = Effect.fnUntraced(function* listCall(
  database: Database,
  eventId: string,
  { callId, ownerLine, change }: ListedCall
) {
  const withUndo = yield* database
    .update(receiptUndos)
    .set({ listed: true, ownerLine })
    .where(isSameCall(receiptUndos, eventId, callId))
    .returning({ sequence: receiptUndos.sequence });
  if (withUndo.length > 0) {
    return;
  }
  const listedBefore = yield* database
    .update(changesWithoutUndo)
    .set({ change })
    .where(isSameCall(changesWithoutUndo, eventId, callId))
    .returning({ sequence: changesWithoutUndo.sequence });
  if (listedBefore.length > 0) {
    return;
  }
  yield* database.insert(changesWithoutUndo).values({
    eventId,
    toolCallId: callId,
    change,
    recordedAt: yield* timeOfCall(database, eventId, callId),
  });
});

export const listReceiptCalls = Effect.fnUntraced(function* listReceiptCalls(
  database: Database,
  eventId: string,
  calls: readonly ListedCall[]
) {
  yield* database
    .update(receiptUndos)
    .set({ listed: false, ownerLine: null })
    .where(eq(receiptUndos.eventId, eventId));
  yield* database.delete(changesWithoutUndo).where(
    and(
      eq(changesWithoutUndo.eventId, eventId),
      notInArray(
        changesWithoutUndo.toolCallId,
        calls.map(({ callId }) => callId)
      )
    )
  );
  yield* Effect.forEach(calls, (call) => listCall(database, eventId, call), {
    discard: true,
  });
});

const toItem = ({
  sequence,
  ownerLine,
}: typeof receiptUndos.$inferSelect): UndoableItem => ({
  itemId: receiptItemIdOf(sequence),
  ownerLine: ownerLine ?? "",
});

export const toRecorded = (
  row: typeof receiptUndos.$inferSelect
): RecordedUndo => ({
  ...toItem(row),
  itemSequence: row.sequence,
  inverse: decodeInverse(row.inverse),
  undone: row.undoneAt !== null,
  offered: row.listed || row.toolCallId === nightReviewUndoCallId,
  eventId: row.eventId,
  recordedAt: row.recordedAt,
});

const makeChangeUndos = Effect.gen(function* makeChangeUndosEffect() {
  const { database } = yield* AgentStorage;

  const record = Effect.fnUntraced(function* record({
    eventId,
    toolCallId,
    inverse,
  }: UndoRecordRequest) {
    yield* database
      .insert(receiptUndos)
      .values({
        eventId,
        toolCallId,
        inverse: encodeInverse(inverse),
        recordedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing();
  });

  const stillUndoable = and(
    eq(receiptUndos.listed, true),
    isNull(receiptUndos.undoneAt)
  );

  const undoablePage = ({ limit, offset }: PageRequest) =>
    database
      .select()
      .from(receiptUndos)
      .where(stillUndoable)
      .orderBy(desc(receiptUndos.sequence))
      .limit(limit)
      .offset(offset)
      .pipe(Effect.map((rows) => rows.map(toRecorded)));

  const changesOfReplyTo = Effect.fnUntraced(function* changesOfReplyTo(
    channelMessageId: string
  ) {
    const sent = yield* database
      .select({ eventId: journalEntries.eventId })
      .from(journalEntries)
      .where(
        and(
          eq(journalEntries.kind, "ReplySent"),
          sql`json_extract(${journalEntries.record}, '$.channelMessageId') = ${channelMessageId}`
        )
      );
    if (sent.length === 0) {
      return [];
    }
    const rows = yield* database
      .select()
      .from(receiptUndos)
      .where(
        and(
          eq(receiptUndos.listed, true),
          inArray(
            receiptUndos.eventId,
            sent.map(({ eventId }) => eventId)
          )
        )
      )
      .orderBy(desc(receiptUndos.sequence));
    return rows.map(toRecorded);
  });

  const everyUndone = database
    .select()
    .from(receiptUndos)
    .where(isNotNull(receiptUndos.undoneAt))
    .orderBy(desc(receiptUndos.undoneAt), desc(receiptUndos.sequence))
    .pipe(Effect.map((rows) => rows.map(toRecorded)));

  const openItemsOfCalls = (eventId: string, callIds: readonly string[]) =>
    database
      .select()
      .from(receiptUndos)
      .where(
        and(
          stillUndoable,
          eq(receiptUndos.eventId, eventId),
          inArray(receiptUndos.toolCallId, [...callIds])
        )
      )
      .pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.map((row) => [row.toolCallId, receiptItemIdOf(row.sequence)])
            )
        )
      );

  const find = Effect.fnUntraced(function* find(sequence: number) {
    const [row] = yield* database
      .select()
      .from(receiptUndos)
      .where(eq(receiptUndos.sequence, sequence));
    return row === undefined
      ? Option.none<RecordedUndo>()
      : Option.some(toRecorded(row));
  });

  const ofCall = Effect.fnUntraced(function* ofCall(
    eventId: string,
    toolCallId: string
  ) {
    const [row] = yield* database
      .select()
      .from(receiptUndos)
      .where(
        and(
          eq(receiptUndos.eventId, eventId),
          eq(receiptUndos.toolCallId, toolCallId),
          eq(receiptUndos.listed, true)
        )
      );
    return row === undefined
      ? Option.none<RecordedUndo>()
      : Option.some(toRecorded(row));
  }, Effect.orDie);

  const markUndone = Effect.fnUntraced(function* markUndone(sequence: number) {
    yield* database
      .update(receiptUndos)
      .set({ undoneAt: DateTime.formatIso(yield* DateTime.now) })
      .where(eq(receiptUndos.sequence, sequence));
  });

  const list = (eventId: string, call: ListedCall) =>
    listCall(database, eventId, call);

  return {
    list,
    record,
    undoablePage,
    everyUndone,
    changesOfReplyTo,
    openItemsOfCalls,
    find,
    ofCall,
    markUndone,
  };
});

export class ChangeUndos extends Context.Service<
  ChangeUndos,
  Effect.Success<typeof makeChangeUndos>
>()("ChangeUndos") {
  static readonly layer = Layer.effect(ChangeUndos, makeChangeUndos);
}
