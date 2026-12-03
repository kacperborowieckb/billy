import type { DeliveryOfOwnerMessage } from "../src/edge/operator-contract.ts";
import type { FakeTelegramChatAction } from "./fake-chat-actions.ts";
import type { FakeTelegramReaction } from "./fake-reaction.ts";

export const renderChatActions = (
  chatActions: readonly FakeTelegramChatAction[],
  outcome = "the reply"
) =>
  chatActions.length === 0
    ? `Telegram sendChatAction: none before ${outcome}`
    : `Telegram sendChatAction before ${outcome}: ${chatActions
        .map(
          (chatAction) => `"${chatAction.action}" to chat ${chatAction.chatId}`
        )
        .join(", ")}`;

const reactionOn = (
  reactions: readonly FakeTelegramReaction[],
  messageId: number
) => reactions.findLast((reaction) => reaction.messageId === messageId);

export const renderAnswerWithoutText = ({
  outcome,
  message,
  reactions,
  messageId,
  chatActions,
}: {
  readonly outcome: DeliveryOfOwnerMessage["outcome"];
  readonly message: string;
  readonly reactions: readonly FakeTelegramReaction[];
  readonly messageId: number;
  readonly chatActions: readonly FakeTelegramChatAction[];
}) => {
  const reaction = reactionOn(reactions, messageId);
  if (outcome === "reacted" && reaction !== undefined) {
    return [
      renderChatActions(chatActions, "the reaction"),
      `Telegram setMessageReaction on message ${reaction.messageId} in chat ${reaction.chatId}: "${reaction.emoji}"`,
    ];
  }
  return outcome === "silent"
    ? [
        renderChatActions(chatActions, "the silence"),
        `No Telegram send for the message "${message}": the agent stayed silent`,
      ]
    : undefined;
};
