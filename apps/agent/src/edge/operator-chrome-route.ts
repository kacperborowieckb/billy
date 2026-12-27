import { Effect } from "effect";

import { keepChromeReady } from "../browser/keep-chrome-ready.ts";
import type { ChromeState } from "./operator-contract.ts";
import { bearerToken, matchesSecret } from "./secret.ts";

export const handlePrepareChrome = Effect.fnUntraced(
  function* handlePrepareChrome(request: Request, env: Env) {
    if (!matchesSecret(bearerToken(request), env.OPERATOR_TOKEN)) {
      return new Response(null, { status: 401 });
    }
    return yield* keepChromeReady(env).pipe(
      Effect.match({
        onSuccess: (chrome) => Response.json({ chrome } satisfies ChromeState),
        onFailure: ({ detail }) =>
          Response.json({ error: detail }, { status: 502 }),
      })
    );
  }
);
