import { Effect, Option, Schema } from "effect";

import { Directory } from "../directory/directory.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { WakeReasonsRequestSchema } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const json = (status: number, body: unknown) => Response.json(body, { status });

export const handleReadWakeReasons = Effect.fnUntraced(
  function* handleReadWakeReasons(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    const query = yield* Schema.decodeUnknownEffect(WakeReasonsRequestSchema)(
      Object.fromEntries(new URL(request.url).searchParams)
    ).pipe(Effect.option);
    if (Option.isNone(query)) {
      return json(400, {
        error: "Send the query ownerId, and day as YYYY-MM-DD.",
      });
    }
    const { day } = query.value;
    const ownerId = OwnerIdSchema.make(query.value.ownerId);
    const directory = yield* Directory;
    if (!(yield* directory.hasOwner(ownerId))) {
      return json(404, { error: "The Directory has no such Owner." });
    }
    const answer = yield* Effect.tryPromise(async () => {
      const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerId);
      using reports = await agent.operatorReports();
      return await reports.wakeReasons(day);
    }).pipe(
      Effect.tapError(() => Effect.logError("The wake reasons were not read")),
      Effect.option
    );
    return Option.isNone(answer)
      ? json(502, { error: "The Personal Agent did not answer." })
      : json(200, answer.value);
  }
);
