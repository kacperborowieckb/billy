import { sql } from "drizzle-orm";
import { Data, Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { fileDerivedRecordsOf } from "./file-derived-records.ts";
import { keepOnlyPickedRows } from "./forget-picked-rows.ts";
import type { PickedIds } from "./forget-picked-rows.ts";
import { maxPlannedNotes, maxPlannedTurns } from "./forget-plan.ts";
import type { ForgetScope } from "./forget-plan.ts";
import {
  scanForIds,
  scanForOwnerContextTexts,
  scanForTurns,
} from "./reference-scan.ts";
import type { ScannedRow } from "./reference-scan.ts";

export class ForgetScopeRefused extends Data.TaggedError("ForgetScopeRefused")<{
  readonly reason: "nothing_picked" | "unknown_ids" | "too_many";
}> {}

export interface ForgetPick {
  readonly noteIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly routineIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly previewEventIds: readonly string[];
}

const sorted = (values: Iterable<string>) => [...new Set(values)].toSorted();

const idList = (ids: readonly string[]) => JSON.stringify(ids);

const idsOf = <Row extends Record<string, unknown>>(
  rows: readonly Row[],
  column: keyof Row & string
) => sorted(rows.map((row) => String(row[column])));

const existingIds = Effect.fnUntraced(function* existingIds(
  table: "notes" | "profile_entries" | "routines" | "files",
  column: "note_id" | "entry_id" | "routine_id" | "file_id",
  ids: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT ${sql.raw(column)} AS id FROM ${sql.raw(table)} WHERE ${sql.raw(column)} IN (SELECT value FROM json_each(${idList(ids)}))`
  );
  return idsOf(rows, "id");
});

const profileTextsOf = Effect.fnUntraced(function* profileTextsOf(
  profileEntryIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ text: string }>(
    sql`SELECT text FROM profile_entries WHERE entry_id IN (SELECT value FROM json_each(${idList(profileEntryIds)}))`
  );
  return sorted(rows.map(({ text }) => text));
});

const trackerIdsOf = Effect.fnUntraced(function* trackerIdsOf(
  routineIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT tracker_id AS id FROM trackers WHERE routine_id IN (SELECT value FROM json_each(${idList(routineIds)}))`
  );
  return idsOf(rows, "id");
});

interface PickedSources {
  readonly noteIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly routineIds: readonly string[];
  readonly scheduleIds: readonly string[];
  readonly fileIds: readonly string[];
}

const sourceTurnsOf = Effect.fnUntraced(function* sourceTurnsOf({
  noteIds,
  profileEntryIds,
  routineIds,
  scheduleIds,
  fileIds,
}: PickedSources) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT source_event_id AS id FROM notes WHERE note_id IN (SELECT value FROM json_each(${idList(noteIds)}))
      UNION SELECT source_event_id FROM profile_entries WHERE entry_id IN (SELECT value FROM json_each(${idList(profileEntryIds)}))
      UNION SELECT source_event_id FROM routines WHERE routine_id IN (SELECT value FROM json_each(${idList(routineIds)}))
      UNION SELECT source_event_id FROM schedules WHERE schedule_id IN (SELECT value FROM json_each(${idList(scheduleIds)}))
`
  );
  const fileRows = yield* database.all<{ id: string }>(
    sql`SELECT source_event_id AS id FROM files WHERE file_id IN (SELECT value FROM json_each(${idList(fileIds)}))`
  );
  const answeringRows = yield* database.all<{ id: string }>(
    sql`SELECT json_extract(record, '$.turnEventId') AS id FROM journal_entries WHERE kind = 'AnsweredByTurn' AND event_id IN (SELECT value FROM json_each(${idList(idsOf(fileRows, "id"))}))`
  );
  return idsOf([...rows, ...fileRows, ...answeringRows], "id");
});

const schedulesOf = Effect.fnUntraced(function* schedulesOf(
  noteIds: readonly string[],
  namedIds: readonly string[],
  derivedScheduleIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string; state: string }>(
    sql`SELECT schedule_id AS id, state FROM schedules
      WHERE note_id IN (SELECT value FROM json_each(${idList(noteIds)}))
        OR schedule_id IN (SELECT value FROM json_each(${idList(derivedScheduleIds)}))
        OR schedule_id IN (SELECT schedule_id FROM schedule_open_loops WHERE note_id IN (SELECT value FROM json_each(${idList(noteIds)})))
        OR EXISTS (SELECT 1 FROM json_each(${idList(namedIds)}) AS named WHERE instr(schedules.text, named.value) > 0)`
  );
  return {
    scheduleIds: idsOf(rows, "id"),
    cancelledScheduleIds: sorted(
      rows.filter(({ state }) => state === "active").map(({ id }) => id)
    ),
  };
});

interface OpenRows {
  readonly table: "pending_approvals" | "inbox_events";
  readonly idColumn: "pending_approval_id" | "event_id";
  readonly openStates: readonly string[];
}

const openRowIdsOf = Effect.fnUntraced(function* openRowIdsOf(
  { table, idColumn, openStates }: OpenRows,
  rows: readonly ScannedRow[]
) {
  const { database } = yield* AgentStorage;
  const rowIds = rows
    .filter(({ store }) => store === table)
    .map(({ rowId }) => rowId);
  if (rowIds.length === 0) {
    return [];
  }
  const found = yield* database.all<{ id: string }>(
    sql`SELECT ${sql.raw(idColumn)} AS id FROM ${sql.raw(table)} WHERE rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)})) AND state IN (SELECT value FROM json_each(${idList(openStates)}))`
  );
  return idsOf(found, "id");
});

const tracesOfPartRows = Effect.fnUntraced(function* tracesOfPartRows(
  rows: readonly ScannedRow[],
  previewEventIds: readonly string[]
) {
  const rowIds = rows
    .filter(({ store }) => store === "trace_request_parts")
    .map(({ rowId }) => rowId);
  if (rowIds.length === 0) {
    return [];
  }
  const { database } = yield* AgentStorage;
  const found = yield* database.all<{ id: string }>(
    sql`SELECT DISTINCT tt.event_id AS id FROM trace_request_parts p
      JOIN trace_request_part_uses u ON u.kind = p.kind AND u.task = p.task AND u.hash = p.hash
      JOIN turn_traces tt ON tt.sequence = u.trace_sequence
      WHERE p.rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)}))
        AND tt.event_id NOT IN (SELECT value FROM json_each(${idList(previewEventIds)}))`
  );
  return idsOf(found, "id");
});

const storeRowsOf = (rows: readonly ScannedRow[]) => {
  const byStore = new Map<string, Set<number>>();
  for (const { store, rowId } of rows) {
    byStore.set(store, (byStore.get(store) ?? new Set()).add(rowId));
  }
  return [...byStore.entries()]
    .toSorted(([first], [second]) => first.localeCompare(second))
    .map(([store, rowIds]) => ({
      store,
      rowIds: [...rowIds].toSorted((first, second) => first - second),
    }));
};

const pickedStoreRows = Effect.fnUntraced(function* pickedStoreRows(
  rows: readonly ScannedRow[],
  picked: PickedIds
) {
  const byStore = new Map(
    storeRowsOf(rows).map(({ store, rowIds }) => [store, new Set(rowIds)])
  );
  yield* keepOnlyPickedRows(byStore, picked);
  return [...byStore.entries()]
    .filter(([, rowIds]) => rowIds.size > 0)
    .map(([store, rowIds]) => ({
      store,
      rowIds: [...rowIds].toSorted((first, second) => first - second),
    }));
});

const turnsOf = (sourceTurns: readonly string[], rows: readonly ScannedRow[]) =>
  sorted([
    ...sourceTurns,
    ...rows.flatMap(({ turnEventId }) =>
      turnEventId === undefined ? [] : [turnEventId]
    ),
  ]);

export const forgetScopeOf = Effect.fnUntraced(function* forgetScopeOf({
  noteIds: pickedNoteIds,
  profileEntryIds: pickedProfileEntryIds,
  routineIds: pickedRoutineIds,
  fileIds: pickedFileIds,
  previewEventIds,
}: ForgetPick) {
  if (
    pickedNoteIds.length +
      pickedProfileEntryIds.length +
      pickedRoutineIds.length +
      pickedFileIds.length ===
    0
  ) {
    return yield* new ForgetScopeRefused({ reason: "nothing_picked" });
  }
  const storedNoteIds = yield* existingIds("notes", "note_id", pickedNoteIds);
  const profileEntryIds = yield* existingIds(
    "profile_entries",
    "entry_id",
    pickedProfileEntryIds
  );
  const routineIds = yield* existingIds(
    "routines",
    "routine_id",
    pickedRoutineIds
  );
  const fileIds = yield* existingIds("files", "file_id", pickedFileIds);
  if (
    storedNoteIds.length !== sorted(pickedNoteIds).length ||
    fileIds.length !== sorted(pickedFileIds).length ||
    profileEntryIds.length !== sorted(pickedProfileEntryIds).length ||
    routineIds.length !== sorted(pickedRoutineIds).length
  ) {
    return yield* new ForgetScopeRefused({ reason: "unknown_ids" });
  }
  const derived = yield* fileDerivedRecordsOf(fileIds, previewEventIds);
  const noteIds = sorted([...storedNoteIds, ...derived.noteIds]);
  const { trackerEntryIds } = derived;
  const picksOneFileOnly =
    fileIds.length === 1 &&
    storedNoteIds.length + profileEntryIds.length + routineIds.length === 0;
  if (!picksOneFileOnly && noteIds.length > maxPlannedNotes) {
    return yield* new ForgetScopeRefused({ reason: "too_many" });
  }
  const { scheduleIds, cancelledScheduleIds } = yield* schedulesOf(
    noteIds,
    [...noteIds, ...profileEntryIds, ...routineIds, ...fileIds],
    derived.scheduleIds
  );
  const copies = yield* scanForIds({
    ids: [
      ...noteIds,
      ...profileEntryIds,
      ...routineIds,
      ...(yield* trackerIdsOf(routineIds)),
      ...scheduleIds,
      ...fileIds,
      ...trackerEntryIds,
    ],
    previewEventIds,
  });
  const ownerContextCopies = yield* scanForOwnerContextTexts({
    ids: yield* profileTextsOf(profileEntryIds),
    previewEventIds,
  });
  const openApprovals: OpenRows = {
    table: "pending_approvals",
    idColumn: "pending_approval_id",
    openStates: ["draft", "pending"],
  };
  const openEvents: OpenRows = {
    table: "inbox_events",
    idColumn: "event_id",
    openStates: ["pending"],
  };
  const idCopies = [...copies, ...ownerContextCopies];
  const openItemCopies = yield* scanForIds({
    ids: [
      ...(yield* openRowIdsOf(openApprovals, idCopies)),
      ...(yield* openRowIdsOf(openEvents, idCopies)),
    ],
    previewEventIds,
  });
  const turnEventIds = sorted([
    ...turnsOf(
      yield* sourceTurnsOf({
        noteIds,
        profileEntryIds,
        routineIds,
        scheduleIds,
        fileIds,
      }),
      [...idCopies, ...openItemCopies]
    ),
    ...(yield* tracesOfPartRows(copies, previewEventIds)),
  ]).filter((eventId) => !previewEventIds.includes(eventId));
  if (!picksOneFileOnly && turnEventIds.length > maxPlannedTurns) {
    return yield* new ForgetScopeRefused({ reason: "too_many" });
  }
  const turnRows = yield* scanForTurns({
    ids: turnEventIds,
    previewEventIds,
  });
  const rows = [...idCopies, ...openItemCopies, ...turnRows];
  return {
    noteIds,
    profileEntryIds,
    routineIds,
    fileIds,
    trackerEntryIds,
    scheduleIds,
    cancelledScheduleIds,
    pendingApprovalIds: yield* openRowIdsOf(openApprovals, rows),
    pendingEventIds: yield* openRowIdsOf(openEvents, rows),
    turnEventIds,
    storeRows: yield* pickedStoreRows(rows, {
      noteIds,
      profileEntryIds,
      scheduleIds,
      fileIds,
    }),
  } satisfies ForgetScope;
});
