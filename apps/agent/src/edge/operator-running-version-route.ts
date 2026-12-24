import { Effect } from "effect";

import type { RunningVersion } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

const runningVersionOf = (
  deployedCommit: string | undefined
): RunningVersion => ({ commit: deployedCommit || null });

export const handleReadRunningVersion = (request: Request, env: Env) =>
  Effect.succeed(
    matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)
      ? Response.json(runningVersionOf(env.DEPLOYED_COMMIT))
      : new Response(null, { status: 401 })
  );
