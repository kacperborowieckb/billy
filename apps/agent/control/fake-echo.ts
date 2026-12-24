import { isLongChatMessage, longChatReply } from "./long-chat.ts";

export const fakeReplyPrefix = "You said: ";

export const fakeEchoMessage = (ownerText: string) => ({
  role: "assistant",
  content: isLongChatMessage(ownerText)
    ? longChatReply
    : `${fakeReplyPrefix}${ownerText}`,
});
