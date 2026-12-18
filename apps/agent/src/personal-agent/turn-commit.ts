import type { ModelMessage } from "ai";
import { Option } from "effect";

import type { StartTrust } from "../approval/start-trust.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { FinishedTurn, TurnEnding } from "./stored-turn.ts";
import type { TurnSession } from "./turn-session.ts";

type RunningTurn = Pick<FinishedTurn, "eventId" | "turnContext" | "inputs">;

const ownTrustLevelOf = (trust: TurnTrust, start: StartTrust): TrustLevel =>
  leastTrusted([
    start.ownTrustLevel,
    Option.isSome(trust.change()) ? "untrusted" : "owner",
  ]);

interface RunTrust {
  readonly trust: TurnTrust;
  readonly start: StartTrust;
}

export const turnCommitOf =
  (session: TurnSession, turn: RunningTurn, { trust, start }: RunTrust) =>
  (steps: readonly ModelMessage[], ending: TurnEnding) =>
    session.commit({
      ...turn,
      steps,
      ending,
      trustLevel: trust.current(),
      ownTrustLevel: ownTrustLevelOf(trust, start),
    });
