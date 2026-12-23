import { Option, Schema } from "effect";

import type { CallClass } from "../approval/call-class.ts";
import type { TracedValueSource } from "../approval/deciding-values.ts";
import type { ScriptFailureKind } from "../code-mode/script-failure.ts";
import type { IntentOutcome } from "../code-mode/script-run-trace.ts";
import { loadToolsToolName } from "../deferred-tools/load-tools-names.ts";
import { LoadedToolsSchema } from "../deferred-tools/loaded-tools.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import type { FailureKind } from "../personal-agent/storage-values.ts";
import { callNameOf, sentCallOf } from "../settings/settings-names.ts";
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

const decodeLoadedTools = Schema.decodeUnknownOption(
  Schema.fromJsonString(LoadedToolsSchema)
);

export interface KnownMcpConnection {
  readonly toolNames: ReadonlySet<string>;
  readonly argumentNamesOf: (tool: string) => ReadonlySet<string>;
}

export interface TraceSkeletonContext {
  readonly offeredToolNames: ReadonlySet<string>;
  readonly deferredToolNames: ReadonlySet<string>;
  readonly inputFieldsOf: (tool: string) => ReadonlySet<string>;
  readonly connectionOf: (catalogId: string) => KnownMcpConnection | undefined;
  readonly failureKind: FailureKind | undefined;
  readonly mcpCalls: readonly RecordedMcpCall[];
}

export interface RecordedMcpCall {
  readonly connection: string;
  readonly tool: string;
  readonly callClass?: CallClass;
  readonly status: string;
}

interface TracedToolCall {
  readonly name: string;
  readonly input: string;
  readonly output: string;
  readonly failed: boolean;
  readonly callClass?: CallClass;
  readonly valueSources?: readonly TracedValueSource[];
  readonly scriptRun?: {
    readonly failureKind: ScriptFailureKind | null;
    readonly intents?: readonly { readonly outcome: IntentOutcome }[];
    readonly reads?: readonly { readonly tool: string }[];
  };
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
  return {
    connection,
    tool: tool ?? "unknown",
    ...(call.name === callMcpToolToolName
      ? {
          argumentNames: Object.keys(target.arguments).map((name) =>
            argumentNames.has(name) ? name : "unknown"
          ),
        }
      : {}),
    ...(call.failed ? {} : mcpOutputFieldsOf(call.output)),
  };
};

const invalidFieldPattern =
  /(?<line>[^\n]*)\n\s*at \["(?<field>[^"\]]+)"\](?<nested>\[)?/gu;

const invalidFieldsOf = (fields: ReadonlySet<string>, output: string) => {
  const found = [...output.matchAll(invalidFieldPattern)].map(
    ({ groups: { line, field, nested } = {} }) => ({
      field: field !== undefined && fields.has(field) ? field : "unknown",
      problem:
        nested === undefined && line?.includes("Missing key") === true
          ? "missing"
          : "invalid",
    })
  );
  return found.filter(
    (issue, index) =>
      found.findIndex(
        ({ field, problem }) =>
          field === issue.field && problem === issue.problem
      ) === index
  );
};

const failureFieldsOf = (
  context: TraceSkeletonContext,
  call: TracedToolCall
) => {
  const failure = traceFailureCodeOf(call.output);
  return failure === "invalid_tool_input"
    ? {
        failure,
        invalidFields: invalidFieldsOf(
          context.inputFieldsOf(call.name),
          call.output
        ),
      }
    : { failure };
};

const mcpArgumentPrefix = "arguments.";

const knownArgumentOf = (
  context: TraceSkeletonContext,
  { name, input }: TracedToolCall,
  argument: string
) => {
  if (name !== callMcpToolToolName) {
    return argument;
  }
  const target = knownMcpTargetOf(context, input);
  return target.connectionKnown &&
    target.argumentNames.has(argument.slice(mcpArgumentPrefix.length))
    ? argument
    : "unknown";
};

const valueSourceFieldsOf = (
  context: TraceSkeletonContext,
  call: TracedToolCall
) =>
  call.valueSources === undefined
    ? {}
    : {
        valueSources: call.valueSources.map((traced) => ({
          ...traced,
          argument: knownArgumentOf(context, call, traced.argument),
        })),
      };

const knownToolNameOf = (
  { offeredToolNames }: TraceSkeletonContext,
  name: string
) => (offeredToolNames.has(name) ? name : "unknown");

const loadFieldsOf = (context: TraceSkeletonContext, call: TracedToolCall) =>
  Option.match(decodeLoadedTools(call.output), {
    onNone: () => ({}),
    onSome: ({ loaded, noMatchCount }) => ({
      loadedTools: loaded.map(({ tool, by }) => ({
        tool: knownToolNameOf(context, tool),
        by,
      })),
      ...(noMatchCount === undefined ? {} : { noMatchCount }),
    }),
  });

const scriptRunFieldsOf = (
  context: TraceSkeletonContext,
  { scriptRun }: TracedToolCall
) => ({
  ...(scriptRun?.failureKind === undefined || scriptRun.failureKind === null
    ? {}
    : { scriptFailure: scriptRun.failureKind }),
  ...(scriptRun?.intents === undefined || scriptRun.intents.length === 0
    ? {}
    : { intentOutcomes: scriptRun.intents.map(({ outcome }) => outcome) }),
  ...(scriptRun?.reads === undefined || scriptRun.reads.length === 0
    ? {}
    : {
        scriptReadTools: scriptRun.reads.map(({ tool }) =>
          knownToolNameOf(context, tool)
        ),
      }),
});

const toolCallSkeletonOf =
  (context: TraceSkeletonContext) => (call: TracedToolCall) => {
    const known = context.offeredToolNames.has(call.name);
    const isMcpTool =
      call.name === callMcpToolToolName || call.name === findMcpToolsToolName;
    return {
      name: known ? callNameOf(sentCallOf(call)) : "unknown",
      ...(context.deferredToolNames.has(call.name) ? { deferred: true } : {}),
      failed: call.failed,
      ...(call.callClass === undefined ? {} : { callClass: call.callClass }),
      ...(known && isMcpTool ? mcpFieldsOf(context, call) : {}),
      ...(known && call.name === loadToolsToolName
        ? loadFieldsOf(context, call)
        : {}),
      ...(known ? valueSourceFieldsOf(context, call) : {}),
      ...(waitsForApproval(call.output) ? { waitsForApproval: true } : {}),
      ...scriptRunFieldsOf(context, call),
      ...(call.failed ? failureFieldsOf(context, call) : {}),
    };
  };

const jobStartFieldsOf = (trace: TurnTrace) =>
  trace.task === "job_turn" && trace.jobStart !== undefined
    ? {
        jobId: trace.jobId,
        jobStart: trace.jobStart,
        parent: trace.parent,
        ...(trace.part === undefined ? {} : { part: trace.part }),
      }
    : {};

const modelFieldsOf = (trace: TurnTrace, context: TraceSkeletonContext) => {
  if (
    !("steps" in trace) ||
    (trace.task === "job_turn" && trace.offeredTools === undefined)
  ) {
    return {};
  }
  return {
    modelId: trace.modelId,
    replied: trace.reply !== null,
    outcome: trace.outcome?.kind ?? null,
    failureKind: context.failureKind ?? null,
    mcpCalls: context.mcpCalls,
    ...(trace.startReason === undefined
      ? {}
      : { startReason: trace.startReason }),
    ...(trace.trustLevelChange === undefined
      ? {}
      : {
          untrustedAfterTool: knownToolNameOf(
            context,
            trace.trustLevelChange.toolName
          ),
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
  ...jobStartFieldsOf(trace),
  ...modelFieldsOf(trace, context),
});

export type TraceSkeleton = ReturnType<typeof traceSkeletonOf>;
