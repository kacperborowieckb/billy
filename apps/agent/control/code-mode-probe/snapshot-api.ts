export type IsoDay = string;

export type FieldValue = number | string | boolean | null;

export interface TrackerField {
  readonly name: string;
  readonly type: "number" | "text" | "time";
  readonly unit?: string;
}

export interface Tracker {
  readonly id: string;
  readonly name: string;
  readonly routineName: string;
  readonly fields: readonly TrackerField[];
  readonly startedOn: IsoDay;
}

export interface TrackerEntry {
  readonly trackerId: string;
  readonly day: IsoDay;
  readonly loggedAt: string;
  readonly state: "done" | "skipped";
  readonly values: Readonly<Record<string, FieldValue>>;
}

export type DayStateName = "done" | "skipped" | "missing" | "paused";

export interface DayState {
  readonly day: IsoDay;
  readonly state: DayStateName;
}

export interface Note {
  readonly id: string;
  readonly createdAt: string;
  readonly title: string;
  readonly text: string;
}

export interface FileExtract {
  readonly id: string;
  readonly fileName: string;
  readonly kind: "photo" | "pdf" | "voice";
  readonly receivedAt: string;
  readonly text: string;
}

export interface DayRange {
  readonly from?: IsoDay;
  readonly to?: IsoDay;
}

export interface SnapshotData {
  readonly today: IsoDay;
  readonly timeZone: string;
  readonly trackers: readonly Tracker[];
  readonly entries: readonly TrackerEntry[];
  readonly pausedDays: Readonly<Record<string, readonly IsoDay[]>>;
  readonly notes: readonly Note[];
  readonly fileExtracts: readonly FileExtract[];
}

const inRange = (day: IsoDay, range: DayRange | undefined) =>
  (range?.from === undefined || day >= range.from) &&
  (range?.to === undefined || day <= range.to);

const nextDay = (day: IsoDay) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

const dayBefore = (day: IsoDay) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

// oxlint-disable-next-line unicorn/prefer-structured-clone
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const dayStatesOf = (
  data: SnapshotData,
  tracker: Tracker,
  range: DayRange | undefined
) => {
  const paused = new Set(data.pausedDays[tracker.id]);
  const stateByDay = new Map<string, DayStateName>();
  for (const entry of data.entries) {
    if (
      entry.trackerId === tracker.id &&
      (entry.state === "done" || !stateByDay.has(entry.day))
    ) {
      stateByDay.set(entry.day, entry.state);
    }
  }
  const from =
    range?.from !== undefined && range.from > tracker.startedOn
      ? range.from
      : tracker.startedOn;
  const last = dayBefore(data.today);
  const to = range?.to !== undefined && range.to < last ? range.to : last;
  const states: DayState[] = [];
  for (let day = from; day <= to; day = nextDay(day)) {
    states.push({
      day,
      state: paused.has(day) ? "paused" : (stateByDay.get(day) ?? "missing"),
    });
  }
  return states;
};

const settled = <T>(read: () => T): Promise<T> => {
  try {
    return Promise.resolve(copy(read()));
  } catch (error) {
    return Promise.reject(error);
  }
};

export const createSnapshotApi = (data: SnapshotData) => {
  const trackerOf = (trackerId: string) => {
    const tracker = data.trackers.find(
      (candidate) => candidate.id === trackerId
    );
    if (tracker === undefined) {
      throw new Error(`Unknown tracker id: ${trackerId}`);
    }
    return tracker;
  };

  return {
    today: data.today,
    timeZone: data.timeZone,
    trackers: () => settled(() => data.trackers),
    entries: (trackerId: string, range?: DayRange) =>
      settled(() => {
        trackerOf(trackerId);
        return data.entries.filter(
          (entry) => entry.trackerId === trackerId && inRange(entry.day, range)
        );
      }),
    dayStates: (trackerId: string, range?: DayRange) =>
      settled(() => dayStatesOf(data, trackerOf(trackerId), range)),
    notes: (range?: DayRange) =>
      settled(() =>
        data.notes.filter((note) => inRange(note.createdAt.slice(0, 10), range))
      ),
    fileExtracts: (range?: DayRange) =>
      settled(() =>
        data.fileExtracts.filter((extract) =>
          inRange(extract.receivedAt.slice(0, 10), range)
        )
      ),
  };
};

export type SnapshotApi = ReturnType<typeof createSnapshotApi>;
