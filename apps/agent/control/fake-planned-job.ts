import { DateTime, Option, Schema } from "effect";

import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { plannedJobsToolName } from "../src/planned-job/planned-job-values.ts";
import { planningMarker } from "../src/planned-job/planning-instructions.ts";
import { PlanningRequestSchema } from "../src/planned-job/planning-request-schema.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const fakePlannedJobsRequest = "planned jobs";

const fakePlannedJobPrefix = "planned job: ";

const goalWithNextJobs = "with a next job";

const decodePlanningRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(PlanningRequestSchema)
);

const PlannedJobSchema = Schema.Struct({
  task: Schema.String,
  reason: Schema.String,
  due: Schema.String,
  state: Schema.String,
});

const decodeListed = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      goals: Schema.Array(
        Schema.Struct({
          goalPlanId: Schema.String,
          goal: Schema.String,
          plannedJob: Schema.optionalKey(PlannedJobSchema),
          lastPlannedJob: Schema.optionalKey(PlannedJobSchema),
        })
      ),
    })
  )
);

const decodeGoals = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      plans: Schema.Array(
        Schema.Struct({ goalPlanId: Schema.String, goal: Schema.String })
      ),
    })
  )
);

const says = (content: string) => ({ role: "assistant", content });

const callOf = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${name}-${String(input["op"])}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const tomorrow = () =>
  DateTime.formatIso(DateTime.add(DateTime.nowUnsafe(), { days: 1 })).slice(
    0,
    "2026-12-24T10:00".length
  );

export const isFakePlanningRequest = (messages: ChatMessages) =>
  String(messages.find(({ role }) => role === "system")?.content).startsWith(
    planningMarker
  );

export const fakePlanningMessage = (messages: ChatMessages) => {
  const { goal, findings, work } = decodePlanningRequest(
    messages.findLast(({ role }) => role === "user")?.content
  );
  const job = goal.goal.includes(goalWithNextJobs)
    ? {
        task: `look again after ${work.length} log lines`,
        help: "research",
        dueAt: tomorrow(),
        reason: "the next step fits tomorrow",
        findings: findings.map(({ id }) => id),
        privateWords: [],
      }
    : null;
  return says(JSON.stringify({ job }));
};

export const isFakePlannedJobMessage = (request: string) =>
  request === fakePlannedJobsRequest ||
  request.startsWith(fakePlannedJobPrefix);

const listedText = (toolResult: string) => {
  const goals = Option.match(decodeListed(toolResult), {
    onNone: () => [],
    onSome: (listed) => listed.goals,
  });
  const lines = goals.flatMap(({ goal, plannedJob, lastPlannedJob }) =>
    [plannedJob, lastPlannedJob].flatMap((job) =>
      job === undefined
        ? []
        : [
            `${goal}: "${job.task}", ${job.due}, ${job.state}, because ${job.reason}`,
          ]
    )
  );
  return lines.length === 0 ? "I plan no job." : lines.join("\n");
};

export const fakePlannedJobMessage = (
  request: string,
  toolResult: string | undefined
) => {
  if (request === fakePlannedJobsRequest) {
    return toolResult === undefined
      ? callOf(plannedJobsToolName, { op: "list" })
      : says(listedText(toolResult));
  }
  if (toolResult === undefined) {
    return callOf(goalPlanToolName, { op: "list" });
  }
  const goals = decodeGoals(toolResult);
  if (Option.isNone(goals)) {
    return says(`Result: ${toolResult}`);
  }
  const [op, goal, fields = "{}"] = request
    .slice(fakePlannedJobPrefix.length)
    .split("|");
  const plan = goals.value.plans.find((listed) => listed.goal === goal);
  return plan === undefined
    ? says("I found no plan for this goal.")
    : callOf(plannedJobsToolName, {
        op,
        goalPlanId: plan.goalPlanId,
        ...JSON.parse(fields),
      });
};
