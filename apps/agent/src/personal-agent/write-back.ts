import type { ModelMessage, ToolCallPart, ToolResultPart } from "ai";
import { DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import { McpCallOutputSchema } from "../mcp/mcp-call-output.ts";
import { untrustedFoundConnectionsOf } from "../mcp/mcp-found-connections.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../mcp/mcp-tool-names.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { notesOperationKey } from "../notes/notes-tool-names.ts";
import { receiptTextForModel } from "../receipt/receipt.ts";
import type { Receipt } from "../receipt/receipt.ts";
import { callKeyOf, callNameOf } from "../run-tools/call-names.ts";
import { everyBriefScheduleIdOf } from "../schedule/brief.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { schedulesOperationKey } from "../schedule/schedules-tool-names.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import type { WriteBackKind } from "./storage-values.ts";
import {
  assistantPartsOf,
  isToolCall,
  noteIdsOf,
  storedCallNameOf,
  toolCallStatusOf,
  toolOutputsOf,
} from "./tool-steps.ts";

export interface WriteBackMarker {
  readonly kind: WriteBackKind;
  readonly localTime: string;
}

export const writeBackKindOf = (
  schedule: Option.Option<Schedule>,
  briefIds: ReadonlySet<string>
): WriteBackKind => {
  if (Option.isNone(schedule)) {
    return "Schedule";
  }
  const { action, setBy } = schedule.value;
  if (action._tag === "SendText") {
    return "Reminder";
  }
  if (action._tag === "CheckIn") {
    return "Check-in";
  }
  if (action._tag === "Coach") {
    return "Coaching";
  }
  if (action._tag === "NightReview" || action._tag === "FirstLook") {
    return "Schedule";
  }
  if (action._tag === "QuietLook" || action._tag === "PlannedJob") {
    return "Goal";
  }
  if (setBy === "owner") {
    return "Scheduled Task";
  }
  return briefIds.has(schedule.value.scheduleId) ? "Brief" : "Follow-up";
};

export const writeBackMarkerOf = Effect.fnUntraced(function* writeBackMarkerOf(
  behavior: Pick<BehaviorConfig, "defaultTimeZone">,
  event: ScheduleFiredEvent,
  schedule: Option.Option<Schedule>
) {
  const dueAt = DateTime.makeUnsafe(event.dueAt);
  const timeZone = yield* ownerTimeZone(behavior);
  const briefIds = yield* everyBriefScheduleIdOf({ journal: yield* Journal });
  return {
    kind: writeBackKindOf(schedule, briefIds),
    localTime: Option.isSome(timeZone)
      ? localTimeOf(dueAt, timeZone.value)
      : `${DateTime.formatIso(dueAt)} UTC`,
  } satisfies WriteBackMarker;
});

const markerText = ({ kind, localTime }: WriteBackMarker) =>
  `[${kind}, ${localTime}]`;

const decodeMcpCallOutput = Schema.decodeUnknownOption(McpCallOutputSchema);

const FoundMcpToolsOutput = Schema.Struct({
  connection: Schema.String,
});

const decodeFoundMcpToolsOutput =
  Schema.decodeUnknownOption(FoundMcpToolsOutput);

const connectionsReadBy = ({ call, output }: SucceededCall): string[] => {
  if (output.type !== "json") {
    return [];
  }
  if (call.toolName === findMcpToolsToolName) {
    const found = decodeFoundMcpToolsOutput(output.value);
    if (found._tag === "None") {
      return untrustedFoundConnectionsOf(output.value).map(({ name }) => name);
    }
    return holdsUntrustedContent(output.value) ? [found.value.connection] : [];
  }
  if (call.toolName !== callMcpToolToolName) {
    return [];
  }
  const decoded = decodeMcpCallOutput(output.value);
  return decoded._tag === "Some" && decoded.value.result !== undefined
    ? [decoded.value.connection]
    : [];
};

const isMcpTool = ({ call }: SucceededCall) =>
  call.toolName === callMcpToolToolName ||
  call.toolName === findMcpToolsToolName;

const SetScheduleOutput = Schema.Struct({
  openLoopIds: Schema.Array(Schema.String.pipe(Schema.check(Schema.isUUID()))),
  due: Schema.String.pipe(
    Schema.check(
      Schema.isPattern(/^[A-Z][a-z]+day \d{4}-\d{2}-\d{2}, \d{2}:\d{2}$/u)
    )
  ),
});

const isSetScheduleOutput = Schema.is(SetScheduleOutput);

type ToolOutput = ToolResultPart["output"];

const setScheduleChangeText = (output: ToolOutput) => {
  const value = output.type === "json" ? output.value : undefined;
  if (!isSetScheduleOutput(value)) {
    return "set a Schedule";
  }
  return value.openLoopIds.length === 0
    ? `set a Schedule for ${value.due}`
    : `set a follow-up for ${value.openLoopIds.join(", ")} on ${value.due}`;
};

const closeOpenLoopChangeText = (output: ToolOutput) => {
  const ids = noteIdsOf(output);
  return ids.length === 0
    ? "closed an Open Loop"
    : `closed the Open Loop of ${ids.join(", ")}`;
};

const changeTextOf = (call: ToolCallPart, output: ToolOutput) => {
  switch (callKeyOf(call)) {
    case schedulesOperationKey("set"): {
      return setScheduleChangeText(output);
    }
    case notesOperationKey("close_loop"): {
      return closeOpenLoopChangeText(output);
    }
    default: {
      return `${storedCallNameOf(call)} done`;
    }
  }
};

export interface SucceededCall {
  readonly call: ToolCallPart;
  readonly output: ToolOutput;
}

const RepeatedChangeOutput = Schema.Union([
  Schema.Struct({ alreadySet: Schema.Literal(true) }),
  Schema.Struct({ alreadyClosed: Schema.Literal(true) }),
]);

const isRepeatedChangeOutput = Schema.is(RepeatedChangeOutput);

const changedSomething = (output: ToolOutput) =>
  !(output.type === "json" && isRepeatedChangeOutput(output.value));

export const succeededCallsOf = (steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  return steps.flatMap((message) =>
    assistantPartsOf(message)
      .filter(isToolCall)
      .flatMap((call): readonly SucceededCall[] => {
        const output = outputs.get(call.toolCallId);
        return output !== undefined && toolCallStatusOf(output) === "done"
          ? [{ call, output }]
          : [];
      })
  );
};

const askedServiceTextOf = (output: ToolOutput) => {
  const decoded = decodeMcpCallOutput(
    output.type === "json" ? output.value : undefined
  );
  return decoded._tag === "Some" && decoded.value.status === "asks_owner"
    ? [`${decoded.value.connection} ${decoded.value.tool}`]
    : [];
};

const callsThatNeedTheOwnerOf = (steps: readonly ModelMessage[]) => {
  const outputs = toolOutputsOf(steps);
  return steps.flatMap((message) =>
    assistantPartsOf(message)
      .filter(isToolCall)
      .filter(({ toolName }) => toolName === callMcpToolToolName)
      .flatMap(({ toolCallId }) => {
        const output = outputs.get(toolCallId);
        return output === undefined ? [] : askedServiceTextOf(output);
      })
  );
};

const proposedTextOf = (approvalLine: string) =>
  `proposed, waits for the Owner's answer: ${approvalLine}`;

const onlyReads = (tools: AgentTools, { toolName, input }: ToolCallPart) =>
  toolNamed(tools, toolName)?.callClassOf(input) === "Read";

const runLineOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[],
  proposedApprovalLines: readonly string[]
) => {
  const succeeded = succeededCallsOf(steps);
  const ownToolCalls = succeeded.filter(
    (succeededCall) => !isMcpTool(succeededCall)
  );
  const needsTheOwner = [...new Set(callsThatNeedTheOwnerOf(steps))];
  const changes = ownToolCalls
    .filter(
      ({ call, output }) => !onlyReads(tools, call) && changedSomething(output)
    )
    .map(({ call, output }) => changeTextOf(call, output));
  const sources = [
    ...new Set([
      ...ownToolCalls
        .filter(({ call }) => onlyReads(tools, call))
        .map(({ call }) => callNameOf(call)),
      ...succeeded.flatMap(connectionsReadBy),
    ]),
  ];
  const parts = [
    ...(changes.length === 0
      ? []
      : [`done in this run: ${changes.join(", ")}`]),
    ...(sources.length === 0 ? [] : [`read: ${sources.join(", ")}`]),
    ...proposedApprovalLines.map(proposedTextOf),
    ...(needsTheOwner.length === 0
      ? []
      : [`not done, needs the Owner's answer: ${needsTheOwner.join(", ")}`]),
  ];
  return parts.length === 0 ? [] : [`(${parts.join("; ")})`];
};

export interface WriteBack {
  readonly marker: WriteBackMarker;
  readonly text: string;
  readonly steps: readonly ModelMessage[];
  readonly tools: AgentTools;
  readonly proposedApprovalLines: readonly string[];
  readonly receipt: Option.Option<Receipt>;
  readonly codeLines: readonly string[];
}

export const writeBackMessageOf = ({
  marker,
  text,
  steps,
  tools,
  proposedApprovalLines,
  receipt,
  codeLines,
}: WriteBack): ModelMessage => ({
  role: "assistant",
  content: [
    `${markerText(marker)} ${text}`,
    ...runLineOf(tools, steps, proposedApprovalLines),
    ...Option.toArray(receipt).map(receiptTextForModel),
    ...codeLines,
  ].join("\n"),
});
