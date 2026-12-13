import { sql } from "drizzle-orm";
import { Data, Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { pendingApprovalStates } from "../personal-agent/storage-values.ts";
import type { PendingApprovalState } from "../personal-agent/storage-values.ts";
import {
  proposalIdsOfWatches,
  triggerIdsNaming,
  waitingFireEventIdsOf,
} from "../trigger/trigger-forget.ts";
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
import { withReplacedNotes } from "./with-replaced-notes.ts";

export class ForgetScopeRefused extends Data.TaggedError("ForgetScopeRefused")<{
  readonly reason: "nothing_picked" | "unknown_ids" | "too_many";
}> {}

export interface ForgetPick {
  readonly noteIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly routineIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly triggerIds: readonly string[];
  readonly previewEventIds: readonly string[];
}

const sorted = (values: Iterable<string>) => [...new Set(values)].toSorted();

const idList = (ids: readonly string[]) => JSON.stringify(ids);

const idsOf = <Row extends Record<string, unknown>>(
  rows: readonly Row[],
  column: keyof Row & string
) => sorted(rows.map((row) => String(row[column])));

const existingIds = Effect.fnUntraced(function* existingIds(
  table: "notes" | "profile_entries" | "routines" | "files" | "triggers",
  column: "note_id" | "entry_id" | "routine_id" | "file_id" | "trigger_id",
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
  readonly triggerIds: readonly string[];
}

const sourceTurnsOf = Effect.fnUntraced(function* sourceTurnsOf({
  noteIds,
  profileEntryIds,
  routineIds,
  scheduleIds,
  fileIds,
  triggerIds,
}: PickedSources) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT source_event_id AS id FROM notes WHERE note_id IN (SELECT value FROM json_each(${idList(noteIds)}))
      UNION SELECT source_event_id FROM profile_entries WHERE entry_id IN (SELECT value FROM json_each(${idList(profileEntryIds)}))
      UNION SELECT source_event_id FROM routines WHERE routine_id IN (SELECT value FROM json_each(${idList(routineIds)}))
      UNION SELECT source_event_id FROM schedules WHERE schedule_id IN (SELECT value FROM json_each(${idList(scheduleIds)}))
      UNION SELECT source_event_id FROM triggers WHERE trigger_id IN (SELECT value FROM json_each(${idList(triggerIds)}))`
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

interface RowsInStates {
  readonly table: "pending_approvals" | "inbox_events";
  readonly idColumn: "pending_approval_id" | "event_id";
  readonly states: readonly string[];
}

const openApprovalStates: readonly PendingApprovalState[] = [
  "draft",
  "pending",
];

const openApprovals: RowsInStates = {
  table: "pending_approvals",
  idColumn: "pending_approval_id",
  states: openApprovalStates,
};

const finishedApprovals: RowsInStates = {
  table: "pending_approvals",
  idColumn: "pending_approval_id",
  states: pendingApprovalStates.filter(
    (state) => !openApprovalStates.includes(state)
  ),
};

const openEvents: RowsInStates = {
  table: "inbox_events",
  idColumn: "event_id",
  states: ["pending"],
};

const rowIdsInStates = Effect.fnUntraced(function* rowIdsInStates(
  { table, idColumn, states }: RowsInStates,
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
    sql`SELECT ${sql.raw(idColumn)} AS id FROM ${sql.raw(table)} WHERE rowid IN (SELECT value FROM json_each(${JSON.stringify(rowIds)})) AND state IN (SELECT value FROM json_each(${idList(states)}))`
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

interface CopySeed {
  readonly sourceTurns: readonly string[];
  readonly idCopies: readonly ScannedRow[];
  readonly previewEventIds: readonly string[];
}

const copiesWithOpenItemsOf = Effect.fnUntraced(
  function* copiesWithOpenItemsOf({
    sourceTurns,
    idCopies,
    previewEventIds,
  }: CopySeed) {
    const searchedIds = new Set<string>();
    const copies = [...idCopies];
    while (true) {
      const turnEventIds = turnsOf(sourceTurns, copies).filter(
        (eventId) => !previewEventIds.includes(eventId)
      );
      const rows = [
        ...copies,
        ...(yield* scanForTurns({ ids: turnEventIds, previewEventIds })),
      ];
      const unsearchedIds = [
        ...(yield* rowIdsInStates(openApprovals, rows)),
        ...(yield* rowIdsInStates(openEvents, rows)),
      ].filter((id) => !searchedIds.has(id));
      if (unsearchedIds.length === 0) {
        return { turnEventIds, rows };
      }
      for (const id of unsearchedIds) {
        searchedIds.add(id);
      }
      for (const copy of yield* scanForIds({
        ids: unsearchedIds,
        previewEventIds,
      })) {
        copies.push(copy);
      }
    }
  }
);

const turnsNamingFinishedApprovalsOf = Effect.fnUntraced(
  function* turnsNamingFinishedApprovalsOf(
    rows: readonly ScannedRow[],
    previewEventIds: readonly string[]
  ) {
    const namingRows = yield* scanForIds({
      ids: yield* rowIdsInStates(finishedApprovals, rows),
      previewEventIds,
    });
    return turnsOf([], namingRows);
  }
);

const copiesWithOneStepOfFinishedApprovalsOf = Effect.fnUntraced(
  function* copiesWithOneStepOfFinishedApprovalsOf(seed: CopySeed) {
    const plan = yield* copiesWithOpenItemsOf(seed);
    const namingTurns = yield* turnsNamingFinishedApprovalsOf(
      plan.rows,
      seed.previewEventIds
    );
    if (namingTurns.every((eventId) => plan.turnEventIds.includes(eventId))) {
      return plan;
    }
    return yield* copiesWithOpenItemsOf({
      ...seed,
      sourceTurns: [...seed.sourceTurns, ...namingTurns],
    });
  }
);

export const forgetScopeOf = Effect.fnUntraced(function* forgetScopeOf({
  noteIds: pickedNoteIds,
  profileEntryIds: pickedProfileEntryIds,
  routineIds: pickedRoutineIds,
  fileIds: pickedFileIds,
  triggerIds: pickedTriggerIds,
  previewEventIds,
}: ForgetPick) {
  if (
    pickedNoteIds.length +
      pickedProfileEntryIds.length +
      pickedRoutineIds.length +
      pickedFileIds.length +
      pickedTriggerIds.length ===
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
  const storedTriggerIds = yield* existingIds(
    "triggers",
    "trigger_id",
    pickedTriggerIds
  );
  if (
    storedTriggerIds.length !== sorted(pickedTriggerIds).length ||
    storedNoteIds.length !== sorted(pickedNoteIds).length ||
    fileIds.length !== sorted(pickedFileIds).length ||
    profileEntryIds.length !== sorted(pickedProfileEntryIds).length ||
    routineIds.length !== sorted(pickedRoutineIds).length
  ) {
    return yield* new ForgetScopeRefused({ reason: "unknown_ids" });
  }
  const derived = yield* fileDerivedRecordsOf(fileIds);
  const noteIds = yield* withReplacedNotes([
    ...storedNoteIds,
    ...derived.noteIds,
  ]);
  const { trackerEntryIds } = derived;
  const picksOneUnsplittableItem =
    storedNoteIds.length + fileIds.length + storedTriggerIds.length === 1 &&
    profileEntryIds.length + routineIds.length === 0;
  if (!picksOneUnsplittableItem && noteIds.length > maxPlannedNotes) {
    return yield* new ForgetScopeRefused({ reason: "too_many" });
  }
  const { scheduleIds, cancelledScheduleIds } = yield* schedulesOf(
    noteIds,
    [...noteIds, ...profileEntryIds, ...routineIds, ...fileIds],
    derived.scheduleIds
  );
  const recordIds = [
    ...noteIds,
    ...profileEntryIds,
    ...routineIds,
    ...(yield* trackerIdsOf(routineIds)),
    ...scheduleIds,
    ...fileIds,
    ...trackerEntryIds,
  ];
  const triggerIds = sorted([
    ...storedTriggerIds,
    ...(yield* triggerIdsNaming(recordIds)),
  ]);
  const copies = yield* scanForIds({
    ids: [
      ...recordIds,
      ...triggerIds,
      ...(yield* proposalIdsOfWatches(triggerIds)),
    ],
    previewEventIds,
  });
  const ownerContextCopies = yield* scanForOwnerContextTexts({
    ids: yield* profileTextsOf(profileEntryIds),
    previewEventIds,
  });
  const { turnEventIds, rows } = yield* copiesWithOneStepOfFinishedApprovalsOf({
    sourceTurns: yield* sourceTurnsOf({
      noteIds,
      profileEntryIds,
      routineIds,
      scheduleIds,
      fileIds,
      triggerIds,
    }),
    idCopies: [...copies, ...ownerContextCopies],
    previewEventIds,
  });
  if (!picksOneUnsplittableItem && turnEventIds.length > maxPlannedTurns) {
    return yield* new ForgetScopeRefused({ reason: "too_many" });
  }
  const waitingFireEventIds = yield* waitingFireEventIdsOf(
    rows
      .filter(({ store }) => store === "trigger_fires")
      .map(({ rowId }) => rowId)
  );
  return {
    noteIds,
    profileEntryIds,
    routineIds,
    fileIds,
    triggerIds,
    trackerEntryIds,
    scheduleIds,
    cancelledScheduleIds,
    pendingApprovalIds: yield* rowIdsInStates(openApprovals, rows),
    pendingEventIds: sorted([
      ...(yield* rowIdsInStates(openEvents, rows)),
      ...waitingFireEventIds,
    ]),
    turnEventIds,
    storeRows: yield* pickedStoreRows(rows, {
      noteIds,
      profileEntryIds,
      scheduleIds,
      fileIds,
    }),
  } satisfies ForgetScope;
});
