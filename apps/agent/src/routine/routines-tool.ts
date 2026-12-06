import { DateTime, Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { addDays, localPeriodOf } from "./routine-period.ts";
import { listedRoutineOf } from "./routine-presentation.ts";
import { routinesToolName } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import type { StoredRoutine } from "./routines.ts";

export { routinesToolName };

export const routinesNotReadMessage =
  "The Routines could not be read. Tell the Owner that you could not look at them.";

export const unknownRoutineMessage = `No Routine has this id. Call ${routinesToolName} with op list and use an id that it returns.`;

const PeriodSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))
);

const RoutinesInput = Schema.Struct({
  op: Schema.Literals(["list", "describe", "entries"]).annotate({
    description:
      "list: the Routines. describe: one Routine with its fields and numbers. entries: the logged entries of one Routine, newest first.",
  }),
  routineId: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(PeriodSchema),
  to: Schema.optionalKey(PeriodSchema),
  drafts: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "entries: also the drafts." })
  ),
});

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
  return {
    today,
    streak: Math.max(ofToday.streak, ofYesterday.streak),
    doneThisWeek: ofToday.doneThisWeek,
    daysThisWeek: ofToday.daysThisWeek,
  };
});

export const routinesTool = (services: RoutineToolServices, eventId: string) =>
  recordedTool(
    { eventId, progress: services.progress, redactor: services.redactor },
    {
      name: routinesToolName,
      riskClass: "read",
      description:
        "Read the Routines of the Owner. list gives each Routine with its id, version, state, check-in time, and fields. describe gives one Routine with numbers from code: the streak of done days and the done days of this week. entries gives logged values in the current units; only confirmed entries unless drafts is true. Use these numbers and never count by yourself.",
      inputSchema: RoutinesInput,
      failureMessage: routinesNotReadMessage,
      work: Effect.fnUntraced(function* routinesEffect({
        op,
        routineId,
        from,
        to,
        drafts = false,
      }) {
        if (op === "list") {
          const current = yield* services.routines.list;
          return { routines: current.map(listedRoutineOf) };
        }
        if (op === "entries") {
          const entries =
            routineId === undefined
              ? Option.none()
              : yield* services.routines.entriesOf({
                  routineId,
                  from,
                  to,
                  drafts,
                });
          if (Option.isNone(entries)) {
            return yield* new ToolFailed({ message: unknownRoutineMessage });
          }
          return {
            includesDrafts: drafts,
            entries: entries.value.map((entry) => ({
              entryId: entry.entryId,
              period: entry.period,
              values: entry.shownValues,
              recordState: entry.recordState,
            })),
          };
        }
        const routine =
          routineId === undefined
            ? Option.none<StoredRoutine>()
            : yield* services.routines.byId(routineId);
        if (Option.isNone(routine)) {
          return yield* new ToolFailed({ message: unknownRoutineMessage });
        }
        return {
          ...listedRoutineOf(routine.value),
          ...(yield* progressOf(services, routine.value)),
        };
      }),
    }
  );
