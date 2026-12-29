import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type {
  ReplyChannel,
  ReplyToolSettings,
} from "../personal-agent/reply-request.ts";
import type { RunFacts, RunKind } from "../run-tools/run-facts.ts";
import type { ToolRun } from "../run-tools/tool-declaration.ts";

export interface ModelCallState {
  readonly behavior: BehaviorConfig;
  readonly channel: ReplyChannel;
  readonly replyTools: ReplyToolSettings;
}

export interface ModelCallKind {
  readonly name: string;
  readonly startedBy: string;
  readonly run?: {
    readonly kind: RunKind;
    readonly facts: RunFacts;
    readonly goalFinish?: ToolRun["goalFinish"];
  };
  readonly toolsOf?: (
    toolsOfFacts: AgentTools,
    state: ModelCallState
  ) => AgentTools;
  readonly systemOf: (state: ModelCallState, tools: AgentTools) => string;
  readonly isMainConversation?: true;
}

export type ModelCalls =
  | readonly [ModelCallKind, ...ModelCallKind[]]
  | { readonly outsideBilly: string };
