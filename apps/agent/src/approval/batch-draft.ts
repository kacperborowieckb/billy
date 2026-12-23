import { DateTime } from "effect";

import { startPartToolName } from "../job-part/part-values.ts";
import { watchCardToolNames } from "../trigger/trigger-values.ts";
import { maxSummaryLength, shownSummaryOf } from "./approval-summary.ts";
import type { BatchDraftRequest } from "./draft-insert.ts";
import type { CallApproval } from "./pending-approval.ts";
import { batchOfCalls, maxCallsPerBatch } from "./proposal.ts";
import type { ProposedAction } from "./proposal.ts";

export const isJoinableDraft = (draft: CallApproval) =>
  draft.kind === "approval" &&
  draft.origin._tag !== "SideSessionRun" &&
  !watchCardToolNames.has(draft.toolName) &&
  draft.toolName !== startPartToolName &&
  draft.state === "draft";

const batchCallOf = (draft: CallApproval): ProposedAction => ({
  toolName: draft.toolName,
  frozenInput: draft.frozenInput,
  summary: draft.summary,
  ...(draft.shortLine === null ? {} : { shortLine: draft.shortLine }),
  ...(draft.ownerSummary === null ? {} : { ownerSummary: draft.ownerSummary }),
  ...(draft.expectedFingerprint === null
    ? {}
    : { expectedFingerprint: draft.expectedFingerprint }),
  ...(draft.targetFingerprint === null
    ? {}
    : { targetFingerprint: draft.targetFingerprint }),
  ...(draft.callClass === null ? {} : { callClass: draft.callClass }),
  ...(draft.reviewerReason === null
    ? {}
    : { reviewerReason: draft.reviewerReason }),
  quick: false,
});

const numberAndNewlineLength = "10. ".length + 1;

const shownLengthOf = (draft: CallApproval) =>
  shownSummaryOf(draft).summary.length + numberAndNewlineLength;

export const batchChunksOf = (
  drafts: readonly CallApproval[]
): readonly (readonly CallApproval[])[] => {
  const chunks: CallApproval[][] = [];
  let length = 0;
  for (const draft of drafts) {
    const open = chunks.at(-1);
    const draftLength = shownLengthOf(draft);
    if (
      open === undefined ||
      open.length >= maxCallsPerBatch ||
      length + draftLength > maxSummaryLength
    ) {
      chunks.push([draft]);
      length = draftLength;
    } else {
      open.push(draft);
      length += draftLength;
    }
  }
  return chunks;
};

const earliestOf = (instants: readonly [string, ...string[]]) => {
  let earliest = DateTime.makeUnsafe(instants[0]);
  for (const instant of instants) {
    earliest = DateTime.min(earliest, DateTime.makeUnsafe(instant));
  }
  return earliest;
};

export const batchDraftRequestOf = ([first, ...rest]: readonly [
  CallApproval,
  ...CallApproval[],
]): BatchDraftRequest => {
  const members = [first, ...rest];
  return {
    turnEventId: first.turnEventId,
    toolCallId: first.toolCallId,
    trustLevel: members.some(({ trustLevel }) => trustLevel === "untrusted")
      ? "untrusted"
      : "owner",
    expiresAt: earliestOf([
      first.expiresAt,
      ...rest.map(({ expiresAt }) => expiresAt),
    ]),
    origin: first.origin,
    batch: batchOfCalls(members.map(batchCallOf)),
  };
};
