import { MockLanguageModelV4 } from "ai/test";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";

export interface ScriptedCall {
  readonly callTool: string;
  readonly input: unknown;
  readonly thinking?: string;
  readonly text?: string;
}

export type ScriptedJobStep =
  | ScriptedCall
  | { readonly callTogether: readonly ScriptedCall[] }
  | { readonly say: string }
  | { readonly waitsFor: Promise<unknown> }
  | { readonly error: string };

const jobScript: ScriptedJobStep[] = [];

const partScripts = new Map<string, ScriptedJobStep[]>();

export const unscriptedJobStepMessage = "No Job Turn step is scripted";

const nextStepOf = async (
  script: ScriptedJobStep[]
): Promise<
  Exclude<ScriptedJobStep, { readonly waitsFor: Promise<unknown> }> | undefined
> => {
  const next = script.shift();
  if (next === undefined || !("waitsFor" in next)) {
    return next;
  }
  await next.waitsFor;
  return nextStepOf(script);
};

export const scriptJobModel = (steps: readonly ScriptedJobStep[]) => {
  jobScript.splice(0, jobScript.length, ...steps);
};

export const scriptPart = (
  brief: string,
  steps: readonly ScriptedJobStep[]
) => {
  partScripts.set(brief, [...steps]);
};

const isJobTurnPrompt = (prompt: string) =>
  prompt.includes("You do one step of a Background Job");

const scriptOfPrompt = (prompt: string) =>
  isJobTurnPrompt(prompt)
    ? jobScript
    : ([...partScripts].find(([brief]) => prompt.includes(brief))?.[1] ??
      jobScript);

export const partCallsOf = (brief: string) =>
  fakeJobModel.doGenerateCalls.filter(({ prompt }) => {
    const text = JSON.stringify(prompt);
    return !isJobTurnPrompt(text) && text.includes(brief);
  });

export const jobTurnCalls = () =>
  fakeJobModel.doGenerateCalls.filter(({ prompt }) =>
    isJobTurnPrompt(JSON.stringify(prompt))
  );

const noHold = { callsBeforeHold: 0, released: Promise.resolve() };

let jobModelHold = noHold;

export const holdJobModel = (callsBeforeHold = 0) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  jobModelHold = { callsBeforeHold, released: promise };
  return () => resolve(undefined);
};

const defaultJobLimits = {
  jobCostCapUsd: defaultBehaviorConfig.jobCostCapUsd,
  jobMaxJobTurns: defaultBehaviorConfig.jobMaxJobTurns,
  jobTimeLimitMillis: defaultBehaviorConfig.jobTimeLimitMillis,
  jobTurnTimeLimitMillis: defaultBehaviorConfig.jobTurnTimeLimitMillis,
};

export const fakeJobLimits = { ...defaultJobLimits };

export const resetJobModel = () => {
  jobScript.length = 0;
  partScripts.clear();
  fakeJobModel.doGenerateCalls.length = 0;
  jobModelHold = noHold;
  Object.assign(fakeJobLimits, defaultJobLimits);
};

const jobStepUsage = {
  inputTokens: { total: 120, noCache: 120, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 30, text: 30, reasoning: 0 },
};

export const fakeJobModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-job-model",
  doGenerate: async (options) => {
    const hold = jobModelHold;
    if (fakeJobModel.doGenerateCalls.length > hold.callsBeforeHold) {
      await hold.released;
    }
    const callNumber = fakeJobModel.doGenerateCalls.length;
    const scripted = await nextStepOf(
      scriptOfPrompt(JSON.stringify(options.prompt))
    );
    options.abortSignal?.throwIfAborted();
    if (scripted === undefined) {
      throw new Error(unscriptedJobStepMessage);
    }
    if ("error" in scripted) {
      throw new Error(scripted.error);
    }
    if ("say" in scripted) {
      return {
        content: [{ type: "text", text: scripted.say }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: jobStepUsage,
        warnings: [],
      };
    }
    const calls =
      "callTogether" in scripted ? scripted.callTogether : [scripted];
    return {
      content: calls.flatMap(({ callTool, input, thinking, text }, index) => [
        ...(thinking === undefined
          ? []
          : [{ type: "reasoning" as const, text: thinking }]),
        ...(text === undefined ? [] : [{ type: "text" as const, text }]),
        {
          type: "tool-call" as const,
          toolCallId: `job-call-${callNumber}${index === 0 ? "" : `-${index}`}`,
          toolName: callTool,
          input: JSON.stringify(input),
        },
      ]),
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage: jobStepUsage,
      warnings: [],
    };
  },
});
