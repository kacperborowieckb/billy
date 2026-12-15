import type { JSONValue, ModelMessage } from "ai";
import { asc, count, eq, inArray } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import {
  ModelMessageJsonSchema,
  ModelMessageSchema,
} from "../model-gateway/model-message-schema.ts";
import type { TrustLevel } from "../notes/note.ts";
import { listReceiptCalls } from "../receipt/change-undos.ts";
import type { ListedCall } from "../receipt/change-undos.ts";
import { ReceiptSchema } from "../receipt/receipt.ts";
import type { Receipt } from "../receipt/receipt.ts";
import { withCurrentCalls } from "../settings/earlier-setting-calls.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { AgentStorage } from "./agent-storage.ts";
import { dropGrantedCalls, grantedCallsIn } from "./turn-granted-calls.ts";
import {
  turnContextBlocks,
  turnModelSteps,
  turnProgress,
  turnReceipts,
  turnOutsideChanges,
  turnStoredInputs,
  turnTargetLabels,
  writeBackMarkers,
} from "./turn-progress-schema.ts";
import type { WriteBackMarker } from "./write-back.ts";

const encodeMessage = Schema.encodeSync(ModelMessageJsonSchema);
const decodeStoredMessage = Schema.decodeUnknownEffect(ModelMessageJsonSchema);

const decodeMessage = (message: string) =>
  decodeStoredMessage(message).pipe(Effect.map(withCurrentCalls));
const checkMessage = Schema.decodeUnknownEffect(ModelMessageSchema);
const decodeStoredInput = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Json)
);
const ReceiptJsonSchema = Schema.fromJsonString(ReceiptSchema);
const encodeReceipt = Schema.encodeSync(ReceiptJsonSchema);
const decodeReceipt = Schema.decodeUnknownEffect(ReceiptJsonSchema);

const outsideChangeColumns = {
  sequence: turnOutsideChanges.sequence,
  toolCallId: turnOutsideChanges.toolCallId,
};

export interface OutsideChange {
  readonly sequence: number;
  readonly toolCallId: string;
}

export const callIdsOf = (
  changes: readonly OutsideChange[]
): ReadonlySet<string> => new Set(changes.map(({ toolCallId }) => toolCallId));

export interface ToolCallProgress {
  readonly eventId: string;
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: JSONValue;
  readonly redactor: Redactor["Service"];
}

const messagesOfToolCall = (
  { toolCallId, toolName, input }: ToolCallProgress,
  output: JSONValue
): readonly ModelMessage[] => [
  {
    role: "assistant",
    content: [{ type: "tool-call", toolCallId, toolName, input }],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId,
        toolName,
        output: { type: "json", value: output },
      },
    ],
  },
];

export interface RecordedTurnContext {
  readonly text: string;
  readonly sourceConnections: readonly string[];
  readonly startTrustLevel: TrustLevel;
}

const makeTurnProgress = Effect.gen(function* makeTurnProgressEffect() {
  const { database } = yield* AgentStorage;

  const completedFor = (eventId: string) =>
    database
      .select({ message: turnProgress.message })
      .from(turnProgress)
      .where(eq(turnProgress.eventId, eventId))
      .orderBy(asc(turnProgress.sequence))
      .pipe(
        Effect.flatMap((rows) =>
          Effect.all(rows.map((row) => decodeMessage(row.message))).pipe(
            Effect.orDie
          )
        )
      );

  const markModelStep = (eventId: string, modelStepKey: number) =>
    database
      .insert(turnModelSteps)
      .values({ eventId, modelStepKey })
      .onConflictDoNothing();

  const usedStepCount = (eventId: string) =>
    database
      .select({ steps: count() })
      .from(turnModelSteps)
      .where(eq(turnModelSteps.eventId, eventId))
      .pipe(Effect.map(([row]) => row?.steps ?? 0));

  const insertMessages = (eventId: string, messages: readonly ModelMessage[]) =>
    Effect.gen(function* insertMessagesEffect() {
      const recordedAt = DateTime.formatIso(yield* DateTime.now);
      for (const message of messages) {
        const checked = yield* checkMessage(message).pipe(Effect.orDie);
        yield* database.insert(turnProgress).values({
          eventId,
          message: encodeMessage(checked),
          recordedAt,
        });
      }
    });

  const record = (call: ToolCallProgress, messages: readonly ModelMessage[]) =>
    insertMessages(
      call.eventId,
      messages.map((message) => call.redactor.redactMessage(message))
    );

  const replaceSteps = (eventId: string, messages: readonly ModelMessage[]) =>
    database
      .transaction(() =>
        database
          .delete(turnProgress)
          .where(eq(turnProgress.eventId, eventId))
          .pipe(Effect.andThen(insertMessages(eventId, messages)))
      )
      .pipe(Effect.andThen(completedFor(eventId)));

  const recordFailedToolCall = (call: ToolCallProgress, message: string) =>
    database.transaction(() =>
      record(call, [
        {
          role: "assistant",
          content: [
            {
              type: "tool-call",
              toolCallId: call.toolCallId,
              toolName: call.toolName,
              input: call.input,
            },
          ],
        },
        {
          role: "tool",
          content: [
            {
              type: "tool-result",
              toolCallId: call.toolCallId,
              toolName: call.toolName,
              output: { type: "error-text", value: message },
            },
          ],
        },
      ])
    );

  const recordingToolCall = <Output extends JSONValue, Failure, Needs>(
    call: ToolCallProgress,
    run: Effect.Effect<Output, Failure, Needs>,
    { runsOutsideTransaction = false } = {}
  ) =>
    runsOutsideTransaction
      ? run.pipe(
          Effect.tap((output) =>
            database.transaction(() =>
              record(call, messagesOfToolCall(call, output))
            )
          )
        )
      : database.transaction(() =>
          run.pipe(
            Effect.tap((output) =>
              record(call, messagesOfToolCall(call, output))
            )
          )
        );

  const recordTurnContext = Effect.fnUntraced(function* recordTurnContext(
    eventId: string,
    { text, sourceConnections, startTrustLevel }: RecordedTurnContext
  ) {
    const row = {
      text,
      sourceConnections,
      startTrustLevel,
      recordedAt: DateTime.formatIso(yield* DateTime.now),
    };
    yield* database
      .insert(turnContextBlocks)
      .values({ eventId, ...row })
      .onConflictDoUpdate({ target: turnContextBlocks.eventId, set: row });
  });

  const turnContextFor = (
    eventId: string
  ): Effect.Effect<RecordedTurnContext | undefined> =>
    database
      .select({
        text: turnContextBlocks.text,
        sourceConnections: turnContextBlocks.sourceConnections,
        startTrustLevel: turnContextBlocks.startTrustLevel,
      })
      .from(turnContextBlocks)
      .where(eq(turnContextBlocks.eventId, eventId))
      .pipe(
        Effect.map(([row]) => row),
        Effect.orDie
      );

  const keepReceipt = Effect.fnUntraced(function* keepReceipt(
    eventId: string,
    receipt: Option.Option<Receipt>,
    undoableCalls: readonly ListedCall[]
  ) {
    yield* listReceiptCalls(database, eventId, undoableCalls);
    if (Option.isNone(receipt)) {
      yield* database
        .delete(turnReceipts)
        .where(eq(turnReceipts.eventId, eventId));
      return;
    }
    const row = {
      receipt: encodeReceipt(receipt.value),
      recordedAt: DateTime.formatIso(yield* DateTime.now),
    };
    yield* database
      .insert(turnReceipts)
      .values({ eventId, ...row })
      .onConflictDoUpdate({ target: turnReceipts.eventId, set: row });
  });

  const receiptFor = Effect.fnUntraced(function* receiptFor(eventId: string) {
    const [row] = yield* database
      .select({ receipt: turnReceipts.receipt })
      .from(turnReceipts)
      .where(eq(turnReceipts.eventId, eventId));
    return row === undefined
      ? Option.none<Receipt>()
      : Option.some(yield* decodeReceipt(row.receipt));
  }, Effect.orDie);

  const keepOutsideChange = (eventId: string, toolCallId: string) =>
    database
      .insert(turnOutsideChanges)
      .values({ eventId, toolCallId })
      .returning(outsideChangeColumns)
      .pipe(
        Effect.flatMap(([change]) => Effect.fromNullishOr(change)),
        Effect.orDie
      );

  const outsideChangesFor = (eventId: string) =>
    database
      .select(outsideChangeColumns)
      .from(turnOutsideChanges)
      .where(eq(turnOutsideChanges.eventId, eventId))
      .orderBy(asc(turnOutsideChanges.sequence))
      .pipe(Effect.orDie);

  const keepStoredInputs = Effect.fnUntraced(function* keepStoredInputs(
    eventId: string,
    inputs: ReadonlyMap<string, JSONValue>
  ) {
    for (const [toolCallId, input] of inputs) {
      yield* database
        .insert(turnStoredInputs)
        .values({ eventId, toolCallId, input: JSON.stringify(input) })
        .onConflictDoNothing();
    }
  });

  const storedInputsFor = Effect.fnUntraced(function* storedInputsFor(
    eventId: string
  ) {
    const rows = yield* database
      .select({
        toolCallId: turnStoredInputs.toolCallId,
        input: turnStoredInputs.input,
      })
      .from(turnStoredInputs)
      .where(eq(turnStoredInputs.eventId, eventId));
    return new Map(
      rows.map(({ toolCallId, input }) => [
        toolCallId,
        decodeStoredInput(input),
      ])
    );
  }, Effect.orDie);

  const keepTargetLabel = (
    eventId: string,
    toolCallId: string,
    label: string
  ) =>
    database
      .insert(turnTargetLabels)
      .values({ eventId, toolCallId, label })
      .onConflictDoNothing()
      .pipe(Effect.asVoid, Effect.orDie);

  const targetLabelsFor = (eventId: string) =>
    database
      .select({
        toolCallId: turnTargetLabels.toolCallId,
        label: turnTargetLabels.label,
      })
      .from(turnTargetLabels)
      .where(eq(turnTargetLabels.eventId, eventId))
      .pipe(
        Effect.map(
          (rows) =>
            new Map(rows.map(({ toolCallId, label }) => [toolCallId, label]))
        ),
        Effect.orDie
      );

  const keepWriteBackMarker = Effect.fnUntraced(function* keepWriteBackMarker(
    eventId: string,
    marker: WriteBackMarker
  ) {
    yield* database
      .insert(writeBackMarkers)
      .values({
        eventId,
        kind: marker.kind,
        localTime: marker.localTime,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing();
    const [kept] = yield* database
      .select({
        kind: writeBackMarkers.kind,
        localTime: writeBackMarkers.localTime,
      })
      .from(writeBackMarkers)
      .where(eq(writeBackMarkers.eventId, eventId));
    return kept ?? marker;
  });

  const forgetSettled = (eventIds: readonly string[]) =>
    database
      .delete(turnProgress)
      .where(inArray(turnProgress.eventId, [...eventIds]))
      .pipe(
        Effect.andThen(
          database
            .delete(turnContextBlocks)
            .where(inArray(turnContextBlocks.eventId, [...eventIds]))
        ),
        Effect.andThen(
          database
            .delete(turnReceipts)
            .where(inArray(turnReceipts.eventId, [...eventIds]))
        ),
        Effect.andThen(
          database
            .delete(turnOutsideChanges)
            .where(inArray(turnOutsideChanges.eventId, [...eventIds]))
        ),
        Effect.andThen(
          database
            .delete(turnStoredInputs)
            .where(inArray(turnStoredInputs.eventId, [...eventIds]))
        ),
        Effect.andThen(
          database
            .delete(turnTargetLabels)
            .where(inArray(turnTargetLabels.eventId, [...eventIds]))
        ),
        Effect.andThen(dropGrantedCalls(database, eventIds)),
        Effect.andThen(
          database
            .delete(writeBackMarkers)
            .where(inArray(writeBackMarkers.eventId, [...eventIds]))
        )
      );

  return {
    completedFor,
    recordTurnContext,
    turnContextFor,
    keepWriteBackMarker,
    keepReceipt,
    receiptFor,
    keepOutsideChange,
    outsideChangesFor,
    keepStoredInputs,
    storedInputsFor,
    keepTargetLabel,
    targetLabelsFor,
    ...grantedCallsIn(database),
    forgetSettled,
    markModelStep,
    usedStepCount,
    recordingToolCall,
    recordFailedToolCall,
    recordSteps: insertMessages,
    replaceSteps,
  };
});

export class TurnProgress extends Context.Service<
  TurnProgress,
  Effect.Success<typeof makeTurnProgress>
>()("TurnProgress") {
  static readonly layer = Layer.effect(TurnProgress, makeTurnProgress);
}
