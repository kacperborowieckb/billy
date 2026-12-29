import { expect, vi } from "vitest";

import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import { tapApprove } from "./forget-test-agent.ts";
import { say } from "./mcp-approval-flow.ts";
import { sqlIn } from "./routine-flow.ts";
import { sentTexts } from "./trigger-flow.ts";

export const forgetPlanCard = (ownerId: string) =>
  vi.waitFor(
    async () => {
      const rows = await sqlIn<{
        pending_approval_id: string;
        channel_message_id: string;
        owner_summary: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id, owner_summary FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
      );
      expect(rows).toHaveLength(1);
      return rows[0] as NonNullable<(typeof rows)[number]>;
    },
    { timeout: 10_000 }
  );

export const askToForget = async (
  userId: number,
  ownerId: string,
  input: Record<string, unknown>
) => {
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [], profileEntryIds: [], ...input },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await say(userId, "forget it", fakeTelegram.sent.length);
  return forgetPlanCard(ownerId);
};

export const approveForget = async (
  userId: number,
  card: { pending_approval_id: string; channel_message_id: string }
) => {
  await tapApprove(userId, {
    pendingApprovalId: card.pending_approval_id,
    messageId: Number(card.channel_message_id),
  });
  await vi.waitFor(
    () => expect(sentTexts().at(-1)).toContain("I emptied my records"),
    { timeout: 10_000 }
  );
};

export const forgetsWatch = async (
  userId: number,
  ownerId: string,
  watchId: string
) => {
  const card = await askToForget(userId, ownerId, { watchIds: [watchId] });
  await approveForget(userId, card);
};
