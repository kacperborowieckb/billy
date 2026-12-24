import { Schema } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import { LocalDueTimeSchema } from "../time/local-due-time.ts";
import { workLogEntryKinds } from "../work-log/work-log-values.ts";
import { maxPlannedTextCharacters } from "./planned-job-values.ts";

const WorkSchema = Schema.Struct({
  at: Schema.String,
  kind: Schema.Literals(workLogEntryKinds),
  text: Schema.String,
});

const FindingSchema = Schema.Struct({
  id: Schema.String,
  at: Schema.String,
  isNew: Schema.Boolean,
  hosts: Schema.Array(Schema.String),
  dates: Schema.Array(Schema.String),
  numbers: Schema.Array(Schema.Number),
  text: Schema.optionalKey(Schema.String),
  key: Schema.optionalKey(Schema.String),
});

export const PlanningRequestSchema = Schema.Struct({
  now: Schema.String,
  goal: Schema.Struct({
    id: Schema.String,
    goal: Schema.String,
    why: Schema.String,
    doneWhen: Schema.String,
    nextStep: Schema.String,
    billyCan: Schema.String,
  }),
  mayGet: Schema.Array(Schema.Literals(goalJobKinds)),
  work: Schema.Array(WorkSchema),
  findings: Schema.Array(FindingSchema),
  missedTask: Schema.optionalKey(Schema.String),
  stoppedTasks: Schema.Array(Schema.String),
});

export const PlannedTextSchema = Schema.Trim.pipe(
  Schema.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxPlannedTextCharacters)
  )
);

export const PlanningAnswerSchema = Schema.Struct({
  job: Schema.NullOr(
    Schema.Struct({
      task: PlannedTextSchema,
      help: Schema.Literals(goalJobKinds),
      dueAt: LocalDueTimeSchema,
      reason: PlannedTextSchema,
      findings: Schema.Array(Schema.String),
      privateWords: Schema.Array(Schema.String),
    })
  ),
});

export type JobInAnswer = NonNullable<typeof PlanningAnswerSchema.Type.job>;

export const decodePlanningAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(PlanningAnswerSchema)
);
