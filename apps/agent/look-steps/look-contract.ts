import { Schema } from "effect";

import { jobStatuses } from "../src/background-job/background-job-values.ts";
import { quietLookResults } from "../src/quiet-look/quiet-look-values.ts";
import { triggerStates } from "../src/trigger/trigger-values.ts";

export const calendarEventRoute = "/look-steps/calendar-event";

export const quietLookRoute = "/look-steps/quiet-look";

export const watchHourRoute = "/look-steps/watch-hour";

export const CalendarEventRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  title: Schema.String,
});

export const QuietLookRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  daysLater: Schema.Number,
});

export const WatchHourRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  places: Schema.Number,
});

export const WatchHourReportSchema = Schema.Struct({
  watches: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      state: Schema.Literals(triggerStates),
    })
  ),
  readsBefore: Schema.Number,
  readsAfter: Schema.Number,
});

export type WatchHourReport = typeof WatchHourReportSchema.Type;

export const QuietLookReportSchema = Schema.Struct({
  result: Schema.NullOr(Schema.Literals(quietLookResults)),
  usageRows: Schema.Number,
  calendarCalls: Schema.Array(Schema.String),
  goalJob: Schema.NullOr(
    Schema.Struct({
      status: Schema.Literals(jobStatuses),
      usageRows: Schema.Number,
      costUsd: Schema.Number,
    })
  ),
});

export type QuietLookReport = typeof QuietLookReportSchema.Type;
