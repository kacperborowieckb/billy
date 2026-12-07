import { Effect, Option } from "effect";

import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { coachingPreferenceKeys } from "../receipt/undo-inverse.ts";
import type { CoachingChange } from "./coaching-call.ts";

type CoachingKey = (typeof coachingPreferenceKeys)[number];

type StoredPreference = Effect.Success<
  ReturnType<OwnerPreferences["Service"]["readRaw"]>
>;

interface CoachingUndoServices {
  readonly preferences: Pick<OwnerPreferences["Service"], "readRaw">;
  readonly undos: ChangeUndos["Service"];
}

interface CoachingUndoCall {
  readonly eventId: string;
  readonly toolCallId: string;
}

interface CoachingRun<Output, Failure> {
  readonly change: CoachingChange;
  readonly run: Effect.Effect<Output, Failure>;
}

interface KeyBefore {
  readonly key: CoachingKey;
  readonly before: StoredPreference;
}

const keysOf = ({ level, mute, unmute }: CoachingChange): CoachingKey[] => [
  ...(level === undefined ? [] : (["coaching_level"] as const)),
  ...(mute.length === 0 && unmute.length === 0
    ? []
    : (["muted_coaching_signals"] as const)),
];

const readBefore = (
  preferences: CoachingUndoServices["preferences"],
  key: CoachingKey
) =>
  preferences.readRaw(key).pipe(
    Effect.orDie,
    Effect.map((before): KeyBefore => ({ key, before }))
  );

const restoreOf = Effect.fnUntraced(function* restoreOf(
  preferences: CoachingUndoServices["preferences"],
  { key, before }: KeyBefore
) {
  const after = yield* preferences.readRaw(key).pipe(Effect.orDie);
  if (
    Option.isNone(after) ||
    Option.exists(before, ({ value }) => value === after.value.value)
  ) {
    return [];
  }
  return [
    {
      key,
      ...(Option.isSome(before)
        ? {
            earlier: {
              value: before.value.value,
              source: before.value.source,
            },
          }
        : {}),
      after: { value: after.value.value, changedAt: after.value.changedAt },
    },
  ];
});

export const withCoachingUndo = Effect.fnUntraced(function* withCoachingUndo<
  Output,
  Failure,
>(
  { preferences, undos }: CoachingUndoServices,
  call: CoachingUndoCall,
  { change, run }: CoachingRun<Output, Failure>
) {
  const before = yield* Effect.forEach(keysOf(change), (key) =>
    readBefore(preferences, key)
  );
  const output = yield* run;
  const restores = (yield* Effect.forEach(before, (keyBefore) =>
    restoreOf(preferences, keyBefore)
  )).flat();
  if (restores.length > 0) {
    yield* undos
      .record({ ...call, inverse: { _tag: "RestoreCoaching", restores } })
      .pipe(Effect.orDie);
  }
  return output;
});
