import { Option, Predicate, Schema } from "effect";

import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import {
  untrustedContentClosing,
  untrustedContentOpening,
} from "../notes/note.ts";
import type { StoredTurnTrace, TurnTrace } from "./turn-trace.ts";

const maxShownCodeTextLength = 300;
const maxArgumentNames = 30;
const catalogNamePattern = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u;
const mcpStatuses = ["done", "failed", "asks_owner", "timed_out"] as const;

const decodeRecord = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
);

const recordOf = (text: string) =>
  Option.getOrUndefined(decodeRecord(text)) ?? {};

const escapedPattern = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

const untrustedBlockPattern = new RegExp(
  `${escapedPattern(untrustedContentOpening)}[\\s\\S]*?(?:${escapedPattern(untrustedContentClosing)}|$)`,
  "gu"
);

const quotedValuePattern = /"(?:[^"\\]|\\.)*"|“[^”]*”|'[^'\n]*'/gu;

export const shownCodeText = (text: string) => {
  const shown = text
    .replaceAll(untrustedBlockPattern, "[Untrusted Content removed]")
    .replaceAll(quotedValuePattern, '"…"')
    .replaceAll(/\s+/gu, " ")
    .trim();
  return shown.length <= maxShownCodeTextLength
    ? shown
    : `${shown.slice(0, maxShownCodeTextLength)}…`;
};

const catalogNameOf = (value: unknown) =>
  Predicate.isString(value) && catalogNamePattern.test(value)
    ? value
    : undefined;

const argumentNamesOf = (value: unknown) =>
  Predicate.isObject(value) && !Array.isArray(value)
    ? Object.keys(value)
        .filter((name) => catalogNamePattern.test(name))
        .slice(0, maxArgumentNames)
    : [];

const mcpStatusOf = (value: unknown) =>
  mcpStatuses.find((status) => status === value);

const isMcpTool = (name: string) =>
  name === callMcpToolToolName || name === findMcpToolsToolName;

interface TracedToolCall {
  readonly name: string;
  readonly input: string;
  readonly output: string;
  readonly failed: boolean;
}

const mcpFieldsOf = ({ name, input, output, failed }: TracedToolCall) => {
  if (!isMcpTool(name)) {
    return {};
  }
  const sent = recordOf(input);
  const answer = failed ? {} : recordOf(output);
  const connection = catalogNameOf(sent["connection"]);
  const tool = catalogNameOf(sent["tool"]);
  const status = mcpStatusOf(answer["status"]);
  const { notice } = answer;
  return {
    ...(connection === undefined ? {} : { connection }),
    ...(tool === undefined ? {} : { tool }),
    ...(name === callMcpToolToolName
      ? { argumentNames: argumentNamesOf(sent["arguments"]) }
      : {}),
    ...(status === undefined ? {} : { status }),
    ...(Predicate.isString(notice) && notice !== ""
      ? { notice: shownCodeText(notice) }
      : {}),
  };
};

const toolCallSkeletonOf = (call: TracedToolCall) => ({
  name: catalogNameOf(call.name) ?? "unknown",
  failed: call.failed,
  ...mcpFieldsOf(call),
  ...(call.failed ? { failure: shownCodeText(call.output) } : {}),
});

const modelFieldsOf = (trace: TurnTrace) => {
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
    failedWithError: trace.error !== null,
    ...(trace.trustLevelChange === undefined
      ? {}
      : { untrustedAfterTool: trace.trustLevelChange.toolName }),
    steps: trace.steps.map((step, index) => ({
      step: index + 1,
      toolCalls: step.toolCalls.map(toolCallSkeletonOf),
    })),
  };
};

export const traceSkeletonOf = ({
  sequence,
  recordedAt,
  trace,
}: StoredTurnTrace) => ({
  sequence,
  recordedAt,
  eventId: trace.eventId,
  task: trace.task,
  result: trace.result,
  ...modelFieldsOf(trace),
});

export type TraceSkeleton = ReturnType<typeof traceSkeletonOf>;
