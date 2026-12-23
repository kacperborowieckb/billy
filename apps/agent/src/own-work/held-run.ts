import { Data, Effect } from "effect";

import { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { ToolHost } from "../model-gateway/tool-host.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { RunStarter } from "../run-tools/run-facts.ts";
import { isOwnWorkPausedIn } from "./own-work-state.ts";

export class RunHeld extends Data.TaggedError("RunHeld")<object> {}

export const heldCallMessage =
  "The Owner paused the work that you start by yourself, so this call did not run.";

export interface RunHold {
  readonly isHeld: Effect.Effect<boolean>;
  readonly checkpoint: Effect.Effect<void, RunHeld>;
  readonly guarded: (host: ToolHost) => ToolHost;
}

const holdOf = (isHeld: Effect.Effect<boolean>): RunHold => ({
  isHeld,
  checkpoint: isHeld.pipe(
    Effect.flatMap((held) => (held ? Effect.fail(new RunHeld()) : Effect.void))
  ),
  guarded: (host) => ({
    ...host,
    approvalStatusOf: (call) =>
      isHeld.pipe(
        Effect.flatMap((held) =>
          held
            ? Effect.succeed("not-applicable" as const)
            : host.approvalStatusOf(call)
        )
      ),
    run: (call) =>
      isHeld.pipe(
        Effect.flatMap((held) =>
          held
            ? Effect.fail(new ToolFailed({ message: heldCallMessage }))
            : host.run(call)
        )
      ),
    endStep: Effect.all([host.endStep, isHeld]).pipe(
      Effect.map(([end, held]) => ({ stopsTurn: end.stopsTurn || held }))
    ),
  }),
});

const neverHeld: RunHold = {
  isHeld: Effect.succeed(false),
  checkpoint: Effect.void,
  guarded: (host) => host,
};

export const runHoldOf = Effect.fnUntraced(function* runHoldOf(
  startedBy: RunStarter
) {
  if (startedBy === "owner") {
    return neverHeld;
  }
  const { database } = yield* AgentStorage;
  let heldOnce = false;
  return holdOf(
    Effect.suspend(() =>
      heldOnce
        ? Effect.succeed(true)
        : isOwnWorkPausedIn(database).pipe(
            Effect.tap((paused) =>
              Effect.sync(() => {
                heldOnce = paused;
              })
            )
          )
    )
  );
});
