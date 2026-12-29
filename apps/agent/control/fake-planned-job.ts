import { DateTime, Option, Schema } from "effect";

import { goalsToolName } from "../src/goal-plan/goals-tool-names.ts";
import { noPlannedJobText } from "../src/goal-plan/list-goals-tool.ts";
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
      plans: Schema.Array(
        Schema.Struct({
          goalPlanId: Schema.String,
          goal: Schema.String,
          plannedJob: Schema.Union([
            PlannedJobSchema,
            Schema.Literal(noPlannedJobText),
          ]),
          lastPlannedJob: Schema.optionalKey(PlannedJobSchema),
        })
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
  const plans = Option.match(decodeListed(toolResult), {
    onNone: () => [],
    onSome: (listed) => listed.plans,
  });
  const lines = plans.flatMap(({ goal, plannedJob, lastPlannedJob }) =>
    [plannedJob, lastPlannedJob].flatMap((job) =>
      job === undefined || job === noPlannedJobText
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
  if (toolResult === undefined) {
    return callOf(goalsToolName, { op: "list" });
  }
  if (request === fakePlannedJobsRequest) {
    return says(listedText(toolResult));
  }
  const listed = decodeListed(toolResult);
  if (Option.isNone(listed)) {
    return says(`Result: ${toolResult}`);
  }
  const [op, goal, fields = "{}"] = request
    .slice(fakePlannedJobPrefix.length)
    .split("|");
  const plan = listed.value.plans.find((one) => one.goal === goal);
  return plan === undefined
    ? says("I found no plan for this goal.")
    : callOf(goalsToolName, {
        op: `${op}_job`,
        goalPlanId: plan.goalPlanId,
        ...JSON.parse(fields),
      });
};
