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

interface Note {
  id: string;
  /** The local day the Note was captured. */
  day: IsoDay;
  /** ISO date-time in UTC. */
  capturedAt: string;
  text: string;
  url: string | null;
  trustLevel: TrustLevel;
}

/** Text that code read from a photo, PDF, or voice message of the Owner. A receipt or a Polish text can write numbers with a decimal comma ("87,45"). */
interface FileExtract {
  id: string;
  name: string;
  kind: "photo" | "pdf" | "voice";
  /** The local day the File arrived. */
  day: IsoDay;
  /** ISO date-time in UTC. */
  receivedAt: string;
  text: string;
  trustLevel: TrustLevel;
}

/** One record of what Billy did, with no Owner text. kind is for example "NoteCaptured", "ScheduleSet", "ScheduleFired", "ReplySent", "WebSearched", or "ApprovalAnswered". */
interface JournalEntry {
  sequence: number;
  kind: string;
  /** The local day of the record. */
  day: IsoDay;
  /** ISO date-time in UTC. */
  recordedAt: string;
  /** The ids, codes, times, and numbers of the record. */
  fields: Record<string, Json>;
  trustLevel: TrustLevel;
}

/** One time at which a Reminder of the Owner is due. It is still to come: a Reminder that was sent is not here. A repeating Reminder has one row for each time in the next 62 days, all with the same id. */
interface Reminder {
  id: string;
  /** The local day it is due. */
  day: IsoDay;
  /** The local time it is due, "HH:MM". */
  time: string;
  /** ISO date-time in UTC. */
  dueAt: string;
  text: string;
  repeats: boolean;
  trustLevel: TrustLevel;
}

/** Inclusive bounds. Omit a bound for no limit. */
interface DayRange {
  from?: IsoDay;
  to?: IsoDay;
}

/** search keeps a row whose text holds every word of search, in order, as whole words, with no case and no accents: "dentist" does not match "Dental floss". */
interface TextFilter extends DayRange {
  search?: string;
}

interface JournalFilter extends DayRange {
  kinds?: string[];
}

/** The outcome of one read of api.call. It is never thrown.
 * ok: text is the result text, and data is the structured result or the parsed JSON of text, else null.
 * needs_owner: the read waits for the Owner's tap, so it did not run.
 * refused: code did not run it; reason is a fixed code, "make_it_an_intent" for a tool or call that is not a read.
 * failed: the read failed; kind is a fixed code, for example "timed_out", "service_error", "blocked", or "empty".
 *   "blocked" from read_page: the site showed a check or a block page in place of the page. Another read now gives the same. A browser in a Background Job sometimes gets the page, with no promise. */
type ReadResult =
  | { status: "ok"; text: string; data: Json | null }
  | { status: "needs_owner" }
  | { status: "refused"; reason: string }
  | { status: "failed"; kind: string };

/** A frozen, read-only snapshot of the declared sources, and live reads of connected services. Each call of a function is one read call. A function of a source that the sources do not declare throws. */
interface Api {
  /** Today in the Owner's time zone. */
  today: IsoDay;
  /** The Sunday that ends this week. It is today on a Sunday. */
  sunday: IsoDay;
  timeZone: string;
  trackers(): Promise<Tracker[]>;
  /** Entries of one declared Tracker, oldest first. */
  entries(trackerId: string, range?: DayRange): Promise<TrackerEntry[]>;
  /** One state per day from startedOn (or range.from) to yesterday (or range.to). */
  dayStates(trackerId: string, range?: DayRange): Promise<DayState[]>;
  /** Notes, oldest first. */
  notes(filter?: TextFilter): Promise<Note[]>;
  /** File extracts, oldest first. */
  fileExtracts(filter?: TextFilter): Promise<FileExtract[]>;
  /** Journal Entries of the declared journal range, oldest first. */
  journal(filter?: JournalFilter): Promise<JournalEntry[]>;
  /** Reminders, the earliest first. */
  reminders(filter?: TextFilter): Promise<Reminder[]>;
  /** Reads a connected service or the web: call("call_mcp_tool", input), call("search_web", input), or call("read_page", input), with the input of your own call of that tool. search_web data is { provider, results: [{ url, title, description }] }; read_page data is { url, markdown, truncated, characterCount, excerpts?, matchesNotShown? }, where url is the final URL. Code decides each read as your own call of the same tool and never asks the Owner. Only a read runs. */
  call(tool: string, input: Json): Promise<ReadResult>;
}

/** A refusal with no values: the data for the question is not there. "no_tracker": no Tracker holds what the question asks. "before_first_entry": the question asks about a period before the startedOn of a Tracker. trackerIds: the declared Trackers that the refusal is about, or []. */
interface NoData {
  kind: "no_tracker" | "before_first_entry";
  trackerIds: string[];
}

/** A change that the Script asks Billy to make: a tool of this reply and its input, exactly as you would call the tool. Billy decides it the same way as your own call of the tool: it runs, it waits for the Owner, or it is refused. */
interface Intent {
  tool: string;
  input: Json;
}

/** What run returns: the values, with Intents or not, or a refusal. Never values and a refusal together. */
type Outcome = { values: Json; intents?: Intent[] } | { noData: NoData };`;

export const runScriptDescription = `Runs a short JavaScript Script once and gives back its exact values. The Script reads a frozen, read-only snapshot of the Owner's records, and reads connected services and the web with api.call.
- Many reads: make each read with api.call, and return only the values.
- A question about each item of a set: get the full set first with a search, list, or query read, then read each item in one Script with api.call and compute the answer in code. A search for the word of the value does not answer such a question. Do not tell the Owner that the service cannot answer it before a Script reads each item.
- Records: when the query grammar of routines answers the question, use routines op query. Do not use routines op cannot_compute for a question that a Script can answer.
- sources: what the Script reads. trackerIds ([] when no Tracker holds what the question asks), and drafts: true only to read draft entries. notes: true, fileExtracts: true, reminders: true, and journal: { from?, to? } (a day range; keep it short). The Owner Context Block lists each Tracker with its id, fields and units, first day, and the day that an entry counts for, so a Script never needs to list them first.
- script: plain JavaScript with no types, no import, and no export. It declares async function run(api) and returns { values } or { noData }. It has no network other than api.call, no timers, and a small CPU and read-call limit, so read each Tracker once and compute in memory.
- In a Script with many reads, give api.call the input of your own call of that tool. You can make the search in the Script too, or make it yourself first and pass its URLs or ids to the Script. When you do not know the shape of a call_mcp_tool result, make one call_mcp_tool call yourself first. On needs_owner, make that call yourself so that the Owner can tap, then run the Script again.
- To take a value from the text of a read, match it loosely: a currency or unit can come before or after the number, and a number can have a thousands separator or a decimal comma. When a match finds nothing in a text that was read, return the short part of the text around the key word (for example "price" or "score") so that you need not make the read again.
- Return the numbers that answer the question with clear keys, and the counts that they rest on. Pair the days of two Trackers by their day meaning.
- When the data for the question is not there, return { noData } with no values. Each time you would say that the Owner has no data for a question, run a Script that returns noData instead of saying it in words alone, then tell the Owner with no number and run no other Script for that question.
- To make a change from what the Script computed (for example a reminder on each day that it found), return intents next to the values. Each Intent gets the same decision as your own call of that tool, and the result tells you for each one if it ran, waits for the Owner, or was refused.
- Every number in your reply comes from values; compute none yourself. Give only the answer, with no note on how it was computed. When the Owner asks how you got it, explain from the Script of this call.
The API:
\`\`\`ts
${scriptApiDeclaration}
\`\`\``;
