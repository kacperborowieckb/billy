import { and, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { trackers, trackerVersions } from "./routine-schema.ts";
import type { StoredTracker } from "./routines.ts";
import { firstConfirmedEntryDay } from "./tracker-entries.ts";
import { decodeFields } from "./tracker-fields.ts";

type Database = AgentStorage["Service"]["database"];

export const storedTrackersOf = Effect.fnUntraced(function* storedTrackersOf(
  database: Database,
  trackerIds: readonly string[]
) {
  const rows = yield* database
    .select({
      trackerId: trackers.trackerId,
      name: trackers.name,
      version: trackers.currentVersion,
      fields: trackerVersions.fields,
      dayMeaning: trackerVersions.dayMeaning,
      startedOn: firstConfirmedEntryDay,
    })
    .from(trackers)
    .innerJoin(
      trackerVersions,
      and(
        eq(trackerVersions.trackerId, trackers.trackerId),
        eq(trackerVersions.version, trackers.currentVersion)
      )
    )
    .where(inArray(trackers.trackerId, [...trackerIds]));
  return rows.map((row): StoredTracker => ({
    ...row,
    fields: decodeFields(row.fields),
    dayMeaning: row.dayMeaning ?? undefined,
    startedOn: row.startedOn ?? undefined,
  }));
});
