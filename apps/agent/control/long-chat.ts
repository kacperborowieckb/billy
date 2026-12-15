const longChatPrefix = "long chat: ";
const bytesPerEstimatedToken = 3;
const shownLength = 60;

const longChatMessage = (tokens: number) =>
  longChatPrefix.padEnd(tokens * bytesPerEstimatedToken, "words ");

export const withLongChatFirst = (
  messages: readonly string[],
  historyTokens: number | undefined
) =>
  historyTokens === undefined
    ? messages
    : [longChatMessage(historyTokens), ...messages];

export const isLongChatMessage = (ownerText: string) =>
  ownerText.startsWith(longChatPrefix);

export const longChatReply = "I read the long chat.";

export const shownOwnerText = (text: string) =>
  isLongChatMessage(text)
    ? `${text.slice(0, shownLength)}... (${text.length} characters)`
    : text;
