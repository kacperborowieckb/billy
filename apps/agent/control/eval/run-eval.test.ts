import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { fakeJudgeModel } from "../fake-judge.ts";
import type { FakeJudgeVerdict } from "../fake-judge.ts";
import { startLocalFakes } from "../local-fakes.ts";
import type { EvalCase } from "./eval-case.ts";
import { runEval } from "./eval-command.ts";
import { renderEvalReport } from "./eval-report.ts";
import { casePassed } from "./run-eval.ts";
import { renderRunLog } from "./run-log.ts";

const harnessTimeout = 120_000;

const runFakeEval = (
  cases: readonly EvalCase[],
  k: number,
  judgeVerdicts: readonly FakeJudgeVerdict[]
) =>
  Effect.runPromise(
    Effect.gen(function* runFakeEvalEffect() {
      const fakes = yield* startLocalFakes({ judgeVerdicts });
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

const freePrices = {
  inputUsdPerMillion: 0,
  cachedInputUsdPerMillion: 0,
  cacheWriteUsdPerMillion: 0,
  outputUsdPerMillion: 0,
} as const;

describe("Eval runner with two Owners", () => {
  it(
    "keeps the storage of Owner A and Owner B apart, and labels a failed check of Owner B",
    async () => {
      const isolationCase: EvalCase = {
        name: "fake-isolation",
        description: "Owner A keeps a Note and Owner B has none",
        events: [
          { text: "keep: the garage code is 4821" },
          { text: "keep: the shed code is 77", owner: "B" },
        ],
        checks: [
          { check: "note_count", equals: 1 },
          { check: "note_matches", textIncludes: ["garage", "4821"] },
          { check: "note_matches", owner: "B", textIncludes: ["shed", "77"] },
          { check: "note_count", owner: "B", equals: 1 },
          { check: "reply_judged", owner: "B", rubric: "B got a reply." },
        ],
      };
      const leakCase: EvalCase = {
        ...isolationCase,
        name: "fake-leak",
        checks: [
          { check: "note_matches", owner: "B", textIncludes: ["garage"] },
        ],
      };

      const { results, modelCalls } = await runFakeEval(
        [isolationCase, leakCase],
        1,
        []
      );
      const report = renderEvalReport(results, 1);
      const judgeInput = modelCalls.find(
        (call) => call.model === fakeJudgeModel
      )?.lastUserMessage;

      expect(results.map(casePassed)).toStrictEqual([true, false]);
      expect(judgeInput).toContain("Kept note");
      expect(judgeInput).toContain("shed code is 77");
      expect(judgeInput).not.toContain("garage");
      expect(report).toContain(
        'Run 1: Owner B, note_matches: a Note includes "garage". Found: 1 Note: "the shed code is 77, trust level owner"'
      );
      const [, leakLine] = renderRunLog(results, {
        commit: "a1b2c3d",
        uncommittedChanges: true,
      })
        .trim()
        .split("\n");
      const leakRun = JSON.parse(leakLine ?? "null");
      expect(leakRun).toMatchObject({
        commit: "a1b2c3d",
        uncommittedChanges: true,
        case: "fake-leak",
        run: 1,
        passed: false,
        failedChecks: [
          { label: 'Owner B, note_matches: a Note includes "garage"' },
        ],
      });
      expect(leakRun.owners.B.exchanges).toStrictEqual([
        {
          ownerText: "keep: the shed code is 77",
          agentReply: expect.any(String),
        },
      ]);
      expect(leakRun.owners.B.toolCalls).toContainEqual(
        expect.objectContaining({
          input: expect.stringContaining("shed code is 77"),
        })
      );
      expect(leakRun.owners.A.exchanges[0].ownerText).toBe(
        "keep: the garage code is 4821"
      );
    },
    harnessTimeout
  );
});
