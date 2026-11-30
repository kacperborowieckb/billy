import { Effect, Exit, Layer } from "effect";

import { Channel } from "../channels/channel.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

interface SentDelivery {
  readonly _tag: string;
  readonly channelMessageId?: string;
}

const confirmedMessageIdOf = (exit: Exit.Exit<SentDelivery>) =>
  Exit.isSuccess(exit) && exit.value._tag === "Confirmed"
    ? exit.value.channelMessageId
    : undefined;

export const newestMessageChannel = Layer.effect(
  Channel,
  Effect.gen(function* newestMessageChannelEffect() {
    const channel = yield* Channel;
    const ownerConversation = yield* OwnerChannelConversation;

    const recordingNewest =
      <
        Message extends { readonly conversationId: string },
        Sent extends SentDelivery,
      >(
        send: (message: Message) => Effect.Effect<Sent>
      ) =>
      (message: Message) =>
        send(message).pipe(
          Effect.onExit((exit) =>
            ownerConversation
              .recordSent(message.conversationId, confirmedMessageIdOf(exit))
              .pipe(Effect.orDie)
          )
        );

    return {
      ...channel,
      send: recordingNewest(channel.send),
      sendWithApprovals: recordingNewest(channel.sendWithApprovals),
      sendDocument: recordingNewest(channel.sendDocument),
      sendOwnerProofLink: recordingNewest(channel.sendOwnerProofLink),
    };
  })
);
