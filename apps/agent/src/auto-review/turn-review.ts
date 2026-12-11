import { Effect } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import type { CallGrant } from "../approval/grant.ts";
import { Grants } from "../approval/grants.ts";
import type { CoveringGrant } from "../approval/grants.ts";
import type {
  GrantTextVerdict,
  LastingCardVerdict,
} from "../approval/tool-gate.ts";
import { unaskedChangesOf } from "../approval/unasked-changes.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import type {
  CallReview,
  ReviewedCall,
} from "../model-gateway/tool-approval.ts";
import { tokensSpentToday } from "../personal-agent/scheduled-task-budget.ts";
import type {
  ReviewFallback,
  ReviewJob,
} from "../personal-agent/storage-values.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Redactor } from "../tracing/redactor.ts";
import type { ReviewRecord } from "./review-record.ts";
import { reviewRequestOf } from "./review-request-of-turn.ts";
import { holdsOwnerWords } from "./review-request.ts";
import { Reviewer, reviewOfJob, reviewWithin } from "./reviewer.ts";
import type { ReviewAnswer } from "./reviewer.ts";
import { shownReviewerReason } from "./shown-reviewer-reason.ts";

export const refusedByReviewStart =
  "A safety check refused this call, so it did not run.";

export const refusedByReviewReason = (reason: string | undefined) =>
  [
    refusedByReviewStart,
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

const grantTextVerdictOf = ({ answer, reason }: Reviewed): GrantTextVerdict => {
  if (answer === "allow") {
    return { _tag: "Allow" };
  }
  return reason === undefined ? { _tag: "Ask" } : { _tag: "Ask", reason };
};

const lastingCardVerdictOf = ({
  answer,
  reason,
}: Reviewed): LastingCardVerdict =>
  answer === "refuse"
    ? { _tag: "Refuse", reason: refusedByReviewReason(reason) }
    : { _tag: "Ask" };

interface ReviewOfTurn {
  readonly eventId: string;
  readonly behavior: BehaviorConfig;
}

const reviewByReviewer = Effect.fnUntraced(function* reviewByReviewer(
  { eventId, behavior }: ReviewOfTurn,
  job: ReviewJob,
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
    reviewOfJob[job](reviewer, request, eventId)
  ).pipe(
    Effect.map((answer): Reviewed =>
      answer.answer === "allow" || !("reason" in answer)
        ? { answer: answer.answer }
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
  const unasked = yield* unaskedChangesOf(eventId, behavior);
  const records: ReviewRecord[] = [];
  const grants = yield* Grants;
  const progress = yield* TurnProgress;
  const granted = new Set((yield* progress.grantedCallsFor(eventId)).keys());
  const stopsTurn = () =>
    records.filter(({ answer }) => answer === "refuse").length >=
    behavior.autoReviewMaxRefusals;

  const recorded = Effect.fnUntraced(function* recorded(
    job: ReviewJob,
    { toolCallId, toolName }: ReviewedCall,
    { answer, reason, fallback }: Reviewed
  ) {
    const fallbackField = fallback === undefined ? {} : { fallback };
    yield* journal.append({
      _tag: "AutoReviewed",
      eventId,
      toolName,
      job,
      answer,
      ...fallbackField,
    });
    records.push({
      toolCallId,
      toolName,
      job,
      answer,
      ...(reason === undefined ? {} : { reason }),
      ...fallbackField,
    });
  });

  const reviewed = (job: ReviewJob, call: ReviewedCall) =>
    reviewByReviewer({ eventId, behavior }, job, call).pipe(
      Effect.catchCause((cause) =>
        Effect.logError("The Auto-review did not run", cause).pipe(
          Effect.as(askBecause("review_failed"))
        )
      ),
      Effect.tap((outcome) => recorded(job, call, outcome)),
      Effect.catchCause((cause) =>
        Effect.logError("The Auto-review was not recorded", cause).pipe(
          Effect.as(askBecause("review_failed"))
        )
      )
    );

  const context =
    yield* Effect.context<Effect.Services<ReturnType<typeof reviewed>>>();
  const verdictOfJob =
    <Verdict>(job: ReviewJob, verdictOf: (reviewedCall: Reviewed) => Verdict) =>
    (call: ReviewedCall) =>
      reviewed(job, call).pipe(Effect.map(verdictOf), Effect.provide(context));

  const coveringGrant = (call: ReviewedCall, grant: CallGrant) =>
    holdsOperatorSecret(redactor, call.input)
      ? Effect.succeedNone
      : grants.covering(grant);

  const admitGrant = Effect.fnUntraced(function* admitGrant(
    toolCallId: string,
    { grantId, words }: CoveringGrant
  ) {
    if (yield* progress.keepGrantedCall(eventId, toolCallId, words)) {
      yield* grants.countUse(grantId);
    }
    granted.add(toolCallId);
  });

  return {
    grantTextVerdictOf: verdictOfJob("grant_text", grantTextVerdictOf),
    lastingCardVerdictOf: verdictOfJob("lasting_card", lastingCardVerdictOf),
    coveringGrant,
    admitGrant,
    isGranted: (toolCallId) => granted.has(toolCallId),
    ...unasked.review,
    outsideChanges: unasked.review.outsideChanges.pipe(
      Effect.map((ids) => new Set([...ids, ...granted]))
    ),
    stopsTurn,
    records: () => [...records],
    shownText: (replyText) => (stopsTurn() ? reviewStoppedNotice : replyText),
  } satisfies TurnReview;
});
