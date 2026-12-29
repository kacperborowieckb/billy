import { Schema } from "effect";

import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { telegramChannelOf } from "../../src/channels/telegram/telegram-channel.ts";
import { labMapOf } from "../../src/lab/lab-map.ts";
import { productionMcpCatalog } from "../../src/mcp/mcp-catalog-for-env.ts";
import { noTools } from "../../src/model-gateway/agent-tool.ts";
import { unshapedTools } from "../../src/personal-agent/reply-request.ts";
import { MapSettingsJson } from "./map-settings.ts";

declare const process: { readonly argv: readonly string[] };

const { webSearchIsOn, tasksWithToolReferences } = Schema.decodeUnknownSync(
  MapSettingsJson
)(process.argv.at(-1));

const tasks = await labMapOf({
  behavior: defaultBehaviorConfig,
  channel: telegramChannelOf({ apiUrl: "", botToken: "", edgeUrl: "" }),
  replyTools: { tools: noTools, shapeOwnerTools: unshapedTools },
  webSearchIsOn,
  tasksWithToolReferences: new Set(tasksWithToolReferences),
  mcpCatalog: productionMcpCatalog,
});

console.log(JSON.stringify({ tasks }));
