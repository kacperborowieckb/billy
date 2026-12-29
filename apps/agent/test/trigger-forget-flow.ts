import { expect, vi } from "vitest";

import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { fakeTelegram, scriptModel } from "./fakes.ts";
import { tapApprove } from "./forget-test-agent.ts";
import { say } from "./mcp-approval-flow.ts";
import { openCard } from "./open-card.ts";
import { sentTexts } from "./trigger-flow.ts";

export const forgetPlanCard = (ownerId: string) =>
  openCard(ownerId, { kind: "forget_plan" });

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
    () => expect(sentTexts().join("\n")).toContain("I emptied my records"),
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
