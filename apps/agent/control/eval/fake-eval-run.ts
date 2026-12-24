import { Effect } from "effect";

import { startLocalFakes } from "../local-fakes.ts";
import type { EvalCase } from "./eval-case.ts";
import { runEval } from "./eval-command.ts";

export const harnessTimeout = 300_000;

const freePrices = {
  inputUsdPerMillion: 0,
  cachedInputUsdPerMillion: 0,
  cacheWriteUsdPerMillion: 0,
  outputUsdPerMillion: 0,
} as const;

const fakeRoute = {
  format: "openai",
  model: "fake-agent-model",
  reasoningEffort: "none",
  prices: freePrices,
} as const;

export const runFakeEval = (cases: readonly EvalCase[]) =>
  Effect.runPromise(
    Effect.gen(function* runFakeEvalEffect() {
      const fakes = yield* startLocalFakes({ judgeVerdicts: [] });
      return yield* runEval({
        cases,
        k: 1,
        telegram: fakes,
        burstQuietMillis: 0,
        model: {
          aiGatewayUrl: fakes.aiGatewayUrl,
          aiGatewayToken: "local-eval-token",
          modelRoutes: {
            primary: fakeRoute,
            secondary: fakeRoute,
            reviewer: fakeRoute,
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
    }).pipe(Effect.scoped)
  );
