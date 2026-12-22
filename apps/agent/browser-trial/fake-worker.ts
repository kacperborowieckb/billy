import { fakeBrowserEngine } from "./test-site/fake-browser-engine.ts";
import { trialEdge } from "./trial-edge.ts";

export default trialEdge<{ readonly TRIAL_KEY: string }>(() =>
  fakeBrowserEngine()
);
