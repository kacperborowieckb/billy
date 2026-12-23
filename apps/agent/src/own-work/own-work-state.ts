import { eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { ownerPreferences } from "../preferences/preferences-schema.ts";
import type { RunStarter } from "../run-tools/run-facts.ts";

export const ownWorkModes = ["on", "paused"] as const;

export const OwnWorkModeSchema = Schema.Literals(ownWorkModes);

export type OwnWorkMode = typeof OwnWorkModeSchema.Type;

export interface OwnWorkState {
  readonly mode: OwnWorkMode;
  readonly since: Option.Option<DateTime.Utc>;
}

const decodeMode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(OwnWorkModeSchema)
);

export const ownWorkStateIn = (
  database: AgentStorage["Service"]["database"]
): Effect.Effect<OwnWorkState> =>
  Effect.gen(function* ownWorkStateEffect() {
    const [row] = yield* database
      .select({
        value: ownerPreferences.value,
        changedAt: ownerPreferences.changedAt,
      })
      .from(ownerPreferences)
      .where(eq(ownerPreferences.key, "own_work"));
    return row === undefined
      ? { mode: "on" as const, since: Option.none() }
      : {
          mode: yield* decodeMode(row.value),
          since: DateTime.make(row.changedAt),
        };
  }).pipe(Effect.orDie);

export const ownWorkState = AgentStorage.pipe(
  Effect.flatMap(({ database }) => ownWorkStateIn(database))
);

export const isOwnWorkPausedIn = (
  database: AgentStorage["Service"]["database"]
) => ownWorkStateIn(database).pipe(Effect.map(({ mode }) => mode === "paused"));

export const isOwnWorkPaused = ownWorkState.pipe(
  Effect.map(({ mode }) => mode === "paused")
);

export const isRunHeld = (startedBy: RunStarter) =>
  startedBy === "owner" ? Effect.succeed(false) : isOwnWorkPaused;

export const wasMissedIn = (
  { mode, since }: OwnWorkState,
  dueAt: DateTime.Utc
): boolean =>
  mode === "paused" ||
  Option.exists(since, (resumedAt) => DateTime.isLessThan(dueAt, resumedAt));

export const isRunMissed = (startedBy: RunStarter, dueAt: DateTime.Utc) =>
  startedBy === "owner"
    ? Effect.succeed(false)
    : ownWorkState.pipe(Effect.map((state) => wasMissedIn(state, dueAt)));
