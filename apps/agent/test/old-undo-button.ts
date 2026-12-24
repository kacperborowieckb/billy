import { rowsOf } from "./forget-test-agent.ts";
import { pressUpdate, telegramWebhook } from "./telegram-requests.ts";

const oldMessageId = 1;

export const pressOldButton = (userId: number, offerId: string) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      messageId: oldMessageId,
      data: `undo:${offerId}`,
    })
  );

export const pressOldUndoOfLastChange = async (
  userId: number,
  ownerId: string
) => {
  const [change] = await rowsOf<{ sequence: number }>(
    ownerId,
    "SELECT sequence FROM receipt_undos WHERE undone_at IS NULL ORDER BY sequence DESC LIMIT 1"
  );
  return pressOldButton(userId, `u${change?.sequence}`);
};
