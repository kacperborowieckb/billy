import type { JSONValue, ModelMessage, ToolCallPart } from "ai";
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
import { callNameOf } from "../settings/settings-names.ts";
import type { ListedCall } from "./change-undos.ts";
import { fixedTryCallIds } from "./fixed-tries.ts";
import { queuedLinePrefix } from "./queued-send-line.ts";
import type { TargetLabel } from "./target-label.ts";
import type { ChangeResult } from "./tool-change.ts";

export const receiptCases = [
  "saved",
  "undone",
  "queued",
  "done",
  "unconfirmed",
  "not_done",
] as const;

export type ReceiptCase = (typeof receiptCases)[number];

export type ReceiptScope =
  | { readonly _tag: "EveryChange" }
  | {
      readonly _tag: "SavedOutsideAndNotDone";
      readonly outsideCalls: ReadonlySet<string>;
    };

export const everyChange: ReceiptScope = { _tag: "EveryChange" };

export const savedOutsideAndNotDone = (
  outsideCalls: ReadonlySet<string>
): ReceiptScope => ({ _tag: "SavedOutsideAndNotDone", outsideCalls });

const namesItem = (
  scope: ReceiptScope,
  { toolCallId }: ToolCallPart,
  { case: itemCase }: ReceiptItem
) =>
  scope._tag === "EveryChange" ||
  itemCase === "saved" ||
  itemCase === "undone" ||
  itemCase === "not_done" ||
  itemCase === "queued" ||
  (itemCase === "done" && scope.outsideCalls.has(toolCallId));

type OutcomeCase = Exclude<ReceiptCase, "saved" | "undone">;

const labelOfCase: Readonly<Record<ReceiptCase, string>> = {
  saved: "Saved",
  undone: "Undone",
  queued: "Waits to send",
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
  queued: "queued",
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
    case: Schema.Literals(["queued", "done", "unconfirmed", "not_done"]),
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
    callClass: undefined,
  });
  return {
    toolName: callNameOf({ toolName, input }),
    meteredTool,
    connection,
    callId: toolCallId,
  };
};

interface RecordedCall {
  readonly tool: AgentTool;
  readonly call: ToolCallPart;
  readonly output: ToolOutput;
  readonly label: TargetLabel;
}

const savedItemsOfCall = ({
  tool,
  call,
  output,
  label,
}: RecordedCall): readonly ReceiptItem[] =>
  output.type === "json"
    ? tool.savedItemsOf(output.value).map(({ addsTarget, ...saved }) => ({
        case: "saved",
        ...meteredItemOf(call),
        ...saved,
        ...(addsTarget === true && label.ran !== undefined
          ? {
              ownerLine: `${saved.ownerLine} ${label.ran}`,
              listedAs: saved.listedAs ?? saved.ownerLine,
            }
          : {}),
      }))
    : [];

const undoneItemsOfCall = ({
  tool,
  call,
  output,
  label: { ran },
}: RecordedCall): readonly ReceiptItem[] =>
  output.type === "json"
    ? tool.undoneItemsOf(output.value).map((undone) => ({
        case: "undone",
        ...meteredItemOf(call),
        ...undone,
        ...(ran === undefined
          ? {}
          : { ownerLine: `${undone.ownerLine}: ${ran}` }),
      }))
    : [];

const prefixOfCase = (itemCase: OutcomeCase, label: TargetLabel) =>
  itemCase === "queued" && label.sendsInSeconds !== undefined
    ? queuedLinePrefix(label.sendsInSeconds, label.queuedEffect)
    : labelOfCase[itemCase];

const outcomeLineOf = (
  itemCase: OutcomeCase,
  words: string,
  label: TargetLabel
) => {
  const prefix = prefixOfCase(itemCase, label);
  const kindLine = `${prefix}: 1 ${words}`;
  const target =
    itemCase === "done" || itemCase === "queued" ? label.ran : label.notRun;
  return target === undefined
    ? { ownerLine: kindLine }
    : { ownerLine: `${prefix}: ${target}`, listedAs: kindLine };
};

const outcomeItemsOfCall = ({
  tool,
  call,
  output,
  label,
}: RecordedCall): readonly ReceiptItem[] => {
  const itemCase = caseOfOutput(tool, output);
  const change = tool.changeOf(call.input);
  if (itemCase === undefined || change === undefined) {
    return [];
  }
  const named =
    itemCase === "done" && output.type === "json"
      ? tool.doneItemOf(output.value)
      : undefined;
  const line = named ?? outcomeLineOf(itemCase, change.words, label);
  return [{ case: itemCase, ...meteredItemOf(call), ...line }];
};

export type TargetLabels = ReadonlyMap<string, TargetLabel>;

const itemsOfCall = (
  tools: AgentTools,
  call: ToolCallPart,
  { output, label }: Pick<RecordedCall, "label"> & { output?: ToolOutput }
): readonly ReceiptItem[] => {
  const tool = toolNamed(tools, call.toolName);
  if (tool === undefined || output === undefined) {
    return [];
  }
  const recorded = { tool, call, output, label };
  return [
    ...savedItemsOfCall(recorded),
    ...undoneItemsOfCall(recorded),
    ...outcomeItemsOfCall(recorded),
  ];
};

const itemsOfCase = (items: readonly ReceiptItem[], itemCase: ReceiptCase) =>
  items.filter((item) => item.case === itemCase);

interface ScopedSteps {
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
  readonly scope: ReceiptScope;
  readonly labels?: TargetLabels | undefined;
}

const labelledItemsOf = ({
  tools,
  steps,
  scope,
  labels = new Map(),
}: ScopedSteps) => {
  const outputs = toolOutputsOf(steps);
  const calls = steps.flatMap((message) =>
    assistantPartsOf(message).filter(isToolCall)
  );
  const fixedTries = fixedTryCallIds(tools, calls, outputs);
  const items = calls.flatMap((call) => {
    const output = outputs.get(call.toolCallId);
    return itemsOfCall(tools, call, {
      label: labels.get(call.toolCallId) ?? {},
      ...(output === undefined ? {} : { output }),
    }).filter(
      (item) => namesItem(scope, call, item) && !fixedTries.has(call.toolCallId)
    );
  });
  return receiptCases.flatMap((itemCase) => itemsOfCase(items, itemCase));
};

export const receiptItemsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[],
  scope: ReceiptScope
) => labelledItemsOf({ tools, steps, scope });

const listedCallsOf = (
  items: readonly ReceiptItem[]
): readonly ListedCall[] => {
  const linesOf = new Map<string, string[]>();
  for (const item of items) {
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

export const undoableCallsOf = (
  tools: AgentTools,
  steps: readonly ModelMessage[]
) => listedCallsOf(receiptItemsOf(tools, steps, everyChange));

export const undoableCallsOfApproved = (
  tools: AgentTools,
  call: ToolCallPart,
  output: JSONValue
) =>
  listedCallsOf(
    itemsOfCall(tools, call, {
      label: {},
      output: { type: "json", value: output },
    })
  );

const otherItemsLine = (count: number) =>
  `And ${countOf(count, "more change", "more changes")}, not listed here`;

interface RecordedRun {
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
  readonly scope: ReceiptScope;
  readonly maxItems: number;
  readonly labels?: TargetLabels;
}

const receiptOfItems = (
  [first, ...rest]: readonly ReceiptItem[],
  maxItems: number
): Option.Option<Receipt> => {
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

const callIdsIn = (receipt: Option.Option<Receipt>) =>
  new Set(
    Option.toArray(receipt).flatMap(({ items }) =>
      items.flatMap(({ callId }) => callId ?? [])
    )
  );

export const receiptAfter = (
  told: Option.Option<Receipt>,
  receipt: Option.Option<Receipt>,
  maxItems: number
) => {
  const toldCallIds = callIdsIn(told);
  return Option.flatMap(receipt, ({ items }) =>
    receiptOfItems(
      items.filter(
        ({ callId }) => callId === undefined || !toldCallIds.has(callId)
      ),
      maxItems
    )
  );
};

export const receiptOf = ({
  tools,
  steps,
  scope,
  maxItems,
  labels,
}: RecordedRun): Option.Option<Receipt> =>
  receiptOfItems(labelledItemsOf({ tools, steps, scope, labels }), maxItems);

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
