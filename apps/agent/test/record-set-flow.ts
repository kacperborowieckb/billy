import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";

import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import {
  notesOperationKey,
  notesToolName,
} from "../src/notes/notes-tool-names.ts";
import { Notes } from "../src/notes/notes.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import {
  schedulesOperationKey,
  schedulesToolName,
} from "../src/schedule/schedules-tool-names.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { workLogToolName } from "../src/work-log/work-log-tool-names.ts";
import { keepsProfileFact } from "./job-part-flow.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { sqlIn } from "./routine-flow.ts";
import { seedEntry } from "./work-log-flow.ts";

interface ToolCall {
  readonly callTool: string;
  readonly input: Record<string, unknown>;
}

export interface RecordSet {
  readonly name: string;
  readonly tool: string;
  readonly seed: (ownerId: string, index: number) => Promise<string>;
  readonly several: (ids: readonly string[]) => ToolCall;
  readonly one: (id: string) => ToolCall;
  readonly shownSql: string;
  readonly card: (count: number) => string;
}

export const seedReminder = async (ownerId: string, index: number) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Schedules.pipe(
        Effect.flatMap((schedules) =>
          schedules.set({
            action: { _tag: "SendText", text: `Reminder number ${index}` },
            setBy: "owner",
            dueAt: DateTime.makeUnsafe("2099-11-26T08:00:00Z"),
            sourceEventId: `seed-reminder-${index}`,
          })
        ),
        Effect.map(({ schedule }) => schedule.scheduleId)
      )
    )
  );

export const seedOpenLoop = async (ownerId: string, index: number) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({
            text: `Task number ${index}`,
            source: {
              eventId: `seed-note-${index}`,
              channel: "telegram",
              conversationId: "1",
              channelMessageId: String(index),
              trustLevel: "owner",
            },
            openLoop: { kind: "task" },
          })
        ),
        Effect.map(({ note }) => note.noteId)
      )
    )
  );

const seedFact = async (ownerId: string, index: number) => {
  const { entry } = await keepsProfileFact(ownerId, `Fact number ${index}`);
  return entry.entryId;
};

const seedWorkLogEntry = (ownerId: string, index: number) =>
  seedEntry(
    ownerId,
    { kind: "schedule", id: "flat-search" },
    { kind: "done", text: `Looked at page ${index}` }
  );

const workLogDelete = (entryIds: readonly string[]) => ({
  callTool: workLogToolName,
  input: { op: "delete", entryIds },
});

export const recordSets: readonly RecordSet[] = [
  {
    name: "a delete of Work Log entries",
    tool: workLogToolName,
    seed: seedWorkLogEntry,
    several: workLogDelete,
    one: (id) => workLogDelete([id]),
    shownSql: "SELECT entry_id AS id FROM work_log_entries",
    card: (count) => `Delete ${count} entries of the Work Log`,
  },
  {
    name: "a cancel of Reminders",
    tool: schedulesOperationKey("cancel"),
    seed: seedReminder,
    several: (scheduleIds) => ({
      callTool: schedulesToolName,
      input: { op: "cancel", scheduleIds },
    }),
    one: (scheduleId) => ({
      callTool: schedulesToolName,
      input: { op: "cancel", scheduleId },
    }),
    shownSql:
      "SELECT schedule_id AS id FROM schedules WHERE state = 'active' AND action = 'send_text'",
    card: (count) => `Cancel ${count} Reminders`,
  },
  {
    name: "a close of Open Loops",
    tool: notesOperationKey("close_loop"),
    seed: seedOpenLoop,
    several: (noteIds) => ({
      callTool: notesToolName,
      input: { op: "close_loop", noteIds, reason: "dropped" },
    }),
    one: (noteId) => ({
      callTool: notesToolName,
      input: { op: "close_loop", noteIds: [noteId], reason: "dropped" },
    }),
    shownSql: "SELECT note_id AS id FROM notes WHERE open_loop_state = 'open'",
    card: (count) => `Close ${count} Open Loops as dropped`,
  },
  {
    name: "a removal of Profile facts",
    tool: updateProfileToolName,
    seed: seedFact,
    several: (entryIds) => ({
      callTool: updateProfileToolName,
      input: { action: "remove", entryIds },
    }),
    one: (entryId) => ({
      callTool: updateProfileToolName,
      input: { action: "remove", entryId },
    }),
    shownSql: "SELECT entry_id AS id FROM profile_entries",
    card: (count) => `Remove ${count} facts from the Profile`,
  },
];

export const loadsToolOf = ({ tool }: RecordSet): ToolCall => ({
  callTool: loadToolsToolName,
  input: { names: [tool] },
});

export const shownIn = async (ownerId: string, { shownSql }: RecordSet) => {
  const rows = await sqlIn<{ id: string }>(ownerId, shownSql);
  return rows.map(({ id }) => id).toSorted();
};
