import { Schema } from "effect";

import { wakeReasons, wakeSubjectKinds } from "./wake-reason-values.ts";

export const WakeReasonsOfDaySchema = Schema.Struct({
  day: Schema.String,
  timeZone: Schema.String,
  reasons: Schema.Array(
    Schema.Struct({
      wokeAt: Schema.String,
      eventId: Schema.String,
      subjectKind: Schema.Literals(wakeSubjectKinds),
      subjectId: Schema.String,
      reason: Schema.Literals(wakeReasons),
    })
  ),
});

export type WakeReasonsOfDay = typeof WakeReasonsOfDaySchema.Type;
