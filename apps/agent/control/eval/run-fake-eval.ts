import { Effect } from "effect";

import { fakeJudgeModel } from "../fake-judge.ts";
import { startLocalFakes } from "../local-fakes.ts";
import type { EvalCase } from "./eval-case.ts";
import { runEval } from "./eval-command.ts";

const freePrices = {
  inputUsdPerMillion: 0,
  cachedInputUsdPerMillion: 0,
  cacheWriteUsdPerMillion: 0,
  outputUsdPerMillion: 0,
} as const;

export const runFakeEval = (cases: readonly EvalCase[], k: number) =>
  Effect.runPromise(
    Effect.gen(function* runFakeEvalEffect() {
      const fakes = yield* startLocalFakes();
      const results = yield* runEval({
        cases,
        k,
        telegram: fakes,
        burstQuietMillis: 0,
        model: {
          aiGatewayUrl: fakes.aiGatewayUrl,
          aiGatewayToken: "local-eval-token",
          modelRoutes: {
            primary: {
              format: "openai",
              model: "fake-agent-model",
              reasoningEffort: "none",
              prices: freePrices,
            },
            secondary: {
              format: "openai",
              model: fakeJudgeModel,
              reasoningEffort: "low",
              prices: freePrices,
            },
            reviewer: {
              format: "openai",
              model: "fake-agent-model",
              reasoningEffort: "low",
              prices: freePrices,
            },
            tasks: {
              reply: "primary",
              scheduled_task: "primary",
              proactive: "primary",
              eval_judge: "secondary",
              compaction: "primary",
              auto_review: "reviewer",
              style_writer: "primary",
              memory_review: "primary",
              outcome_review: "primary",
              goal_planning: "primary",
              reminder_check: "primary",
              quiet_look: "primary",
              background_job: "primary",
              trigger: "primary",
              page_look: "primary",
              file_extract: "primary",
            },
          },
        },
      });
      return { results, modelCalls: fakes.modelCalls() };
    }).pipe(Effect.scoped)
  );
