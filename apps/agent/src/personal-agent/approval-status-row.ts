import { conversationEntryOf } from "../approval/approval-status.ts";
import type { ConversationRow } from "./conversation.ts";

export const approvalStatusRowOf = (
  approval: Parameters<typeof conversationEntryOf>[0],
  status: string
): ConversationRow => ({
  kind: "approval_status",
  message: {
    role: "assistant",
    content: conversationEntryOf(approval, status),
  },
  trustLevel: "owner",
  sourceConnections: [],
});
