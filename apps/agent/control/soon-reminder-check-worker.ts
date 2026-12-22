import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { edge } from "../src/edge/edge.ts";
import { PersonalAgent } from "../src/personal-agent/personal-agent.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { McpHub } from "../src/mcp/mcp-hub.ts";

export class SoonReminderCheckPersonalAgent extends PersonalAgent {
  protected override readonly behavior = {
    ...defaultBehaviorConfig,
    reminderCheckLeadMillis: 5000,
  };
}

export { SoonReminderCheckPersonalAgent as PersonalAgent };

export default edge;
