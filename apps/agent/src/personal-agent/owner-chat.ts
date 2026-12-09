import { Effect } from "effect";

import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import { Channel } from "../channels/channel.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

export const ownerChat = Effect.gen(function* ownerChatEffect() {
  const channel = yield* Channel;
  if (channel.name === appChannelName) {
    return { channel, conversationId: appConversationId };
  }
  const conversations = yield* OwnerChannelConversation;
  const current = yield* conversations.of(channel.name);
  return current === undefined
    ? undefined
    : { channel, conversationId: current.conversationId };
});
