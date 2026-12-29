import { Effect, Schema } from "effect";

import { CoachingLevelSchema } from "../coaching/coaching-level.ts";
import type { CoachingLevel } from "../coaching/coaching-level.ts";
import { CoachingSignalKindSchema } from "../coaching/coaching-signal.ts";
import type { CoachingSignalKind } from "../coaching/coaching-signal.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { RoutineCoachingServices } from "./routine-tool-services.ts";

export const lastSuggestion = "last";

export const noSuggestionSentMessage =
  "No coaching suggestion was sent yet, so nothing was muted. Ask the Owner which kind of suggestion to mute.";

export const CoachingValues = Schema.Struct({
  level: Schema.optionalKey(CoachingLevelSchema),
  mute: Schema.optionalKey(
    Schema.Union([
      Schema.Literal(lastSuggestion),
      Schema.Array(CoachingSignalKindSchema),
    ])
  ),
  unmute: Schema.optionalKey(Schema.Array(CoachingSignalKindSchema)),
});

export interface CoachingChange {
  readonly level: CoachingLevel | undefined;
  readonly mute: readonly CoachingSignalKind[];
  readonly unmute: readonly CoachingSignalKind[];
}

const mutedKindsOf = Effect.fnUntraced(function* mutedKindsOf(
  signals: RoutineCoachingServices["signals"],
  mute: (typeof CoachingValues.Type)["mute"]
) {
  if (mute !== lastSuggestion) {
    return mute ?? [];
  }
  const [newest] = yield* signals.recentSent.pipe(Effect.orDie);
  if (newest === undefined) {
    return yield* new ToolFailed({ message: noSuggestionSentMessage });
  }
  return [newest.kind];
});

export const coachingChangeOf = Effect.fnUntraced(function* coachingChangeOf(
  signals: RoutineCoachingServices["signals"],
  values: unknown,
  failWith: (problems: readonly string[]) => ToolFailed
) {
  const {
    level,
    mute,
    unmute = [],
  } = yield* Schema.decodeUnknownEffect(CoachingValues)(values).pipe(
    Effect.mapError((issue) => failWith([String(issue)]))
  );
  if (level === undefined && mute === undefined && unmute.length === 0) {
    return yield* failWith(["it names no level and no kind"]);
  }
  return {
    level,
    mute: yield* mutedKindsOf(signals, mute),
    unmute,
  } satisfies CoachingChange;
});

export const setCoaching = Effect.fnUntraced(function* setCoaching(
  preferences: RoutineCoachingServices["preferences"],
  change: CoachingChange,
  eventId: string
) {
  if (change.level !== undefined) {
    yield* preferences.setCoachingLevel(change.level, eventId);
  }
  if (change.mute.length > 0 || change.unmute.length > 0) {
    yield* preferences.changeCoachingMutes(change, eventId);
  }
  return {
    coachingLevel: yield* preferences.coachingLevel,
    mutedSignalKinds: yield* preferences.mutedCoachingKinds,
  };
});
