import { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import { StepLimitReached } from "../model-gateway/step-limit-reached.ts";
import type { ModelOutcome } from "../personal-agent/turn-record.ts";
import { noEndingToolReason } from "./job-turn-commit.ts";
import type { JobTurnRun } from "./job-turn-target.ts";

export const modelOutcomeOf = (run: JobTurnRun): ModelOutcome => {
  if (run._tag === "Replied") {
    return { _tag: "Replied", reply: run.reply };
  }
  const { failure } = run;
  return {
    _tag: "ModelFailed",
    error:
      failure.kind === "step_limit"
        ? new StepLimitReached({
            modelId: failure.modelId,
            reasoningEffort: failure.reasoningEffort,
            stepLimit: failure.stepLimit,
            steps: failure.steps,
          })
        : new ModelUnavailable({
            modelId: failure.modelId,
            reasoningEffort: failure.reasoningEffort,
            cause: failure.cause,
            errorKind: failure.errorKind,
            steps: failure.steps,
          }),
  };
};

export const failedRunReason = (run: JobTurnRun) =>
  run._tag === "Failed"
    ? `The model of the step failed: ${run.failure.kind}`
    : noEndingToolReason;
