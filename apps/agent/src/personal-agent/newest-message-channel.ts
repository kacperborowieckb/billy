import { Effect, Exit, Layer } from "effect";

import { Channel } from "../channels/channel.ts";
import type { Delivery } from "../channels/channel.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

const confirmedMessageIdOf = (exit: Exit.Exit<Delivery>) =>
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
        Sent extends Delivery,
      >(
        send: (message: Message) => Effect.Effect<Sent>
      ) =>
      (message: Message) =>
        send(message).pipe(
          Effect.onExit((exit) =>
            ownerConversation
              .recordSent(
                channel.name,
                message.conversationId,
                confirmedMessageIdOf(exit)
              )
              .pipe(
                Effect.catchCause((cause) =>
                  Effect.logError(
                    "The newest message was not recorded after a send",
                    cause
                  ).pipe(
                    Effect.andThen(
                      ownerConversation.recordSent(
                        channel.name,
                        message.conversationId,
                        undefined
                      )
                    ),
                    Effect.catchCause((clearCause) =>
                      Effect.logError(
                        "The newest message was not cleared after a failed record",
                        clearCause
                      )
                    )
                  )
                )
              )
          )
        );

    return {
      ...channel,
      send: recordingNewest(channel.send),
      sendWithApprovals: recordingNewest(channel.sendWithApprovals),
      sendDocument: recordingNewest(channel.sendDocument),
      sendPicture: recordingNewest(channel.sendPicture),
      sendOwnerProofLink: recordingNewest(channel.sendOwnerProofLink),
    };
  })
);
