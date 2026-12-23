import { Effect } from "effect";

import { ownWorkStateIn } from "../own-work/own-work-state.ts";
import type { OwnWorkMode } from "../own-work/own-work-state.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { PreferenceWrite } from "./owner-preferences.ts";

export interface OwnWorkChange {
  readonly mode: OwnWorkMode;
  readonly changed: boolean;
}

interface OwnWorkStore<WriteError> {
  readonly database: AgentStorage["Service"]["database"];
  readonly write: (
    request: PreferenceWrite<"own_work">
  ) => Effect.Effect<void, WriteError>;
}

export const makeOwnWorkPreference = <WriteError>({
  database,
  write,
}: OwnWorkStore<WriteError>) => {
  const ownWork = ownWorkStateIn(database);

  const writeOwnWork = Effect.fnUntraced(function* writeOwnWork(
    mode: OwnWorkMode,
    eventId: string
  ) {
    if ((yield* ownWork).mode === mode) {
      return { mode, changed: false } satisfies OwnWorkChange;
    }
    yield* write({
      key: "own_work",
      value: mode,
      journalValue: mode,
      eventId,
      source: "owner",
    });
    return { mode, changed: true } satisfies OwnWorkChange;
  });

  const setOwnWork = (mode: OwnWorkMode, eventId: string) =>
    database.transaction(() => writeOwnWork(mode, eventId));

  return { ownWork, setOwnWork };
};
