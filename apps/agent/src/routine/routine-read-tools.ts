import type { JSONValue } from "ai";
import { Effect, Option, Result, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolDefinition } from "../personal-agent/recorded-tool.ts";
import { metricGrammar, MetricSchema } from "./metric.ts";
import { askedMissKinds, cannotComputeYet } from "./query-miss-kinds.ts";
import { PeriodSchema } from "./routine-period.ts";
import { entryOutputOf, listedRoutineOf } from "./routine-presentation.ts";
import { routineProgressOf } from "./routine-progress-now.ts";
import { routineTodayOf } from "./routine-today.ts";
import { routinesToolName, routinesWith } from "./routine-tool-names.ts";
import type { RoutineReadOp } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine } from "./routines.ts";

export const routinesNotReadMessage =
  "The Routines could not be read. Tell the Owner that you could not look at them.";

export const unknownRoutineMessage = `No Routine has this id. Call ${routinesWith("list")} and use an id that it returns.`;

const ListInput = Schema.Struct({ op: Schema.Literal("list") });

const DescribeInput = Schema.Struct({
  op: Schema.Literal("describe"),
  routineId: Schema.String,
});

const EntriesInput = Schema.Struct({
  op: Schema.Literal("entries"),
  routineId: Schema.String,
  from: Schema.optionalKey(PeriodSchema),
  to: Schema.optionalKey(PeriodSchema),
  drafts: Schema.optionalKey(Schema.Boolean),
});

const QueryInput = Schema.Struct({
  op: Schema.Literal("query"),
  routineId: Schema.String,
  query: Schema.optionalKey(Schema.Json),
});

const CannotComputeInput = Schema.Struct({
  op: Schema.Literal("cannot_compute"),
  routineId: Schema.optionalKey(Schema.String),
  kind: Schema.optionalKey(Schema.String),
});

const todayOf = ({ ownerTimeZone }: RoutineToolServices) =>
  routineTodayOf(ownerTimeZone);

const queryProblemMessage = (problems: readonly string[]) =>
  `The query does not fit the grammar, so it ran nothing: ${problems.join("; ")}. ${metricGrammar}`;

const cannotComputeOutput = (reason: string | undefined) => ({
  answer: cannotComputeYet,
  ...(reason === undefined ? {} : { reason }),
  next: `Tell the Owner "${cannotComputeYet}" and give no number of your own.`,
});

const decodeMetric = Schema.decodeUnknownResult(MetricSchema);

const oneQueryForEachCall =
  "the call has more than one query; send 1 query for each call";

const metricOf = (query: unknown) =>
  Array.isArray(query)
    ? Result.fail(Option.none<string>())
    : Result.mapError(decodeMetric(query), (issue) =>
        Option.some(String(issue))
      );

const runQuery = Effect.fnUntraced(function* runQuery(
  services: RoutineToolServices,
  { routineId, query }: typeof QueryInput.Type
) {
  const metric = metricOf(query);
  if (Result.isFailure(metric)) {
    if (Option.isNone(metric.failure)) {
      return { refused: oneQueryForEachCall };
    }
    return yield* new ToolFailed({
      message: queryProblemMessage([metric.failure.value]),
    });
  }
  const result = yield* services.routines.answerMetric({
    routineId,
    metric: metric.success,
    today: yield* todayOf(services),
  });
  if (result._tag === "RoutineGone") {
    return yield* new ToolFailed({ message: unknownRoutineMessage });
  }
  const { outcome } = result;
  switch (outcome._tag) {
    case "Answered": {
      return {
        ...outcome.answer,
        next: "Give these numbers as they are; compute no number yourself.",
      };
    }
    case "Invalid": {
      return yield* new ToolFailed({
        message: queryProblemMessage(outcome.problems),
      });
    }
    case "OverLimit": {
      return {
        refused: outcome.reason,
        next: "Tell the Owner the reason, or run a narrower query.",
      };
    }
    case "Unsupported": {
      return cannotComputeOutput(outcome.reason);
    }
    default: {
      return outcome satisfies never;
    }
  }
});

const routineNamed = (
  { routines }: RoutineToolServices,
  routineId: string | undefined
) =>
  routineId === undefined
    ? Effect.succeed(Option.none<StoredRoutine>())
    : routines.byId(routineId);

const isAskedMissKind = Schema.is(Schema.Literals(askedMissKinds));

const recordCannotCompute = Effect.fnUntraced(function* recordCannotCompute(
  services: RoutineToolServices,
  { routineId, kind = "other" }: typeof CannotComputeInput.Type
) {
  if (!isAskedMissKind(kind)) {
    return yield* new ToolFailed({
      message: `kind is one of ${askedMissKinds.join(", ")}.`,
    });
  }
  const routine = yield* routineNamed(services, routineId);
  const tracker = Option.flatMap(routine, trackerOfRoutine);
  yield* services.routines.recordMiss(
    kind,
    Option.getOrUndefined(Option.map(tracker, ({ trackerId }) => trackerId))
  );
  return cannotComputeOutput(undefined);
});

const listEntries = Effect.fnUntraced(function* listEntries(
  { routines }: RoutineToolServices,
  { routineId, from, to, drafts = false }: typeof EntriesInput.Type
) {
  const entries = yield* routines.entriesOf({ routineId, from, to, drafts });
  if (Option.isNone(entries)) {
    return yield* new ToolFailed({ message: unknownRoutineMessage });
  }
  return {
    includesDrafts: drafts,
    entries: entries.value.map(entryOutputOf),
  };
});

const describeRoutine = Effect.fnUntraced(function* describeRoutine(
  services: RoutineToolServices,
  { routineId }: typeof DescribeInput.Type
) {
  const routine = yield* services.routines.byId(routineId);
  if (Option.isNone(routine)) {
    return yield* new ToolFailed({ message: unknownRoutineMessage });
  }
  return {
    ...listedRoutineOf(routine.value),
    ...(yield* routineProgressOf(services, routine.value)),
    queryGrammar: metricGrammar,
  };
});

const readTool = <Input extends JSONValue, Output extends JSONValue>(
  { progress, redactor }: RoutineToolServices,
  eventId: string,
  read: Pick<
    RecordedToolDefinition<Input, Output, unknown>,
    "description" | "inputSchema" | "work"
  >
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      ...read,
      name: routinesToolName,
      callClass: "Read",
      failureMessage: routinesNotReadMessage,
    }
  );

export const routineReadTools = {
  list: (services, eventId) =>
    readTool(services, eventId, {
      description:
        "{}: the id, version, state, check-in time, and fields of each Routine.",
      inputSchema: ListInput,
      work: () =>
        services.routines.list.pipe(
          Effect.map((current) => ({ routines: current.map(listedRoutineOf) }))
        ),
    }),
  describe: (services, eventId) =>
    readTool(services, eventId, {
      description:
        "{routineId}: the streak, the done days of this week, and the query grammar.",
      inputSchema: DescribeInput,
      work: (call) => describeRoutine(services, call),
    }),
  entries: (services, eventId) =>
    readTool(services, eventId, {
      description:
        "{routineId, from?, to?, drafts?}: the logged values, newest first, only confirmed ones unless drafts is true.",
      inputSchema: EntriesInput,
      work: (call) => listEntries(services, call),
    }),
  query: (services, eventId) =>
    readTool(services, eventId, {
      description: "{routineId, query}: one query of the grammar.",
      inputSchema: QueryInput,
      work: (call) => runQuery(services, call),
    }),
  cannot_compute: (services, eventId) =>
    readTool(services, eventId, {
      description: "{routineId?, kind}: a question outside the grammar.",
      inputSchema: CannotComputeInput,
      work: (call) => recordCannotCompute(services, call),
    }),
} as const satisfies Record<
  RoutineReadOp,
  (services: RoutineToolServices, eventId: string) => AgentTool
>;
