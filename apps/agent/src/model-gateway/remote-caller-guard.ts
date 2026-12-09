import { Effect } from "effect";

import type { ReviewedCall } from "./tool-approval.ts";
import { ToolFailed } from "./tool-failed.ts";
import type { ToolHost } from "./tool-host.ts";

export const undecidedCallReason =
  "The gate did not allow this call, so code did not run it";

const callKeyOf = ({ toolCallId, toolName, input }: ReviewedCall) =>
  JSON.stringify([toolCallId, toolName, input]);

export const guardedForRemoteCaller = (host: ToolHost): ToolHost => {
  const allowedCalls: string[] = [];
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
  };
};
