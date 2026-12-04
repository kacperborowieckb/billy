import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { storageManifest } from "../storage-manifest/storage-manifest.ts";

const turnColumns: ReadonlySet<string> = new Set(["event_id", "turn_event_id"]);

interface ScanTarget {
  readonly store: string;
  readonly columns: readonly string[];
  readonly turnColumn: string | undefined;
  readonly onlyWhere?: SQL;
}

const scanTargets: readonly ScanTarget[] = storageManifest.flatMap(
  ({ store, forget }) =>
    store.kind === "table" &&
    store.database === "personal-agent" &&
    forget.findBy.length > 0
      ? [
          {
            store: store.name,
            columns: forget.findBy,
            turnColumn: forget.findBy.find((column) => turnColumns.has(column)),
          },
        ]
      : []
);

const ownerContextTargets: readonly ScanTarget[] = [
  {
    store: "trace_request_parts",
    columns: ["content"],
    turnColumn: undefined,
    onlyWhere: sql`t.kind = 'owner_context'`,
  },
];

export interface ScannedRow {
  readonly store: string;
  readonly rowId: number;
  readonly turnEventId: string | undefined;
}

interface RowHit {
  readonly rowId: number;
  readonly turnEventId: string | null;
}

const idList = (ids: readonly string[]) => JSON.stringify(ids);

const holdsAnId = (columns: readonly string[], ids: readonly string[]) =>
  sql`EXISTS (SELECT 1 FROM json_each(${idList(ids)}) AS id WHERE ${sql.join(
    columns.map((column) => sql`instr(t.${sql.raw(column)}, id.value) > 0`),
    sql` OR `
  )})`;

const notOfPreviewTurns = (
  turnColumn: string | undefined,
  previewEventIds: readonly string[]
) =>
  turnColumn === undefined
    ? sql`1`
    : sql`(t.${sql.raw(turnColumn)} IS NULL OR t.${sql.raw(turnColumn)} NOT IN (SELECT value FROM json_each(${idList(previewEventIds)})))`;

const traceParts = "trace_request_parts";

const usedOnlyByPreviewTraces = (previewEventIds: readonly string[]) =>
  sql`NOT (
    EXISTS (SELECT 1 FROM trace_request_part_uses u JOIN turn_traces tt ON tt.sequence = u.trace_sequence WHERE u.kind = t.kind AND u.task = t.task AND u.hash = t.hash AND tt.event_id IN (SELECT value FROM json_each(${idList(previewEventIds)})))
    AND NOT EXISTS (SELECT 1 FROM trace_request_part_uses u JOIN turn_traces tt ON tt.sequence = u.trace_sequence WHERE u.kind = t.kind AND u.task = t.task AND u.hash = t.hash AND tt.event_id NOT IN (SELECT value FROM json_each(${idList(previewEventIds)})))
  )`;

const extraConditionOf = (
  { store }: ScanTarget,
  previewEventIds: readonly string[]
): SQL =>
  store === traceParts ? usedOnlyByPreviewTraces(previewEventIds) : sql`1`;

interface TargetScan extends ReferenceScan {
  readonly target: ScanTarget;
  readonly columns: readonly string[];
}

const scanTarget = Effect.fnUntraced(function* scanTarget({
  target,
  columns,
  ids,
  previewEventIds,
}: TargetScan) {
  const { database } = yield* AgentStorage;
  const turnColumn =
    target.turnColumn === undefined
      ? sql`NULL`
      : sql`t.${sql.raw(target.turnColumn)}`;
  const hits = yield* database.all<RowHit>(
    sql`SELECT t.rowid AS rowId, ${turnColumn} AS turnEventId FROM ${sql.raw(target.store)} AS t WHERE ${holdsAnId(columns, ids)} AND ${notOfPreviewTurns(target.turnColumn, previewEventIds)} AND ${extraConditionOf(target, previewEventIds)} AND ${target.onlyWhere ?? sql`1`} ORDER BY t.rowid`
  );
  return hits.map(({ rowId, turnEventId }): ScannedRow => ({
    store: target.store,
    rowId,
    turnEventId: turnEventId ?? undefined,
  }));
});

export interface ReferenceScan {
  readonly ids: readonly string[];
  readonly previewEventIds: readonly string[];
}

export const scanForIds = ({ ids, previewEventIds }: ReferenceScan) =>
  ids.length === 0
    ? Effect.succeed<readonly ScannedRow[]>([])
    : Effect.forEach(scanTargets, (target) =>
        scanTarget({ target, columns: target.columns, ids, previewEventIds })
      ).pipe(Effect.map((perTarget) => perTarget.flat()));

export const scanForTurns = ({ ids, previewEventIds }: ReferenceScan) =>
  ids.length === 0
    ? Effect.succeed<readonly ScannedRow[]>([])
    : Effect.forEach(scanTargets, (target) =>
        target.turnColumn === undefined
          ? Effect.succeed<readonly ScannedRow[]>([])
          : scanTarget({
              target,
              columns: [target.turnColumn],
              ids,
              previewEventIds,
            })
      ).pipe(Effect.map((perTarget) => perTarget.flat()));

export const scanForOwnerContextTexts = ({
  ids,
  previewEventIds,
}: ReferenceScan) =>
  ids.length === 0
    ? Effect.succeed<readonly ScannedRow[]>([])
    : Effect.forEach(ownerContextTargets, (target) =>
        scanTarget({ target, columns: target.columns, ids, previewEventIds })
      ).pipe(Effect.map((perTarget) => perTarget.flat()));
