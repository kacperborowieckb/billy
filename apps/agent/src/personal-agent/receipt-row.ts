import { receiptTextForModel } from "../receipt/receipt.ts";
import type { Receipt } from "../receipt/receipt.ts";
import type { ConversationRow } from "./conversation.ts";

export const receiptRowOf = (receipt: Receipt): ConversationRow => ({
  kind: "receipt",
  message: { role: "assistant", content: receiptTextForModel(receipt) },
  trustLevel: "owner",
  sourceConnections: [],
});
