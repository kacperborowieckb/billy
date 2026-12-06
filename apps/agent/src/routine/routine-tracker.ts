import { Option } from "effect";

import type { StoredRoutine, StoredTracker } from "./routines.ts";
import type { TrackerField } from "./tracker-fields.ts";

export const trackerOfRoutine = (
  routine: StoredRoutine
): Option.Option<StoredTracker> => Option.fromNullishOr(routine.trackers[0]);

export const fieldsOfRoutine = (
  routine: StoredRoutine
): readonly TrackerField[] =>
  Option.match(trackerOfRoutine(routine), {
    onNone: () => [],
    onSome: ({ fields }) => fields,
  });
