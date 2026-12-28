import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import { InvalidTimeZone } from "./invalid-time-zone.ts";
import type {
  OwnerPreferenceSource,
  PreferenceWrite,
  StoredOwnerPreference,
} from "./owner-preferences.ts";

export interface TimeZoneChange {
  readonly timeZone: string;
  readonly changed: boolean;
}

export type AssumedTimeZoneSource = Exclude<OwnerPreferenceSource, "owner">;

const replacedBy = {
  guess: undefined,
  connection: "guess",
} as const satisfies Record<
  AssumedTimeZoneSource,
  OwnerPreferenceSource | undefined
>;

interface TimeZoneStore<ReadError, WriteError> {
  readonly database: AgentStorage["Service"]["database"];
  readonly readStored: (
    key: "time_zone"
  ) => Effect.Effect<
    Option.Option<StoredOwnerPreference<"time_zone">>,
    ReadError
  >;
  readonly write: (
    request: PreferenceWrite<"time_zone">
  ) => Effect.Effect<void, WriteError>;
}

export const makeTimeZonePreference = <ReadError, WriteError>({
  database,
  readStored,
  write,
}: TimeZoneStore<ReadError, WriteError>) => {
  const timeZone = readStored("time_zone").pipe(
    Effect.map(Option.map(({ value }) => value))
  );

  const writeWhenNew = Effect.fnUntraced(function* writeWhenNew(
    requested: string,
    stored: StoredOwnerPreference<"time_zone"> | undefined,
    { source, eventId }: { source: OwnerPreferenceSource; eventId: string }
  ) {
    const changed = stored?.value !== requested;
    if (changed || stored.source !== source) {
      yield* write({
        key: "time_zone",
        value: requested,
        journalValue: changed ? requested : undefined,
        eventId,
        source,
      });
    }
    return { timeZone: requested, changed } satisfies TimeZoneChange;
  });

  const setTimeZone = (name: string, eventId: string) =>
    database.transaction(() =>
      Effect.gen(function* setTimeZoneEffect() {
        const zone = namedTimeZone(name);
        if (Option.isNone(zone)) {
          return yield* new InvalidTimeZone({ name });
        }
        const stored = Option.getOrUndefined(yield* readStored("time_zone"));
        return yield* writeWhenNew(DateTime.zoneToString(zone.value), stored, {
          source: "owner",
          eventId,
        });
      })
    );

  const assumeTimeZone = (
    zone: DateTime.TimeZone.Named,
    origin: { readonly source: AssumedTimeZoneSource; readonly eventId: string }
  ) =>
    database.transaction(() =>
      Effect.gen(function* assumeTimeZoneEffect() {
        const stored = Option.getOrUndefined(yield* readStored("time_zone"));
        return stored?.source === replacedBy[origin.source]
          ? yield* writeWhenNew(DateTime.zoneToString(zone), stored, origin)
          : ({
              timeZone: stored?.value ?? DateTime.zoneToString(zone),
              changed: false,
            } satisfies TimeZoneChange);
      })
    );

  return { timeZone, setTimeZone, assumeTimeZone };
};
