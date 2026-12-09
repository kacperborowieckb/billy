import type { ToolApprovalStatus } from "ai";
import { Effect } from "effect";

import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { askingRefused } from "../model-gateway/tool-host.ts";
import type { ToolHost } from "../model-gateway/tool-host.ts";

export const endedJobReason =
  "The Background Job ended, so code refuses each call of it";

interface JobTurnHostParts {
  readonly host: ToolHost;
  readonly keepTrust: Effect.Effect<void>;
  readonly isRunning: Effect.Effect<boolean>;
}

const refusedStatus: ToolApprovalStatus = {
  type: "denied",
  reason: endedJobReason,
};

export const jobTurnHost = ({
  host,
  keepTrust,
  isRunning,
}: JobTurnHostParts): ToolHost => {
  const whileRunning = <Value, Failure>(
    effect: Effect.Effect<Value, Failure>,
    ended: Effect.Effect<Value, Failure>
  ) => isRunning.pipe(Effect.flatMap((running) => (running ? effect : ended)));
  const refused = Effect.fail(new ToolFailed({ message: endedJobReason }));
  return {
    declarations: whileRunning(host.declarations, Effect.succeed([])),
    decodeInput: host.decodeInput,
    chooseInput: (call) => whileRunning(host.chooseInput(call), refused),
    approvalStatusOf: (call) =>
      whileRunning(host.approvalStatusOf(call), Effect.succeed(refusedStatus)),
    run: (call) => whileRunning(host.run(call), refused),
    askOwner: (call) =>
      whileRunning(
        host.askOwner(call),
        Effect.succeed(askingRefused(endedJobReason))
      ),
    endStep: host.endStep.pipe(
      Effect.tap(() => keepTrust),
      Effect.flatMap((end) =>
        isRunning.pipe(
          Effect.map((running) => (running ? end : { stopsTurn: true }))
        )
      )
    ),
  };
};
