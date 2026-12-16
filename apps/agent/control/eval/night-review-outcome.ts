import type { AgentObservation } from "../../eval/eval-contract.ts";
import type { NightReviewResult } from "../../src/night-review/night-review-values.ts";
import type { CheckOutcome } from "./check-outcome.ts";

const unfinishedResults: ReadonlySet<NightReviewResult> = new Set([
  "failed",
  "stopped",
  "cost_budget",
  "cost_limit",
]);

export const nightReviewOutcomes = ({
  nightReviewSteps,
}: AgentObservation): readonly CheckOutcome[] => {
  if (nightReviewSteps.length === 0) {
    return [];
  }
  const unfinished = nightReviewSteps.filter(({ result }) =>
    unfinishedResults.has(result)
  );
  return [
    {
      label: "every step of the Night Review finishes",
      passed: unfinished.length === 0,
      detail: unfinished
        .map(({ step, result }) => `${step}: ${result}`)
        .join(", "),
    },
  ];
};
