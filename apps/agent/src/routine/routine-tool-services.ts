import type { DateTime, Effect, Option } from "effect";

import type { CoachingSignals } from "../coaching/coaching-signals.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Routines } from "./routines.ts";

export interface RoutineCoachingServices {
  readonly preferences: Pick<
    OwnerPreferences["Service"],
    | "coachingLevel"
    | "setCoachingLevel"
    | "mutedCoachingKinds"
    | "changeCoachingMutes"
    | "readRaw"
  >;
  readonly signals: Pick<CoachingSignals["Service"], "recentSent">;
}

export interface RoutineToolServices {
  readonly routines: Routines["Service"];
  readonly coaching: RoutineCoachingServices;
  readonly undos: ChangeUndos["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
}
