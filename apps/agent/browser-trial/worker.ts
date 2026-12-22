import { browserEngineNameOf } from "../src/browser/browser-engine-name.ts";
import { liveBrowserEngine } from "../src/browser/live-browser-engine.ts";
import type { BrowserEngineBindings } from "../src/browser/live-browser-engine.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { trialEdge } from "./trial-edge.ts";

export { OwnerComputer } from "../src/browser/owner-computer.ts";

interface TrialEnv extends BrowserEngineBindings {
  readonly BROWSER_ENGINE: string;
  readonly TRIAL_KEY: string;
}

const trialOwner = OwnerIdSchema.make("trial-owner");

export default trialEdge<TrialEnv>((env) =>
  liveBrowserEngine(browserEngineNameOf(env.BROWSER_ENGINE), env, trialOwner)
);
