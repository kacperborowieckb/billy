import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { inputTokensOfGoalJob } from "./fake-goal-job.ts";
import type { FakeJudgeVerdict } from "./fake-judge.ts";
import type { FakeModelPurpose, FakeModelUsage } from "./fake-model-call.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export interface LocalFakesOptions {
  readonly anthropicApiKey?: string | undefined;
  readonly judgeVerdicts?: readonly FakeJudgeVerdict[];
  readonly reviewAnswers?: readonly ReviewAnswer[];
  readonly logValues?: readonly string[];
  readonly inputTokens?: number | undefined;
  readonly summaryTokens?: number | undefined;
}

const defaultUsage: FakeModelUsage = { inputTokens: 20, outputTokens: 5 };

const inputTokensOf = (
  purpose: FakeModelPurpose,
  { inputTokens }: LocalFakesOptions,
  messages: ChatMessages
) => {
  if (purpose === "turn") {
    return inputTokens;
  }
  return purpose === "goal-job" ? inputTokensOfGoalJob(messages) : undefined;
};

export const fakeUsageOf = (
  purpose: FakeModelPurpose,
  options: LocalFakesOptions,
  messages: ChatMessages
): FakeModelUsage => ({
  inputTokens:
    inputTokensOf(purpose, options, messages) ?? defaultUsage.inputTokens,
  outputTokens:
    purpose === "compaction"
      ? (options.summaryTokens ?? defaultUsage.outputTokens)
      : defaultUsage.outputTokens,
});
