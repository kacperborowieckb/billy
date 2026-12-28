import { Effect, Option } from "effect";

import type { OwnerLinkKind } from "../channels/telegram/owner-link.ts";
import { Directory } from "../directory/directory.ts";
import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";

const storedTimeZoneOf = (env: Env, ownerId: OwnerId) =>
  Effect.tryPromise(async () => {
    const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
    using timeZones = await agent.timeZones();
    return await timeZones.stored();
  }).pipe(Effect.map(Option.fromNullishOr));

const timeZoneOfInviter = Effect.fnUntraced(function* timeZoneOfInviter(
  env: Env
) {
  const inviter = yield* (yield* Directory).inviterOwnerId;
  return Option.isNone(inviter)
    ? Option.none<string>()
    : yield* storedTimeZoneOf(env, inviter.value);
});

const startingTimeZoneOf = Effect.fnUntraced(function* startingTimeZoneOf(
  env: Env,
  kind: OwnerLinkKind,
  codeHash: string
) {
  return yield* kind === "claim"
    ? (yield* Directory).setupTimeZoneOf(codeHash)
    : timeZoneOfInviter(env);
});

export const startWithGuessedTimeZone = Effect.fnUntraced(
  function* startWithGuessedTimeZone(
    env: Env,
    ownerId: OwnerId,
    { kind, codeHash }: { kind: OwnerLinkKind; codeHash: string }
  ) {
    const guess = yield* startingTimeZoneOf(env, kind, codeHash);
    if (Option.isNone(guess)) {
      return;
    }
    yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using timeZones = await agent.timeZones();
      await timeZones.guess(guess.value);
    });
  },
  Effect.catchCause((cause) =>
    Effect.logError("The new Owner starts with no guessed time zone", cause)
  )
);
