import type { Array as Arr, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ModelTask } from "../model-gateway/model-provider.ts";
import type { OwnerId } from "../owner-id.ts";
import type { ScheduleFiredEvent } from "../personal-agent/inbox.ts";
import type { Schedule } from "../schedule/schedule.ts";
import type { NightReviewStepName } from "./night-review-values.ts";
import type { StepOutcome } from "./step-outcome.ts";

export interface NightReviewRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly schedule: Schedule;
}

export interface ReviewRange {
  readonly cursor: Schema.Json | undefined;
  readonly through: Schema.Json | undefined;
}

export interface AppliedAnswers extends Pick<
  StepOutcome,
  "changes" | "dropped"
> {
  readonly cursor?: Schema.Json;
}

export interface ReviewBatch<E, R> {
  readonly end: Schema.Json;
  readonly inputs: number;
  readonly system: string;
  readonly requests: Arr.NonEmptyReadonlyArray<string>;
  readonly apply: (
    answers: Arr.NonEmptyReadonlyArray<string>
  ) => Effect.Effect<AppliedAnswers, E, R>;
}

export interface ReviewStep<
  ReadError,
  ReadServices,
  ApplyError,
  ApplyServices,
> {
  readonly name: NightReviewStepName;
  readonly task: ModelTask;
  readonly nextBatch: (
    run: NightReviewRun,
    range: ReviewRange
  ) => Effect.Effect<
    Option.Option<ReviewBatch<ApplyError, ApplyServices>>,
    ReadError,
    ReadServices
  >;
}
