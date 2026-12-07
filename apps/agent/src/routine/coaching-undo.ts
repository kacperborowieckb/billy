import { Effect, Option } from "effect";

import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { CoachingChange } from "./coaching-call.ts";

type CoachingKey = "coaching_level" | "muted_coaching_signals";

interface CoachingUndoServices {
  readonly preferences: Pick<OwnerPreferences["Service"], "readRaw">;
  readonly undos: ChangeUndos["Service"];
}

type StoredPreference = Effect.Success<
  ReturnType<OwnerPreferences["Service"]["readRaw"]>
>;

interface CoachingUndoCall {
  readonly eventId: string;
  readonly toolCallId: string;
}

const keysOf = ({ level, mute, unmute }: CoachingChange) => [
  ...(level === undefined ? [] : (["coaching_level"] as const)),
  ...(mute.length === 0 && unmute.length === 0
    ? []
    : (["muted_coaching_signals"] as const)),
];

interface KeyBefore {
  readonly key: CoachingKey;
  readonly before: StoredPreference;
}

const recordUndoOf = Effect.fnUntraced(function* recordUndoOf(
  { preferences, undos }: CoachingUndoServices,
  call: CoachingUndoCall,
  { key, before }: KeyBefore
) {
  const after = yield* preferences.readRaw(key).pipe(Effect.orDie);
  if (
    Option.isNone(after) ||
    Option.exists(before, ({ value }) => value === after.value.value)
  ) {
    return;
  }
  yield* undos
    .record({
      ...call,
      inverse: {
        _tag: "RestorePreference",
        key,
        ...(Option.isSome(before)
          ? {
              earlier: {
                value: before.value.value,
                source: before.value.source,
              },
            }
          : {}),
        after: {
          value: after.value.value,
          changedAt: after.value.changedAt,
        },
      },
    })
    .pipe(Effect.orDie);
});

interface CoachingRun<Output, Failure> {
  readonly change: CoachingChange;
  readonly run: Effect.Effect<Output, Failure>;
}

export const withCoachingUndo = Effect.fnUntraced(function* withCoachingUndo<
  Output,
  Failure,
>(
  services: CoachingUndoServices,
  call: CoachingUndoCall,
  { change, run }: CoachingRun<Output, Failure>
) {
  const keys = keysOf(change);
  const before = yield* Effect.forEach(keys, (key) =>
    services.preferences.readRaw(key).pipe(Effect.orDie)
  );
  const output = yield* run;
  yield* Effect.forEach(
    keys,
    (key, index) =>
      recordUndoOf(services, call, {
        key,
        before: before[index] ?? Option.none(),
      }),
    { discard: true }
  );
  return output;
});
