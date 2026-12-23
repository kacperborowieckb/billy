import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import {
  approvalAnsweredFields,
  ownerMessageFields,
  scheduleFiredFields,
  triggerFiredFields,
  undoPressedFields,
} from "../event.ts";
import type {
  ApprovalAnswered,
  Event,
  OwnerMessage,
  ScheduleFired,
  TriggerFired,
  UndoPressed,
} from "../event.ts";
import { files } from "../file/file-schema.ts";
import { MessageFileSchema } from "../file/message-file.ts";
import { Journal } from "../journal/journal.ts";
import { triggerFires } from "../trigger/trigger-schema.ts";
import { AgentStorage } from "./agent-storage.ts";
import { makeBurstWaitQueries } from "./burst-wait.ts";
import { ownWordsQueriesOf } from "./own-words.ts";
import { inboxEvents } from "./storage-schema.ts";
import { inboxStates } from "./storage-values.ts";
import { TurnProgress } from "./turn-progress.ts";

const inboxFields = {
  eventId: Schema.String,
  sequence: Schema.Number,
  receivedAt: Schema.String,
  state: Schema.Literals(inboxStates),
};

export const InboxEventSchema = Schema.TaggedUnion({
  OwnerMessage: {
    ...ownerMessageFields,
    ...inboxFields,
    file: Schema.optionalKey(MessageFileSchema),
  },
  ScheduleFired: {
    ...scheduleFiredFields,
    ...inboxFields,
  },
  ApprovalAnswered: {
    ...approvalAnsweredFields,
    ...inboxFields,
  },
  UndoPressed: {
    ...undoPressedFields,
    ...inboxFields,
  },
  TriggerFired: {
    ...triggerFiredFields,
    ...inboxFields,
  },
});

export type InboxEvent = typeof InboxEventSchema.Type;

export type OwnerMessageEvent = Extract<InboxEvent, { _tag: "OwnerMessage" }>;

export type ScheduleFiredEvent = Extract<InboxEvent, { _tag: "ScheduleFired" }>;

export type TriggerFiredEvent = Extract<InboxEvent, { _tag: "TriggerFired" }>;

export type ApprovalAnsweredEvent = Extract<
  InboxEvent,
  { _tag: "ApprovalAnswered" }
>;

export type UndoPressedEvent = Extract<InboxEvent, { _tag: "UndoPressed" }>;

export type StoreResult = "stored" | "duplicate";

const isNotHeld = (now: DateTime.Utc) =>
  sql`NOT EXISTS (SELECT 1 FROM ${triggerFires} WHERE ${triggerFires.fireId} = ${inboxEvents.fireId} AND ${triggerFires.heldUntil} > ${DateTime.formatIso(now)})`;

const decodeInboxEvent = Schema.decodeUnknownSync(InboxEventSchema);

const withoutNulls = (row: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));

const messageFileOf = (row: typeof files.$inferSelect | null) =>
  row === null
    ? {}
    : {
        file: {
          fileId: row.fileId,
          kind: row.kind,
          extractState: row.extractState,
          trustLevel: row.trustLevel,
          extract: row.trustLevel === "owner" ? null : row.extract,
        },
      };

const toInboxEvent = (
  row: typeof inboxEvents.$inferSelect,
  file: typeof files.$inferSelect | null = null
): InboxEvent =>
  decodeInboxEvent({
    ...withoutNulls(row),
    ...messageFileOf(file),
    _tag: row.kind,
  });

const toJoinedInboxEvent = ({
  inbox_events: row,
  files: file,
}: {
  readonly inbox_events: typeof inboxEvents.$inferSelect;
  readonly files: typeof files.$inferSelect | null;
}) => toInboxEvent(row, file);

const isOwnerMessage = (event: InboxEvent): event is OwnerMessageEvent =>
  event._tag === "OwnerMessage";

const hasOwnerPriority = (event: InboxEvent) =>
  event._tag !== "ScheduleFired" && event._tag !== "TriggerFired";

const ownerEventsFirst = (events: readonly InboxEvent[]) => [
  ...events.filter(hasOwnerPriority),
  ...events.filter((event) => !hasOwnerPriority(event)),
];

const newPendingRow = Effect.fnUntraced(function* newPendingRow() {
  return {
    eventId: crypto.randomUUID(),
    receivedAt: DateTime.formatIso(yield* DateTime.now),
    state: "pending",
  } as const;
});

const makeInbox = Effect.gen(function* makeInboxEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const progress = yield* TurnProgress;

  const insertOwnerMessage = Effect.fnUntraced(function* insertOwnerMessage(
    { _tag, ...message }: OwnerMessage,
    givenEventId: string | undefined
  ) {
    const pendingRow = yield* newPendingRow();
    return yield* database
      .insert(inboxEvents)
      .values({
        ...pendingRow,
        eventId: givenEventId ?? pendingRow.eventId,
        kind: _tag,
        ...message,
      })
      .onConflictDoNothing({
        target: [inboxEvents.channel, inboxEvents.channelUpdateId],
      })
      .returning({ eventId: inboxEvents.eventId });
  });

  const insertScheduleFired = Effect.fnUntraced(function* insertScheduleFired({
    _tag,
    ...fired
  }: ScheduleFired) {
    return yield* database
      .insert(inboxEvents)
      .values({ ...(yield* newPendingRow()), kind: _tag, ...fired })
      .onConflictDoNothing({
        target: [inboxEvents.scheduleId, inboxEvents.dueAt],
      })
      .returning({ eventId: inboxEvents.eventId });
  });

  const insertPress = Effect.fnUntraced(function* insertPress({
    _tag,
    ...press
  }: ApprovalAnswered | UndoPressed) {
    return yield* database
      .insert(inboxEvents)
      .values({ ...(yield* newPendingRow()), kind: _tag, ...press })
      .onConflictDoNothing({
        target: [inboxEvents.channel, inboxEvents.pressId],
      })
      .returning({ eventId: inboxEvents.eventId });
  });

  const insertTriggerFired = Effect.fnUntraced(function* insertTriggerFired({
    _tag,
    ...fired
  }: TriggerFired) {
    return yield* database
      .insert(inboxEvents)
      .values({ ...(yield* newPendingRow()), kind: _tag, ...fired })
      .onConflictDoNothing({ target: [inboxEvents.fireId] })
      .returning({ eventId: inboxEvents.eventId });
  });

  const inserted = (event: Event, givenEventId: string | undefined) => {
    if (event._tag === "OwnerMessage") {
      return insertOwnerMessage(event, givenEventId);
    }
    if (event._tag === "TriggerFired") {
      return insertTriggerFired(event);
    }
    return event._tag === "ScheduleFired"
      ? insertScheduleFired(event)
      : insertPress(event);
  };

  const insert = (event: Event, givenEventId: string | undefined) =>
    inserted(event, givenEventId).pipe(
      Effect.map((rows) => rows.at(0)?.eventId)
    );

  const storeEvent = (event: Event, givenEventId?: string) =>
    Effect.gen(function* storeEventEffect() {
      const eventId = yield* insert(event, givenEventId);
      if (eventId === undefined) {
        return Option.none<string>();
      }
      yield* journal.append({ _tag: "EventReceived", eventId });
      if (event._tag === "ScheduleFired") {
        yield* journal.append({
          _tag: "ScheduleFired",
          eventId,
          scheduleId: event.scheduleId,
          dueAt: event.dueAt,
        });
      }
      return Option.some(eventId);
    });

  const store = (event: Event) =>
    storeEvent(event).pipe(
      Effect.map((eventId): StoreResult =>
        Option.isSome(eventId) ? "stored" : "duplicate"
      )
    );

  const withFiles = () =>
    database
      .select()
      .from(inboxEvents)
      .leftJoin(files, eq(files.sourceEventId, inboxEvents.eventId));

  const storedOwnerMessage = ({ channel, channelUpdateId }: OwnerMessage) =>
    withFiles()
      .where(
        and(
          eq(inboxEvents.channel, channel),
          eq(inboxEvents.channelUpdateId, channelUpdateId)
        )
      )
      .pipe(
        Effect.map((rows) =>
          Option.fromNullishOr(
            rows.map(toJoinedInboxEvent).find(isOwnerMessage)
          )
        )
      );

  const hasOwnerMessage = (message: OwnerMessage) =>
    storedOwnerMessage(message).pipe(Effect.map(Option.isSome));

  const appendTranscript = (eventId: string, transcript: string) =>
    database
      .update(inboxEvents)
      .set({
        text: sql`trim(${inboxEvents.text} || char(10) || ${transcript}, char(10))`,
      })
      .where(eq(inboxEvents.eventId, eventId))
      .pipe(Effect.asVoid);

  const pending = DateTime.now.pipe(
    Effect.flatMap((now) =>
      withFiles()
        .where(and(eq(inboxEvents.state, "pending"), isNotHeld(now)))
        .orderBy(asc(inboxEvents.sequence))
    ),
    Effect.map((rows) => ownerEventsFirst(rows.map(toJoinedInboxEvent)))
  );

  const ownerMessageRowsWithId = (eventId: string) =>
    withFiles().where(
      and(
        eq(inboxEvents.kind, "OwnerMessage"),
        eq(inboxEvents.eventId, eventId)
      )
    );

  const answeredApprovalIdOf = (eventId: string) =>
    database
      .select()
      .from(inboxEvents)
      .where(
        and(
          eq(inboxEvents.kind, "ApprovalAnswered"),
          eq(inboxEvents.eventId, eventId)
        )
      )
      .pipe(
        Effect.map((rows) =>
          Option.fromNullishOr(rows[0]).pipe(
            Option.map((row) => toInboxEvent(row)),
            Option.flatMap((event) =>
              event._tag === "ApprovalAnswered"
                ? Option.some(event.pendingApprovalId)
                : Option.none()
            )
          )
        )
      );

  const ownerMessagesWithIds = (eventIds: readonly string[]) =>
    Effect.all(eventIds.map((eventId) => ownerMessageRowsWithId(eventId))).pipe(
      Effect.map((rows) =>
        rows
          .flat()
          .map(toJoinedInboxEvent)
          .toSorted((left, right) => left.sequence - right.sequence)
          .filter(isOwnerMessage)
      )
    );

  const ownerMessagesReceivedAfter = (receivedAt: string, count: number) =>
    withFiles()
      .where(
        and(
          eq(inboxEvents.kind, "OwnerMessage"),
          gt(inboxEvents.receivedAt, receivedAt),
          ne(inboxEvents.text, "")
        )
      )
      .orderBy(asc(inboxEvents.sequence))
      .limit(count)
      .pipe(
        Effect.map((rows) =>
          rows.map(toJoinedInboxEvent).filter(isOwnerMessage)
        )
      );

  const settle =
    (state: "done" | "failed") => (events: readonly InboxEvent[]) =>
      database.transaction(() =>
        Effect.forEach(
          events,
          (event) =>
            database
              .update(inboxEvents)
              .set({ state })
              .where(eq(inboxEvents.eventId, event.eventId)),
          { discard: true }
        ).pipe(
          Effect.andThen(
            progress.forgetSettled(events.map((event) => event.eventId))
          )
        )
      );

  const { dueBurstChannels, burstIsDue, burstGrewSince } =
    makeBurstWaitQueries(database);

  return {
    store,
    storeEvent,
    hasOwnerMessage,
    storedOwnerMessage,
    appendTranscript,
    pending,
    ownerMessagesWithIds,
    ownerMessagesReceivedAfter,
    ...ownWordsQueriesOf(database),
    answeredApprovalIdOf,
    dueBurstChannels,
    burstIsDue,
    burstGrewSince,
    markDone: settle("done"),
    markFailed: settle("failed"),
  };
});

export class Inbox extends Context.Service<
  Inbox,
  Effect.Success<typeof makeInbox>
>()("Inbox") {
  static readonly layer = Layer.effect(Inbox, makeInbox);
}
