import type { DateTime, Effect, Option } from "effect";

import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Notes } from "./notes.ts";

export interface NoteToolServices {
  readonly notes: Notes["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
  readonly undos: ChangeUndos["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}
