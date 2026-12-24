import type { DateTime } from "effect";

import type { CoachingLevel } from "../coaching/coaching-level.ts";
import type { CoachingSignalKind } from "../coaching/coaching-signal.ts";
import type { PinnedMetric } from "./pinned-metric.ts";
import type { NewField, RoutineChange } from "./routine-change.ts";
import type { CheckInSettings, NewCheckIn } from "./routine-manifest.ts";
import type { StoredRoutine } from "./routines.ts";
import type { EntryToLog, StoredEntry } from "./tracker-entries.ts";
import type { TrackerField } from "./tracker-fields.ts";

export interface NamedEntryToLog extends EntryToLog {
  readonly routineName: string;
}

export type RoutineTarget =
  | {
      readonly op: "set_up";
      readonly name: string;
      readonly writtenFields: readonly NewField[];
      readonly checkIn: NewCheckIn;
      readonly fields: readonly TrackerField[];
      readonly dayMeaning?: string;
      readonly timeZone: DateTime.TimeZone.Named;
    }
  | { readonly op: "log"; readonly entries: readonly NamedEntryToLog[] }
  | {
      readonly op: "correct";
      readonly entry: StoredEntry;
      readonly values: Readonly<Record<string, unknown>>;
    }
  | { readonly op: "delete_entry"; readonly entry: StoredEntry }
  | { readonly op: "confirm"; readonly entries: readonly StoredEntry[] }
  | {
      readonly op: "change";
      readonly routine: StoredRoutine;
      readonly change: RoutineChange;
      readonly checkIn: CheckInSettings;
      readonly fields: readonly TrackerField[];
      readonly pinnedMetrics: readonly PinnedMetric[] | undefined;
      readonly timeZone: DateTime.TimeZone.Named;
    }
  | { readonly op: "pause" | "resume"; readonly routine: StoredRoutine }
  | {
      readonly op: "hold";
      readonly routine: StoredRoutine;
      readonly until: string;
    }
  | {
      readonly op: "coaching";
      readonly level: CoachingLevel | undefined;
      readonly mute: readonly CoachingSignalKind[];
      readonly unmute: readonly CoachingSignalKind[];
    };
