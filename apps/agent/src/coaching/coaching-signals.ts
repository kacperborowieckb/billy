import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
} from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { ProactiveOutcome } from "../personal-agent/storage-values.ts";
import { proactiveMessages } from "../proactive/proactive-schema.ts";
import type { SignalMemory } from "./coaching-pick.ts";
import { coachingSignals } from "./coaching-schema.ts";
import type { CoachingSignalState } from "./coaching-signal-states.ts";
import { coolDownDays, onceOnlyKinds } from "./coaching-signal.ts";
import type { CoachingSignal, SignalNumbers } from "./coaching-signal.ts";

const NumbersJsonSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Union([Schema.Finite, Schema.String]))
);

const encodeNumbers = Schema.encodeSync(NumbersJsonSchema);

const decodeNumbers = Schema.decodeUnknownSync(NumbersJsonSchema);

export const recentSentShown = 5;

export interface SentSignal {
  readonly kind: CoachingSignal["kind"];
  readonly routineId: string;
  readonly numbers: SignalNumbers;
  readonly state: CoachingSignalState;
  readonly sentAt: string;
}

const stateAfterOutcome: Readonly<
  Record<ProactiveOutcome, CoachingSignalState>
> = {
  acted: "applied",
  replied: "rejected",
  muted: "rejected",
  ignored: "ignored",
};

const makeCoachingSignals = Effect.gen(function* makeCoachingSignalsEffect() {
  const { database } = yield* AgentStorage;

  const record = Effect.fnUntraced(function* record(
    found: readonly CoachingSignal[]
  ) {
    const foundAt = DateTime.formatIso(yield* DateTime.now);
    yield* Effect.forEach(
      found,
      (signal) =>
        database
          .insert(coachingSignals)
          .values({
            signalKey: signal.key,
            routineId: signal.routineId,
            otherRoutineId: signal.otherRoutineId ?? null,
            kind: signal.kind,
            numbers: encodeNumbers(signal.numbers),
            state: "new",
            foundAt,
          })
          .onConflictDoUpdate({
            target: coachingSignals.signalKey,
            set: { numbers: encodeNumbers(signal.numbers) },
          }),
      { discard: true }
    );
    yield* database
      .update(coachingSignals)
      .set({
        state: "new",
        sentAt: null,
        proactiveEventId: null,
        coolDownUntil: null,
      })
      .where(
        and(
          inArray(
            coachingSignals.signalKey,
            found.map(({ key }) => key)
          ),
          lte(coachingSignals.coolDownUntil, foundAt),
          notInArray(coachingSignals.kind, [...onceOnlyKinds])
        )
      );
  });

  const memoryOf = Effect.fnUntraced(function* memoryOf(
    keys: readonly string[]
  ) {
    if (keys.length === 0) {
      return new Map<string, SignalMemory>();
    }
    const rows = yield* database
      .select({
        signalKey: coachingSignals.signalKey,
        state: coachingSignals.state,
        coolDownUntil: coachingSignals.coolDownUntil,
      })
      .from(coachingSignals)
      .where(inArray(coachingSignals.signalKey, [...keys]));
    return new Map(
      rows.map((row): [string, SignalMemory] => [
        row.signalKey,
        { state: row.state, coolDownUntil: row.coolDownUntil ?? undefined },
      ])
    );
  });

  const assign = Effect.fnUntraced(function* assign(
    keys: readonly string[],
    proactiveEventId: string
  ) {
    if (keys.length === 0) {
      return;
    }
    yield* database
      .update(coachingSignals)
      .set({ proactiveEventId })
      .where(
        and(
          inArray(coachingSignals.signalKey, [...keys]),
          isNull(coachingSignals.sentAt)
        )
      );
  });

  const sentSince = Effect.fnUntraced(function* sentSince(since: DateTime.Utc) {
    const rows = yield* database
      .select({ signalKey: coachingSignals.signalKey })
      .from(coachingSignals)
      .where(gte(coachingSignals.sentAt, DateTime.formatIso(since)));
    return rows.length;
  });

  const settleSent = Effect.gen(function* settleSentEffect() {
    const rows = yield* database
      .select({
        signalKey: coachingSignals.signalKey,
        sentAt: proactiveMessages.sentAt,
      })
      .from(coachingSignals)
      .innerJoin(
        proactiveMessages,
        eq(proactiveMessages.eventId, coachingSignals.proactiveEventId)
      )
      .where(
        and(
          eq(coachingSignals.state, "new"),
          isNotNull(proactiveMessages.sentAt)
        )
      );
    const sent = rows.flatMap(({ signalKey, sentAt }) =>
      sentAt === null ? [] : [{ signalKey, sentAt }]
    );
    yield* Effect.forEach(
      sent,
      ({ signalKey, sentAt }) =>
        database
          .update(coachingSignals)
          .set({
            state: "sent",
            sentAt,
            coolDownUntil: DateTime.formatIso(
              DateTime.add(DateTime.makeUnsafe(sentAt), { days: coolDownDays })
            ),
          })
          .where(eq(coachingSignals.signalKey, signalKey))
          .pipe(Effect.asVoid),
      { discard: true }
    );
  });

  const settleAnswered = Effect.gen(function* settleAnsweredEffect() {
    const rows = yield* database
      .select({
        signalKey: coachingSignals.signalKey,
        outcome: proactiveMessages.outcome,
      })
      .from(coachingSignals)
      .innerJoin(
        proactiveMessages,
        eq(proactiveMessages.eventId, coachingSignals.proactiveEventId)
      )
      .where(
        and(
          eq(coachingSignals.state, "sent"),
          isNotNull(proactiveMessages.outcome)
        )
      );
    const answered = rows.flatMap(({ signalKey, outcome }) =>
      outcome === null ? [] : [{ signalKey, outcome }]
    );
    yield* Effect.forEach(
      answered,
      ({ signalKey, outcome }) =>
        database
          .update(coachingSignals)
          .set({ state: stateAfterOutcome[outcome] })
          .where(eq(coachingSignals.signalKey, signalKey))
          .pipe(Effect.asVoid),
      { discard: true }
    );
  });

  const settleOutcomes = settleSent.pipe(Effect.andThen(settleAnswered));

  const recentSent = database
    .select()
    .from(coachingSignals)
    .where(isNotNull(coachingSignals.sentAt))
    .orderBy(desc(coachingSignals.sentAt))
    .limit(recentSentShown)
    .pipe(
      Effect.map((rows) =>
        rows.flatMap(({ sentAt, ...row }): readonly SentSignal[] =>
          sentAt === null
            ? []
            : [
                {
                  kind: row.kind,
                  routineId: row.routineId,
                  numbers: decodeNumbers(row.numbers),
                  state: row.state,
                  sentAt,
                },
              ]
        )
      )
    );

  return { record, memoryOf, assign, sentSince, settleOutcomes, recentSent };
});

export class CoachingSignals extends Context.Service<
  CoachingSignals,
  Effect.Success<typeof makeCoachingSignals>
>()("CoachingSignals") {
  static readonly layer = Layer.effect(CoachingSignals, makeCoachingSignals);
}
