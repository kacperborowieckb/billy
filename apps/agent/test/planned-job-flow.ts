import { DateTime } from "effect";

import { plannedJobsToolName } from "../src/planned-job/planned-job-values.ts";
import { localDueTimeFormat } from "../src/time/local-due-time.ts";
import type { ScriptedPlanning } from "./fake-look-model.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { briefEnds, fireDue, makeDue } from "./nights-and-briefs.ts";

export const plannedTask = "check if the spring race has free places again";

export const plannedReason = "the places open again tomorrow morning";

const ownerZone = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

const two = (value: number) => String(value).padStart(2, "0");

export const localTimeIn = (days: number) => {
  const { year, month, day, hour, minute } = DateTime.toParts(
    DateTime.setZone(DateTime.add(DateTime.nowUnsafe(), { days }), ownerZone)
  );
  return `${year}-${two(month)}-${two(day)}T${two(hour)}:${two(minute)}`.slice(
    0,
    localDueTimeFormat.length
  );
};

export const plans =
  (extra: Record<string, unknown> = {}): ScriptedPlanning =>
  ({ findings }) => ({
    answer: {
      job: {
        task: plannedTask,
        help: "research",
        dueAt: localTimeIn(1),
        reason: plannedReason,
        findings: findings.map(({ id }) => id),
        privateWords: [],
        ...extra,
      },
    },
  });

interface PlannedRow extends Record<string, SqlStorageValue> {
  planned_job_id: string;
  schedule_id: string;
  task: string;
  reason: string;
  state: string;
  due_at: string;
  finding_ids: string;
  trust_level: string;
  start_event_id: string | null;
}

export const plannedRowsOf = (ownerId: string) =>
  rowsOf<PlannedRow>(ownerId, "SELECT * FROM planned_jobs ORDER BY rowid");

export const plannedStatesOf = async (ownerId: string) => {
  const rows = await plannedRowsOf(ownerId);
  return rows.map(({ state }) => state);
};

export const firesPlannedJob = async (ownerId: string) => {
  await briefEnds(ownerId);
  await makeDue(ownerId, "action = 'planned_job'");
  await fireDue(ownerId);
  await briefEnds(ownerId);
};

export const goalReasonsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ reason: string }>(
    ownerId,
    "SELECT reason FROM wake_reasons WHERE subject_kind = 'goal_plan' ORDER BY woke_at, rowid"
  );
  return rows.map(({ reason }) => reason);
};

export const asksForPlannedJob = (
  op: string,
  input: Record<string, unknown> = {}
) => ({ callTool: plannedJobsToolName, input: { op, ...input } });
