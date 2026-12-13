import { Effect } from "effect";

import type { JudgeResult, ObservedUsage } from "../../eval/eval-contract.ts";
import type { OwnerAddFailure } from "../operator.ts";
import type { EvalCase } from "./eval-case.ts";
import { evaluateCodeCheck } from "./eval-checks.ts";
import type { CheckOutcome, EvalCheck } from "./eval-checks.ts";
import type { EvalWorkerFailed } from "./eval-worker-failed.ts";
import type { EvalRun, OwnerRun } from "./local-eval-agent.ts";
import { nightReviewOutcomes } from "./night-review-outcome.ts";
import { ownerLabelOf, ownerLabels } from "./owner-label.ts";
import { ownerRecordOf } from "./run-record.ts";
import type { RunRecord } from "./run-record.ts";
import type { TurnUnfinished } from "./turn-unfinished.ts";

export interface EvalAgent {
  readonly runCase: (
    evalCase: EvalCase
  ) => Effect.Effect<
    EvalRun,
    TurnUnfinished | EvalWorkerFailed | OwnerAddFailure
  >;
  readonly judge: (
    run: OwnerRun,
    rubric: string
  ) => Effect.Effect<JudgeResult, EvalWorkerFailed>;
}

export interface RunResult {
  readonly run: number;
  readonly outcomes: readonly CheckOutcome[];
  readonly usage: readonly ObservedUsage[];
  readonly record: RunRecord | null;
}

export interface CaseResult {
  readonly name: string;
  readonly runs: readonly RunResult[];
}

export const runPassed = (result: RunResult) =>
  result.outcomes.every((outcome) => outcome.passed);

export const casePassed = (result: CaseResult) => result.runs.every(runPassed);

interface CheckResult {
  readonly outcome: CheckOutcome;
  readonly usage: readonly ObservedUsage[];
}

const labelledFor = (check: EvalCheck, outcome: CheckOutcome): CheckOutcome =>
  check.owner === undefined
    ? outcome
    : { ...outcome, label: `Owner ${check.owner}, ${outcome.label}` };

const checkRun = (
  agent: EvalAgent,
  run: EvalRun,
  check: EvalCheck
): Effect.Effect<CheckResult, EvalWorkerFailed> =>
  check.check === "reply_judged"
    ? agent.judge(run[ownerLabelOf(check)], check.rubric).pipe(
        Effect.map((judged) => ({
          outcome: labelledFor(check, {
            label: "reply_judged: the judge model applies the rubric",
            passed: judged.passed,
            detail: judged.reason,
          }),
          usage: judged.usage,
        }))
      )
    : Effect.succeed({
        outcome: labelledFor(
          check,
          evaluateCodeCheck(check, run[ownerLabelOf(check)].observation)
        ),
        usage: [],
      });

const runOnce = (
  agent: EvalAgent,
  evalCase: EvalCase,
  run: number
): Effect.Effect<RunResult, EvalWorkerFailed | OwnerAddFailure> =>
  agent.runCase(evalCase).pipe(
    Effect.flatMap((evalRun) =>
      Effect.all(
        evalCase.checks.map((check) => checkRun(agent, evalRun, check))
      ).pipe(
        Effect.map((checked): RunResult => ({
          run,
          outcomes: [
            ...checked.map((result) => result.outcome),
            ...ownerLabels.flatMap((label) =>
              nightReviewOutcomes(evalRun[label].observation)
            ),
          ],
          usage: [
            ...evalRun.A.observation.usage,
            ...evalRun.B.observation.usage,
            ...checked.flatMap((result) => result.usage),
          ],
          record: {
            A: ownerRecordOf(evalRun.A.exchanges, evalRun.A.observation),
            B: ownerRecordOf(evalRun.B.exchanges, evalRun.B.observation),
          },
        }))
      )
    ),
    Effect.catchTag("TurnUnfinished", (unfinished) =>
      Effect.succeed<RunResult>({
        run,
        outcomes: [
          {
            label: "every Turn finishes",
            passed: false,
            detail: unfinished.message,
          },
        ],
        usage: unfinished.usage,
        record: unfinished.record ?? null,
      })
    )
  );

export const runEvalCase = (agent: EvalAgent, evalCase: EvalCase, k: number) =>
  Effect.all(
    Array.from({ length: k }, (_, index) => runOnce(agent, evalCase, index + 1))
  ).pipe(Effect.map((runs): CaseResult => ({ name: evalCase.name, runs })));
