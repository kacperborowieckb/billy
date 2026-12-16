import { Schema } from "effect";

import { quietLookResults } from "../src/quiet-look/quiet-look-values.ts";

export const calendarEventRoute = "/look-steps/calendar-event";

export const quietLookRoute = "/look-steps/quiet-look";

export const CalendarEventRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  title: Schema.String,
});

export const QuietLookRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  daysLater: Schema.Number,
});

export const QuietLookReportSchema = Schema.Struct({
  result: Schema.NullOr(Schema.Literals(quietLookResults)),
  usageRows: Schema.Number,
  calendarCalls: Schema.Array(Schema.String),
});

export type QuietLookReport = typeof QuietLookReportSchema.Type;
