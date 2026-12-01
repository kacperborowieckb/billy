import type { DateTime, Option } from "effect";

export interface Period {
  readonly after: Option.Option<DateTime.Utc>;
  readonly upTo: DateTime.Utc;
}
