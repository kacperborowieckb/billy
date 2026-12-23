import { Data, Effect, Schema } from "effect";

import {
  ListNewestTracesResponseSchema,
  TraceSkeletonSchema,
} from "../src/edge/operator-contract.ts";
import type { TraceSkeletonAnswer } from "../src/edge/operator-contract.ts";
import { operatorGet } from "./operator-request.ts";

export class TraceNotRead extends Data.TaggedError("TraceNotRead")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the Trace (${this.status}): ${this.detail}`;
  }
}

export const readTrace = Effect.fnUntraced(function* readTrace({
  workerUrl,
  token,
  ownerId,
  trace,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly trace: number;
}) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/traces",
    token,
    query: { ownerId, trace: String(trace) },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new TraceNotRead({ status: response.status, detail: body });
  }
  return Schema.decodeUnknownSync(Schema.fromJsonString(TraceSkeletonSchema))(
    body
  );
});

export const readNewestTraces = Effect.fnUntraced(function* readNewestTraces({
  workerUrl,
  token,
  ownerId,
  since,
  last,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly since: string | undefined;
  readonly last: number | undefined;
}) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/traces/newest",
    token,
    query: {
      ownerId,
      ...(since === undefined ? {} : { since }),
      ...(last === undefined ? {} : { last: String(last) }),
    },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new TraceNotRead({ status: response.status, detail: body });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(ListNewestTracesResponseSchema)
  )(body);
});

type ToolCallSkeleton = NonNullable<
  TraceSkeletonAnswer["steps"]
>[number]["toolCalls"][number];

const mcpPartOf = ({
  connection,
  tool,
  argumentNames,
  status,
}: ToolCallSkeleton) =>
  [
    connection === undefined ? "" : ` ${connection}`,
    tool === undefined ? "" : `/${tool}`,
    argumentNames === undefined ? "" : `(${argumentNames.join(", ")})`,
    status === undefined ? "" : ` -> ${status}`,
  ].join("");

const countedInFirstOrder = (names: readonly string[]) =>
  [...Map.groupBy(names, (name) => name)].map(
    ([name, { length }]) => `${name} x${length}`
  );

const renderScriptReads = (scriptReadTools: readonly string[] | undefined) =>
  scriptReadTools === undefined
    ? []
    : [
        `      script reads: ${countedInFirstOrder(scriptReadTools).join(", ")}`,
      ];

const renderLoads = ({ loadedTools, noMatchCount }: ToolCallSkeleton) => [
  ...(loadedTools ?? []).map(({ tool, by }) => `      loaded ${tool} by ${by}`),
  ...(noMatchCount === undefined
    ? []
    : [`      words with no match: ${noMatchCount}`]),
];

const renderToolCall = (call: ToolCallSkeleton) =>
  [
    `    ${call.name}${call.deferred === true ? " (Deferred tool)" : ""}${mcpPartOf(call)}${call.callClass === undefined ? "" : ` [class ${call.callClass}]`}${call.failed ? " FAILED" : ""}${call.waitsForApproval === true ? " WAITS FOR APPROVAL" : ""}`,
    ...(call.valueSources ?? []).map(
      ({ argument, role, source }) =>
        `      value ${argument} (${role}): ${source}`
    ),
    ...renderLoads(call),
    ...renderScriptReads(call.scriptReadTools),
    ...(call.notice === undefined ? [] : [`      notice: ${call.notice}`]),
    ...(call.failure === undefined ? [] : [`      failure: ${call.failure}`]),
    ...(call.invalidFields ?? []).map(
      ({ field, problem }) => `      field ${field}: ${problem}`
    ),
  ].join("\n");

export const renderTrace = (trace: TraceSkeletonAnswer) =>
  [
    `Trace ${trace.sequence}  ${trace.recordedAt}  Event ${trace.eventId}`,
    `  Turn kind: ${trace.task}, result: ${trace.result}, model: ${trace.modelId ?? "none"}, replied: ${trace.replied ?? "n/a"}, outcome: ${trace.outcome ?? "none"}, failure kind: ${trace.failureKind ?? "none"}`,
    ...(trace.startReason === undefined
      ? []
      : [`  Start reason: ${trace.startReason}`]),
    ...(trace.jobStart === undefined
      ? []
      : [
          `  Job ${trace.jobId}${trace.part === undefined ? "" : `, Part ${trace.part},`} started by: ${trace.jobStart}, parent Event ${trace.parent?.eventId ?? "unknown"}${trace.parent?.subjectId === undefined ? "" : `, subject ${trace.parent.subjectId}`}`,
        ]),
    ...(trace.untrustedAfterTool === undefined
      ? []
      : [`  Untrusted after the tool ${trace.untrustedAfterTool}`]),
    ...(trace.mcpCalls ?? []).map(
      ({ connection, tool, callClass, status }) =>
        `  MCP call: ${connection}/${tool} [${callClass ?? "no class"}] -> ${status}`
    ),
    ...(trace.steps ?? []).flatMap(({ step, toolCalls }) => [
      `  Step ${step}: ${toolCalls.length === 0 ? "no tool call" : `${toolCalls.length} tool call(s)`}`,
      ...toolCalls.map(renderToolCall),
    ]),
  ].join("\n");

export const renderNewestTraces = ({
  traces,
  truncated,
}: typeof ListNewestTracesResponseSchema.Type) =>
  [
    ...(truncated
      ? ["More Traces match than are shown. Use --last or a later --since."]
      : []),
    ...(traces.length === 0 ? ["No Trace matches."] : traces.map(renderTrace)),
  ].join("\n");
