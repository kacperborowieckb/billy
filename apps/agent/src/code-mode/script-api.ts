export const runScriptToolName = "run_script";

export const scriptApiDeclaration = `/** A day in the Owner's time zone, "YYYY-MM-DD". */
type IsoDay = string;
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type TrustLevel = "owner" | "untrusted";

interface TrackerField {
  key: string;
  type: "done" | "number" | "count" | "duration" | "choice" | "scale" | "text" | "time";
  label?: string;
  /** Numbers of this field are in this unit. */
  unit?: string;
  options?: string[];
  optional?: boolean;
}

interface Tracker {
  id: string;
  name: string;
  version: number;
  fields: TrackerField[];
  /** The day of the first confirmed entry, or null. No data exists before it. */
  startedOn: IsoDay | null;
  /** Which day an entry counts for, for example "the night that ends on the morning of this day". Pair days of two Trackers with it. */
  dayMeaning: string;
  trustLevel: TrustLevel;
}

interface TrackerEntry {
  id: string;
  trackerId: string;
  trackerVersion: number;
  /** The day the entry counts for. Read it with the dayMeaning of its Tracker. */
  day: IsoDay;
  /** ISO date-time in UTC when the entry was logged. */
  loggedAt: string;
  /** "draft" only when the sources declare drafts. */
  state: "confirmed" | "draft";
  /** Keys are field keys. A done field is true or false. Numbers are in the unit of the field. A day can have many entries. */
  values: Record<string, Json>;
  trustLevel: TrustLevel;
}

/** "missing": no entry on a day that the check-in was due. "paused": the Routine was paused. A day with no due check-in and no entry has no state. */
interface DayState {
  trackerId: string;
  day: IsoDay;
  state: "done" | "skipped" | "missing" | "paused";
}

/** Inclusive bounds. Omit a bound for no limit. */
interface DayRange {
  from?: IsoDay;
  to?: IsoDay;
}

/** A frozen, read-only snapshot of the declared Trackers. Each call of a function is one read call. */
interface Api {
  /** Today in the Owner's time zone. */
  today: IsoDay;
  timeZone: string;
  trackers(): Promise<Tracker[]>;
  /** Entries of one declared Tracker, oldest first. */
  entries(trackerId: string, range?: DayRange): Promise<TrackerEntry[]>;
  /** One state per day from startedOn (or range.from) to yesterday (or range.to). */
  dayStates(trackerId: string, range?: DayRange): Promise<DayState[]>;
}

/** A refusal with no values: the data for the question is not there. "no_tracker": no Tracker holds what the question asks. "before_first_entry": the question asks about a period before the startedOn of a Tracker. trackerIds: the declared Trackers that the refusal is about, or []. */
interface NoData {
  kind: "no_tracker" | "before_first_entry";
  trackerIds: string[];
}

/** What run returns: the values, or a refusal. Never both. */
type Outcome = { values: Json } | { noData: NoData };`;

export const runScriptDescription = `Runs a short JavaScript Script once over a frozen, read-only snapshot of the Owner's Trackers and gives back its exact values. Use it for a question about the Owner's records that the routines query grammar cannot answer (a correlation, a percentile, a trend, a comparison of Trackers or of groups of days, a time of day), instead of routines op cannot_compute. When the grammar answers the question, use routines op query.
- sources: the trackerIds that the Script reads ([] when no Tracker holds what the question asks), and drafts: true only to read draft entries. The Owner Context Block lists each Tracker with its id, fields and units, first day, and the day that an entry counts for, so a Script never needs to list them first.
- script: plain JavaScript with no types, no import, and no export. It declares async function run(api) and returns { values } or { noData }. It has no network, no timers, and a small CPU and read-call limit, so read each Tracker once and compute in memory.
- Return the numbers that answer the question with clear keys, and the counts that they rest on. Pair the days of two Trackers by their day meaning.
- When the data for the question is not there, return { noData } with no values. Each time you would say that the Owner has no data for a question, run a Script that returns noData instead of saying it in words alone, then tell the Owner with no number and run no other Script for that question.
- Every number in your reply comes from values; compute none yourself. Give only the answer, with no note on how it was computed. When the Owner asks how you got it, explain from the Script of this call.
The API:
\`\`\`ts
${scriptApiDeclaration}
\`\`\``;
