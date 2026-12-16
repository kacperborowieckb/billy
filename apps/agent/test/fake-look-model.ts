import { MockLanguageModelV4 } from "ai/test";
import { Schema } from "effect";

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

export const scriptLook = (steps: readonly ScriptedLookStep[]) => {
  lookScript.splice(0, lookScript.length, ...steps);
};

export const pickNoGoal = { answer: { goal: null, news: [] } };

type LookPrompt = MockLanguageModelV4["doGenerateCalls"][number]["prompt"];

const usage = {
  inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 30, text: 30, reasoning: 0 },
};

export const fakeLookModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-look-model",
  doGenerate: () => {
    const step = lookScript.shift() ?? pickNoGoal;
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
  fakeLookModel.doGenerateCalls.length = 0;
};

const systemTextOf = (prompt: LookPrompt) =>
  prompt.flatMap(({ role, content }) =>
    role === "system" ? [content] : []
  )[0] ?? "";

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

export const weighRequestsOf = () =>
  requestsOf(weighMarker).map((text) => decodeWeighRequest(text));

export const topicRequestsOf = () => requestsOf(topicMarker);

export const workRequestsOf = () =>
  requestsOf(workMarker).map((text) => decodeWorkRequest(text));

export const toolsOfLastLookCall = () =>
  (fakeLookModel.doGenerateCalls.at(-1)?.tools ?? []).map(({ name }) => name);

export const lastLookPrompt = () =>
  JSON.stringify(fakeLookModel.doGenerateCalls.at(-1)?.prompt ?? []);
