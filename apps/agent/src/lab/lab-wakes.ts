import { and, asc, desc, eq, lte, max, notExists } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import { wakeReasonRows } from "../wake-reason/wake-reason-schema.ts";
import { wakeReasonText } from "../wake-reason/wake-reason-text.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import type { LabRun } from "./lab-run-schema.ts";
import type { LabOutcome } from "./lab-values.ts";

const outcomeOfWake = {
  unfinished: "unfinished",
  job_started: "done",
  planned: "done",
  work_done: "done",
  help_ready: "done",
  nothing_useful: "silent",
  nothing_new: "silent",
  nothing_due: "silent",
  other_goal_chosen: "silent",
  quiet_week: "silent",
  waits_for_owner: "silent",
  budget: "skipped",
  cost_limit: "skipped",
  message_limit: "skipped",
  daily_limit: "skipped",
  quiet_hours: "held",
  muted: "skipped",
  joined_brief: "skipped",
  paused: "held",
  already_running: "skipped",
  no_free_place: "skipped",
  job_not_started: "failed",
  no_consent: "skipped",
  not_trusted: "skipped",
  too_late: "skipped",
  no_time_zone: "skipped",
  subject_changed: "superseded",
  owner_first: "superseded",
  interrupted: "failed",
  failed: "failed",
} satisfies Record<WakeReason, LabOutcome>;

type WakeRow = typeof wakeReasonRows.$inferSelect;

export const wakesOfEvent = Effect.fnUntraced(function* wakesOfEvent(
  eventId: string
) {
  const { database } = yield* AgentStorage;
  return yield* database
    .select()
    .from(wakeReasonRows)
    .where(eq(wakeReasonRows.eventId, eventId))
    .orderBy(asc(wakeReasonRows.wokeAt), asc(wakeReasonRows.subjectId));
});

export const wakeTextsOf = (rows: readonly WakeRow[]) => [
  ...new Set(rows.map(({ reason }) => wakeReasonText[reason])),
];

const outcomesFromMostTelling = [
  "failed",
  "unfinished",
  "done",
  "held",
  "superseded",
  "skipped",
  "silent",
] as const satisfies readonly LabOutcome[];

const outcomeOfRows = (rows: readonly WakeRow[]): LabOutcome => {
  const outcomes = new Set<LabOutcome>(
    rows.map(({ reason }) => outcomeOfWake[reason])
  );
  return (
    outcomesFromMostTelling.find((outcome) => outcomes.has(outcome)) ??
    "unfinished"
  );
};

export const wakeRunIdPrefix = "wake-";

export const labRunOfWake = (
  eventId: string,
  rows: readonly WakeRow[]
): LabRun | undefined => {
  const [first] = rows;
  return first === undefined
    ? undefined
    : {
        id: `${wakeRunIdPrefix}${eventId}`,
        recordedAt: first.wokeAt,
        eventId,
        kind: `wake_${first.subjectKind}`,
        outcome: outcomeOfRows(rows),
        reason: wakeTextsOf(rows).join(" "),
        tools: [],
        modelSteps: 0,
        costUsd: null,
      };
};

export const newestWakesWithoutTrace = Effect.fnUntraced(
  function* newestWakesWithoutTrace(until: string | undefined, limit: number) {
    const { database } = yield* AgentStorage;
    const events = yield* database
      .select({ eventId: wakeReasonRows.eventId })
      .from(wakeReasonRows)
      .where(
        and(
          until === undefined ? undefined : lte(wakeReasonRows.wokeAt, until),
          notExists(
            database
              .select({ sequence: turnTraces.sequence })
              .from(turnTraces)
              .where(eq(turnTraces.eventId, wakeReasonRows.eventId))
          )
        )
      )
      .groupBy(wakeReasonRows.eventId)
      .orderBy(desc(max(wakeReasonRows.wokeAt)))
      .limit(limit);
    const runs: LabRun[] = [];
    for (const { eventId } of events) {
      const run = labRunOfWake(eventId, yield* wakesOfEvent(eventId));
      if (run !== undefined) {
        runs.push(run);
      }
    }
    return runs;
  }
);
