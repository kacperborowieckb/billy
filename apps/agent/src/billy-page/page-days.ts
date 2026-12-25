import { DateTime, Effect, Option } from "effect";

import type { SourceDays } from "../code-mode/script-sources.ts";
import { routineTodayOf } from "../routine/routine-today.ts";
import type { RecordSourceServices } from "./read-page-source.ts";

export const pageDaysOf = Effect.fnUntraced(function* pageDaysOf({
  ownerTimeZone,
}: Pick<RecordSourceServices, "ownerTimeZone">) {
  const named = yield* ownerTimeZone;
  return {
    today: yield* routineTodayOf(Effect.succeed(named)),
    timeZone: Option.getOrElse(named, (): DateTime.TimeZone =>
      DateTime.zoneMakeOffset(0)
    ),
  } satisfies SourceDays;
});
