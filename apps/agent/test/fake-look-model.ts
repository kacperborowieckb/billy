import { MockLanguageModelV4 } from "ai/test";
import { Schema } from "effect";

import { researchPickMarker } from "../src/goal-job/goal-job-instructions.ts";
import { ResearchPickRequestSchema } from "../src/goal-job/goal-job-request.ts";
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

const researchPickScript: ScriptedLookStep[] = [];

export const scriptLook = (steps: readonly ScriptedLookStep[]) => {
  lookScript.splice(0, lookScript.length, ...steps);
};

export const scriptResearchPick = (steps: readonly ScriptedLookStep[]) => {
  researchPickScript.splice(0, researchPickScript.length, ...steps);
};

const pickNoResearch = { answer: { goal: null, privateWords: [] } };

export const pickNoGoal = { answer: { goal: null, news: [] } };

type LookPrompt = MockLanguageModelV4["doGenerateCalls"][number]["prompt"];

const systemTextOf = (prompt: LookPrompt) =>
  prompt.flatMap(({ role, content }) =>
    role === "system" ? [content] : []
  )[0] ?? "";

const isResearchPick = (prompt: LookPrompt) =>
  systemTextOf(prompt).startsWith(researchPickMarker);

const nextStepFor = (prompt: LookPrompt) =>
  isResearchPick(prompt)
    ? (researchPickScript.shift() ?? pickNoResearch)
    : (lookScript.shift() ?? pickNoGoal);

const usage = {
  inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 30, text: 30, reasoning: 0 },
};

export const fakeLookModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-look-model",
  doGenerate: ({ prompt }) => {
    const step = nextStepFor(prompt);
    if ("error" in step) {
      return Promise.reject(new Error(step.error));
    }
    if ("callTool" in step) {
      return Promise.resolve({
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
      });
    }
    return Promise.resolve({
      content: [
        {
          type: "text",
          text: "say" in step ? step.say : JSON.stringify(step.answer),
        },
      ],
      finishReason: { unified: "stop", raw: "stop" },
      usage,
      warnings: [],
    });
  },
});

export const resetLookModel = () => {
  lookScript.length = 0;
  researchPickScript.length = 0;
  fakeLookModel.doGenerateCalls.length = 0;
};

const lastUserTextOf = (prompt: LookPrompt) =>
  prompt
    .flatMap(({ role, content }) =>
      role === "user"
        ? content.flatMap((part) => (part.type === "text" ? [part.text] : []))
        : []
    )
    .at(-1) ?? "";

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

const decodeResearchPickRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ResearchPickRequestSchema)
);

export const researchPickRequestsOf = () =>
  requestsOf(researchPickMarker).map((text) => decodeResearchPickRequest(text));

export const lookCallsWithoutResearchPick = () =>
  fakeLookModel.doGenerateCalls.filter(({ prompt }) => !isResearchPick(prompt))
    .length;

export const weighRequestsOf = () =>
  requestsOf(weighMarker).map((text) => decodeWeighRequest(text));

export const topicRequestsOf = () => requestsOf(topicMarker);

export const workRequestsOf = () =>
  requestsOf(workMarker).map((text) => decodeWorkRequest(text));

export const toolsOfLastLookCall = () =>
  (fakeLookModel.doGenerateCalls.at(-1)?.tools ?? []).map(({ name }) => name);

export const lastLookPrompt = () =>
  JSON.stringify(fakeLookModel.doGenerateCalls.at(-1)?.prompt ?? []);
