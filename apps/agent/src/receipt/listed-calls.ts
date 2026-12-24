import type { JSONValue, ModelMessage, ToolCallPart } from "ai";

import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { ListedCall } from "./change-undos.ts";
import { withoutDonePrefix } from "./done-prefix.ts";
import { everyChange, itemsOfCall, receiptItemsOf } from "./receipt.ts";
import type { ReceiptItem } from "./receipt.ts";
import { serviceChangeText } from "./service-change-text.ts";

const listedChangeOf = (item: ReceiptItem) => {
  const line = withoutDonePrefix(item.listedAs ?? item.ownerLine);
  if (item.connection === "") {
    return line;
  }
  return item.case === "saved"
    ? markUntrustedContent(line)
    : serviceChangeText(item.connection, item.meteredTool);
};

const listedCallsOf = (
  items: readonly ReceiptItem[]
): readonly ListedCall[] => {
  const itemsOf = new Map<string, ReceiptItem[]>();
  for (const item of items) {
    if (
      item.callId !== undefined &&
      (item.case === "done" || item.case === "saved")
    ) {
      itemsOf.set(item.callId, [...(itemsOf.get(item.callId) ?? []), item]);
    }
  }
  return [...itemsOf].map(([callId, callItems]) => ({
    callId,
    ownerLine: callItems
      .map(({ listedAs, ownerLine }) => listedAs ?? ownerLine)
      .join("; "),
    change: callItems.map(listedChangeOf).join("; "),
  }));
};

export const listedCallsOfSteps = (
  tools: AgentTools,
  steps: readonly ModelMessage[]
) => listedCallsOf(receiptItemsOf(tools, steps, everyChange));

export const listedCallsOfApproved = (
  tools: AgentTools,
  call: ToolCallPart,
  output: JSONValue
) =>
  listedCallsOf(
    itemsOfCall(tools, call, {
      label: {},
      scope: everyChange,
      output: { type: "json", value: output },
    })
  );
