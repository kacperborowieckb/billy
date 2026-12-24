import { Schema } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import { LocalDueTimeSchema } from "../time/local-due-time.ts";
import { maxPlannedTextCharacters } from "./planned-job-values.ts";
import { PlannedTextSchema } from "./planning-request-schema.ts";

const described = <Value extends Schema.Top>(
  schema: Value,
  description: string
) => schema.pipe(Schema.annotate({ description }));

const GoalPlanId = described(Schema.String, "The id of the Goal Plan.");

const workFields = {
  task: described(
    PlannedTextSchema,
    `What the job must do, in at most ${maxPlannedTextCharacters} characters. Use the words of the Owner when they gave a task.`
  ),
  help: described(
    Schema.Literals(goalJobKinds),
    "research finds facts, also on the web. draft writes one text with no web."
  ),
  localDueTime: described(
    LocalDueTimeSchema,
    "When the job starts, in the local time of the Owner."
  ),
  reason: described(
    PlannedTextSchema,
    `Why this job and why then, for the Owner, in at most ${maxPlannedTextCharacters} characters.`
  ),
  privateWords: described(
    Schema.Array(Schema.String),
    "The words of the task that must not be in a web search: names of private persons, addresses, and other details that point to one private person."
  ),
};

const findingIds = described(
  Schema.Array(Schema.String),
  "The ids of the findings in the Work Log of this goal that the job needs."
);

const changedFields = {
  task: Schema.optionalKey(workFields.task),
  help: Schema.optionalKey(workFields.help),
  localDueTime: Schema.optionalKey(workFields.localDueTime),
  reason: Schema.optionalKey(workFields.reason),
  privateWords: Schema.optionalKey(workFields.privateWords),
  findingIds: Schema.optionalKey(findingIds),
};

export const PlannedJobsInput = Schema.Union([
  Schema.Struct({ op: Schema.Literal("list") }),
  Schema.Struct({
    op: Schema.Literal("plan"),
    goalPlanId: GoalPlanId,
    ...workFields,
    findingIds: Schema.optionalKey(findingIds),
  }),
  Schema.Struct({
    op: Schema.Literal("change"),
    goalPlanId: GoalPlanId,
    ...changedFields,
  }),
  Schema.Struct({ op: Schema.Literal("stop"), goalPlanId: GoalPlanId }),
]);

export const ShownPlannedJobsInput = Schema.Struct({
  op: Schema.Literals(["list", "plan", "change", "stop"]),
  goalPlanId: Schema.optionalKey(GoalPlanId),
  ...changedFields,
});

export type PlannedJobsCall = typeof PlannedJobsInput.Type;
