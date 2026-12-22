import { bearerToken, matchesSecret } from "../src/edge/secret.ts";
import { siteListRoute } from "./site-report.ts";
import type { TrialEnv } from "./trial-computer.ts";

export { TrialComputer } from "./trial-computer.ts";

export default {
  fetch: (request, env) => {
    if (!matchesSecret(bearerToken(request), env.TRIAL_KEY)) {
      return new Response("Unauthorized", { status: 401 });
    }
    return request.method === "POST" &&
      new URL(request.url).pathname === siteListRoute
      ? env.COMPUTER.get(env.COMPUTER.newUniqueId()).fetch(request)
      : new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<TrialEnv>;
