import {
  and,
  asc,
  eq,
  gt,
  isNotNull,
  isNull,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";

import { Outbox } from "../approval/outbox.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { ReceiptSchema, receiptTextForModel } from "../receipt/receipt.ts";
import type { Receipt, ReceiptItem } from "../receipt/receipt.ts";
import {
  backgroundJobChanges,
  backgroundJobMessages,
} from "./background-job-schema.ts";

const ReceiptJsonSchema = Schema.fromJsonString(ReceiptSchema);

const encodeReceipt = Schema.encodeSync(ReceiptJsonSchema);

const decodeReceipt = Schema.decodeUnknownOption(ReceiptJsonSchema);

export interface JobTurnChanges {
  readonly changeId: string;
  readonly jobId: string;
  readonly eventId: string;
  readonly receipt: Receipt;
}

export const keepUntoldJobChanges = Effect.fnUntraced(
  function* keepUntoldJobChanges({ receipt, ...ids }: JobTurnChanges) {
    const { database } = yield* AgentStorage;
    yield* database
      .insert(backgroundJobChanges)
      .values({
        ...ids,
        receipt: encodeReceipt(receipt),
        recordedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing();
  }
);

const queuedItemNow = Effect.fnUntraced(function* queuedItemNow(
  eventId: string,
  item: ReceiptItem
) {
  const outbox = yield* Outbox;
  const queued = (yield* outbox.queuedOfEvent(eventId)).get(item.callId ?? "");
  const send =
    queued === undefined ? Option.none() : yield* outbox.find(queued.sendId);
  if (Option.isNone(send)) {
    return [];
  }
  const { state } = send.value;
  if (state === "waiting" || state === "sending") {
    return [item];
  }
  const sentence = item.told?.sentenceWhenSent;
  return state === "sent" && item.told !== undefined && sentence !== undefined
    ? [{ ...item, told: { ...item.told, sentence } }]
    : [];
});

const isUndone = Effect.fnUntraced(function* isUndone(
  eventId: string,
  { callId }: ReceiptItem
) {
  if (callId === undefined) {
    return false;
  }
  const undo = yield* (yield* ChangeUndos).ofCall(eventId, callId);
  return Option.exists(undo, ({ undone }) => undone);
});

const itemNow = Effect.fnUntraced(function* itemNow(
  eventId: string,
  item: ReceiptItem
) {
  if (yield* isUndone(eventId, item)) {
    return [];
  }
  return item.case === "queued" ? yield* queuedItemNow(eventId, item) : [item];
});

export interface UntoldJobChanges {
  readonly changeIds: readonly string[];
  readonly jobIds: readonly string[];
  readonly receipt: Option.Option<Receipt>;
}

const changesWhere = Effect.fnUntraced(function* changesWhere(
  condition: ReturnType<typeof and>
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database
    .select()
    .from(backgroundJobChanges)
    .where(condition)
    .orderBy(asc(backgroundJobChanges.recordedAt), sql`rowid`);
  const items = yield* Effect.forEach(
    rows.flatMap(({ eventId, receipt }) =>
      Option.toArray(decodeReceipt(receipt)).flatMap((kept) =>
        kept.items.map((item) => ({ eventId, item }))
      )
    ),
    ({ eventId, item }) => itemNow(eventId, item)
  );
  const [first, ...rest] = items.flat();
  return {
    changeIds: rows.map(({ changeId }) => changeId),
    jobIds: [...new Set(rows.map(({ jobId }) => jobId))],
    receipt:
      first === undefined
        ? Option.none()
        : Option.some({ items: [first, ...rest] }),
  } satisfies UntoldJobChanges;
});

const isFreeToTellIn = Effect.fnUntraced(function* isFreeToTellIn(
  messageOrBriefId: string
) {
  const { database } = yield* AgentStorage;
  const now = DateTime.formatIso(yield* DateTime.now);
  const { toldIn } = backgroundJobChanges;
  return or(
    isNull(toldIn),
    eq(toldIn, messageOrBriefId),
    and(
      notExists(
        database
          .select({ eventId: inboxEvents.eventId })
          .from(inboxEvents)
          .where(
            and(
              eq(inboxEvents.eventId, toldIn),
              eq(inboxEvents.state, "pending")
            )
          )
      ),
      notExists(
        database
          .select({ messageId: backgroundJobMessages.messageId })
          .from(backgroundJobMessages)
          .where(
            and(
              eq(backgroundJobMessages.messageId, toldIn),
              eq(backgroundJobMessages.state, "sending"),
              gt(backgroundJobMessages.sendAt, now)
            )
          )
      )
    )
  );
});

const changesToldIn = (messageOrBriefId: string) =>
  changesWhere(eq(backgroundJobChanges.toldIn, messageOrBriefId));

export const takeJobChangesFor = Effect.fnUntraced(function* takeJobChangesFor({
  jobId,
  messageId,
}: {
  readonly jobId: string;
  readonly messageId: string;
}) {
  const { database } = yield* AgentStorage;
  yield* database
    .update(backgroundJobChanges)
    .set({ toldIn: messageId })
    .where(
      and(
        eq(backgroundJobChanges.jobId, jobId),
        isNull(backgroundJobChanges.shownAt),
        yield* isFreeToTellIn(messageId)
      )
    );
  return yield* changesToldIn(messageId);
});

export const jobChangesOfBrief = changesToldIn;

export const planJobChangesForBrief = Effect.fnUntraced(
  function* planJobChangesForBrief(briefEventId: string) {
    const { database } = yield* AgentStorage;
    yield* database
      .delete(backgroundJobChanges)
      .where(isNotNull(backgroundJobChanges.shownAt));
    yield* database
      .update(backgroundJobChanges)
      .set({ toldIn: briefEventId })
      .where(yield* isFreeToTellIn(briefEventId));
    return Option.isSome((yield* jobChangesOfBrief(briefEventId)).receipt);
  }
);

export const recordJobChangesShown = Effect.fnUntraced(
  function* recordJobChangesShown(briefEventId: string) {
    const { database } = yield* AgentStorage;
    yield* database
      .update(backgroundJobChanges)
      .set({ shownAt: DateTime.formatIso(yield* DateTime.now) })
      .where(eq(backgroundJobChanges.toldIn, briefEventId));
  }
);

export const briefJobChangesSection = (hasJobChanges: boolean) =>
  hasJobChanges
    ? [
        "Code adds under this Brief plain sentences about changes that your Background Jobs made. Do not write about that yourself. Send the Brief also when there is nothing else to say.",
      ]
    : [];

export const briefJobChangesTextForModel = (briefEventId: string) =>
  jobChangesOfBrief(briefEventId).pipe(
    Effect.map(({ receipt, jobIds }) =>
      Option.toArray(receipt).map(
        (kept) =>
          `(Sentences that code added under this message, about changes of these Background Jobs: ${jobIds.join(", ")}.) ${receiptTextForModel(kept)}`
      )
    )
  );
