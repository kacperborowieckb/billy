import { sql } from "drizzle-orm";
import { Data, Effect } from "effect";

import type { ContactDetailName } from "../contact-details/contact-detail-names.ts";
import {
  contactDetailsOfForget,
  sourceTurnsOfContactDetails,
} from "../contact-details/contact-details-forget.ts";
import {
  goalPlanIdsOfProfileEntries,
  turnEventIdsOfGoalHelps,
  turnEventIdsOfGoalPlans,
} from "../goal-plan/goal-plan-forget.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  proposalIdsOfWatches,
  triggerIdsNaming,
  waitingFireEventIdsOf,
} from "../trigger/trigger-forget.ts";
import { reachOfForget } from "../work-log/work-log-forget.ts";
import { fileDerivedRecordsOf } from "./file-derived-records.ts";
import { pickedStoreRows, withoutItsTurn } from "./forget-copies.ts";
import { copiesWithPagesOf } from "./forget-page-copies.ts";
import { maxPlannedNotes, maxPlannedTurns } from "./forget-plan.ts";
import type { ForgetScope } from "./forget-plan.ts";
import { scanForIds, scanForOwnerContextTexts } from "./reference-scan.ts";
import { openApprovals, openEvents, rowIdsInStates } from "./rows-in-states.ts";
import { sortedUnique } from "./sorted-unique.ts";
import { withReplacedNotes } from "./with-replaced-notes.ts";

export class ForgetScopeRefused extends Data.TaggedError("ForgetScopeRefused")<{
  readonly reason: "nothing_picked" | "unknown_ids" | "too_many";
}> {}

export interface ForgetPick {
  readonly noteIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly contactDetailNames: readonly ContactDetailName[];
  readonly routineIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly triggerIds: readonly string[];
  readonly goalPlanIds: readonly string[];
  readonly previewEventIds: readonly string[];
}

const idList = (ids: readonly string[]) => JSON.stringify(ids);

const idsOf = <Row extends Record<string, unknown>>(
  rows: readonly Row[],
  column: keyof Row & string
) => sortedUnique(rows.map((row) => String(row[column])));

const existingIds = Effect.fnUntraced(function* existingIds(
  table:
    | "notes"
    | "profile_entries"
    | "routines"
    | "files"
    | "triggers"
    | "goal_plans",
  column:
    | "note_id"
    | "entry_id"
    | "routine_id"
    | "file_id"
    | "trigger_id"
    | "goal_plan_id",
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
  return sortedUnique(rows.map(({ text }) => text));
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
  readonly contactDetailIds: readonly string[];
  readonly routineIds: readonly string[];
  readonly scheduleIds: readonly string[];
  readonly fileIds: readonly string[];
  readonly triggerIds: readonly string[];
  readonly goalPlanIds: readonly string[];
}

const sourceTurnsOf = Effect.fnUntraced(function* sourceTurnsOf({
  noteIds,
  profileEntryIds,
  contactDetailIds,
  routineIds,
  scheduleIds,
  fileIds,
  triggerIds,
  goalPlanIds,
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
  const helpSourceIds = [...goalPlanIds, ...noteIds, ...triggerIds];
  return sortedUnique([
    ...idsOf([...rows, ...fileRows, ...answeringRows], "id"),
    ...(yield* sourceTurnsOfContactDetails(contactDetailIds)),
    ...(yield* turnEventIdsOfGoalPlans(goalPlanIds)),
    ...(yield* turnEventIdsOfGoalHelps(helpSourceIds)),
  ]);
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
    cancelledScheduleIds: sortedUnique(
      rows.filter(({ state }) => state === "active").map(({ id }) => id)
    ),
  };
});

interface ForgottenRecords {
  readonly recordIds: readonly string[];
  readonly triggerIds: readonly string[];
  readonly profileEntryIds: readonly string[];
  readonly sourceTurns: readonly string[];
  readonly previewEventIds: readonly string[];
}

const reachThroughCopiesOf = Effect.fnUntraced(function* reachThroughCopiesOf(
  {
    recordIds,
    triggerIds,
    profileEntryIds,
    sourceTurns,
    previewEventIds,
  }: ForgottenRecords,
  copyFileIds: readonly string[]
) {
  const { jobIds, jobFileIds, entryIds } = yield* reachOfForget({
    recordIds: [...recordIds, ...triggerIds, ...copyFileIds],
    sourceEventIds: sourceTurns,
  });
  const scan = { previewEventIds, forgottenJobIds: jobIds };
  const copies = yield* scanForIds({
    ...scan,
    ids: [
      ...recordIds,
      ...triggerIds,
      ...jobFileIds,
      ...(yield* proposalIdsOfWatches(triggerIds)),
    ],
  });
  const copiesOfEntries = yield* scanForIds({ ...scan, ids: entryIds });
  const ownerContextCopies = yield* scanForOwnerContextTexts({
    ...scan,
    ids: yield* profileTextsOf(profileEntryIds),
  });
  const reached = yield* copiesWithPagesOf(
    {
      ...scan,
      sourceTurns,
      idCopies: [
        ...copies,
        ...ownerContextCopies,
        ...copiesOfEntries.map(withoutItsTurn),
      ],
    },
    [...recordIds, ...triggerIds, ...jobFileIds, ...entryIds, ...copyFileIds]
  );
  return { ...reached, jobIds };
});

const reachWithCopiesOf = Effect.fnUntraced(function* reachWithCopiesOf(
  forgotten: ForgottenRecords
) {
  const copyFileIds = new Set<string>();
  while (true) {
    const reach = yield* reachThroughCopiesOf(forgotten, [...copyFileIds]);
    const newCopyFileIds = reach.pages.copyFileIds.filter(
      (fileId) => !copyFileIds.has(fileId)
    );
    if (newCopyFileIds.length === 0) {
      return reach;
    }
    for (const fileId of newCopyFileIds) {
      copyFileIds.add(fileId);
    }
  }
});

export const forgetScopeOf = Effect.fnUntraced(function* forgetScopeOf({
  noteIds: pickedNoteIds,
  profileEntryIds: pickedProfileEntryIds,
  contactDetailNames: pickedContactDetailNames,
  routineIds: pickedRoutineIds,
  fileIds: pickedFileIds,
  triggerIds: pickedTriggerIds,
  goalPlanIds: pickedGoalPlanIds,
  previewEventIds,
}: ForgetPick) {
  if (
    pickedNoteIds.length +
      pickedProfileEntryIds.length +
      pickedContactDetailNames.length +
      pickedRoutineIds.length +
      pickedFileIds.length +
      pickedTriggerIds.length +
      pickedGoalPlanIds.length ===
    0
  ) {
    return yield* new ForgetScopeRefused({ reason: "nothing_picked" });
  }
  const storedNoteIds = yield* existingIds("notes", "note_id", pickedNoteIds);
  const storedProfileEntryIds = yield* existingIds(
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
  const storedGoalPlanIds = yield* existingIds(
    "goal_plans",
    "goal_plan_id",
    pickedGoalPlanIds
  );
  const contactDetailsPicked = yield* contactDetailsOfForget({
    names: pickedContactDetailNames,
    profileEntryIds: storedProfileEntryIds,
  });
  const { contactDetailIds } = contactDetailsPicked;
  if (
    !contactDetailsPicked.areAllKept ||
    storedGoalPlanIds.length !== sortedUnique(pickedGoalPlanIds).length ||
    storedTriggerIds.length !== sortedUnique(pickedTriggerIds).length ||
    storedNoteIds.length !== sortedUnique(pickedNoteIds).length ||
    fileIds.length !== sortedUnique(pickedFileIds).length ||
    storedProfileEntryIds.length !==
      sortedUnique(pickedProfileEntryIds).length ||
    routineIds.length !== sortedUnique(pickedRoutineIds).length
  ) {
    return yield* new ForgetScopeRefused({ reason: "unknown_ids" });
  }
  const profileEntryIds = sortedUnique([
    ...storedProfileEntryIds,
    ...contactDetailsPicked.profileEntryIds,
  ]);
  const derived = yield* fileDerivedRecordsOf(fileIds);
  const noteIds = yield* withReplacedNotes([
    ...storedNoteIds,
    ...derived.noteIds,
  ]);
  const { trackerEntryIds } = derived;
  const picksOneUnsplittableItem =
    storedNoteIds.length +
      fileIds.length +
      storedTriggerIds.length +
      pickedContactDetailNames.length ===
      1 &&
    storedProfileEntryIds.length +
      routineIds.length +
      storedGoalPlanIds.length ===
      0;
  if (!picksOneUnsplittableItem && noteIds.length > maxPlannedNotes) {
    return yield* new ForgetScopeRefused({ reason: "too_many" });
  }
  const { scheduleIds, cancelledScheduleIds } = yield* schedulesOf(
    noteIds,
    [...noteIds, ...profileEntryIds, ...routineIds, ...fileIds],
    derived.scheduleIds
  );
  const goalPlanIds = sortedUnique([
    ...storedGoalPlanIds,
    ...(yield* goalPlanIdsOfProfileEntries(profileEntryIds)),
  ]);
  const recordIds = [
    ...noteIds,
    ...profileEntryIds,
    ...contactDetailIds,
    ...routineIds,
    ...(yield* trackerIdsOf(routineIds)),
    ...scheduleIds,
    ...fileIds,
    ...trackerEntryIds,
    ...goalPlanIds,
  ];
  const triggerIds = sortedUnique([
    ...storedTriggerIds,
    ...(yield* triggerIdsNaming(recordIds)),
  ]);
  const sourceTurns = yield* sourceTurnsOf({
    noteIds,
    profileEntryIds,
    contactDetailIds,
    routineIds,
    scheduleIds,
    fileIds,
    triggerIds,
    goalPlanIds,
  });
  const {
    jobIds: forgottenJobIds,
    turnEventIds,
    rows,
    pages,
  } = yield* reachWithCopiesOf({
    recordIds,
    triggerIds,
    profileEntryIds,
    sourceTurns,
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
    contactDetailIds,
    routineIds,
    fileIds,
    triggerIds,
    goalPlanIds,
    trackerEntryIds,
    pageIds: pages.pageIds,
    changedPageIds: pages.changedPageIds,
    pageFileIds: pages.fileIds,
    jobIds: forgottenJobIds,
    scheduleIds,
    cancelledScheduleIds,
    pendingApprovalIds: yield* rowIdsInStates(openApprovals, rows),
    pendingEventIds: sortedUnique([
      ...(yield* rowIdsInStates(openEvents, rows)),
      ...waitingFireEventIds,
    ]),
    turnEventIds,
    storeRows: yield* pickedStoreRows(rows, {
      noteIds,
      profileEntryIds,
      contactDetailIds,
      scheduleIds,
      fileIds,
      pageIds: pages.pageIds,
      pageFileIds: pages.fileIds,
    }),
  } satisfies ForgetScope;
});
