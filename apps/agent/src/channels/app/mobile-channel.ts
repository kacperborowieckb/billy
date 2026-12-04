import type { TranscriptItem } from "@repo/contracts/transcript";
import { Effect, Option } from "effect";

import { transcriptChanged } from "../../display-transcript/transcript-sinks.ts";
import type { TranscriptSinks } from "../../display-transcript/transcript-sinks.ts";
import type { ChannelName } from "../channel-name.ts";
import type { Channel, Delivery, FailedDelivery } from "../channel.ts";
import { allowedReactionFor, reactionChoices } from "../reactions.ts";
import { TypingNotShown } from "../typing-not-shown.ts";

export const appChannelName: ChannelName = "app";

export const appConversationId = "app";

const notInTheAppYet = (what: string): FailedDelivery => ({
  _tag: "Failed",
  reason: `The app cannot show ${what} yet`,
});

const notStored: FailedDelivery = {
  _tag: "Failed",
  reason: "The Display transcript did not store the message",
};

const storedThenSynced = (
  sinks: TranscriptSinks,
  append: Effect.Effect<TranscriptItem, unknown>,
  channelMessageIdOf: (item: TranscriptItem) => string
) =>
  append.pipe(
    Effect.tap(() => transcriptChanged(sinks.sockets)),
    Effect.map((item): Delivery => ({
      _tag: "Confirmed",
      channelMessageId: channelMessageIdOf(item),
    })),
    Effect.catchCause((cause) =>
      Effect.logError(notStored.reason, cause).pipe(Effect.as(notStored))
    )
  );

export const mobileChannelOf = (sinks: TranscriptSinks): Channel["Service"] => {
  const { transcript, sockets } = sinks;
  return {
    name: appChannelName,
    send: (message) =>
      storedThenSynced(
        sinks,
        transcript.appendBillyText(appChannelName, message.text, {
          repliedToChannelMessageId: message.inReplyTo,
        }),
        ({ itemId }) => itemId
      ),
    sendWithApprovals: () => Effect.succeed(notInTheAppYet("Approval buttons")),
    editApprovalMessage: () =>
      Effect.succeed(notInTheAppYet("Approval buttons")),
    sendDocument: (document) =>
      storedThenSynced(
        sinks,
        transcript.appendBillyDocument(appChannelName, document),
        ({ itemId }) => itemId
      ),
    sendOwnerProofLink: (link) =>
      storedThenSynced(
        sinks,
        transcript.appendOwnerProofLink(appChannelName, link),
        ({ itemId }) => itemId
      ),
    showsOwnerProofLinks: true,
    answerPress: () => Effect.void,
    react: (reaction) =>
      storedThenSynced(
        sinks,
        transcript.appendBillyReaction(
          appChannelName,
          reaction.channelMessageId,
          reaction.emoji
        ),
        () => reaction.channelMessageId
      ),
    allowedReaction: allowedReactionFor,
    reactionChoices,
    showTyping: () =>
      transcript.newestCursor.pipe(
        Effect.map((newest) =>
          Option.match(newest, {
            onNone: () => ({ _tag: "Typing" }) as const,
            onSome: (afterCursor) => ({ _tag: "Typing", afterCursor }) as const,
          })
        ),
        Effect.mapError(
          () =>
            new TypingNotShown({
              reason: "The Display transcript cursor was not read",
            })
        ),
        Effect.flatMap(sockets.notify)
      ),
  };
};
