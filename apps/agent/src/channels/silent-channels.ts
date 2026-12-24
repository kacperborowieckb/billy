import { Effect, Layer } from "effect";

import type { Channel, FailedDelivery } from "./channel.ts";
import { Channels } from "./channels.ts";
import { TypingNotShown } from "./typing-not-shown.ts";

const accessEndedReason = "The access of the Owner ended, so nothing is sent";

const notSent = Effect.succeed({
  _tag: "Failed",
  reason: accessEndedReason,
} satisfies FailedDelivery);

const sendsNothing = () => notSent;

const silentChannelOf = (channel: Channel["Service"]): Channel["Service"] => ({
  name: channel.name,
  showsOwnerProofLinks: channel.showsOwnerProofLinks,
  allowedReaction: channel.allowedReaction,
  reactionChoices: channel.reactionChoices,
  send: sendsNothing,
  sendWithApprovals: sendsNothing,
  editApprovalMessage: sendsNothing,
  editUndoMessage: sendsNothing,
  showLineSelection: sendsNothing,
  sendDocument: sendsNothing,
  sendFile: sendsNothing,
  sendPicture: sendsNothing,
  sendAlbum: sendsNothing,
  sendPageCard: sendsNothing,
  sendOwnerProofLink: sendsNothing,
  react: sendsNothing,
  answerPress: () => Effect.void,
  showTyping: () =>
    Effect.fail(new TypingNotShown({ reason: accessEndedReason })),
});

export const withSilentChannels = <Provided, Failure, Required>(
  services: Layer.Layer<Channels | Provided, Failure, Required>
) =>
  Layer.effect(
    Channels,
    Effect.map(Channels, ({ adapterOf }) => ({
      adapterOf: (channel) => silentChannelOf(adapterOf(channel)),
    }))
  ).pipe(Layer.provideMerge(services));
