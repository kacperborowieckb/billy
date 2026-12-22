import { Effect } from "effect";

import type { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import type { ForgetStep } from "../forget/forget-steps.ts";

export const ownerComputerStepName = "destroy the Owner Computer";

export const ownerComputerStep = (
  { endEveryTask }: BrowserTaskQueue["Service"],
  destroyComputer: () => Promise<void>
): ForgetStep => ({
  name: ownerComputerStepName,
  run: () => Effect.andThen(endEveryTask, Effect.tryPromise(destroyComputer)),
});
