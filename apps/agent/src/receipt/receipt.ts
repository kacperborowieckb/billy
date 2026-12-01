import type { ModelMessage, ToolCallPart } from "ai";
import { Option, Schema } from "effect";

import { countOf } from "../approval/approval-summary.ts";
import { meteredCallOf } from "../approval/metered-call.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTool, AgentTools } from "../model-gateway/agent-tool.ts";
import { isUnconfirmedToolMessage } from "../personal-agent/recorded-tool.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import type { ToolOutput } from "../personal-agent/tool-steps.ts";

export const receiptCases = ["not_done"] as const;

const ReceiptItemSchema = Schema.Struct({
  case: Schema.Literals(receiptCases),
  toolName: Schema.String,
  meteredTool: Schema.String,
  connection: Schema.String,
  ownerLine: Schema.String,
});

export type ReceiptItem = typeof ReceiptItemSchema.Type;

export const ReceiptSchema = Schema.Struct({
  items: Schema.NonEmptyArray(ReceiptItemSchema),
  ownerLines: Schema.String,
});

export type Receipt = typeof ReceiptSchema.Type;

const didNotRun = (tool: AgentTool, output: ToolOutput) => {
  switch (output.type) {
    case "error-text": {
      return !isUnconfirmedToolMessage(output.value);
    }
    case "error-json":
    case "execution-denied": {
      return true;
    }
    case "json": {
      return tool.reportsNotRun(output.value);
    }
    default: {
      return false;
    }
  }
};

const notDoneItemsOfCall = (
  tools: AgentTools,
  { toolName, input }: ToolCallPart,
  output: ToolOutput | undefined
): readonly ReceiptItem[] => {
  const tool = toolNamed(tools, toolName);
  if (tool === undefined || output === undefined || !didNotRun(tool, output)) {
    return [];
  }
  const change = tool.changeOf(input);
  if (change === undefined) {
    return [];
  }
  const { tool: meteredTool, connection } = meteredCallOf({
    toolName,
    input,
    riskClass: undefined,
  });
  return [
    {
      case: "not_done",
      toolName,
      meteredTool,
      connection,
      ownerLine: `Not done: 1 ${change.words}`,
    },
  ];
};

export const receiptItemsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[]
) => {
  const outputs = toolOutputsOf(steps);
  return steps.flatMap((message) =>
    assistantPartsOf(message)
      .filter(isToolCall)
      .flatMap((call) =>
        notDoneItemsOfCall(tools, call, outputs.get(call.toolCallId))
      )
  );
};

const otherItemsLine = (count: number) =>
  `And ${countOf(count, "more change", "more changes")}, not listed here`;

interface RecordedRun {
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
  readonly maxItems: number;
}

export const receiptOf = ({
  tools,
  steps,
  maxItems,
}: RecordedRun): Option.Option<Receipt> => {
  const [first, ...rest] = receiptItemsOf(tools, steps);
  if (first === undefined) {
    return Option.none();
  }
  const items = [first, ...rest] as const;
  const others = items.length - maxItems;
  return Option.some({
    items,
    ownerLines: [
      ...items.slice(0, maxItems).map(({ ownerLine }) => ownerLine),
      ...(others > 0 ? [otherItemsLine(others)] : []),
    ].join("\n"),
  });
};

export const messageWithReceipt = (
  text: string,
  receipt: Option.Option<Receipt>
) =>
  Option.match(receipt, {
    onNone: () => text,
    onSome: ({ ownerLines }) =>
      text.trim().length === 0
        ? ownerLines
        : `${text.trimEnd()}\n\n${ownerLines}`,
  });

const calledAs = ({ toolName, connection }: ReceiptItem) =>
  connection === "" ? toolName : `${toolName} (${connection})`;

export const receiptTextForModel = ({ items }: Receipt) =>
  `(Receipt that code added under this message. Not done: ${items.map(calledAs).join(", ")}.)`;
