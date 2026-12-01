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
import type { ChangeResult } from "./tool-change.ts";

export const receiptCases = ["done", "unconfirmed", "not_done"] as const;

export type ReceiptCase = (typeof receiptCases)[number];

export type ReceiptScope = "not_done_only" | "every_change";

const casesOfScope: Readonly<Record<ReceiptScope, readonly ReceiptCase[]>> = {
  not_done_only: ["not_done"],
  every_change: receiptCases,
};

const labelOfCase: Readonly<Record<ReceiptCase, string>> = {
  done: "Done",
  unconfirmed: "Not confirmed",
  not_done: "Not done",
};

const caseOfChangeResult: Readonly<
  Record<ChangeResult, ReceiptCase | undefined>
> = {
  ran: "done",
  changed_nothing: undefined,
  not_run: "not_done",
  unconfirmed: "unconfirmed",
  waits: undefined,
};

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

const caseOfOutput = (
  tool: AgentTool,
  output: ToolOutput
): ReceiptCase | undefined => {
  switch (output.type) {
    case "error-text": {
      return isUnconfirmedToolMessage(output.value)
        ? "unconfirmed"
        : "not_done";
    }
    case "error-json":
    case "execution-denied": {
      return "not_done";
    }
    case "json": {
      return caseOfChangeResult[tool.changeResultOf(output.value)];
    }
    default: {
      return undefined;
    }
  }
};

const itemsOfCall = (
  tools: AgentTools,
  { toolName, input }: ToolCallPart,
  output: ToolOutput | undefined
): readonly ReceiptItem[] => {
  const tool = toolNamed(tools, toolName);
  if (tool === undefined || output === undefined) {
    return [];
  }
  const itemCase = caseOfOutput(tool, output);
  const change = tool.changeOf(input);
  if (itemCase === undefined || change === undefined) {
    return [];
  }
  const { tool: meteredTool, connection } = meteredCallOf({
    toolName,
    input,
    riskClass: undefined,
  });
  return [
    {
      case: itemCase,
      toolName,
      meteredTool,
      connection,
      ownerLine: `${labelOfCase[itemCase]}: 1 ${change.words}`,
    },
  ];
};

const itemsOfCase = (items: readonly ReceiptItem[], itemCase: ReceiptCase) =>
  items.filter((item) => item.case === itemCase);

export const receiptItemsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[],
  scope: ReceiptScope
) => {
  const outputs = toolOutputsOf(steps);
  const items = steps.flatMap((message) =>
    assistantPartsOf(message)
      .filter(isToolCall)
      .flatMap((call) => itemsOfCall(tools, call, outputs.get(call.toolCallId)))
  );
  return casesOfScope[scope].flatMap((itemCase) =>
    itemsOfCase(items, itemCase)
  );
};

const otherItemsLine = (count: number) =>
  `And ${countOf(count, "more change", "more changes")}, not listed here`;

interface RecordedRun {
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
  readonly scope: ReceiptScope;
  readonly maxItems: number;
}

export const receiptOf = ({
  tools,
  steps,
  scope,
  maxItems,
}: RecordedRun): Option.Option<Receipt> => {
  const [first, ...rest] = receiptItemsOf(tools, steps, scope);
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

const modelSentenceOf = (
  items: readonly ReceiptItem[],
  itemCase: ReceiptCase
) => {
  const calls = itemsOfCase(items, itemCase);
  return calls.length === 0
    ? []
    : [`${labelOfCase[itemCase]}: ${calls.map(calledAs).join(", ")}.`];
};

export const receiptTextForModel = ({ items }: Receipt) =>
  `(Receipt that code added under this message. ${receiptCases
    .flatMap((itemCase) => modelSentenceOf(items, itemCase))
    .join(" ")})`;
