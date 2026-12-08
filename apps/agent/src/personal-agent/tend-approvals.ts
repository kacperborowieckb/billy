import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnerId } from "../owner-id.ts";
import { expireDueApprovals } from "./expire-due-approvals.ts";
import { sendDueOutbox } from "./outbox-sender.ts";
import { remindDueApprovals } from "./remind-due-approvals.ts";

const logged =
  (failure: string) =>
  <A, E, R>(step: Effect.Effect<A, E, R>) =>
    step.pipe(
      Effect.catchCause((cause) => Effect.logError(failure, cause)),
      Effect.asVoid
    );

export const tendApprovals = (ownerId: OwnerId, behavior: BehaviorConfig) =>
  sendDueOutbox(behavior).pipe(
    logged("The Outbox did not send its due sends"),
    Effect.andThen(expireDueApprovals(ownerId)),
    logged("The due Pending Approvals did not expire"),
    Effect.andThen(
      remindDueApprovals(behavior).pipe(
        logged("The due Approval reminders were not sent")
      )
    )
  );
