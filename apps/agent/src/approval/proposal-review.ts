import { Effect } from "effect";

import type { CallReview } from "../model-gateway/tool-approval.ts";
import { quoted, shortenedTo } from "./approval-summary.ts";
import { CallRefused } from "./draft-approval.ts";
import { shownProposalLinesOf } from "./proposal.ts";
import type { ProposalChoice } from "./proposal.ts";
import {
  proposalDecisionAfterReview,
  reviewStoppedReason,
} from "./tool-gate.ts";

export const maxReviewedProposalLength = 3900;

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
      readonly askReasons: readonly string[];
    }
  | { readonly _tag: "Removed"; readonly notice: string };

const reviewStopped = new CallRefused({ reason: reviewStoppedReason });

const reviewedChoiceOf = Effect.fnUntraced(function* reviewedChoiceOf<
  Checked extends { readonly choice: ProposalChoice },
>({ callReview, toolCallId }: ChoiceReview, checked: Checked) {
  const { name, actions } = checked.choice;
  const askReasons = new Set<string>();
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
    if (decision.reviewerReason !== undefined) {
      askReasons.add(decision.reviewerReason);
    }
  }
  return {
    _tag: "Kept",
    checked,
    askReasons: [...askReasons],
  } satisfies ReviewedChoice<Checked>;
});

interface KeptChoice<Checked> {
  readonly checked: Checked;
  readonly askReasons: readonly string[];
}

const linesWithin = (maxLength: number, lines: readonly string[]) => {
  if (lines.join("\n").length <= maxLength) {
    return lines;
  }
  const lineBreaks = lines.length - 1;
  const share = Math.floor((maxLength - lineBreaks) / lines.length);
  return lines.map((line) => shortenedTo(share, line));
};

const reviewerReasonOf = <Checked extends { readonly choice: ProposalChoice }>(
  kept: readonly KeptChoice<Checked>[]
) => {
  const choices = kept.map(({ checked }) => checked.choice);
  const namesChoices =
    choices.filter(({ actions }) => actions.length > 0).length > 1;
  const lines = kept
    .filter(({ askReasons }) => askReasons.length > 0)
    .map(({ checked, askReasons }) => {
      const reasons = askReasons.join(" ");
      return namesChoices
        ? `${quoted(checked.choice.name)}: ${reasons}`
        : reasons;
    });
  if (lines.length === 0) {
    return;
  }
  const room =
    maxReviewedProposalLength - shownProposalLinesOf({ choices }).length;
  return linesWithin(room, lines).join("\n");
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
