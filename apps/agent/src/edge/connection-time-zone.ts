import { Effect, Schema } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";

const isText = Schema.is(Schema.String);

export const followConnectionTimeZone = Effect.fnUntraced(
  function* followConnectionTimeZone(
    { cf }: Request,
    env: Env,
    ownerId: OwnerId
  ) {
    const timeZone = cf?.timezone;
    if (!isText(timeZone)) {
      return;
    }
    yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using timeZones = await agent.timeZones();
      await timeZones.followConnection(timeZone);
    });
  },
  Effect.catchCause((cause) =>
    Effect.logError("The time zone of the connection was not used", cause)
  )
);
