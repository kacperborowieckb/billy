import type { ModelMessage, ToolCallPart } from "ai";
import { Option, Schema } from "effect";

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
import { doneLabel } from "./done-prefix.ts";
import { fixedTryCallIds } from "./fixed-tries.ts";
import { queuedLinePrefix } from "./queued-send-line.ts";
import { SpokenNameSchema } from "./spoken-change.ts";
import type { SpokenChange } from "./spoken-change.ts";
import type { TargetLabel } from "./target-label.ts";
import { toldChangeOf } from "./told-change.ts";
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
  | { readonly _tag: "ChangesOfJob"; readonly readOutsideText: boolean }
  | {
      readonly _tag: "SavedOutsideAndNotDone";
      readonly outsideCalls: ReadonlySet<string>;
      readonly readOutsideText: boolean;
    };

export type OutsideChangesOfRun = Omit<
  Extract<ReceiptScope, { readonly _tag: "SavedOutsideAndNotDone" }>,
  "_tag"
>;

export const everyChange: ReceiptScope = { _tag: "EveryChange" };

export const changesOfJob = (read: {
  readonly readOutsideText: boolean;
}): ReceiptScope => ({ _tag: "ChangesOfJob", ...read });

export const savedOutsideAndNotDone = (
  outside: OutsideChangesOfRun
): ReceiptScope => ({ _tag: "SavedOutsideAndNotDone", ...outside });

const namesItem = (
  scope: ReceiptScope,
  { toolCallId }: ToolCallPart,
  { case: itemCase }: ReceiptItem
) =>
  scope._tag !== "SavedOutsideAndNotDone" ||
  itemCase !== "done" ||
  scope.outsideCalls.has(toolCallId);

type OutcomeCase = Exclude<ReceiptCase, "saved" | "undone">;

const labelOfCase: Readonly<Record<ReceiptCase, string>> = {
  saved: "Saved",
  undone: "Undone",
  queued: "Waits to send",
  done: doneLabel,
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
  queued_undoable: "queued",
};

const itemFields = {
  toolName: Schema.String,
  meteredTool: Schema.String,
  connection: Schema.String,
  ownerLine: Schema.String,
  callId: Schema.optionalKey(Schema.String),
  listedAs: Schema.optionalKey(Schema.String),
  isStoppableSend: Schema.optionalKey(Schema.Literal(true)),
  told: Schema.optionalKey(
    Schema.Struct({
      sentence: Schema.String,
      sentenceWhenSent: Schema.optionalKey(Schema.String),
      names: Schema.Array(SpokenNameSchema),
    })
  ),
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
});

export type Receipt = typeof ReceiptSchema.Type;

const caseOfOutput = (
  tool: AgentTool,
  output: ToolOutput
): OutcomeCase | undefined => {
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

interface CallItem {
  readonly item: ReceiptItem;
  readonly spoken?: SpokenChange | undefined;
}

const savedItemsOfCall = ({
  tool,
  call,
  output,
  label,
}: RecordedCall): readonly CallItem[] =>
  output.type === "json"
    ? tool
        .savedItemsOf(output.value)
        .map(({ addsTarget, spoken, ...saved }) => ({
          spoken,
          item: {
            case: "saved",
            ...meteredItemOf(call),
            ...saved,
            ...(addsTarget === true && label.ran !== undefined
              ? {
                  ownerLine: `${saved.ownerLine} ${label.ran}`,
                  listedAs: saved.listedAs ?? saved.ownerLine,
                }
              : {}),
          },
        }))
    : [];

const undoneItemsOfCall = ({
  tool,
  call,
  output,
  label: { ran },
}: RecordedCall): readonly CallItem[] =>
  output.type === "json"
    ? tool.undoneItemsOf(output.value).map((undone) => ({
        item: {
          case: "undone",
          ...meteredItemOf(call),
          ...undone,
          ...(ran === undefined
            ? {}
            : { ownerLine: `${undone.ownerLine}: ${ran}` }),
        },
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
}: RecordedCall): readonly CallItem[] => {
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
  return [{ item: { case: itemCase, ...meteredItemOf(call), ...line } }];
};

export type TargetLabels = ReadonlyMap<string, TargetLabel>;

const isUndoableSend = (tool: AgentTool, output: ToolOutput) =>
  output.type === "json" &&
  tool.changeResultOf(output.value) === "queued_undoable";

const withTold = (
  { tool, call, output, label }: RecordedCall,
  scope: ReceiptScope,
  { item, spoken }: CallItem
): ReceiptItem => {
  if (item.case === "queued" && !isUndoableSend(tool, output)) {
    return { ...item, isStoppableSend: true };
  }
  const change = tool.changeOf(call.input);
  const told =
    change === undefined
      ? undefined
      : toldChangeOf(
          {
            tool,
            input: call.input,
            callId: call.toolCallId,
            itemCase: item.case,
            words: change.words,
            label,
            spoken,
            isServiceAddition: item.case === "saved" && item.connection !== "",
          },
          scope
        );
  return told === undefined ? item : { ...item, told };
};

interface CallOutcome extends Pick<RecordedCall, "label"> {
  readonly output?: ToolOutput;
  readonly scope: ReceiptScope;
}

export const itemsOfCall = (
  tools: AgentTools,
  call: ToolCallPart,
  { output, label, scope }: CallOutcome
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
  ].map((item) => withTold(recorded, scope, item));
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
      scope,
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

interface RecordedRun {
  readonly tools: AgentTools;
  readonly steps: readonly ModelMessage[];
  readonly scope: ReceiptScope;
  readonly labels?: TargetLabels;
}

const receiptOfItems = ([
  first,
  ...rest
]: readonly ReceiptItem[]): Option.Option<Receipt> => {
  if (first === undefined) {
    return Option.none();
  }
  return Option.some({ items: [first, ...rest] });
};

const callIdsIn = (receipt: Option.Option<Receipt>) =>
  new Set(
    Option.toArray(receipt).flatMap(({ items }) =>
      items.flatMap(({ callId }) => callId ?? [])
    )
  );

export const receiptAfter = (
  told: Option.Option<Receipt>,
  receipt: Option.Option<Receipt>
) => {
  const toldCallIds = callIdsIn(told);
  return Option.flatMap(receipt, ({ items }) =>
    receiptOfItems(
      items.filter(
        ({ callId }) => callId === undefined || !toldCallIds.has(callId)
      )
    )
  );
};

export const receiptOf = ({
  tools,
  steps,
  scope,
  labels,
}: RecordedRun): Option.Option<Receipt> =>
  receiptOfItems(labelledItemsOf({ tools, steps, scope, labels }));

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
  `(Receipt: what code recorded for this run. The Owner does not see it. ${receiptCases
    .flatMap((itemCase) => modelSentenceOf(items, itemCase))
    .join(" ")})`;
