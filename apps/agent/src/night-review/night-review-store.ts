import { and, count, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";
import type { Schema } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  ChangeUndos,
  nightReviewUndoCallId,
  toRecorded,
} from "../receipt/change-undos.ts";
import type { PageRequest, RecordedUndo } from "../receipt/change-undos.ts";
import { receiptUndos } from "../receipt/receipt-undo-schema.ts";
import type { UndoInverse } from "../receipt/undo-inverse.ts";
import {
  nightReviewChanges,
  nightReviewStepStates,
} from "./night-review-schema.ts";
import { maxFailedNights } from "./night-review-values.ts";
import type {
  NightReviewChangeKind,
  NightReviewStepName,
} from "./night-review-values.ts";
import { outcomeWithoutChanges } from "./step-outcome.ts";
import type { StepOutcome } from "./step-outcome.ts";

export interface StepState {
  readonly cursor: Schema.Json | undefined;
  readonly failedNights: number;
  readonly failedInputEnd: Schema.Json | undefined;
  readonly lastRunEventId: string | undefined;
  readonly lastOutcome: StepOutcome | undefined;
}

export interface FinishedStep {
  readonly step: NightReviewStepName;
  readonly runEventId: string;
  readonly outcome: StepOutcome;
}

export interface PassedStep extends FinishedStep {
  readonly cursor: Schema.Json;
}

export interface FailedStep {
  readonly step: NightReviewStepName;
  readonly runEventId: string;
  readonly inputs: number;
  readonly inputEnd: Schema.Json;
}

export interface NightReviewChange {
  readonly runEventId: string;
  readonly kind: NightReviewChangeKind;
  readonly noteIds: readonly string[];
  readonly messageEventId?: string | undefined;
  readonly inverse: UndoInverse;
}

export interface StoredNightReviewChange {
  readonly kind: NightReviewChangeKind;
  readonly noteIds: readonly string[];
  readonly messageEventId: string | undefined;
  readonly recordedAt: string;
  readonly undo: RecordedUndo;
}

const changeWithUndo = and(
  eq(receiptUndos.eventId, nightReviewChanges.changeId),
  eq(receiptUndos.toolCallId, nightReviewUndoCallId)
);

const toStoredChange = ({
  night_review_changes: change,
  receipt_undos: undo,
}: {
  readonly night_review_changes: typeof nightReviewChanges.$inferSelect;
  readonly receipt_undos: typeof receiptUndos.$inferSelect;
}): StoredNightReviewChange => ({
  kind: change.kind,
  noteIds: change.noteIds,
  messageEventId: change.messageEventId ?? undefined,
  recordedAt: change.recordedAt,
  undo: toRecorded(undo),
});

const makeNightReviewStore = Effect.gen(function* makeNightReviewStoreEffect() {
  const { database } = yield* AgentStorage;
  const undos = yield* ChangeUndos;

  const stateOf = Effect.fnUntraced(function* stateOf(
    step: NightReviewStepName
  ) {
    const [row] = yield* database
      .select()
      .from(nightReviewStepStates)
      .where(eq(nightReviewStepStates.step, step));
    return {
      cursor: row?.cursor,
      failedNights: row?.failedNights ?? 0,
      failedInputEnd: row?.failedInputEnd ?? undefined,
      lastRunEventId: row?.lastRunEventId ?? undefined,
      lastOutcome: row?.lastOutcome ?? undefined,
    } satisfies StepState;
  });

  const recordOutcome = ({ step, runEventId, outcome }: FinishedStep) =>
    database
      .update(nightReviewStepStates)
      .set({ lastRunEventId: runEventId, lastOutcome: outcome })
      .where(eq(nightReviewStepStates.step, step))
      .pipe(Effect.asVoid);

  const moveCursor = (step: NightReviewStepName, cursor: Schema.Json) =>
    database
      .update(nightReviewStepStates)
      .set({ cursor, failedNights: 0, failedInputEnd: null })
      .where(eq(nightReviewStepStates.step, step))
      .pipe(Effect.asVoid);

  const clearFailedInput = (step: NightReviewStepName) =>
    database
      .update(nightReviewStepStates)
      .set({ failedNights: 0, failedInputEnd: null })
      .where(eq(nightReviewStepStates.step, step))
      .pipe(Effect.asVoid);

  const recordPassed = ({ cursor, ...finished }: PassedStep) =>
    moveCursor(finished.step, cursor).pipe(
      Effect.andThen(recordOutcome(finished))
    );

  const recordFailed = ({ step, runEventId, inputs, inputEnd }: FailedStep) =>
    database.transaction(() =>
      Effect.gen(function* recordFailedEffect() {
        const { failedNights } = yield* stateOf(step);
        const outcome = outcomeWithoutChanges("failed", inputs);
        if (failedNights + 1 >= maxFailedNights) {
          yield* recordPassed({ step, runEventId, outcome, cursor: inputEnd });
          return outcome;
        }
        yield* database
          .update(nightReviewStepStates)
          .set({ failedNights: failedNights + 1, failedInputEnd: inputEnd })
          .where(eq(nightReviewStepStates.step, step));
        yield* recordOutcome({ step, runEventId, outcome });
        return outcome;
      })
    );

  const recordChange = Effect.fnUntraced(function* recordChange({
    inverse,
    messageEventId,
    ...change
  }: NightReviewChange) {
    const changeId = crypto.randomUUID();
    yield* database.insert(nightReviewChanges).values({
      ...change,
      changeId,
      messageEventId: messageEventId ?? null,
      recordedAt: DateTime.formatIso(yield* DateTime.now),
    });
    yield* undos.record({
      eventId: changeId,
      toolCallId: nightReviewUndoCallId,
      inverse,
    });
  });

  const changesPage = Effect.fnUntraced(function* changesPage({
    limit,
    offset,
  }: PageRequest) {
    const rows = yield* database
      .select()
      .from(nightReviewChanges)
      .innerJoin(receiptUndos, changeWithUndo)
      .orderBy(desc(receiptUndos.sequence))
      .limit(limit)
      .offset(offset);
    const [counted] = yield* database
      .select({ total: count() })
      .from(nightReviewChanges)
      .innerJoin(receiptUndos, changeWithUndo);
    return { changes: rows.map(toStoredChange), total: counted?.total ?? 0 };
  });

  const changesOfKind = (kind: NightReviewChangeKind, undoState: SQL) =>
    database
      .select()
      .from(nightReviewChanges)
      .innerJoin(receiptUndos, changeWithUndo)
      .where(and(eq(nightReviewChanges.kind, kind), undoState))
      .pipe(Effect.map((rows) => rows.map(toStoredChange)));

  const undoneChanges = (kind: NightReviewChangeKind) =>
    changesOfKind(kind, isNotNull(receiptUndos.undoneAt));

  const standingChanges = (kind: NightReviewChangeKind) =>
    changesOfKind(kind, isNull(receiptUndos.undoneAt));

  return {
    changesPage,
    undoneChanges,
    standingChanges,
    stateOf,
    moveCursor,
    recordOutcome,
    clearFailedInput,
    recordPassed,
    recordFailed,
    recordChange,
  };
});

export class NightReviewStore extends Context.Service<
  NightReviewStore,
  Effect.Success<typeof makeNightReviewStore>
>()("NightReviewStore") {
  static readonly layer = Layer.effect(NightReviewStore, makeNightReviewStore);
}
