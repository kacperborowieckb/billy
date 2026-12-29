import type { LabStep, Moment } from "../../../src/lab/lab-run-schema.ts";

export const momentOfStep = (
  first: Moment,
  steps: readonly LabStep[],
  step: number
): Moment => ({
  ...first,
  step,
  messages: [
    ...first.messages,
    ...steps.slice(0, step - 1).map(({ response }) => ({
      section: "earlier_step" as const,
      ...response,
    })),
  ],
});
