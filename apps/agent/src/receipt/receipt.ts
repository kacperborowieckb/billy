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
import type { ListedCall } from "./change-undos.ts";
import type { ChangeResult } from "./tool-change.ts";

export const receiptCases = [
  "saved",
  "undone",
  "done",
  "unconfirmed",
  "not_done",
] as const;

export type ReceiptCase = (typeof receiptCases)[number];

export type ReceiptScope =
  | { readonly _tag: "EveryChange" }
  | {
      readonly _tag: "SavedUnaskedAndNotDone";
      readonly unallowedCalls: ReadonlySet<string>;
    };

export const everyChange: ReceiptScope = { _tag: "EveryChange" };

export const savedUnaskedAndNotDone = (
  unallowedCalls: ReadonlySet<string>
): ReceiptScope => ({ _tag: "SavedUnaskedAndNotDone", unallowedCalls });

const namesItem = (
  scope: ReceiptScope,
  { toolCallId }: ToolCallPart,
  { case: itemCase }: ReceiptItem
) =>
  scope._tag === "EveryChange" ||
  itemCase === "saved" ||
  itemCase === "undone" ||
  itemCase === "not_done" ||
  (itemCase === "done" && scope.unallowedCalls.has(toolCallId));

type OutcomeCase = Exclude<ReceiptCase, "saved" | "undone">;

const labelOfCase: Readonly<Record<ReceiptCase, string>> = {
  saved: "Saved",
  undone: "Undone",
  done: "Done",
  unconfirmed: "Not confirmed",
  not_done: "Not done",
};

const caseOfChangeResult: Readonly<
  Record<ChangeResult, OutcomeCase | undefined>
> = {
  ran: "done",
  changed_nothing: undefined,
  listed_as_saved: undefined,
  not_run: "not_done",
  unconfirmed: "unconfirmed",
  waits: undefined,
};

const itemFields = {
  toolName: Schema.String,
  meteredTool: Schema.String,
  connection: Schema.String,
  ownerLine: Schema.String,
  callId: Schema.optionalKey(Schema.String),
  listedAs: Schema.optionalKey(Schema.String),
};

const ReceiptItemSchema = Schema.Union([
  Schema.Struct({
    case: Schema.Literal("saved"),
    ...itemFields,
    savedAs: Schema.String,
  }),
  Schema.Struct({
    case: Schema.Literal("undone"),
    ...itemFields,
    undoneAs: Schema.String,
    undoneTool: Schema.String,
  }),
  Schema.Struct({
    case: Schema.Literals(["done", "unconfirmed", "not_done"]),
    ...itemFields,
  }),
]);

export type ReceiptItem = typeof ReceiptItemSchema.Type;

export const ReceiptSchema = Schema.Struct({
  items: Schema.NonEmptyArray(ReceiptItemSchema),
  ownerLines: Schema.String,
});

export type Receipt = typeof ReceiptSchema.Type;

const caseOfOutput = (
  tool: AgentTool,
  output: ToolOutput
): OutcomeCase | undefined => {
  if (tool.namesOnlyDeniedCalls && output.type !== "execution-denied") {
    return undefined;
  }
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

const meteredItemOf = ({ toolName, input, toolCallId }: ToolCallPart) => {
  const { tool: meteredTool, connection } = meteredCallOf({
    toolName,
    input,
    riskClass: undefined,
  });
  return { toolName, meteredTool, connection, callId: toolCallId };
};

const savedItemsOfCall = (
  tool: AgentTool,
  call: ToolCallPart,
  output: ToolOutput
): readonly ReceiptItem[] =>
  output.type === "json"
    ? tool.savedItemsOf(output.value).map((saved) => ({
        case: "saved",
        ...meteredItemOf(call),
        ...saved,
      }))
    : [];

const undoneItemsOfCall = (
  tool: AgentTool,
  call: ToolCallPart,
  output: ToolOutput
): readonly ReceiptItem[] =>
  output.type === "json"
    ? tool.undoneItemsOf(output.value).map((undone) => ({
        case: "undone",
        ...meteredItemOf(call),
        ...undone,
      }))
    : [];

const outcomeItemsOfCall = (
  tool: AgentTool,
  call: ToolCallPart,
  output: ToolOutput
): readonly ReceiptItem[] => {
  const itemCase = caseOfOutput(tool, output);
  const change = tool.changeOf(call.input);
  if (itemCase === undefined || change === undefined) {
    return [];
  }
  const named =
    itemCase === "done" && output.type === "json"
      ? tool.doneItemOf(output.value)
      : undefined;
  return [
    {
      case: itemCase,
      ...meteredItemOf(call),
      ownerLine:
        named?.ownerLine ?? `${labelOfCase[itemCase]}: 1 ${change.words}`,
      ...(named === undefined ? {} : { listedAs: named.listedAs }),
    },
  ];
};

const itemsOfCall = (
  tools: AgentTools,
  call: ToolCallPart,
  output: ToolOutput | undefined
): readonly ReceiptItem[] => {
  const tool = toolNamed(tools, call.toolName);
  return tool === undefined || output === undefined
    ? []
    : [
        ...savedItemsOfCall(tool, call, output),
        ...undoneItemsOfCall(tool, call, output),
        ...outcomeItemsOfCall(tool, call, output),
      ];
};

const succeededResults: ReadonlySet<ChangeResult> = new Set([
  "ran",
  "changed_nothing",
  "listed_as_saved",
]);

const isFailedOrDeniedTry = (tool: AgentTool, output: ToolOutput | undefined) =>
  output !== undefined &&
  (output.type === "error-json" ||
    (output.type === "error-text" && !isUnconfirmedToolMessage(output.value)) ||
    (tool.fixesEveryTry &&
      (output.type === "execution-denied" ||
        (output.type === "json" &&
          tool.changeResultOf(output.value) === "not_run"))));

const failureMessageOf = (output: ToolOutput | undefined) =>
  output?.type === "error-text" ? output.value : "";

interface FailedTry {
  readonly call: ToolCallPart;
  readonly output: ToolOutput | undefined;
}

const isSameChange = (
  tool: AgentTool,
  { call, output }: FailedTry,
  later: ToolCallPart
) =>
  tool.createsNew ||
  tool.isMissingTarget(failureMessageOf(output)) ||
  tool.fixTargetOf(call.input) === tool.fixTargetOf(later.input);

const isFixableChange = (tool: AgentTool, input: unknown) =>
  tool.createsNew || tool.fixesEveryTry || tool.isUndoable(input);

const isSucceededChange = (tool: AgentTool, output: ToolOutput | undefined) =>
  output?.type === "json" &&
  succeededResults.has(tool.changeResultOf(output.value));

const succeededFixableCall = (
  tool: AgentTool,
  call: ToolCallPart,
  outputs: ReadonlyMap<string, ToolOutput>
) =>
  isFixableChange(tool, call.input) &&
  isSucceededChange(tool, outputs.get(call.toolCallId));

const fixedTryCallIds = (
  tools: AgentTools,
  calls: readonly ToolCallPart[],
  outputs: ReadonlyMap<string, ToolOutput>
) =>
  new Set(
    calls.flatMap((failed, index) => {
      const tool = toolNamed(tools, failed.toolName);
      const failedOutput = outputs.get(failed.toolCallId);
      const isFixedLater =
        tool !== undefined &&
        isFailedOrDeniedTry(tool, failedOutput) &&
        isFixableChange(tool, failed.input) &&
        calls
          .slice(index + 1)
          .some(
            (later) =>
              later.toolName === failed.toolName &&
              isSameChange(
                tool,
                { call: failed, output: failedOutput },
                later
              ) &&
              succeededFixableCall(tool, later, outputs)
          );
      return isFixedLater ? [failed.toolCallId] : [];
    })
  );

const itemsOfCase = (items: readonly ReceiptItem[], itemCase: ReceiptCase) =>
  items.filter((item) => item.case === itemCase);

export const receiptItemsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[],
  scope: ReceiptScope
) => {
  const outputs = toolOutputsOf(steps);
  const calls = steps.flatMap((message) =>
    assistantPartsOf(message).filter(isToolCall)
  );
  const fixedTries = fixedTryCallIds(tools, calls, outputs);
  const items = calls.flatMap((call) =>
    itemsOfCall(tools, call, outputs.get(call.toolCallId)).filter(
      (item) => namesItem(scope, call, item) && !fixedTries.has(call.toolCallId)
    )
  );
  return receiptCases.flatMap((itemCase) => itemsOfCase(items, itemCase));
};

export const undoableCallsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[]
): readonly ListedCall[] => {
  const linesOf = new Map<string, string[]>();
  for (const item of receiptItemsOf(tools, steps, everyChange)) {
    if (
      item.callId !== undefined &&
      (item.case === "done" || item.case === "saved")
    ) {
      linesOf.set(item.callId, [
        ...(linesOf.get(item.callId) ?? []),
        item.listedAs ?? item.ownerLine,
      ]);
    }
  }
  return [...linesOf].map(([callId, ownerLines]) => ({
    callId,
    ownerLine: ownerLines.join("; "),
  }));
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

const modelNameOf = (item: ReceiptItem) => {
  switch (item.case) {
    case "saved": {
      return item.savedAs;
    }
    case "undone": {
      return item.undoneAs;
    }
    default: {
      return calledAs(item);
    }
  }
};

const modelSentenceOf = (
  items: readonly ReceiptItem[],
  itemCase: ReceiptCase
) => {
  const calls = itemsOfCase(items, itemCase);
  return calls.length === 0
    ? []
    : [`${labelOfCase[itemCase]}: ${calls.map(modelNameOf).join(", ")}.`];
};

export const receiptTextForModel = ({ items }: Receipt) =>
  `(Receipt that code added under this message. ${receiptCases
    .flatMap((itemCase) => modelSentenceOf(items, itemCase))
    .join(" ")})`;
