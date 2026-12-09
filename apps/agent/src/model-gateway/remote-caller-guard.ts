import type { ToolApprovalStatus } from "ai";
import { Effect } from "effect";

import type { ApprovalRequestedCall } from "./model-step.ts";
import type { ReviewedCall } from "./tool-approval.ts";
import { ToolFailed } from "./tool-failed.ts";
import { askingRefused } from "./tool-host.ts";
import type { ToolHost } from "./tool-host.ts";

export const undecidedCallReason =
  "The gate did not allow this call, so code did not run it";

export const unaskedCallReason =
  "The gate did not ask the Owner about this call, so code made no card for it";

const callKeyOf = ({ toolCallId, toolName, input }: ReviewedCall) =>
  JSON.stringify([toolCallId, toolName, input]);

const reviewedCallOf = ({
  callId,
  name,
  input,
}: ApprovalRequestedCall): ReviewedCall => ({
  toolCallId: callId,
  toolName: name,
  input,
});

const asksOwner = (status: ToolApprovalStatus) =>
  status === "user-approval" ||
  (typeof status === "object" && status.type === "user-approval");

const reviewerReasonOf = (status: ToolApprovalStatus) =>
  typeof status === "object" && status.type === "user-approval"
    ? status.reason
    : undefined;

interface AskableCall {
  readonly reviewerReason: string | undefined;
}

const takeOnce = (entries: Map<string, AskableCall>, key: string) => {
  const entry = entries.get(key);
  entries.delete(key);
  return entry;
};

export const guardedForRemoteCaller = (host: ToolHost): ToolHost => {
  const allowedCalls: string[] = [];
  const askableCalls = new Map<string, AskableCall>();
  return {
    ...host,
    approvalStatusOf: (call) =>
      host.endStep.pipe(
        Effect.andThen(host.approvalStatusOf(call)),
        Effect.tap((status) =>
          Effect.sync(() => {
            if (status === "not-applicable") {
              allowedCalls.push(callKeyOf(call));
            }
            if (asksOwner(status)) {
              askableCalls.set(callKeyOf(call), {
                reviewerReason: reviewerReasonOf(status),
              });
            }
          })
        )
      ),
    run: (call) =>
      Effect.suspend(() => {
        const allowedAt = allowedCalls.indexOf(callKeyOf(call));
        if (allowedAt === -1) {
          return Effect.fail(new ToolFailed({ message: undecidedCallReason }));
        }
        allowedCalls.splice(allowedAt, 1);
        return host.run(call);
      }),
    askOwner: (call) =>
      Effect.suspend(() => {
        const asked = takeOnce(askableCalls, callKeyOf(reviewedCallOf(call)));
        if (asked === undefined) {
          return Effect.succeed(askingRefused(unaskedCallReason));
        }
        const { reviewerReason: _callerReason, ...gatedCall } = call;
        return host.askOwner(
          asked.reviewerReason === undefined
            ? gatedCall
            : { ...gatedCall, reviewerReason: asked.reviewerReason }
        );
      }),
  };
};
