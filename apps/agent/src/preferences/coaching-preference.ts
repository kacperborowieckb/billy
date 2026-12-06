import { Effect, Option } from "effect";

import { defaultCoachingLevel } from "../coaching/coaching-level.ts";
import type { CoachingLevel } from "../coaching/coaching-level.ts";
import type { CoachingSignalKind } from "../coaching/coaching-signal.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { PreferenceWrite } from "./owner-preferences.ts";

interface CoachingStore<ReadError, WriteError> {
  readonly database: AgentStorage["Service"]["database"];
  readonly storedLevel: Effect.Effect<Option.Option<CoachingLevel>, ReadError>;
  readonly storedMutes: Effect.Effect<
    Option.Option<readonly CoachingSignalKind[]>,
    ReadError
  >;
  readonly write: (
    request:
      | PreferenceWrite<"coaching_level">
      | PreferenceWrite<"muted_coaching_signals">
  ) => Effect.Effect<void, WriteError>;
}

export interface CoachingLevelChange {
  readonly level: CoachingLevel;
  readonly changed: boolean;
}

export interface CoachingMutes {
  readonly mute: readonly CoachingSignalKind[];
  readonly unmute: readonly CoachingSignalKind[];
}

export interface CoachingMutesChange {
  readonly muted: readonly CoachingSignalKind[];
  readonly changed: boolean;
}

export const mutedAfter = (
  current: readonly CoachingSignalKind[],
  { mute, unmute }: CoachingMutes
) =>
  [...new Set([...current, ...mute])]
    .filter((kind) => !unmute.includes(kind))
    .toSorted();

export const makeCoachingPreference = <ReadError, WriteError>({
  database,
  storedLevel,
  storedMutes,
  write,
}: CoachingStore<ReadError, WriteError>) => {
  const coachingLevel = storedLevel.pipe(
    Effect.map(Option.getOrElse(() => defaultCoachingLevel))
  );

  const mutedCoachingKinds = storedMutes.pipe(
    Effect.map(Option.getOrElse((): readonly CoachingSignalKind[] => []))
  );

  const writeCoachingLevel = Effect.fnUntraced(function* writeCoachingLevel(
    level: CoachingLevel,
    eventId: string
  ) {
    if ((yield* coachingLevel) === level) {
      return { level, changed: false } satisfies CoachingLevelChange;
    }
    yield* write({
      key: "coaching_level",
      value: level,
      journalValue: level,
      eventId,
      source: "owner",
    });
    return { level, changed: true } satisfies CoachingLevelChange;
  });

  const setCoachingLevel = (level: CoachingLevel, eventId: string) =>
    database.transaction(() => writeCoachingLevel(level, eventId));

  const writeCoachingMutes = Effect.fnUntraced(function* writeCoachingMutes(
    change: CoachingMutes,
    eventId: string
  ) {
    const current = yield* mutedCoachingKinds;
    const muted = mutedAfter(current, change);
    if (muted.join(",") === [...current].toSorted().join(",")) {
      return { muted, changed: false } satisfies CoachingMutesChange;
    }
    yield* write({
      key: "muted_coaching_signals",
      value: muted,
      journalValue: muted.join(", "),
      eventId,
      source: "owner",
    });
    return { muted, changed: true } satisfies CoachingMutesChange;
  });

  const changeCoachingMutes = (change: CoachingMutes, eventId: string) =>
    database.transaction(() => writeCoachingMutes(change, eventId));

  return {
    coachingLevel,
    setCoachingLevel,
    mutedCoachingKinds,
    changeCoachingMutes,
  };
};
