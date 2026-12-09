import { Effect } from "effect";

import { fixedTurnTrust } from "../src/approval/turn-trust.ts";
import type { AgentTool, AgentTools } from "../src/model-gateway/agent-tool.ts";
import { aiSdkToolsOf } from "../src/model-gateway/ai-sdk-calls.ts";
import {
  inProcessToolHost,
  toolDeclarationsOf,
} from "../src/model-gateway/in-process-tool-host.ts";
import { noToolHost } from "../src/model-gateway/tool-host.ts";
import type { ToolHost } from "../src/model-gateway/tool-host.ts";

export const ownerTurnHost = (tools: AgentTools): ToolHost =>
  inProcessToolHost({
    tools,
    turnGate: { trust: fixedTurnTrust("owner"), approvalMode: "AskOwner" },
  });

export const ungatedSdkToolOf = async (name: string, tool: AgentTool) => {
  const declarations = await Effect.runPromise(
    toolDeclarationsOf({ [name]: tool })
  );
  const ungatedHost: ToolHost = {
    ...noToolHost,
    run: (call) =>
      tool.runAllowed({ _tag: "Run" }, call, { ranWithoutTap: undefined }),
  };
  return aiSdkToolsOf(declarations, ungatedHost, Effect.runPromise)[name];
};
