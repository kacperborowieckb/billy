import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { reactionChoices } from "../src/channels/reactions.ts";
import type { LabMapState } from "../src/lab/lab-map.ts";
import { productionMcpCatalog } from "../src/mcp/mcp-catalog-for-env.ts";
import { noTools } from "../src/model-gateway/agent-tool.ts";
import { unshapedTools } from "../src/personal-agent/reply-request.ts";

export const shippedMapState: LabMapState = {
  behavior: defaultBehaviorConfig,
  channel: { showsOwnerProofLinks: true, reactionChoices },
  replyTools: { tools: noTools, shapeOwnerTools: unshapedTools },
  webSearchIsOn: true,
  tasksWithToolReferences: new Set(["reply"]),
  mcpCatalog: productionMcpCatalog,
};
