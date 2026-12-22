import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { edge } from "../src/edge/edge.ts";
import { SoonReminderCheckPersonalAgent } from "./soon-reminder-check-worker.ts";

export { BackgroundJob } from "../src/background-job/background-job-workflow.ts";
export { OwnerComputer } from "../src/browser/owner-computer.ts";
export { McpHub } from "../src/mcp/mcp-hub.ts";

class SpentReminderCheckPersonalAgent extends SoonReminderCheckPersonalAgent {
  protected override readonly behavior = {
    ...defaultBehaviorConfig,
    reminderCheckLeadMillis: 5000,
    selfStartedDailyCostBudgetUsd: 0,
  };
}

export { SpentReminderCheckPersonalAgent as PersonalAgent };

export default edge;
