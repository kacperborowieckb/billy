import { Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import type { CallGrant } from "../approval/grant.ts";
import { Grants } from "../approval/grants.ts";
import { outsideChangesOf } from "../approval/outside-changes.ts";
import { operatorSecretChangeReason } from "../approval/tool-gate.ts";
import type {
  GrantTextVerdict,
  LastingCardVerdict,
} from "../approval/tool-gate.ts";
import type { ValueSource } from "../approval/value-source.ts";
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
import type { ReviewFailed } from "./review-failed.ts";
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

type AskReviewer = (
  reviewer: Reviewer["Service"],
  request: ReviewRequest,
  eventId: string
) => Effect.Effect<ReviewAnswer, ReviewFailed>;

const askReviewerOf: Readonly<Record<ReviewJob, AskReviewer>> = {
  grant_text: (reviewer, request, eventId) =>
    reviewer.reviewGrantText(request, eventId),
  lasting_card: (reviewer, request, eventId) =>
    reviewer.reviewLastingCard(request, eventId),
};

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
    askReviewerOf[job](reviewer, request, eventId)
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
  const outside = yield* outsideChangesOf(eventId);
  const records: ReviewRecord[] = [];
  const grants = yield* Grants;
  const progress = yield* TurnProgress;
  const granted = new Set((yield* progress.grantedCallsFor(eventId)).keys());
  const stopsTurn = () =>
    records.filter(({ answer }) => answer === "refuse").length >=
    behavior.autoReviewMaxRefusals;
  const changeLimitReached = Effect.sync(
    () => outside.count() >= behavior.maxUnaskedChangesPerRun
  );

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
  const grantTextVerdict = (call: ReviewedCall) =>
    reviewed("grant_text", call).pipe(
      Effect.map(grantTextVerdictOf),
      Effect.provide(context)
    );
  const lastingCardVerdict = (call: ReviewedCall) =>
    reviewed("lasting_card", call).pipe(
      Effect.map(lastingCardVerdictOf),
      Effect.provide(context)
    );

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

  const isLiveGrant = (grant: CallGrant) =>
    Effect.sync(() => holdsOperatorSecret(redactor, grant.target)).pipe(
      Effect.flatMap((holdsSecret) =>
        holdsSecret ? Effect.succeed(false) : grants.isLive(grant)
      )
    );

  const admitGrant = Effect.fnUntraced(function* admitGrant(
    toolCallId: string,
    grant: CallGrant
  ) {
    if (!(yield* isLiveGrant(grant))) {
      return false;
    }
    if (yield* progress.keepGrantedCall(eventId, toolCallId, grant.target)) {
      yield* grants.countUse(grant);
      yield* outside.admit(toolCallId);
    }
    granted.add(toolCallId);
    return true;
  });

  return {
    grantTextVerdictOf: grantTextVerdict,
    lastingCardVerdictOf: lastingCardVerdict,
    isLiveGrant,
    admitGrant,
    isGranted: (toolCallId) => granted.has(toolCallId),
    changeLimitReached,
    admitUndoableChange,
    outsideChanges: Effect.sync(outside.ids),
    stopsTurn,
    records: () => [...records],
    shownText: (replyText) => (stopsTurn() ? reviewStoppedNotice : replyText),
  } satisfies TurnReview;
});
