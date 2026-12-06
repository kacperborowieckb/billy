import { DateTime, Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { routinesToolName } from "./change-routine-tool-name.ts";
import { addDays, localPeriodOf } from "./routine-period.ts";
import { listedRoutineOf } from "./routine-presentation.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import type { StoredRoutine } from "./routines.ts";

export { routinesToolName };

export const routinesNotReadMessage =
  "The Routines could not be read. Tell the Owner that you could not look at them.";

export const unknownRoutineMessage = `No active Routine has this id. Call ${routinesToolName} with op list and use an id that it returns.`;

const RoutinesInput = Schema.Struct({
  op: Schema.Literals(["list", "describe"]).annotate({
    description:
      "list: the active Routines. describe: one Routine with its Tracker fields and its current numbers.",
  }),
  routineId: Schema.optionalKey(
    Schema.String.annotate({ description: "The Routine id, for describe." })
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
        "Read the Routines of the Owner. list gives each active Routine with its id, name, check-in time, and Tracker fields. describe gives one Routine with its numbers from code: the streak of done days and the done days of this week. Use these numbers when the Owner asks about progress, and never count by yourself.",
      inputSchema: RoutinesInput,
      failureMessage: routinesNotReadMessage,
      work: Effect.fnUntraced(function* routinesEffect({ op, routineId }) {
        if (op === "list") {
          const active = yield* services.routines.listActive;
          return { routines: active.map(listedRoutineOf) };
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
