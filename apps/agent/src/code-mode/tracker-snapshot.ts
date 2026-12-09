import { WorkerEntrypoint } from "cloudflare:workers";

export interface SnapshotEntry {
  readonly entryId: string;
  readonly trackerId: string;
  readonly period: string;
  readonly values: Readonly<Record<string, unknown>>;
  readonly trustLevel: string;
}

export interface TrackerSnapshotProps {
  readonly snapshotId: string;
  readonly entries: readonly SnapshotEntry[];
}

export class TrackerSnapshot extends WorkerEntrypoint<
  Env,
  TrackerSnapshotProps
> {
  snapshotId(): string {
    return this.ctx.props.snapshotId;
  }

  entries(trackerId: string): readonly SnapshotEntry[] {
    return this.ctx.props.entries.filter(
      (entry) => entry.trackerId === trackerId
    );
  }
}

const activeEntryRows = `
  SELECT entry_id, tracker_id, period, "values", trust_level
  FROM tracker_entries
  WHERE record_state = 'confirmed'
  ORDER BY period, entry_id`;

interface EntryRow extends Record<string, SqlStorageValue> {
  readonly entry_id: string;
  readonly tracker_id: string;
  readonly period: string;
  readonly values: string;
  readonly trust_level: string;
}

export const frozenTrackerEntries = (
  sql: SqlStorage
): readonly SnapshotEntry[] =>
  sql
    .exec<EntryRow>(activeEntryRows)
    .toArray()
    .map((row) => ({
      entryId: row.entry_id,
      trackerId: row.tracker_id,
      period: row.period,
      values: JSON.parse(row.values) as Record<string, unknown>,
      trustLevel: row.trust_level,
    }));
