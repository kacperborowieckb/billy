import { Effect, Option } from "effect";

import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ChangeUndos } from "./change-undos.ts";
import type { restorablePreferenceKeys } from "./undo-inverse.ts";

export interface PreferenceUndoServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly undos: ChangeUndos["Service"];
}

export interface PreferenceUndoCall {
  readonly key: (typeof restorablePreferenceKeys)[number];
  readonly eventId: string;
  readonly toolCallId: string;
  readonly valueWhenUnset?: string;
}

export const withPreferenceUndo = Effect.fnUntraced(
  function* withPreferenceUndo<
    Result extends {
      readonly changed: boolean;
      readonly briefMoved?: boolean;
    },
    Failure,
  >(
    { preferences, undos }: PreferenceUndoServices,
    { key, eventId, toolCallId, valueWhenUnset }: PreferenceUndoCall,
    change: Effect.Effect<Result, Failure>
  ) {
    const before = (yield* preferences.readRaw(key).pipe(Effect.orDie)).pipe(
      Option.orElse(() =>
        valueWhenUnset === undefined
          ? Option.none()
          : Option.some({ value: valueWhenUnset, source: "owner" as const })
      )
    );
    const result = yield* change;
    if (!result.changed) {
      return result;
    }
    const after = yield* preferences.readRaw(key).pipe(Effect.orDie);
    if (Option.isSome(after)) {
      yield* undos
        .record({
          eventId,
          toolCallId,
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
            ...(result.briefMoved === true ? { briefMoved: true } : {}),
          },
        })
        .pipe(Effect.orDie);
    }
    return result;
  }
);
