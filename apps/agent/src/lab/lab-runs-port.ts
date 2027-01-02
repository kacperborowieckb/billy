import { RpcTarget } from "cloudflare:workers";
import type { Effect } from "effect";

import { closeFeedback } from "../feedback/feedback-store.ts";
import { labFeedback, openedFeedbackRun } from "./lab-feedback.ts";
import { newestLabRuns, openedLabRun } from "./lab-runs.ts";

type LabEffect =
  | ReturnType<typeof closeFeedback>
  | ReturnType<typeof labFeedback>
  | ReturnType<typeof openedFeedbackRun>
  | ReturnType<typeof newestLabRuns>
  | ReturnType<typeof openedLabRun>;

type RunLabEffect = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, Effect.Services<LabEffect>>
) => Promise<Value>;

export class LabRunsPort extends RpcTarget {
  private readonly run: RunLabEffect;

  constructor(run: RunLabEffect) {
    super();
    this.run = run;
  }

  async newestRuns(until: string | undefined) {
    return await this.run(newestLabRuns(until));
  }

  async openedRun(runId: string) {
    return await this.run(openedLabRun(runId));
  }

  async feedback() {
    return await this.run(labFeedback());
  }

  async openedFeedbackRun(runId: string) {
    return await this.run(openedFeedbackRun(runId));
  }

  async closeFeedback(feedbackId: string) {
    return await this.run(closeFeedback(feedbackId));
  }
}
