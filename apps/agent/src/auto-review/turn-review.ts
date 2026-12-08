import { Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { outsideChangesOf } from "../approval/outside-changes.ts";
import { operatorSecretChangeReason } from "../approval/tool-gate.ts";
import type { FocusOutcome, ReviewVerdict } from "../approval/tool-gate.ts";
import type { ValueSource } from "../approval/value-source.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import type {
  CallReview,
  ReviewedCall,
} from "../model-gateway/tool-approval.ts";
import { tokensSpentToday } from "../personal-agent/scheduled-task-budget.ts";
import type { ReviewFallback } from "../personal-agent/storage-values.ts";
import { undoReceiptItemToolName } from "../receipt/undo-receipt-item-tool.ts";
import { Redactor } from "../tracing/redactor.ts";
import { followUpFocusReviewOf } from "./follow-up-focus-review.ts";
import type { FocusToReview } from "./follow-up-focus-review.ts";
import type { ReviewRecord } from "./review-record.ts";
import { reviewRequestOf } from "./review-request-of-turn.ts";
import { holdsOwnerWords } from "./review-request.ts";
import type { ReviewRequest } from "./review-request.ts";
import { Reviewer, reviewWithin } from "./reviewer.ts";
import type { ReviewAnswer } from "./reviewer.ts";
import { shownReviewerReason } from "./shown-reviewer-reason.ts";

export const refusedByReviewReason = (reason: string | undefined) =>
  [
    "A safety check refused this call, so it did not run.",
    ...(reason === undefined ? [] : [`Its reason: ${reason}`]),
    "Do not try it again, and do not offer it. Tell the Owner that you did not do it.",
  ].join(" ");

export const reviewStoppedNotice =
  "I stopped here: a safety check refused several changes that your messages did not ask for, so I did not make them. If you want one of them, tell me directly.";

interface Reviewed {
  readonly answer: ReviewAnswer["answer"];
  readonly reason?: string | undefined;
  readonly fallback?: ReviewFallback;
}

const askBecause = (fallback: ReviewFallback): Reviewed => ({
  answer: "ask",
  fallback,
});

const reviewCouldNotRunReason = "The safety check could not run.";

const undoNeedsAnAnswer = (
  { toolName }: ReviewedCall,
  outcome: Reviewed
): Reviewed =>
  toolName === undoReceiptItemToolName && outcome.fallback !== undefined
    ? { ...outcome, answer: "refuse", reason: reviewCouldNotRunReason }
    : outcome;

const holdsCurrentOwnerWords = ({ ownerMessages }: ReviewRequest) =>
  ownerMessages.some((message) => message.current && "text" in message);

const undoAllowNeedsContext = (
  request: ReviewRequest,
  reviewed: Reviewed
): Reviewed =>
  request.plannedCall.tool === undoReceiptItemToolName &&
  reviewed.answer === "allow" &&
  !holdsCurrentOwnerWords(request)
    ? { answer: "ask" }
    : reviewed;

const verdictOfReviewed = ({ answer, reason }: Reviewed): ReviewVerdict => {
  if (answer === "allow") {
    return { _tag: "Allow" };
  }
  if (answer === "refuse") {
    return { _tag: "Refuse", reason: refusedByReviewReason(reason) };
  }
  return reason === undefined ? { _tag: "Ask" } : { _tag: "Ask", reason };
};

const reviewByReviewer = Effect.fnUntraced(function* reviewByReviewer(
  eventId: string,
  behavior: BehaviorConfig,
  call: ReviewedCall
) {
  const redactor = yield* Redactor;
  const reviewer = yield* Reviewer;
  if (holdsOperatorSecret(redactor, call.input)) {
    return askBecause("operator_secret");
  }
  const spent = yield* tokensSpentToday("auto_review", behavior);
  if (spent >= behavior.autoReviewDailyTokenBudget) {
    return askBecause("over_budget");
  }
  const request = yield* reviewRequestOf({
    turnEventId: eventId,
    call,
    behavior,
    redactor,
  });
  if (!holdsOwnerWords(request)) {
    return askBecause("no_owner_words");
  }
  return yield* reviewWithin(
    behavior.autoReviewTimeoutMillis,
    reviewer.review(request, eventId)
  ).pipe(
    Effect.map((answer): Reviewed =>
      answer.answer === "allow"
        ? undoAllowNeedsContext(request, answer)
        : {
            answer: answer.answer,
            reason: shownReviewerReason(redactor, answer.reason),
          }
    ),
    Effect.catchTag("ReviewFailed", ({ cause }) =>
      Effect.succeed(askBecause(cause))
    )
  );
});

export interface TurnReview extends CallReview {
  readonly records: () => readonly ReviewRecord[];
  readonly shownText: (replyText: string) => string;
}

export const turnReviewOf = Effect.fnUntraced(function* turnReviewOf(
  eventId: string,
  behavior: BehaviorConfig
) {
  const journal = yield* Journal;
  const redactor = yield* Redactor;
  const outside = yield* outsideChangesOf(eventId);
  const records: ReviewRecord[] = [];
  const stopsTurn = () =>
    records.filter(({ answer }) => answer === "refuse").length >=
    behavior.autoReviewMaxRefusals;
  const changeLimitReached = Effect.sync(
    () => outside.count() >= behavior.maxUnaskedChangesPerRun
  );

  const recorded = Effect.fnUntraced(function* recorded(
    { toolCallId, toolName }: ReviewedCall,
    { answer, reason, fallback }: Reviewed
  ) {
    const fallbackField = fallback === undefined ? {} : { fallback };
    yield* journal.append({
      _tag: "AutoReviewed",
      eventId,
      toolName,
      answer,
      ...fallbackField,
    });
    records.push({
      toolCallId,
      toolName,
      answer,
      ...(reason === undefined ? {} : { reason }),
      ...fallbackField,
    });
    return verdictOfReviewed({ answer, reason });
  });

  const reviewed = (call: ReviewedCall) =>
    reviewByReviewer(eventId, behavior, call).pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The Auto-review did not run", cause).pipe(
          Effect.as(askBecause("review_failed"))
        )
      ),
      Effect.flatMap((outcome) =>
        recorded(call, undoNeedsAnAnswer(call, outcome))
      ),
      Effect.catchCause((cause) =>
        Effect.logError("The Auto-review was not recorded", cause).pipe(
          Effect.as(
            verdictOfReviewed(
              undoNeedsAnAnswer(call, askBecause("review_failed"))
            )
          )
        )
      )
    );

  const context = yield* Effect.context<
    | Effect.Services<ReturnType<typeof reviewed>>
    | Effect.Services<ReturnType<typeof followUpFocusReviewOf>>
  >();
  const verdictOf = (call: ReviewedCall) =>
    reviewed(call).pipe(Effect.provide(context));

  const admitUndoableChange = Effect.fnUntraced(function* admitUndoableChange(
    call: ReviewedCall,
    source: ValueSource
  ) {
    if (holdsOperatorSecret(redactor, call.input)) {
      return Option.some(operatorSecretChangeReason);
    }
    if (source === "Outside") {
      yield* outside.admit(call.toolCallId);
    }
    return Option.none<string>();
  });

  const reviewedFocuses = new Map<string, FocusOutcome>();
  const reviewFollowUpFocus = (
    { toolCallId }: ReviewedCall,
    toReview: FocusToReview
  ) =>
    followUpFocusReviewOf(eventId, behavior, toReview).pipe(
      Effect.provide(context),
      Effect.tap((outcome) =>
        Effect.sync(() => reviewedFocuses.set(toolCallId, outcome))
      )
    );

  return {
    verdictOf,
    reviewFollowUpFocus,
    reviewedFocusOf: (toolCallId) =>
      Option.fromNullishOr(reviewedFocuses.get(toolCallId)),
    changeLimitReached,
    admitUndoableChange,
    outsideChanges: Effect.sync(outside.ids),
    stopsTurn,
    records: () => [...records],
    shownText: (replyText) => (stopsTurn() ? reviewStoppedNotice : replyText),
  } satisfies TurnReview;
});
