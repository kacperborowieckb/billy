import type { DateTime, Effect, Option } from "effect";

import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Files } from "./files.ts";

export interface FileToolServices {
  readonly files: Files["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}
