import { Layer, Schema } from "effect";

import { bindingPagePictures } from "../src/billy-page/binding-page-pictures.ts";
import { edge } from "../src/edge/edge.ts";
import type { OwnerId } from "../src/owner-id.ts";
import { PersonalAgent } from "../src/personal-agent/personal-agent.ts";
import { liveTurnServices } from "../src/personal-agent/turn-services.ts";
import { localBrowserAt } from "./local-browser-at.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { McpHub } from "../src/mcp/mcp-hub.ts";

const DevVars = Schema.Struct({ LOCAL_BROWSER_URL: Schema.String });

const servicesWithLocalPictures = (env: Env, ownerId: OwnerId) =>
  Layer.mergeAll(
    liveTurnServices(env, ownerId),
    bindingPagePictures(
      localBrowserAt(Schema.decodeUnknownSync(DevVars)(env).LOCAL_BROWSER_URL)
    )
  );

class DevPersonalAgent extends PersonalAgent {
  protected override readonly turnServices = servicesWithLocalPictures;
}

export { DevPersonalAgent as PersonalAgent };

export default edge;
