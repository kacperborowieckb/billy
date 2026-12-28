import { Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { defaultDetailLevel } from "./detail-level.ts";
import type { DetailLevel } from "./detail-level.ts";
import type { PreferenceWrite } from "./owner-preferences.ts";

export interface DetailLevelChange {
  readonly level: DetailLevel;
  readonly changed: boolean;
}

interface DetailLevelStore<ReadError, WriteError> {
  readonly database: AgentStorage["Service"]["database"];
  readonly storedLevel: Effect.Effect<Option.Option<DetailLevel>, ReadError>;
  readonly write: (
    request: PreferenceWrite<"detail_level">
  ) => Effect.Effect<void, WriteError>;
}

export const makeDetailLevelPreference = <ReadError, WriteError>({
  database,
  storedLevel,
  write,
}: DetailLevelStore<ReadError, WriteError>) => {
  const detailLevel = storedLevel.pipe(
    Effect.map(Option.getOrElse(() => defaultDetailLevel))
  );

  const writeDetailLevel = Effect.fnUntraced(function* writeDetailLevel(
    level: DetailLevel,
    eventId: string
  ) {
    if ((yield* detailLevel) === level) {
      return { level, changed: false } satisfies DetailLevelChange;
    }
    yield* write({
      key: "detail_level",
      value: level,
      journalValue: level,
      eventId,
      source: "owner",
    });
    return { level, changed: true } satisfies DetailLevelChange;
  });

  const setDetailLevel = (level: DetailLevel, eventId: string) =>
    database.transaction(() => writeDetailLevel(level, eventId));

  return { detailLevel, setDetailLevel };
};
