import { Effect } from "effect";

import { transcriptChanged } from "../display-transcript/transcript-sinks.ts";
import type { TranscriptSinks } from "../display-transcript/transcript-sinks.ts";
import type {
  Channel,
  ConfirmedPart,
  Delivery,
  FailedDelivery,
  OutgoingOwnerProofLink,
  OutgoingDocument,
  ReactionDelivery,
} from "./channel.ts";

type TextDelivery =
  | { readonly _tag: "Confirmed"; readonly channelMessageId: string }
  | FailedDelivery;

const shownPartOf = (
  delivery: TextDelivery,
  text: string
): ConfirmedPart | undefined =>
  delivery._tag === "Confirmed"
    ? { channelMessageId: delivery.channelMessageId, text }
    : delivery.confirmedPart;

const hasVisibleText = (text: string) => text.trim().length > 0;

const storedThenSynced = (
  sinks: TranscriptSinks,
  record: Effect.Effect<unknown, unknown>
) =>
  record.pipe(
    Effect.andThen(transcriptChanged(sinks.sockets)),
    Effect.catchCause((cause) =>
      Effect.logError(
        "A confirmed send was not stored in the Display transcript",
        cause
      )
    )
  );

export const recordedInTranscript =
  (adapter: Channel["Service"]) =>
  (sinks: TranscriptSinks): Channel["Service"] => {
    const { transcript } = sinks;
    const recordText =
      ({
        text,
        inReplyTo,
      }: {
        readonly text: string;
        readonly inReplyTo?: string;
      }) =>
      (delivery: TextDelivery) => {
        const shown = shownPartOf(delivery, text);
        return shown === undefined || !hasVisibleText(shown.text)
          ? Effect.void
          : storedThenSynced(
              sinks,
              transcript.appendBillyText(adapter.name, shown.text, {
                channelMessageId: shown.channelMessageId,
                repliedToChannelMessageId: inReplyTo,
              })
            );
      };
    const recordDocument =
      (document: OutgoingDocument) => (delivery: Delivery) =>
        delivery._tag === "Confirmed"
          ? storedThenSynced(
              sinks,
              transcript.appendBillyDocument(
                adapter.name,
                document,
                delivery.channelMessageId
              )
            )
          : Effect.void;
    const recordOwnerProofLink =
      (link: OutgoingOwnerProofLink) => (delivery: Delivery) =>
        delivery._tag === "Confirmed"
          ? storedThenSynced(
              sinks,
              transcript.appendOwnerProofLink(adapter.name, {
                label: link.label,
                edgePath: link.edgePath,
                channelMessageId: delivery.channelMessageId,
              })
            )
          : Effect.void;
    const recordReaction =
      (reactsTo: string, emoji: string) => (delivery: ReactionDelivery) =>
        delivery._tag === "Confirmed"
          ? storedThenSynced(
              sinks,
              transcript.appendBillyReaction(adapter.name, reactsTo, emoji)
            )
          : Effect.void;
    return {
      ...adapter,
      send: (message) =>
        adapter.send(message).pipe(Effect.tap(recordText(message))),
      sendWithApprovals: (message) =>
        adapter
          .sendWithApprovals(message)
          .pipe(Effect.tap(recordText(message))),
      sendDocument: (document) =>
        adapter
          .sendDocument(document)
          .pipe(Effect.tap(recordDocument(document))),
      sendOwnerProofLink: (link) =>
        adapter
          .sendOwnerProofLink(link)
          .pipe(Effect.tap(recordOwnerProofLink(link))),
      react: (reaction) =>
        adapter
          .react(reaction)
          .pipe(
            Effect.tap(
              recordReaction(reaction.channelMessageId, reaction.emoji)
            )
          ),
    };
  };
