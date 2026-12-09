import { WorkerEntrypoint } from "cloudflare:workers";

import type { TrustLevel } from "../notes/note.ts";
import type { DayStateName } from "../routine/routine-days.ts";
import type { RecordState } from "../routine/routine-values.ts";
import type { TrackerField } from "../routine/tracker-fields.ts";

export interface SnapshotTracker {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly fields: readonly TrackerField[];
  readonly startedOn: string | null;
  readonly dayMeaning: string;
  readonly trustLevel: TrustLevel;
}

export interface SnapshotEntry {
  readonly id: string;
  readonly trackerId: string;
  readonly trackerVersion: number;
  readonly day: string;
  readonly loggedAt: string;
  readonly state: RecordState;
  readonly values: Readonly<Record<string, unknown>>;
  readonly trustLevel: TrustLevel;
}

export interface SnapshotDayState {
  readonly trackerId: string;
  readonly day: string;
  readonly state: DayStateName;
}

export interface TrackerSnapshotRows {
  readonly trackers: readonly SnapshotTracker[];
  readonly entries: readonly SnapshotEntry[];
  readonly dayStates: readonly SnapshotDayState[];
}

interface DayRange {
  readonly from?: string;
  readonly to?: string;
}

const isInRange = (day: string, range: DayRange | undefined) =>
  (range?.from === undefined || day >= range.from) &&
  (range?.to === undefined || day <= range.to);

export class TrackerSnapshot extends WorkerEntrypoint<
  Env,
  TrackerSnapshotRows
> {
  private declaredTracker(trackerId: string) {
    if (!this.ctx.props.trackers.some(({ id }) => id === trackerId)) {
      throw new Error(
        `Tracker ${trackerId} is not in the declared sources of this Script.`
      );
    }
  }

  trackers(): readonly SnapshotTracker[] {
    return this.ctx.props.trackers;
  }

  entries(trackerId: string, range?: DayRange): readonly SnapshotEntry[] {
    this.declaredTracker(trackerId);
    return this.ctx.props.entries.filter(
      (entry) => entry.trackerId === trackerId && isInRange(entry.day, range)
    );
  }

  dayStates(trackerId: string, range?: DayRange): readonly SnapshotDayState[] {
    this.declaredTracker(trackerId);
    return this.ctx.props.dayStates.filter(
      (state) => state.trackerId === trackerId && isInRange(state.day, range)
    );
  }
}

interface TrackerSnapshotLoopback {
  readonly TrackerSnapshot: (options: {
    readonly props: TrackerSnapshotRows;
  }) => Fetcher;
}

export const trackerSnapshotBindingOf =
  (exports: Cloudflare.Exports) => (rows: TrackerSnapshotRows) =>
    (exports as unknown as TrackerSnapshotLoopback).TrackerSnapshot({
      props: rows,
    });
