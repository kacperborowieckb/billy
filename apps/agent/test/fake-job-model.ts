import { MockLanguageModelV4 } from "ai/test";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";

export type ScriptedJobStep =
  | { readonly callTool: string; readonly input: unknown }
  | { readonly say: string }
  | { readonly waitsFor: Promise<unknown> }
  | { readonly error: string };

const jobScript: ScriptedJobStep[] = [];

export const unscriptedJobStepMessage = "No Job Turn step is scripted";

const nextJobStep = async (): Promise<
  Exclude<ScriptedJobStep, { readonly waitsFor: Promise<unknown> }> | undefined
> => {
  const next = jobScript.shift();
  if (next === undefined || !("waitsFor" in next)) {
    return next;
  }
  await next.waitsFor;
  return nextJobStep();
};

export const scriptJobModel = (steps: readonly ScriptedJobStep[]) => {
  jobScript.splice(0, jobScript.length, ...steps);
};

let jobModelHold = Promise.resolve();

export const holdJobModel = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  jobModelHold = promise;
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
  fakeJobModel.doGenerateCalls.length = 0;
  jobModelHold = Promise.resolve();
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
    await jobModelHold;
    const scripted = await nextJobStep();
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
    return {
      content: [
        {
          type: "tool-call",
          toolCallId: `job-call-${fakeJobModel.doGenerateCalls.length}`,
          toolName: scripted.callTool,
          input: JSON.stringify(scripted.input),
        },
      ],
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage: jobStepUsage,
      warnings: [],
    };
  },
});
