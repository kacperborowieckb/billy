import type { JSONValue } from "ai";

import type { RoutineTarget } from "./routine-target.ts";
import type { StoredRoutine } from "./routines.ts";
import type { StoredEntry } from "./tracker-entries.ts";
import { encodeEntryValues } from "./tracker-fields.ts";

const routineStateOf = (routine: StoredRoutine): JSONValue => ({
  routineId: routine.routineId,
  version: routine.version,
  state: routine.state,
  heldUntil: routine.heldUntil ?? null,
});

const entryStateOf = (entry: StoredEntry): JSONValue => ({
  entryId: entry.entryId,
  period: entry.period,
  values: encodeEntryValues(entry.values),
  recordState: entry.recordState,
});

export const routineTargetState = (
  target: RoutineTarget
): JSONValue | undefined => {
  switch (target.op) {
    case "change":
    case "pause":
    case "resume":
    case "hold": {
      return routineStateOf(target.routine);
    }
    case "correct":
    case "delete_entry": {
      return entryStateOf(target.entry);
    }
    case "confirm": {
      return target.entries.map(entryStateOf);
    }
    case "set_up":
    case "log":
    case "coaching": {
      return undefined;
    }
    default: {
      return target satisfies never;
    }
  }
};
