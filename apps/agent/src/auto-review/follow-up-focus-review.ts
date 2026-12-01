import { Effect } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { focusNotStoredBecause } from "../approval/tool-gate.ts";
import type { FocusOutcome } from "../approval/tool-gate.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import { tokensSpentToday } from "../personal-agent/scheduled-task-budget.ts";
import type { ReviewFallback } from "../personal-agent/storage-values.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { Redactor } from "../tracing/redactor.ts";
import { focusReviewRequestOf } from "./review-request-of-turn.ts";
import { Reviewer, reviewWithin } from "./reviewer.ts";
import type { ReviewAnswer } from "./reviewer.ts";
import { shownReviewerReason } from "./shown-reviewer-reason.ts";

export const followUpFocusToolName = "set_schedule";

export interface FocusToReview {
  readonly focus: string;
  readonly openLoopCount: number;
}

export type FocusReviewResult = ReviewAnswer["answer"] | ReviewFallback;

interface ReviewedFocus {
  readonly result: FocusReviewResult;
  readonly outcome: FocusOutcome;
}

const fallbackReasons: Readonly<Record<ReviewFallback, string>> = {
  operator_secret: "the Focus holds a secret of the Operator",
  no_owner_words: "Auto-review had no words of the Owner",
  over_budget: "the daily budget of Auto-review is spent",
  timed_out: "Auto-review took too long",
  model_failed: "Auto-review failed",
  invalid_answer: "Auto-review gave no valid answer",
  review_failed: "Auto-review failed",
};

const focusNotStoredReason = (cause: string) =>
  `The Focus was not stored, because ${cause}. The follow-up is set with its fixed text alone. Do not set it again, and do not tell the Owner that it holds the Focus.`;

const droppedBecause = (fallback: ReviewFallback): ReviewedFocus => ({
  result: fallback,
  outcome: focusNotStoredBecause(
    focusNotStoredReason(fallbackReasons[fallback])
  ),
});

const reviewedAnswer = (
  answer: ReviewAnswer,
  reason: string | undefined
): ReviewedFocus =>
  answer.answer === "allow"
    ? { result: "allow", outcome: { _tag: "FocusKept" } }
    : {
        result: answer.answer,
        outcome: focusNotStoredBecause(
          focusNotStoredReason(
            `Auto-review did not allow it${reason === undefined ? "" : ` (${reason})`}`
          )
        ),
      };

const reviewFocusWithReviewer = Effect.fnUntraced(
  function* reviewFocusWithReviewer(
    eventId: string,
    behavior: BehaviorConfig,
    { focus, openLoopCount }: FocusToReview
  ) {
    const redactor = yield* Redactor;
    const reviewer = yield* Reviewer;
    if (holdsOperatorSecret(redactor, focus)) {
      return droppedBecause("operator_secret");
    }
    const spent = yield* tokensSpentToday("auto_review", behavior);
    if (spent >= behavior.autoReviewDailyTokenBudget) {
      return droppedBecause("over_budget");
    }
    const request = yield* focusReviewRequestOf({
      turnEventId: eventId,
      focus,
      linkedOpenLoopCount: openLoopCount,
      behavior,
      redactor,
    });
    return yield* reviewWithin(
      behavior.autoReviewTimeoutMillis,
      reviewer.reviewFocus(request, eventId)
    ).pipe(
      Effect.map((answer) =>
        reviewedAnswer(
          answer,
          answer.answer === "allow"
            ? undefined
            : shownReviewerReason(redactor, answer.reason)
        )
      ),
      Effect.catchTag("ReviewFailed", ({ cause }) =>
        Effect.succeed(droppedBecause(cause))
      )
    );
  }
);

export const followUpFocusReviewOf = Effect.fnUntraced(
  function* followUpFocusReviewOf(
    eventId: string,
    behavior: BehaviorConfig,
    toReview: FocusToReview
  ) {
    const { ownerId } = yield* Journal;
    const metrics = yield* OperatorMetrics;
    const reviewed = yield* reviewFocusWithReviewer(
      eventId,
      behavior,
      toReview
    ).pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The review of the Focus did not run", cause).pipe(
          Effect.as(droppedBecause("review_failed"))
        )
      )
    );
    yield* metrics.record({
      kind: "follow_up_focus_review",
      ownerId,
      eventId,
      result: reviewed.result,
      tool: followUpFocusToolName,
      connection: "",
    });
    return reviewed.outcome;
  }
);
