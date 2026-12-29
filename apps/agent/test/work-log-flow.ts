import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";

import type { WrittenEntry } from "../src/work-log/work-log-entries.ts";
import { trustOfOwnerWords } from "../src/work-log/work-log-entry.ts";
import { workLogToolName } from "../src/work-log/work-log-tool-names.ts";
import type { WorkLogSubject } from "../src/work-log/work-log-values.ts";
import { WorkLog } from "../src/work-log/work-log.ts";
import { fakeModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { ringAlarm } from "./trigger-flow.ts";

export interface EntryRow extends Record<string, SqlStorageValue> {
  entry_id: string;
  subject_kind: string;
  subject_id: string;
  run_id: string;
  job_id: string | null;
  kind: string;
  outcome: string | null;
  text: string | null;
  finding_key: string | null;
  is_new: number | null;
  cost_usd: number | null;
  trust_level: string;
  may_hold_private_text: number;
  knows_private_text: number;
  record_ids: string;
}

export const entriesOf = (ownerId: string) =>
  rowsOf<EntryRow>(ownerId, "SELECT * FROM work_log_entries ORDER BY sequence");

export const writtenEntriesOf = async (ownerId: string) => {
  const entries = await entriesOf(ownerId);
  return entries.filter(({ outcome }) => outcome === null);
};

export const runEndsOf = async (ownerId: string) => {
  const entries = await entriesOf(ownerId);
  return entries.filter(({ outcome }) => outcome !== null);
};

export const logs = (
  ...entries: readonly [WrittenEntry, ...WrittenEntry[]]
) => ({
  callTool: workLogToolName,
  input: { op: "add", entries },
});

export const flatAt = (key: string, text: string): WrittenEntry => ({
  kind: "found",
  text,
  findingKey: key,
});

export const firesAgain = async (ownerId: string, scheduleId: string) => {
  await rowsOf(
    ownerId,
    `UPDATE schedules SET next_due_at = '${new Date(Date.now() - 1000).toISOString()}' WHERE schedule_id = '${scheduleId}'`
  );
  await ringAlarm(ownerId);
};

export const seedEntry = async (
  ownerId: string,
  subject: WorkLogSubject,
  {
    trust = {},
    recordIds = [],
    runId = "earlier-run",
    ...entry
  }: WrittenEntry & {
    readonly trust?: Partial<typeof trustOfOwnerWords>;
    readonly recordIds?: readonly string[];
    readonly runId?: string;
  }
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      WorkLog.pipe(
        Effect.flatMap((workLog) =>
          workLog.add(
            {
              run: { subject, runId },
              eventId: runId,
              trust: { ...trustOfOwnerWords, ...trust },
              recordIds,
            },
            entry
          )
        ),
        Effect.map(({ entryId }) => entryId)
      )
    )
  );

export const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

export const promptTextAt = (index: number) =>
  JSON.stringify(fakeModel.doGenerateCalls.at(index)?.prompt);
