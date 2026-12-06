import type { DateTime, Effect, Option } from "effect";

import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Routines } from "./routines.ts";

export interface RoutineToolServices {
  readonly routines: Routines["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
}
