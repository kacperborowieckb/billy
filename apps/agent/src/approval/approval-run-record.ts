import type {
  ApprovalRunOutcome,
  ApprovalRunRecord,
} from "./approval-answering.ts";
import { encodeFrozenInput } from "./draft-insert.ts";

export const outcomeResultText = (outcome: ApprovalRunOutcome) => {
  switch (outcome.result) {
    case "executed": {
      return encodeFrozenInput(outcome.output ?? null);
    }
    case "failed": {
      return outcome.reason;
    }
    default: {
      return null;
    }
  }
};

export const runRecordOf = (
  { eventId, pendingApprovalId, outcome }: ApprovalRunRecord,
  actionIndex?: number
) =>
  ({
    _tag: "ApprovalRun",
    eventId,
    pendingApprovalId,
    result: outcome.result,
    ...(outcome.result === "failed" ? { reason: outcome.reason } : {}),
    ...(actionIndex === undefined ? {} : { actionIndex }),
  }) as const;
