import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import {
  isSameStart,
  keptStartTrust,
  ownerStart,
} from "../approval/start-trust.ts";
import type { StartReason, StartTrust } from "../approval/start-trust.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "./agent-storage.ts";
import { turnContextBlocks } from "./turn-progress-schema.ts";

type Database = AgentStorage["Service"]["database"];

export interface RecordedTurnContext {
  readonly text: string;
  readonly sourceConnections: readonly string[];
  readonly startTrustLevel: TrustLevel;
}

const startTrustOfRow = (row: {
  readonly ownTrustLevel: TrustLevel;
  readonly startReason: StartReason | null;
}): StartTrust => ({
  ownTrustLevel: row.ownTrustLevel,
  startReason: Option.fromNullishOr(row.startReason),
});

const startTrustColumnsOf = ({ ownTrustLevel, startReason }: StartTrust) => ({
  ownTrustLevel,
  startReason: Option.getOrNull(startReason),
});

export const turnContextRecordsIn = (database: Database) => {
  const recordTurnContext = Effect.fnUntraced(function* recordTurnContext(
    eventId: string,
    { text, sourceConnections, startTrustLevel }: RecordedTurnContext,
    start?: StartTrust
  ) {
    const row = {
      text,
      sourceConnections,
      startTrustLevel,
      ...(start === undefined ? {} : startTrustColumnsOf(start)),
      recordedAt: DateTime.formatIso(yield* DateTime.now),
    };
    yield* database
      .insert(turnContextBlocks)
      .values({ eventId, ...row })
      .onConflictDoUpdate({ target: turnContextBlocks.eventId, set: row });
  });

  const turnContextFor = (
    eventId: string
  ): Effect.Effect<RecordedTurnContext | undefined> =>
    database
      .select({
        text: turnContextBlocks.text,
        sourceConnections: turnContextBlocks.sourceConnections,
        startTrustLevel: turnContextBlocks.startTrustLevel,
      })
      .from(turnContextBlocks)
      .where(eq(turnContextBlocks.eventId, eventId))
      .pipe(
        Effect.map(([row]) => row),
        Effect.orDie
      );

  const turnStartFor = (eventId: string): Effect.Effect<StartTrust> =>
    database
      .select({
        ownTrustLevel: turnContextBlocks.ownTrustLevel,
        startReason: turnContextBlocks.startReason,
      })
      .from(turnContextBlocks)
      .where(eq(turnContextBlocks.eventId, eventId))
      .pipe(
        Effect.map(([row]) =>
          row === undefined ? ownerStart : startTrustOfRow(row)
        ),
        Effect.orDie
      );

  const keepTurnStart = Effect.fnUntraced(function* keepTurnStart(
    eventId: string,
    current: StartTrust
  ) {
    const recorded = yield* turnStartFor(eventId);
    const kept = keptStartTrust(recorded, current);
    if (!isSameStart(kept, recorded)) {
      yield* database
        .update(turnContextBlocks)
        .set(startTrustColumnsOf(kept))
        .where(eq(turnContextBlocks.eventId, eventId))
        .pipe(Effect.orDie);
    }
    return kept;
  });

  return { recordTurnContext, turnContextFor, turnStartFor, keepTurnStart };
};
