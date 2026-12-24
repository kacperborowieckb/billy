import { and, count, desc, eq, or } from "drizzle-orm";
import { Effect } from "effect";

import type { NightChangeKind } from "../night-review/night-change-words.ts";
import { nightReviewChanges } from "../night-review/night-review-schema.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { nightReviewUndoCallId, toRecorded } from "./change-undos.ts";
import type { PageRequest, RecordedUndo } from "./change-undos.ts";
import { changesWithoutUndo, receiptUndos } from "./receipt-undo-schema.ts";

export interface NightChange {
  readonly kind: NightChangeKind;
  readonly noteIds: readonly string[];
}

export type ListedChange =
  | {
      readonly _tag: "WithUndo";
      readonly recordedAt: string;
      readonly undo: RecordedUndo;
      readonly night: NightChange | undefined;
    }
  | {
      readonly _tag: "WithoutUndo";
      readonly recordedAt: string;
      readonly change: string;
    };

const changeOfNight = and(
  eq(receiptUndos.eventId, nightReviewChanges.changeId),
  eq(receiptUndos.toolCallId, nightReviewUndoCallId)
);

const isListed = or(
  eq(receiptUndos.listed, true),
  eq(receiptUndos.toolCallId, nightReviewUndoCallId)
);

const nightChangeOf = (
  { toolCallId }: typeof receiptUndos.$inferSelect,
  reviewed: typeof nightReviewChanges.$inferSelect | null
): NightChange | undefined => {
  if (reviewed !== null) {
    return reviewed;
  }
  return toolCallId === nightReviewUndoCallId
    ? { kind: "goal_plan", noteIds: [] }
    : undefined;
};

const newestFirst = (first: ListedChange, second: ListedChange) =>
  second.recordedAt.localeCompare(first.recordedAt);

export const listedChangesPageOf = (
  database: AgentStorage["Service"]["database"]
) =>
  Effect.fnUntraced(function* listedChangesPage({
    limit,
    offset,
  }: PageRequest) {
    const undos = yield* database
      .select()
      .from(receiptUndos)
      .leftJoin(nightReviewChanges, changeOfNight)
      .where(isListed)
      .orderBy(desc(receiptUndos.recordedAt), desc(receiptUndos.sequence))
      .limit(offset + limit);
    const others = yield* database
      .select()
      .from(changesWithoutUndo)
      .orderBy(
        desc(changesWithoutUndo.recordedAt),
        desc(changesWithoutUndo.sequence)
      )
      .limit(offset + limit);
    const [countedUndos] = yield* database
      .select({ total: count() })
      .from(receiptUndos)
      .where(isListed);
    const [countedOthers] = yield* database
      .select({ total: count() })
      .from(changesWithoutUndo);
    const changes: readonly ListedChange[] = [
      ...undos.map(
        ({ receipt_undos: undo, night_review_changes: night }) =>
          ({
            _tag: "WithUndo",
            recordedAt: undo.recordedAt,
            undo: toRecorded(undo),
            night: nightChangeOf(undo, night),
          }) as const
      ),
      ...others.map(
        ({ recordedAt, change }) =>
          ({ _tag: "WithoutUndo", recordedAt, change }) as const
      ),
    ];
    return {
      changes: changes.toSorted(newestFirst).slice(offset, offset + limit),
      total: (countedUndos?.total ?? 0) + (countedOthers?.total ?? 0),
    };
  });

export type ListedChangesPage = ReturnType<typeof listedChangesPageOf>;
