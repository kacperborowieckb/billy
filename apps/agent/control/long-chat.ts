import { estimatedBytesPerToken } from "../src/model-gateway/estimated-tokens.ts";

const longChatPrefix = "long chat: ";
const shownLength = 60;

const longChatMessage = (tokens: number) =>
  longChatPrefix.padEnd(tokens * estimatedBytesPerToken, "words ");

export const withLongChatAt = (
  messages: readonly string[],
  historyTokens: number | undefined,
  messagesBefore: number
) =>
  historyTokens === undefined
    ? messages
    : [
        ...messages.slice(0, messagesBefore),
        longChatMessage(historyTokens),
        ...messages.slice(messagesBefore),
      ];

export const isLongChatMessage = (ownerText: string) =>
  ownerText.startsWith(longChatPrefix);

export const longChatReply = "I read the long chat.";

export const shownOwnerText = (text: string) =>
  isLongChatMessage(text)
    ? `${text.slice(0, shownLength)}... (${text.length} characters)`
    : text;
