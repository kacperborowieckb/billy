import { Effect } from "effect";

import type { CallReview } from "../model-gateway/tool-approval.ts";
import { quoted } from "./approval-summary.ts";
import { CallRefused } from "./draft-approval.ts";
import type { ProposalChoice } from "./proposal.ts";
import {
  proposalDecisionAfterReview,
  reviewStoppedReason,
} from "./tool-gate.ts";

export const removedChoiceNoticeOf = (name: string, reason: string) =>
  `The button ${quoted(name)} is not offered. ${reason}`;

interface ChoiceReview {
  readonly callReview: CallReview;
  readonly toolCallId: string;
}

type ReviewedChoice<Checked> =
  | {
      readonly _tag: "Kept";
      readonly checked: Checked;
      readonly askReason: string | undefined;
    }
  | { readonly _tag: "Removed"; readonly notice: string };

const reviewStopped = new CallRefused({ reason: reviewStoppedReason });

const reviewedChoiceOf = Effect.fnUntraced(function* reviewedChoiceOf<
  Checked extends { readonly choice: ProposalChoice },
>({ callReview, toolCallId }: ChoiceReview, checked: Checked) {
  const { name, actions } = checked.choice;
  let askReason: string | undefined;
  for (const { toolName, frozenInput } of actions) {
    const decision = proposalDecisionAfterReview(
      yield* callReview.verdictOf({
        toolCallId,
        toolName,
        input: frozenInput,
        buttonName: name,
      })
    );
    if (callReview.stopsTurn()) {
      return yield* reviewStopped;
    }
    if (decision._tag === "Deny") {
      return {
        _tag: "Removed",
        notice: removedChoiceNoticeOf(name, decision.reason),
      } satisfies ReviewedChoice<Checked>;
    }
    askReason ??= decision.reviewerReason;
  }
  return { _tag: "Kept", checked, askReason } satisfies ReviewedChoice<Checked>;
});

interface KeptChoice<Checked> {
  readonly checked: Checked;
  readonly askReason: string | undefined;
}

const reviewerReasonOf = <Checked extends { readonly choice: ProposalChoice }>(
  kept: readonly KeptChoice<Checked>[]
) => {
  const asked = kept.find(({ askReason }) => askReason !== undefined);
  if (asked?.askReason === undefined) {
    return;
  }
  const offeredActions = kept.filter(
    ({ checked }) => checked.choice.actions.length > 0
  );
  return offeredActions.length > 1
    ? `${quoted(asked.checked.choice.name)}: ${asked.askReason}`
    : asked.askReason;
};

export const reviewedChoicesOf = Effect.fnUntraced(function* reviewedChoicesOf<
  Checked extends { readonly choice: ProposalChoice },
>(review: ChoiceReview, choices: readonly Checked[]) {
  if (review.callReview.stopsTurn()) {
    return yield* reviewStopped;
  }
  const reviewed = yield* Effect.forEach(
    choices,
    (checked) => reviewedChoiceOf(review, checked),
    { concurrency: 1 }
  );
  const kept = reviewed.filter((choice) => choice._tag === "Kept");
  return {
    choices: kept.map(({ checked }) => checked),
    removedNotices: reviewed.flatMap((choice) =>
      choice._tag === "Removed" ? [choice.notice] : []
    ),
    reviewerReason: reviewerReasonOf(kept),
  };
});
