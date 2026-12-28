import { Data, Duration, Effect, Option, Schema } from "effect";
import { renderANSI } from "uqr";

import { ClaimLinkSchema, ClaimSchema } from "../src/edge/operator-contract.ts";
import type {
  AddClaimLinkRequest,
  Claim,
  ClaimLink,
  FailedTurn,
} from "../src/edge/operator-contract.ts";
import { operatorGet, operatorPost } from "./operator-request.ts";
import type {
  OperatorInstance,
  OperatorUrlRefused,
} from "./operator-request.ts";

const claimPath = "/operator/claim";

const pollInterval = "1 second";

const qrQuietZoneModules = 4;

type UnclaimableState = Exclude<Claim["state"], "waiting" | "claimed">;

const claimStateLines = {
  no_link: "it has no Owner and no claim link. Make one with claim link.",
  expired: "the claim link expired. Make a new one with claim link.",
  owned_without_claim: "it has an Owner who came without a claim link.",
} as const satisfies Record<UnclaimableState, string>;

const firstMessageFailureLine = (failure: FailedTurn | null) =>
  failure === null
    ? "The Turn ended with no message. Write to Billy in Telegram."
    : `${failure.reason} (${[failure.failureKind, failure.httpStatus].filter((part) => part !== null).join(", ")}). Fix the cause, then write to Billy in Telegram.`;

type ClaimFailureReason =
  | "has_owner"
  | "refused"
  | "not_found"
  | "unavailable"
  | "unknown_answer"
  | "link_not_usable"
  | "first_message_failed"
  | "timed_out";

export class ClaimFailed extends Data.TaggedError("ClaimFailed")<{
  readonly reason: ClaimFailureReason;
  readonly message: string;
}> {}

const failureReasonOfStatus = (status: number): ClaimFailureReason => {
  if (status === 404) {
    return "not_found";
  }
  return status >= 500 ? "unavailable" : "refused";
};

const claimFailureOfStatus = (status: number, detail: string) => {
  if (status === 409) {
    return new ClaimFailed({
      reason: "has_owner",
      message:
        "This Instance has an Owner, so it takes no claim link. Add a friend with invite add.",
    });
  }
  return new ClaimFailed({
    reason: failureReasonOfStatus(status),
    message: `The Worker refused the claim request (${status}): ${detail}`,
  });
};

const unreachable = (cause: unknown) =>
  new ClaimFailed({
    reason: "unavailable",
    message: `The Worker did not answer the claim request: ${String(cause)}`,
  });

const unknownAnswer = () =>
  new ClaimFailed({
    reason: "unknown_answer",
    message:
      "The Worker gave an answer that this control CLI does not know. Deploy the commit of this checkout.",
  });

const askForClaim = <Answer>(
  request: Effect.Effect<Response, OperatorUrlRefused>,
  answerSchema: Schema.Codec<Answer, string>
) =>
  request.pipe(
    Effect.flatMap((response) =>
      Effect.promise(async () => ({ response, body: await response.text() }))
    ),
    Effect.mapError(
      ({ message }) => new ClaimFailed({ reason: "refused", message })
    ),
    Effect.catchDefect((cause) => Effect.fail(unreachable(cause))),
    Effect.flatMap(({ response, body }) =>
      response.ok
        ? Schema.decodeUnknownEffect(answerSchema)(body).pipe(
            Effect.mapError(unknownAnswer)
          )
        : Effect.fail(claimFailureOfStatus(response.status, body))
    )
  );

const timeZoneOfThisComputer = () =>
  new Intl.DateTimeFormat().resolvedOptions().timeZone;

export const makeClaimLink = (instance: OperatorInstance) =>
  askForClaim(
    operatorPost({
      ...instance,
      path: claimPath,
      body: {
        timeZone: timeZoneOfThisComputer(),
      } satisfies AddClaimLinkRequest,
    }),
    Schema.fromJsonString(ClaimLinkSchema)
  );

export const readClaim = (instance: OperatorInstance) =>
  askForClaim(
    operatorGet({ ...instance, path: claimPath, query: {} }),
    Schema.fromJsonString(ClaimSchema)
  );

const readClaimWhenAnswered = (instance: OperatorInstance) =>
  readClaim(instance).pipe(
    Effect.asSome,
    Effect.catchTag("ClaimFailed", (failed) =>
      failed.reason === "unavailable" ? Effect.succeedNone : Effect.fail(failed)
    )
  );

type ClaimedInstance = Extract<Claim, { state: "claimed" }>;

const pollUntilClaimed = Effect.fnUntraced(function* pollUntilClaimed(
  instance: OperatorInstance,
  isEnough: (claimed: ClaimedInstance) => boolean
) {
  for (;;) {
    const claim = Option.getOrUndefined(yield* readClaimWhenAnswered(instance));
    if (claim?.state === "claimed" && isEnough(claim)) {
      return claim;
    }
    if (
      claim !== undefined &&
      claim.state !== "claimed" &&
      claim.state !== "waiting"
    ) {
      return yield* new ClaimFailed({
        reason: "link_not_usable",
        message: `Nobody can claim this Instance now: ${claimStateLines[claim.state]}`,
      });
    }
    yield* Effect.sleep(pollInterval);
  }
});

export interface ClaimWait extends OperatorInstance {
  readonly timeout: Duration.Input;
}

const timedOut = (waitedFor: string, waited: Duration.Input) =>
  new ClaimFailed({
    reason: "timed_out",
    message: `The ${waitedFor} did not come within ${Duration.toSeconds(waited)} seconds.`,
  });

export const waitForClaim = ({ timeout, ...instance }: ClaimWait) =>
  pollUntilClaimed(instance, () => true).pipe(
    Effect.map(({ ownerId }) => ({ ownerId })),
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(timedOut("claim", timeout)),
    })
  );

export const waitForFirstMessage = ({ timeout, ...instance }: ClaimWait) =>
  pollUntilClaimed(
    instance,
    ({ firstMessage }) => firstMessage.state !== "waiting"
  ).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () => Effect.fail(timedOut("first message", timeout)),
    }),
    Effect.flatMap(({ firstMessage }) =>
      firstMessage.state === "failed"
        ? Effect.fail(
            new ClaimFailed({
              reason: "first_message_failed",
              message: `Billy did not send his first message. ${firstMessageFailureLine(firstMessage.failure)}`,
            })
          )
        : Effect.void
    )
  );

export const renderClaimLink = ({ link, expiresAt }: ClaimLink) =>
  [
    "Open this link in Telegram on your phone or computer, or scan the QR code. The first person who taps the button becomes the first Owner.",
    "",
    renderANSI(link, { border: qrQuietZoneModules }),
    "",
    `Link: ${link}`,
    `Works once, until ${expiresAt}. A new link replaces it.`,
  ].join("\n");

const firstMessageLineOf = (
  firstMessage: ClaimedInstance["firstMessage"]
): string => {
  switch (firstMessage.state) {
    case "sent": {
      return "First message: sent. Billy is alive.";
    }
    case "waiting": {
      return "First message: not sent yet.";
    }
    case "failed": {
      return `First message: failed. ${firstMessageFailureLine(firstMessage.failure)}`;
    }
    default: {
      return firstMessage satisfies never;
    }
  }
};

export const renderClaim = (claim: Claim) => {
  if (claim.state === "claimed") {
    return [
      `Claimed by Owner ${claim.ownerId}.`,
      firstMessageLineOf(claim.firstMessage),
    ].join("\n");
  }
  return claim.state === "waiting"
    ? `The claim link waits for its first person, until ${claim.expiresAt}.`
    : `Not claimed: ${claimStateLines[claim.state]}`;
};
