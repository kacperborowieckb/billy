import { RpcTarget } from "cloudflare:workers";

import type { FileKind } from "../file/file.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { DayStateName } from "../routine/routine-days.ts";
import type { RecordState } from "../routine/routine-values.ts";
import type { TrackerField } from "../routine/tracker-fields.ts";
import type { HandedOutRecords } from "./handed-out-records.ts";
import { matchesWholeWords } from "./word-search.ts";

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

export interface SnapshotNote {
  readonly id: string;
  readonly day: string;
  readonly capturedAt: string;
  readonly text: string;
  readonly url: string | null;
  readonly trustLevel: TrustLevel;
}

export interface SnapshotFileExtract {
  readonly id: string;
  readonly name: string;
  readonly kind: FileKind;
  readonly day: string;
  readonly receivedAt: string;
  readonly text: string;
  readonly trustLevel: TrustLevel;
}

export interface SnapshotJournalEntry {
  readonly sequence: number;
  readonly kind: string;
  readonly day: string;
  readonly recordedAt: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly trustLevel: TrustLevel;
}

export interface SnapshotReminder {
  readonly id: string;
  readonly day: string;
  readonly time: string;
  readonly dueAt: string;
  readonly text: string;
  readonly repeats: boolean;
  readonly trustLevel: TrustLevel;
}

export interface SnapshotRows {
  readonly trackers: readonly SnapshotTracker[];
  readonly entries: readonly SnapshotEntry[];
  readonly dayStates: readonly SnapshotDayState[];
  readonly notes: readonly SnapshotNote[] | null;
  readonly fileExtracts: readonly SnapshotFileExtract[] | null;
  readonly journal: readonly SnapshotJournalEntry[] | null;
  readonly reminders: readonly SnapshotReminder[] | null;
}

interface DayRange {
  readonly from?: string;
  readonly to?: string;
}

interface TextFilter extends DayRange {
  readonly search?: string;
}

interface JournalFilter extends DayRange {
  readonly kinds?: readonly string[];
}

const isInRange = (day: string, range: DayRange | undefined) =>
  (range?.from === undefined || day >= range.from) &&
  (range?.to === undefined || day <= range.to);

const matchesTextFilter = (
  row: { readonly day: string; readonly text: string },
  filter: TextFilter | undefined
) =>
  isInRange(row.day, filter) &&
  (filter?.search === undefined || matchesWholeWords(row.text, filter.search));

const declared = <Row>(rows: readonly Row[] | null, source: string) => {
  if (rows === null) {
    throw new Error(
      `${source} is not in the declared sources of this Script. Declare it and run the Script again.`
    );
  }
  return rows;
};

export class SourceSnapshot extends RpcTarget {
  readonly #rows: SnapshotRows;
  readonly #handedOut: HandedOutRecords;

  constructor(rows: SnapshotRows, handedOut: HandedOutRecords) {
    super();
    this.#rows = rows;
    this.#handedOut = handedOut;
  }

  #handedOutTracker(trackerId: string) {
    if (!this.#rows.trackers.some(({ id }) => id === trackerId)) {
      throw new Error(
        `Tracker ${trackerId} is not in the declared sources of this Script.`
      );
    }
    this.#handedOut.addId(trackerId);
  }

  trackers(): readonly SnapshotTracker[] {
    return this.#handedOut.add(this.#rows.trackers);
  }

  entries(trackerId: string, range?: DayRange): readonly SnapshotEntry[] {
    this.#handedOutTracker(trackerId);
    return this.#handedOut.add(
      this.#rows.entries.filter(
        (entry) => entry.trackerId === trackerId && isInRange(entry.day, range)
      )
    );
  }

  dayStates(trackerId: string, range?: DayRange): readonly SnapshotDayState[] {
    this.#handedOutTracker(trackerId);
    return this.#rows.dayStates.filter(
      (state) => state.trackerId === trackerId && isInRange(state.day, range)
    );
  }

  notes(filter?: TextFilter): readonly SnapshotNote[] {
    return this.#handedOut.add(
      declared(this.#rows.notes, "notes").filter((note) =>
        matchesTextFilter(note, filter)
      )
    );
  }

  fileExtracts(filter?: TextFilter): readonly SnapshotFileExtract[] {
    return this.#handedOut.add(
      declared(this.#rows.fileExtracts, "fileExtracts").filter((extract) =>
        matchesTextFilter(extract, filter)
      )
    );
  }

  reminders(filter?: TextFilter): readonly SnapshotReminder[] {
    return this.#handedOut.add(
      declared(this.#rows.reminders, "reminders").filter((reminder) =>
        matchesTextFilter(reminder, filter)
      )
    );
  }

  journal(filter?: JournalFilter): readonly SnapshotJournalEntry[] {
    return declared(this.#rows.journal, "journal").filter(
      (entry) =>
        isInRange(entry.day, filter) &&
        (filter?.kinds === undefined || filter.kinds.includes(entry.kind))
    );
  }
}

export const sourceSnapshotOf = (
  rows: SnapshotRows,
  handedOut: HandedOutRecords
) => new SourceSnapshot(rows, handedOut);
