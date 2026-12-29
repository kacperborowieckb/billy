import { env } from "cloudflare:test";
import { expect, vi } from "vitest";

import { approvalsOf } from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";

export interface OpenCard extends ApprovalRow {
  channel_message_id: string;
}

interface CardMatch {
  readonly kind?: string;
  readonly toolName?: string;
}

const isOpen = (row: ApprovalRow): row is OpenCard =>
  row.state === "pending" && row.channel_message_id !== null;

export const openCards = (
  ownerId: string,
  count: number,
  { kind, toolName }: CardMatch = {}
) =>
  vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const cards = rows.filter(
      (row): row is OpenCard =>
        isOpen(row) &&
        (kind === undefined || row["kind"] === kind) &&
        (toolName === undefined || row.tool_name === toolName)
    );
    expect(cards).toHaveLength(count);
    return cards;
  });

export const openCard = async (ownerId: string, match?: CardMatch) => {
  const [card] = await openCards(ownerId, 1, match);
  return card as OpenCard;
};

export const recordedCard = (ownerId: string, pendingApprovalId: string) =>
  vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) => row.pending_approval_id === pendingApprovalId
    );
    expect(card?.channel_message_id).toEqual(expect.any(String));
    return card as OpenCard;
  });

const ownerOfTelegramUser = async (telegramUserId: number) => {
  const identity = await env.DIRECTORY.prepare(
    "SELECT owner_id FROM channel_identities WHERE channel_identity = ?"
  )
    .bind(`telegram:${telegramUserId}`)
    .first<{ owner_id: string }>();
  if (identity === null) {
    throw new Error(`No Owner has the Telegram user id ${telegramUserId}`);
  }
  return identity.owner_id;
};

export const recordedCardOfPress = async (
  telegramUserId: number,
  callbackData = ""
) => {
  const [, pendingApprovalId = ""] = callbackData.split(":");
  return recordedCard(
    await ownerOfTelegramUser(telegramUserId),
    pendingApprovalId
  );
};
