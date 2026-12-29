import { browserEngineNameOf } from "../src/browser/browser-engine-name.ts";
import { excludedSitesOf } from "../src/browser/excluded-sites.ts";
import { liveBrowserEngine } from "../src/browser/live-browser-engine.ts";
import type { BrowserEngineBindings } from "../src/browser/live-browser-engine.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { liveTrialAnswerOf } from "./live-view/live-trial-routes.ts";
import type { LiveViewTrial } from "./live-view/live-view-trial.ts";
import { trialEdge } from "./trial-edge.ts";

export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { LiveViewTrial } from "./live-view/live-view-trial.ts";

interface TrialEnv extends BrowserEngineBindings {
  readonly BROWSER_ENGINE: string;
  readonly BROWSER_EXCLUDED_SITES: unknown;
  readonly LIVE_VIEW_TRIAL: DurableObjectNamespace<LiveViewTrial>;
  readonly TRIAL_KEY: string;
}

const trialOwner = OwnerIdSchema.make("trial-owner");

const trial = trialEdge<TrialEnv>((env) =>
  liveBrowserEngine(
    {
      engine: browserEngineNameOf(env.BROWSER_ENGINE),
      excludedSites: excludedSitesOf(env.BROWSER_EXCLUDED_SITES),
      formSends: "on",
    },
    env,
    trialOwner
  )
);

export default {
  fetch: async (request, env, context) =>
    (await liveTrialAnswerOf(request, env)) ??
    trial.fetch?.(request, env, context) ??
    new Response("Not found", { status: 404 }),
} satisfies ExportedHandler<TrialEnv>;
