import { and, asc, eq, lte } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OutboxSendState } from "../personal-agent/storage-values.ts";
import { Schedules } from "../schedule/schedules.ts";
import { calledToolOfGrantKind } from "./grant.ts";
import type { CallGrant } from "./grant.ts";
import { Grants } from "./grants.ts";
import { outboxSends } from "./outbox-schema.ts";

export interface SendToQueue {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly grant: CallGrant;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly expectedFingerprint: string;
  readonly delayMillis: number;
}

export interface QueuedSend {
  readonly sendId: number;
  readonly sendsInSeconds: number;
}

export interface OutboxSend {
  readonly sendId: number;
  readonly eventId: string;
  readonly toolCallId: string;
  readonly grantId: string;
  readonly catalogId: string;
  readonly tool: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly expectedFingerprint: string;
  readonly target: string;
  readonly state: OutboxSendState;
  readonly cancelledByPress: string | null;
}

export type SendResult = Extract<
  OutboxSendState,
  "sent" | "failed" | "unconfirmed"
>;

const ArgumentsJson = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

const encodeArguments = Schema.encodeSync(ArgumentsJson);
const decodeArguments = Schema.decodeUnknownSync(ArgumentsJson);

type OutboxRow = typeof outboxSends.$inferSelect;

const sendOfRow = (row: OutboxRow): OutboxSend => ({
  sendId: row.sendId,
  eventId: row.eventId,
  toolCallId: row.toolCallId,
  grantId: row.grantId,
  catalogId: row.catalogId,
  tool: row.tool,
  arguments: decodeArguments(row.arguments),
  expectedFingerprint: row.expectedFingerprint,
  target: row.target,
  state: row.state,
  cancelledByPress: row.cancelledByPress,
});

const sendsInSecondsOf = ({ queuedAt, sendAt }: OutboxRow) =>
  Math.round((Date.parse(sendAt) - Date.parse(queuedAt)) / 1000);

const makeOutbox = Effect.gen(function* makeOutboxEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const grants = yield* Grants;
  const schedules = yield* Schedules;
  const inFlight = new Set<number>();

  const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

  const queue = Effect.fnUntraced(function* queue({
    eventId,
    toolCallId,
    grant,
    arguments: args,
    expectedFingerprint,
    delayMillis,
  }: SendToQueue) {
    const covering = yield* grants.covering(grant);
    if (Option.isNone(covering)) {
      return Option.none<QueuedSend>();
    }
    const now = yield* DateTime.now;
    const { catalogId, tool } = calledToolOfGrantKind(grant.kind);
    yield* database
      .insert(outboxSends)
      .values({
        eventId,
        toolCallId,
        grantId: covering.value.grantId,
        catalogId,
        tool,
        arguments: encodeArguments(args),
        expectedFingerprint,
        target: covering.value.words,
        queuedAt: DateTime.formatIso(now),
        sendAt: DateTime.formatIso(
          DateTime.add(now, { milliseconds: delayMillis })
        ),
        state: "waiting",
      })
      .onConflictDoNothing();
    const [row] = yield* database
      .select()
      .from(outboxSends)
      .where(
        and(
          eq(outboxSends.eventId, eventId),
          eq(outboxSends.toolCallId, toolCallId)
        )
      );
    yield* schedules.rearm;
    return Option.map(Option.fromNullishOr(row), (queued) => ({
      sendId: queued.sendId,
      sendsInSeconds: sendsInSecondsOf(queued),
    }));
  }, Effect.orDie);

  const find = (sendId: number) =>
    database
      .select()
      .from(outboxSends)
      .where(eq(outboxSends.sendId, sendId))
      .pipe(
        Effect.map(([row]) => Option.map(Option.fromNullishOr(row), sendOfRow)),
        Effect.orDie
      );

  const queuedOfEvent = (eventId: string) =>
    database
      .select()
      .from(outboxSends)
      .where(eq(outboxSends.eventId, eventId))
      .pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.map((row) => [
                row.toolCallId,
                {
                  sendId: row.sendId,
                  sendsInSeconds: sendsInSecondsOf(row),
                  catalogId: row.catalogId,
                  tool: row.tool,
                },
              ])
            )
        ),
        Effect.orDie
      );

  const cancel = (sendId: number, pressId: string | null) =>
    database
      .transaction(() =>
        Effect.gen(function* cancelEffect() {
          const [cancelled] = yield* database
            .update(outboxSends)
            .set({
              state: "cancelled",
              cancelledByPress: pressId,
              settledAt: yield* nowIso,
            })
            .where(
              and(
                eq(outboxSends.sendId, sendId),
                eq(outboxSends.state, "waiting")
              )
            )
            .returning();
          if (cancelled === undefined) {
            return false;
          }
          yield* journal.append({
            _tag: "OutboxSendCancelled",
            eventId: cancelled.eventId,
            catalogId: cancelled.catalogId,
            tool: cancelled.tool,
          });
          return true;
        })
      )
      .pipe(
        Effect.tap(() => schedules.rearm),
        Effect.orDie
      );

  const waitingSends = database
    .select({ sendId: outboxSends.sendId, eventId: outboxSends.eventId })
    .from(outboxSends)
    .where(eq(outboxSends.state, "waiting"))
    .pipe(Effect.orDie);

  const dueSendIds = Effect.gen(function* dueSendIdsEffect() {
    const rows = yield* database
      .select({ sendId: outboxSends.sendId })
      .from(outboxSends)
      .where(
        and(
          eq(outboxSends.state, "waiting"),
          lte(outboxSends.sendAt, yield* nowIso)
        )
      )
      .orderBy(asc(outboxSends.sendAt), asc(outboxSends.sendId));
    return rows.map(({ sendId }) => sendId);
  }).pipe(Effect.orDie);

  const claim = (sendId: number) =>
    Effect.gen(function* claimEffect() {
      const [claimed] = yield* database
        .update(outboxSends)
        .set({ state: "sending", claimedAt: yield* nowIso })
        .where(
          and(eq(outboxSends.sendId, sendId), eq(outboxSends.state, "waiting"))
        )
        .returning();
      if (claimed === undefined) {
        return Option.none<OutboxSend>();
      }
      inFlight.add(sendId);
      return Option.some(sendOfRow(claimed));
    }).pipe(Effect.orDie);

  const settle = (sendId: number, state: SendResult) =>
    Effect.gen(function* settleEffect() {
      const [settled] = yield* database
        .update(outboxSends)
        .set({ state, settledAt: yield* nowIso })
        .where(
          and(eq(outboxSends.sendId, sendId), eq(outboxSends.state, "sending"))
        )
        .returning();
      return Option.map(Option.fromNullishOr(settled), sendOfRow);
    }).pipe(
      Effect.ensuring(Effect.sync(() => inFlight.delete(sendId))),
      Effect.tap(() => schedules.rearm),
      Effect.orDie
    );

  const lostSendIds = database
    .select({ sendId: outboxSends.sendId })
    .from(outboxSends)
    .where(eq(outboxSends.state, "sending"))
    .pipe(
      Effect.map((rows) =>
        rows
          .map(({ sendId }) => sendId)
          .filter((sendId) => !inFlight.has(sendId))
      ),
      Effect.orDie
    );

  const settleLost = (sendId: number) =>
    Effect.sync(() => inFlight.add(sendId)).pipe(
      Effect.andThen(settle(sendId, "unconfirmed"))
    );

  return {
    queue,
    find,
    queuedOfEvent,
    cancel,
    waitingSends,
    dueSendIds,
    claim,
    settle,
    lostSendIds,
    settleLost,
  };
});

export class Outbox extends Context.Service<
  Outbox,
  Effect.Success<typeof makeOutbox>
>()("Outbox") {
  static readonly layer = Layer.effect(Outbox, makeOutbox);
}
