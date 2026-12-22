import { Layer } from "effect";

import { fakeBrowserEngine } from "../browser-trial/test-site/fake-browser-engine.ts";
import { edge } from "../src/edge/edge.ts";
import type { OwnerId } from "../src/owner-id.ts";
import { PersonalAgent } from "../src/personal-agent/personal-agent.ts";
import { liveTurnServices } from "../src/personal-agent/turn-services.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { McpHub } from "../src/mcp/mcp-hub.ts";

const servicesWithFakeBrowser = (env: Env, ownerId: OwnerId) =>
  Layer.mergeAll(
    liveTurnServices(env, ownerId),
    fakeBrowserEngine(env.BROWSER_EXCLUDED_SITES)
  );

export class FakeBrowserPersonalAgent extends PersonalAgent {
  protected override readonly turnServices = servicesWithFakeBrowser;
}

export { FakeBrowserPersonalAgent as PersonalAgent };

export default edge;
