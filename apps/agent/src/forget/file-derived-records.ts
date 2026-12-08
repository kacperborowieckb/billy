import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { scanForIds } from "./reference-scan.ts";

export interface DerivedRecords {
  readonly noteIds: readonly string[];
  readonly scheduleIds: readonly string[];
  readonly trackerEntryIds: readonly string[];
}

const idList = (ids: Iterable<string>) => JSON.stringify([...ids]);

const textReadTurnsOf = Effect.fnUntraced(function* textReadTurnsOf(
  fileIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT event_id AS id FROM file_text_reads WHERE file_id IN (SELECT value FROM json_each(${idList(fileIds)}))`
  );
  return rows.map(({ id }) => id);
});

const writingEventsOf = Effect.fnUntraced(function* writingEventsOf(
  turnEventIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const presses = yield* database.all<{ id: string }>(
    sql`SELECT event_id AS id FROM journal_entries WHERE kind = 'ApprovalAnswered' AND json_extract(record, '$.pendingApprovalId') IN (SELECT pending_approval_id FROM pending_approvals WHERE turn_event_id IN (SELECT value FROM json_each(${idList(turnEventIds)})))`
  );
  return [...turnEventIds, ...presses.map(({ id }) => id)];
});

const recordsWrittenBy = Effect.fnUntraced(function* recordsWrittenBy(
  turnEventIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const writers = sql`(SELECT value FROM json_each(${idList(yield* writingEventsOf(turnEventIds))}))`;
  const notes = yield* database.all<{ id: string }>(
    sql`SELECT note_id AS id FROM notes WHERE source_event_id IN ${writers}
      OR note_id IN (SELECT json_extract(record, '$.noteId') FROM journal_entries WHERE event_id IN ${writers} AND (kind = 'NoteCaptured' OR (kind = 'NoteUpdated' AND json_extract(record, '$.change') IN ('text', 'text_and_links'))))`
  );
  const schedules = yield* database.all<{ id: string }>(
    sql`SELECT schedule_id AS id FROM schedules WHERE action IN ('send_text', 'run_prompt') AND (source_event_id IN ${writers}
      OR schedule_id IN (SELECT json_extract(record, '$.scheduleId') FROM journal_entries WHERE event_id IN ${writers} AND kind IN ('ScheduleSet', 'ScheduleChanged')))`
  );
  const entries = yield* database.all<{ id: string }>(
    sql`SELECT entry_id AS id FROM tracker_entries WHERE source_event_id IN ${writers}
      UNION SELECT entry_id FROM entry_revisions WHERE source_event_id IN ${writers}`
  );
  return {
    noteIds: notes.map(({ id }) => id),
    scheduleIds: schedules.map(({ id }) => id),
    trackerEntryIds: entries.map(({ id }) => id),
  };
});

export const fileDerivedRecordsOf = Effect.fnUntraced(
  function* fileDerivedRecordsOf(
    fileIds: readonly string[],
    previewEventIds: readonly string[]
  ) {
    const noteIds = new Set<string>();
    const scheduleIds = new Set<string>();
    const trackerEntryIds = new Set<string>();
    const readTurns = new Set<string>();
    let newTurns = yield* textReadTurnsOf(fileIds);
    while (newTurns.length > 0) {
      for (const turn of newTurns) {
        readTurns.add(turn);
      }
      const written = yield* recordsWrittenBy(
        newTurns.filter((turn) => !previewEventIds.includes(turn))
      );
      const found = [
        [noteIds, written.noteIds],
        [scheduleIds, written.scheduleIds],
        [trackerEntryIds, written.trackerEntryIds],
      ] as const;
      const newIds = found.flatMap(([known, ids]) => {
        const unknown = ids.filter((id) => !known.has(id));
        for (const id of unknown) {
          known.add(id);
        }
        return unknown;
      });
      const copies = yield* scanForIds({ ids: newIds, previewEventIds });
      newTurns = [
        ...new Set(
          copies.flatMap(({ turnEventId }) =>
            turnEventId === undefined || readTurns.has(turnEventId)
              ? []
              : [turnEventId]
          )
        ),
      ];
    }
    return {
      noteIds: [...noteIds].toSorted(),
      scheduleIds: [...scheduleIds].toSorted(),
      trackerEntryIds: [...trackerEntryIds].toSorted(),
    } satisfies DerivedRecords;
  }
);
