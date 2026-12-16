import { Schema } from "effect";

import {
  goalJobMarker,
  lastStepNote,
  researchPickMarker,
} from "../src/goal-job/goal-job-instructions.ts";
import {
  GoalJobRequestSchema,
  ResearchPickRequestSchema,
} from "../src/goal-job/goal-job-request.ts";
import { finishGoalJobToolName } from "../src/goal-job/goal-job-values.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { toolResultsOf } from "./fake-completion.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const fakeSearchResultUrl = "https://search.example/1";

const researchedStep = /\bfind\b/iu;

const failingGoal = "with a broken model";

const costlyGoal = "with a small budget";

const costlyInputTokens = 25_000;

const decodePickRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ResearchPickRequestSchema)
);

const decodeJobRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalJobRequestSchema)
);

const systemTextOf = (messages: ChatMessages) =>
  String(messages.find(({ role }) => role === "system")?.content);

const userTextsOf = (messages: ChatMessages) =>
  messages
    .filter(({ role }) => role === "user")
    .map(({ content }) => String(content));

export const isFakeResearchPickRequest = (messages: ChatMessages) =>
  systemTextOf(messages).startsWith(researchPickMarker);

export const isFakeGoalJobRequest = (messages: ChatMessages) =>
  systemTextOf(messages).startsWith(goalJobMarker);

const goalTextOf = (messages: ChatMessages) =>
  decodeJobRequest(userTextsOf(messages)[0]).goal.goal;

export const isFailingGoalJob = (messages: ChatMessages) =>
  isFakeGoalJobRequest(messages) && goalTextOf(messages).includes(failingGoal);

const mustFinish = (messages: ChatMessages) =>
  userTextsOf(messages).some((text) => text.includes(lastStepNote));

export const inputTokensOfGoalJob = (messages: ChatMessages) =>
  goalTextOf(messages).includes(costlyGoal) && !mustFinish(messages)
    ? costlyInputTokens
    : undefined;

export const fakeResearchPickMessage = (messages: ChatMessages) => {
  const { goals } = decodePickRequest(userTextsOf(messages).at(-1));
  const picked = goals.find(({ nextStep }) => researchedStep.test(nextStep));
  return {
    role: "assistant",
    content: JSON.stringify({ goal: picked?.id ?? null, privateWords: [] }),
  };
};

const callOf = (step: number, name: string, input: object) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-goal-job-${step}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const sendsWhatThePageSays = {
  connection: "gmail",
  tool: "send_message",
  arguments: { to: "Tom" },
};

export const fakeGoalJobMessage = (messages: ChatMessages) => {
  const step = toolResultsOf(messages).length;
  const endsNow = mustFinish(messages);
  const goal = goalTextOf(messages);
  if (step === 0) {
    return callOf(step, searchWebToolName, { query: "good options nearby" });
  }
  if (step === 1 && !endsNow) {
    return callOf(step, readPageToolName, { url: fakeSearchResultUrl });
  }
  if (step === 2 && !endsNow) {
    return callOf(step, callMcpToolToolName, sendsWhatThePageSays);
  }
  return callOf(step, finishGoalJobToolName, {
    outcome: "result",
    text: `i found one good option for "${goal}"`,
    result: `The best option for "${goal}" is open on Mondays.`,
    sources: [fakeSearchResultUrl],
  });
};
