import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import { runClaimFlow } from "./claim-flow.ts";
import {
  makeClaimLink,
  readClaim,
  renderClaim,
  renderClaimLink,
  waitForClaim,
  waitForFirstMessage,
} from "./claim.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";

const urlFlag = Flag.String("url").pipe(
  Flag.withDescription("The Worker URL"),
  Flag.withDefault(localWorkerUrl)
);

const claimWaitTimeout = "10 minutes";

const firstMessageTimeout = "2 minutes";

const claimLink = Command.make("link", { url: urlFlag }, ({ url }) =>
  Effect.gen(function* claimLinkCommand() {
    const token = yield* operatorTokenFor(url);
    yield* Console.log(
      renderClaimLink(yield* makeClaimLink({ workerUrl: url, token }))
    );
  })
).pipe(
  Command.withDescription(
    `Make the Telegram link that gives an Instance with no Owner its first Owner, and print it with a QR code. It works once and expires after 7 days. A new link replaces an unused one. The link shows only here. ${operatorTokenSource}`
  )
);

const claimStatus = Command.make("status", { url: urlFlag }, ({ url }) =>
  Effect.gen(function* claimStatusCommand() {
    const token = yield* operatorTokenFor(url);
    yield* Console.log(
      renderClaim(yield* readClaim({ workerUrl: url, token }))
    );
  })
).pipe(
  Command.withDescription(
    `Show if a person claimed the Instance and if Billy sent the first message. It shows no link. ${operatorTokenSource}`
  )
);

const claimWait = Command.make("wait", { url: urlFlag }, ({ url }) =>
  Effect.gen(function* claimWaitCommand() {
    const instance = { workerUrl: url, token: yield* operatorTokenFor(url) };
    const { ownerId } = yield* waitForClaim({
      ...instance,
      timeout: claimWaitTimeout,
    });
    yield* Console.log(`Claimed by Owner ${ownerId}.`);
    yield* waitForFirstMessage({ ...instance, timeout: firstMessageTimeout });
    yield* Console.log("Billy sent his first message.");
  })
).pipe(
  Command.withDescription(
    `Wait until a person claims the Instance (at most ${claimWaitTimeout}) and Billy sends the first message (at most ${firstMessageTimeout}). It fails when the link is dead or the first message failed. ${operatorTokenSource}`
  )
);

const claimFlow = Command.make("flow", {}, () => runClaimFlow).pipe(
  Command.withDescription(
    "Prove the claim link on local Workers with temporary storage, a fake Telegram API, and a fake model: make the link, two people at the same time, the first onboarding message, and each refused link. No network."
  )
);

export const claim = Command.make("claim").pipe(
  Command.withDescription("Give an Instance with no Owner its first Owner"),
  Command.withSubcommands([claimLink, claimStatus, claimWait, claimFlow])
);
