import type { ModelMessage } from "ai";

import { conversationEntryOf } from "../approval/approval-status.ts";
import { codeStatusTextOf } from "./code-status-text.ts";
import type { ConversationRow } from "./conversation.ts";

export const codeStatusMessageOf = (message: ModelMessage): ModelMessage =>
  message.role === "assistant" && typeof message.content === "string"
    ? { role: "user", content: codeStatusTextOf(message.content) }
    : message;

export const approvalStatusRowOf = (
  approval: Parameters<typeof conversationEntryOf>[0],
  status: string,
  run?: Parameters<typeof conversationEntryOf>[2]
): ConversationRow => ({
  kind: "approval_status",
  message: {
    role: "assistant",
    content: conversationEntryOf(approval, status, run),
  },
  trustLevel: "owner",
  sourceConnections: [],
});
