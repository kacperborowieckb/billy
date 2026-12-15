import { DateTime, Effect, Option, Result, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { metricGrammar, MetricSchema } from "./metric.ts";
import { askedMissKinds, cannotComputeYet } from "./query-miss-kinds.ts";
import {
  addDays,
  localPeriodOf,
  loggedPeriodOf,
  PeriodSchema,
} from "./routine-period.ts";
import { entryOutputOf, listedRoutineOf } from "./routine-presentation.ts";
import { routinesToolName } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine } from "./routines.ts";

export { routinesToolName };

export const routinesNotReadMessage =
  "The Routines could not be read. Tell the Owner that you could not look at them.";

export const unknownRoutineMessage = `No Routine has this id. Call ${routinesToolName} with op list and use an id that it returns.`;

const RoutinesInput = Schema.Struct({
  op: Schema.Literals([
    "list",
    "describe",
    "entries",
    "query",
    "cannot_compute",
  ]),
  routineId: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(PeriodSchema),
  to: Schema.optionalKey(PeriodSchema),
  drafts: Schema.optionalKey(Schema.Boolean),
  query: Schema.optionalKey(Schema.Json),
  kind: Schema.optionalKey(Schema.String),
});

type RoutinesCall = typeof RoutinesInput.Type;

export const shownDays = 14;

const progressOf = Effect.fnUntraced(function* progressOf(
  { routines, ownerTimeZone }: RoutineToolServices,
  routine: StoredRoutine
) {
  const timeZone = yield* ownerTimeZone;
  const [tracker] = routine.trackers;
  if (Option.isNone(timeZone) || tracker === undefined) {
    return {};
  }
  const today = localPeriodOf(yield* DateTime.now, timeZone.value);
  const ofToday = yield* routines.weekProgress(tracker.trackerId, today);
  const ofYesterday = yield* routines.weekProgress(
    tracker.trackerId,
    addDays(today, -1)
  );
  const days = yield* routines.dayStatesOf({
    routineId: routine.routineId,
    from: addDays(today, 1 - shownDays),
    to: today,
    today,
    timeZone: timeZone.value,
  });
  return {
    today,
    streak: Math.max(ofToday.streak, ofYesterday.streak),
    doneThisWeek: ofToday.doneThisWeek,
    daysThisWeek: ofToday.daysThisWeek,
    days: Option.getOrElse(days, () => []).map(({ period, state }) => ({
      period,
      state,
    })),
  };
});

const todayOf = Effect.fnUntraced(function* todayOf({
  ownerTimeZone,
}: RoutineToolServices) {
  const now = yield* DateTime.now;
  return Option.match(yield* ownerTimeZone, {
    onNone: () => localPeriodOf(now, DateTime.zoneMakeOffset(0)),
    onSome: (timeZone) => loggedPeriodOf(now, timeZone),
  });
});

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
  { routineId, query }: RoutinesCall
) {
  if (routineId === undefined) {
    return yield* new ToolFailed({ message: unknownRoutineMessage });
  }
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
  { routineId, kind = "other" }: RoutinesCall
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
  { routineId, from, to, drafts = false }: RoutinesCall
) {
  const entries =
    routineId === undefined
      ? Option.none()
      : yield* routines.entriesOf({ routineId, from, to, drafts });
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
  { routineId }: RoutinesCall
) {
  const routine = yield* routineNamed(services, routineId);
  if (Option.isNone(routine)) {
    return yield* new ToolFailed({ message: unknownRoutineMessage });
  }
  return {
    ...listedRoutineOf(routine.value),
    ...(yield* progressOf(services, routine.value)),
    queryGrammar: metricGrammar,
  };
});

export const routinesTool = (services: RoutineToolServices, eventId: string) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: routinesToolName,
      callClass: "Read",
      ability: {
        group: "Routines",
        hint: "Read the Routines, their entries, and their numbers, such as a streak, a sum, or an average.",
      },
      description:
        "Exact numbers from code about the Routines of the Owner. op list: id, version, state, check-in time, fields of each Routine. describe {routineId}: streak, done days this week, query grammar. entries {routineId, from?, to?, drafts?}: logged values, newest first, confirmed only unless drafts. query {routineId, query}: one query of the grammar. cannot_compute {routineId?, kind}: a question outside the grammar. Never compute numbers yourself.",
      inputSchema: RoutinesInput,
      failureMessage: routinesNotReadMessage,
      work: Effect.fnUntraced(function* routinesEffect(call) {
        switch (call.op) {
          case "list": {
            const current = yield* services.routines.list;
            return { routines: current.map(listedRoutineOf) };
          }
          case "describe": {
            return yield* describeRoutine(services, call);
          }
          case "entries": {
            return yield* listEntries(services, call);
          }
          case "query": {
            return yield* runQuery(services, call);
          }
          case "cannot_compute": {
            return yield* recordCannotCompute(services, call);
          }

          default: {
            return call.op satisfies never;
          }
        }
      }),
    }
  );
