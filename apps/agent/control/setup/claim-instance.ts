import { Console, Effect } from "effect";

import {
  makeClaimLink,
  readClaim,
  renderClaimLink,
  waitForClaim,
  waitForFirstMessage,
} from "../claim.ts";
import type { ClaimFailed } from "../claim.ts";
import type { OperatorInstance } from "../operator-request.ts";
import { untilRequestSucceeds } from "./instance-connection.ts";
import { SetupFailed } from "./setup-failed.ts";

const timeToTap = "10 minutes";

const timeToWrite = "2 minutes";

const reasonsOfNewAddress: ReadonlySet<ClaimFailed["reason"]> = new Set([
  "not_found",
  "refused",
  "unavailable",
]);

const whileAddressIsNew = <A, R>(effect: Effect.Effect<A, ClaimFailed, R>) =>
  effect.pipe(
    Effect.retry({
      while: ({ reason }) => reasonsOfNewAddress.has(reason),
      schedule: untilRequestSucceeds,
    })
  );

const failedWith = (advice: string) => (failed: ClaimFailed) =>
  new SetupFailed({ message: `${failed.message}\n${advice}` });

const askForTap = Effect.fnUntraced(function* askForTap(
  instance: OperatorInstance
) {
  const link = yield* whileAddressIsNew(makeClaimLink(instance));
  yield* Console.log(`\n${renderClaimLink(link)}\n\nWaiting for your tap...`);
  yield* whileAddressIsNew(waitForClaim({ ...instance, timeout: timeToTap }));
});

export type ClaimResult =
  | "claimed-before"
  | "claimed-now"
  | "owned-without-claim";

export const claimInstance = Effect.fnUntraced(function* claimInstance(
  instance: OperatorInstance,
  setupCommand: string
): Effect.fn.Return<ClaimResult, SetupFailed> {
  const { state } = yield* whileAddressIsNew(readClaim(instance)).pipe(
    Effect.mapError(failedWith(`Run ${setupCommand} again.`))
  );
  if (state === "owned_without_claim") {
    return "owned-without-claim";
  }
  if (state !== "claimed") {
    yield* askForTap(instance).pipe(
      Effect.mapError(
        failedWith(
          `Run ${setupCommand} again. It goes on from here and shows a new link.`
        )
      )
    );
  }
  yield* Console.log("Waiting for the first message of Billy...");
  yield* whileAddressIsNew(
    waitForFirstMessage({ ...instance, timeout: timeToWrite })
  ).pipe(
    Effect.mapError(
      failedWith(
        `Billy is deployed and has his Owner. Write "hi" to Billy in Telegram, and then run ${setupCommand} again to check.`
      )
    )
  );
  return state === "claimed" ? "claimed-before" : "claimed-now";
});
