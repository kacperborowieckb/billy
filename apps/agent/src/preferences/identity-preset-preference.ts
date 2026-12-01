import { Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { defaultIdentityPreset } from "./identity-preset.ts";
import type { IdentityPreset } from "./identity-preset.ts";
import type {
  OwnerPreferenceSource,
  PreferenceWrite,
  StoredOwnerPreference,
} from "./owner-preferences.ts";

export interface EffectiveIdentityPreset {
  readonly preset: IdentityPreset;
  readonly source: OwnerPreferenceSource | "default";
}

export interface IdentityPresetChange extends EffectiveIdentityPreset {
  readonly changed: boolean;
}

interface IdentityPresetStore<ReadError, WriteError> {
  readonly database: AgentStorage["Service"]["database"];
  readonly readStored: (
    key: "identity_preset"
  ) => Effect.Effect<
    Option.Option<StoredOwnerPreference<"identity_preset">>,
    ReadError
  >;
  readonly write: (
    request: PreferenceWrite<"identity_preset">
  ) => Effect.Effect<void, WriteError>;
}

export const makeIdentityPresetPreference = <ReadError, WriteError>({
  database,
  readStored,
  write,
}: IdentityPresetStore<ReadError, WriteError>) => {
  const identityPreset = readStored("identity_preset").pipe(
    Effect.map(
      Option.match({
        onNone: (): EffectiveIdentityPreset => ({
          preset: defaultIdentityPreset,
          source: "default",
        }),
        onSome: ({ value, source }): EffectiveIdentityPreset => ({
          preset: value,
          source,
        }),
      })
    )
  );

  const writeIdentityPreset = Effect.fnUntraced(function* writeIdentityPreset(
    requested: IdentityPreset,
    eventId: string
  ) {
    const current = yield* identityPreset;
    if (current.source !== "default" && current.preset === requested) {
      return { ...current, changed: false } satisfies IdentityPresetChange;
    }
    yield* write({
      key: "identity_preset",
      value: requested,
      journalValue: requested,
      eventId,
      source: "owner",
    });
    return {
      preset: requested,
      source: "owner",
      changed: true,
    } satisfies IdentityPresetChange;
  });

  const setIdentityPreset = (requested: IdentityPreset, eventId: string) =>
    database.transaction(() => writeIdentityPreset(requested, eventId));

  return { identityPreset, setIdentityPreset };
};
