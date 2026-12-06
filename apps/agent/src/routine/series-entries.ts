import { and, desc, eq, gte } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { maxRowsRead } from "./metric.ts";
import { trackerEntries } from "./routine-schema.ts";
import { decodeEntryValues } from "./tracker-fields.ts";

type Database = AgentStorage["Service"]["database"];

export const makeSeriesEntries = (database: Database) => {
  const confirmedEntriesSince = (trackerId: string, from: string) =>
    database
      .select({
        entryId: trackerEntries.entryId,
        period: trackerEntries.period,
        values: trackerEntries.values,
        origin: trackerEntries.origin,
        createdAt: trackerEntries.createdAt,
      })
      .from(trackerEntries)
      .where(
        and(
          eq(trackerEntries.trackerId, trackerId),
          eq(trackerEntries.recordState, "confirmed"),
          gte(trackerEntries.period, from)
        )
      )
      .orderBy(desc(trackerEntries.period), desc(trackerEntries.createdAt))
      .limit(maxRowsRead)
      .pipe(
        Effect.map((rows) =>
          rows
            .toReversed()
            .map((row) => ({ ...row, values: decodeEntryValues(row.values) }))
        )
      );

  return { confirmedEntriesSince };
};
