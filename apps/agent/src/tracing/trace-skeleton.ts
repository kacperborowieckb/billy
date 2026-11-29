import { Option, Schema } from "effect";

import type { RiskClass } from "../approval/risk-class.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import type { FailureKind } from "../personal-agent/storage-values.ts";
import { traceFailureCodeOf, waitsForApproval } from "./trace-failure-code.ts";
import type { StoredTurnTrace, TurnTrace } from "./turn-trace.ts";

const mcpStatuses = ["done", "failed", "asks_owner", "timed_out"] as const;

const McpToolInputSchema = Schema.fromJsonString(
  Schema.Struct({
    connection: Schema.optionalKey(Schema.String),
    tool: Schema.optionalKey(Schema.String),
    arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  })
);

const McpToolOutputSchema = Schema.fromJsonString(
  Schema.Struct({
    status: Schema.optionalKey(Schema.Literals(mcpStatuses)),
    notice: Schema.optionalKey(Schema.String),
  })
);

const decodeMcpToolInput = Schema.decodeUnknownOption(McpToolInputSchema);
const decodeMcpToolOutput = Schema.decodeUnknownOption(McpToolOutputSchema);

export interface KnownMcpConnection {
  readonly toolNames: ReadonlySet<string>;
  readonly argumentNamesOf: (tool: string) => ReadonlySet<string>;
}

export interface TraceSkeletonContext {
  readonly offeredToolNames: ReadonlySet<string>;
  readonly connectionOf: (catalogId: string) => KnownMcpConnection | undefined;
  readonly riskClassOf: (call: {
    readonly connection: string;
    readonly tool: string;
    readonly arguments: Readonly<Record<string, unknown>>;
  }) => RiskClass | undefined;
  readonly failureKind: FailureKind | undefined;
}

interface TracedToolCall {
  readonly name: string;
  readonly input: string;
  readonly output: string;
  readonly failed: boolean;
}

const knownMcpTargetOf = (context: TraceSkeletonContext, input: string) => {
  const sent = Option.getOrUndefined(decodeMcpToolInput(input));
  const connection =
    sent?.connection === undefined
      ? undefined
      : context.connectionOf(sent.connection);
  if (sent?.connection === undefined || connection === undefined) {
    return { connectionKnown: false as const };
  }
  const toolKnown =
    sent.tool !== undefined && connection.toolNames.has(sent.tool);
  return {
    connectionKnown: true as const,
    connection: sent.connection,
    tool: toolKnown ? sent.tool : undefined,
    arguments: sent.arguments ?? {},
    argumentNames:
      toolKnown && sent.tool !== undefined
        ? connection.argumentNamesOf(sent.tool)
        : new Set<string>(),
  };
};

const mcpOutputFieldsOf = (output: string) => {
  const answer = Option.getOrUndefined(decodeMcpToolOutput(output));
  return {
    ...(answer?.status === undefined ? {} : { status: answer.status }),
    ...(answer?.notice === undefined
      ? {}
      : { notice: traceFailureCodeOf(answer.notice) }),
  };
};

const mcpFieldsOf = (context: TraceSkeletonContext, call: TracedToolCall) => {
  const target = knownMcpTargetOf(context, call.input);
  if (!target.connectionKnown) {
    return { connection: "unknown" };
  }
  const { connection, tool, argumentNames } = target;
  const riskClass =
    call.name === callMcpToolToolName && tool !== undefined
      ? context.riskClassOf({ connection, tool, arguments: target.arguments })
      : undefined;
  return {
    connection,
    tool: tool ?? "unknown",
    ...(call.name === callMcpToolToolName
      ? {
          argumentNames: Object.keys(target.arguments).map((name) =>
            argumentNames.has(name) ? name : "unknown"
          ),
          ...(riskClass === undefined ? {} : { riskClass }),
          ...(call.failed ? {} : mcpOutputFieldsOf(call.output)),
        }
      : {}),
  };
};

const toolCallSkeletonOf =
  (context: TraceSkeletonContext) => (call: TracedToolCall) => {
    const known = context.offeredToolNames.has(call.name);
    const isMcpTool =
      call.name === callMcpToolToolName || call.name === findMcpToolsToolName;
    return {
      name: known ? call.name : "unknown",
      failed: call.failed,
      ...(known && isMcpTool ? mcpFieldsOf(context, call) : {}),
      ...(waitsForApproval(call.output) ? { waitsForApproval: true } : {}),
      ...(call.failed ? { failure: traceFailureCodeOf(call.output) } : {}),
    };
  };

const modelFieldsOf = (trace: TurnTrace, context: TraceSkeletonContext) => {
  if (
    trace.task !== "reply" &&
    trace.task !== "scheduled_task" &&
    trace.task !== "proactive"
  ) {
    return {};
  }
  return {
    modelId: trace.modelId,
    replied: trace.reply !== null,
    outcome: trace.outcome?.kind ?? null,
    failureKind: context.failureKind ?? null,
    ...(trace.trustLevelChange === undefined
      ? {}
      : {
          untrustedAfterTool: context.offeredToolNames.has(
            trace.trustLevelChange.toolName
          )
            ? trace.trustLevelChange.toolName
            : "unknown",
        }),
    steps: trace.steps.map((step, index) => ({
      step: index + 1,
      toolCalls: step.toolCalls.map(toolCallSkeletonOf(context)),
    })),
  };
};

export const traceSkeletonOf = (
  { sequence, recordedAt, trace }: StoredTurnTrace,
  context: TraceSkeletonContext
) => ({
  sequence,
  recordedAt,
  eventId: trace.eventId,
  task: trace.task,
  result: trace.result,
  ...modelFieldsOf(trace, context),
});

export type TraceSkeleton = ReturnType<typeof traceSkeletonOf>;
