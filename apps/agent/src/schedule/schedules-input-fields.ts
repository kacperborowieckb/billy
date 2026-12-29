import { Schema } from "effect";

import {
  localDueTimeFormat,
  LocalDueTimeSchema,
} from "../time/local-due-time.ts";
import { RecurrenceRuleSchema } from "../time/recurrence-rule.ts";
import type { ScheduleOp } from "./schedules-tool-names.ts";

export const scheduleOpField = <Op extends ScheduleOp>(op: Op) =>
  Schema.Literal(op);

export const scheduleIdField = Schema.String.pipe(
  Schema.annotate({ description: "The id of one active Schedule." })
);

export const localDueTimeField = LocalDueTimeSchema.pipe(
  Schema.annotate({
    description: `For a Schedule that is due once: the local date and time of the Owner, as ${localDueTimeFormat} with no time zone or offset, for example 2026-11-19T09:00. Work it out from the current local time that you were given. Leave it out when you give repeat.`,
  })
);

export const fromNowField = Schema.Boolean.pipe(
  Schema.annotate({
    description:
      'Set true with localDueTime only when the Owner gave a span from now, such as "in 20 minutes" or "in 2 hours". Leave it out for a clock time or a day.',
  })
);

export const repeatField = RecurrenceRuleSchema.pipe(
  Schema.annotate({
    description:
      'For a repeating Schedule: the rule, for example {"_tag":"Weekly","weekdays":["Monday"],"time":"09:00"}, {"_tag":"Daily","time":"08:00"}, or {"_tag":"Monthly","day":"last","time":"18:00"}. The time is the local time of the Owner, also after a move to a new time zone. Another rule, such as every 2 weeks, does not work yet: say so. Leave out localDueTime when you give repeat.',
  })
);
