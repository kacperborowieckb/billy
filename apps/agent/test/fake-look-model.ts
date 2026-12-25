import { MockLanguageModelV4 } from "ai/test";
import { Schema } from "effect";

import { goalChoiceMarker } from "../src/goal-work/goal-choice-instructions.ts";
import { GoalChoiceRequestSchema } from "../src/goal-work/goal-choice-request.ts";
import { planningMarker } from "../src/planned-job/planning-instructions.ts";
import { PlanningRequestSchema } from "../src/planned-job/planning-request-schema.ts";
import {
  topicMarker,
  weighMarker,
  workMarker,
} from "../src/quiet-look/look-instructions.ts";
import {
  WeighRequestSchema,
  WorkRequestSchema,
} from "../src/quiet-look/look-request-schema.ts";

export type ScriptedLookStep =
  | { readonly callTool: string; readonly input: unknown }
  | { readonly answer: Record<string, unknown> }
  | { readonly say: string }
  | { readonly error: string };

const lookScript: ScriptedLookStep[] = [];

const goalChoiceScript: ScriptedLookStep[] = [];

export const scriptLook = (steps: readonly ScriptedLookStep[]) => {
  lookScript.splice(0, lookScript.length, ...steps);
};

export const scriptGoalChoice = (steps: readonly ScriptedLookStep[]) => {
  goalChoiceScript.splice(0, goalChoiceScript.length, ...steps);
};

type PlanningRequest = typeof PlanningRequestSchema.Type;

export type ScriptedPlanning = (
  request: PlanningRequest
) => Exclude<ScriptedLookStep, { readonly callTool: string }>;

const planningScript: ScriptedPlanning[] = [];

export const scriptPlanning = (steps: readonly ScriptedPlanning[]) => {
  planningScript.splice(0, planningScript.length, ...steps);
};

const decodePlanningRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(PlanningRequestSchema)
);

const planNoJob: ScriptedPlanning = () => ({ answer: { job: null } });

const chooseNoGoal = { answer: { jobs: [] } };

export const pickNoGoal = { answer: { goal: null, news: [] } };

type LookPrompt = MockLanguageModelV4["doGenerateCalls"][number]["prompt"];

const systemTextOf = (prompt: LookPrompt) =>
  prompt.flatMap(({ role, content }) =>
    role === "system" ? [content] : []
  )[0] ?? "";

const isGoalChoice = (prompt: LookPrompt) =>
  systemTextOf(prompt).startsWith(goalChoiceMarker);

const isPlanning = (prompt: LookPrompt) =>
  systemTextOf(prompt).startsWith(planningMarker);

const lastUserTextOf = (prompt: LookPrompt) =>
  prompt
    .flatMap(({ role, content }) =>
      role === "user"
        ? content.flatMap((part) => (part.type === "text" ? [part.text] : []))
        : []
    )
    .at(-1) ?? "";

const nextStepFor = (prompt: LookPrompt) => {
  if (isPlanning(prompt)) {
    const plan = planningScript.shift() ?? planNoJob;
    return plan(decodePlanningRequest(lastUserTextOf(prompt)));
  }
  return isGoalChoice(prompt)
    ? (goalChoiceScript.shift() ?? chooseNoGoal)
    : (lookScript.shift() ?? pickNoGoal);
};

const usage = {
  inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 30, text: 30, reasoning: 0 },
};

let lookModelHold = Promise.resolve();

export const holdLookModel = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  lookModelHold = promise;
  return () => resolve(undefined);
};

export const fakeLookModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-look-model",
  doGenerate: async ({ prompt }) => {
    await lookModelHold;
    const step = nextStepFor(prompt);
    if ("error" in step) {
      throw new Error(step.error);
    }
    if ("callTool" in step) {
      return {
        content: [
          {
            type: "tool-call",
            toolCallId: `look-call-${fakeLookModel.doGenerateCalls.length}`,
            toolName: step.callTool,
            input: JSON.stringify(step.input),
          },
        ],
        finishReason: { unified: "tool-calls", raw: "tool_calls" },
        usage,
        warnings: [],
      };
    }
    return {
      content: [
        {
          type: "text",
          text: "say" in step ? step.say : JSON.stringify(step.answer),
        },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage,
      warnings: [],
    };
  },
});

export const resetLookModel = () => {
  lookScript.length = 0;
  goalChoiceScript.length = 0;
  planningScript.length = 0;
  lookModelHold = Promise.resolve();
  fakeLookModel.doGenerateCalls.length = 0;
};

const requestsOf = (marker: string) =>
  fakeLookModel.doGenerateCalls
    .filter(({ prompt }) => systemTextOf(prompt).startsWith(marker))
    .map(({ prompt }) => lastUserTextOf(prompt));

const decodeWeighRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(WeighRequestSchema)
);

const decodeWorkRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(WorkRequestSchema)
);

const decodeGoalChoiceRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalChoiceRequestSchema)
);

export const goalChoiceRequestsOf = () =>
  requestsOf(goalChoiceMarker).map((text) => decodeGoalChoiceRequest(text));

export const lookCallsWithoutPlanning = () =>
  fakeLookModel.doGenerateCalls.filter(({ prompt }) => !isPlanning(prompt));

export const planningPromptsOf = () =>
  fakeLookModel.doGenerateCalls
    .filter(({ prompt }) => isPlanning(prompt))
    .map(({ prompt }) => prompt);

export const planningRequestsOf = () =>
  planningPromptsOf().map((prompt) =>
    decodePlanningRequest(lastUserTextOf(prompt))
  );

export const lookCallsWithoutGoalChoice = () =>
  fakeLookModel.doGenerateCalls.filter(
    ({ prompt }) => !(isGoalChoice(prompt) || isPlanning(prompt))
  ).length;

export const weighRequestsOf = () =>
  requestsOf(weighMarker).map((text) => decodeWeighRequest(text));

export const topicRequestsOf = () => requestsOf(topicMarker);

export const workRequestsOf = () =>
  requestsOf(workMarker).map((text) => decodeWorkRequest(text));

export const toolsOfLastLookCall = () =>
  (lookCallsWithoutPlanning().at(-1)?.tools ?? []).map(({ name }) => name);

export const lastLookPrompt = () =>
  JSON.stringify(lookCallsWithoutPlanning().at(-1)?.prompt ?? []);
