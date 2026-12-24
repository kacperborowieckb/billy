import { Schema } from "effect";

import { jobStatuses } from "../src/background-job/background-job-values.ts";
import { selfStartedKinds } from "../src/goal-lesson/goal-lesson-values.ts";
import { outcomeLabels } from "../src/personal-agent/storage-values.ts";
import { plannedJobStates } from "../src/planned-job/planned-job-values.ts";
import { quietLookResults } from "../src/quiet-look/quiet-look-values.ts";
import { triggerStates } from "../src/trigger/trigger-values.ts";

export const calendarEventRoute = "/look-steps/calendar-event";

export const quietLookRoute = "/look-steps/quiet-look";

export const nightRoute = "/look-steps/night";

export const watchHourRoute = "/look-steps/watch-hour";

export const jobWaitRoute = "/look-steps/job-wait";

export const plannedJobRoute = "/look-steps/planned-job";

export const CalendarEventRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  title: Schema.String,
});

export const QuietLookRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  daysLater: Schema.Number,
});

export const NightReportSchema = Schema.Struct({
  helps: Schema.Array(
    Schema.Struct({
      goal: Schema.String,
      kind: Schema.Literals(selfStartedKinds),
      label: Schema.NullOr(Schema.Literals(outcomeLabels)),
    })
  ),
});

export type NightReport = typeof NightReportSchema.Type;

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

export const PlannedJobRequestSchema = Schema.Struct({
  ownerId: Schema.String,
});

export const PlannedJobReportSchema = Schema.Struct({
  planned: Schema.NullOr(
    Schema.Struct({
      task: Schema.String,
      state: Schema.Literals(plannedJobStates),
      job: Schema.NullOr(Schema.Literals(jobStatuses)),
    })
  ),
});

export type PlannedJobReport = typeof PlannedJobReportSchema.Type;

export const JobWaitRequestSchema = Schema.Struct({
  ownerId: Schema.String,
  withoutInstance: Schema.Boolean,
});

export const JobWaitReportSchema = Schema.Struct({
  waitedUntil: Schema.NullOr(Schema.String),
  runnerBefore: Schema.NullOr(Schema.String),
  runner: Schema.NullOr(Schema.String),
  status: Schema.NullOr(Schema.Literals(jobStatuses)),
  steps: Schema.Number,
});

export type JobWaitReport = typeof JobWaitReportSchema.Type;

export const QuietLookReportSchema = Schema.Struct({
  result: Schema.NullOr(Schema.Literals(quietLookResults)),
  usageRows: Schema.Number,
  calendarCalls: Schema.Array(Schema.String),
  goalJob: Schema.NullOr(
    Schema.Struct({
      status: Schema.Literals(jobStatuses),
      waitsForBudgetUntil: Schema.NullOr(Schema.String),
      usageRows: Schema.Number,
      costUsd: Schema.Number,
    })
  ),
});

export type QuietLookReport = typeof QuietLookReportSchema.Type;
