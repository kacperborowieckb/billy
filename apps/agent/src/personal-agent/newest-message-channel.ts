import { Effect, Exit, Layer } from "effect";

import { Channel } from "../channels/channel.ts";
import type { Delivery } from "../channels/channel.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

const confirmedMessageIdOf = (exit: Exit.Exit<Delivery>) =>
  Exit.isSuccess(exit) && exit.value._tag === "Confirmed"
    ? exit.value.channelMessageId
    : undefined;

const conversationOf = ({
  conversationId,
}: {
  readonly conversationId: string;
}) => conversationId;

export const newestMessageChannel = Layer.effect(
  Channel,
  Effect.gen(function* newestMessageChannelEffect() {
    const channel = yield* Channel;
    const ownerConversation = yield* OwnerChannelConversation;

    const recordingNewest =
      <Message, Sent extends Delivery>(
        send: (message: Message) => Effect.Effect<Sent>,
        conversationIdOf: (message: Message) => string
      ) =>
      (message: Message) =>
        send(message).pipe(
          Effect.onExit((exit) =>
            ownerConversation
              .recordSent(
                channel.name,
                conversationIdOf(message),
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
                        conversationIdOf(message),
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
      send: recordingNewest(channel.send, conversationOf),
      sendWithApprovals: recordingNewest(
        channel.sendWithApprovals,
        conversationOf
      ),
      sendDocument: recordingNewest(channel.sendDocument, conversationOf),
      sendFile: recordingNewest(channel.sendFile, conversationOf),
      sendPicture: recordingNewest(channel.sendPicture, conversationOf),
      sendAlbum: recordingNewest(
        channel.sendAlbum,
        ([{ conversationId }]) => conversationId
      ),
      sendPageCard: recordingNewest(channel.sendPageCard, conversationOf),
      sendOwnerProofLink: recordingNewest(
        channel.sendOwnerProofLink,
        conversationOf
      ),
    };
  })
);
