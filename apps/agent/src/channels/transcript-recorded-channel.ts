import { Effect } from "effect";

import { transcriptChanged } from "../display-transcript/transcript-sinks.ts";
import type { TranscriptSinks } from "../display-transcript/transcript-sinks.ts";
import { appChannelName } from "./app/mobile-channel.ts";
import type {
  ApprovalDelivery,
  Channel,
  ConfirmedPart,
  Delivery,
  FailedDelivery,
  OutgoingAlbum,
  OutgoingApprovalMessage,
  OutgoingMessage,
  OutgoingOwnerProofLink,
  OutgoingDocument,
  OutgoingFile,
  OutgoingPageCard,
  OutgoingPicture,
  ReactionDelivery,
} from "./channel.ts";
import { shownPageCardOf } from "./page-card.ts";
import { undoButtonsOf } from "./undo-offer.ts";

type TextDelivery =
  | { readonly _tag: "Confirmed"; readonly channelMessageId: string }
  | FailedDelivery;

const withAppCopy = <Sent extends Delivery | ApprovalDelivery>(
  delivery: Sent,
  itemId: string
): Sent =>
  delivery._tag === "Confirmed" && delivery.undoMessages !== undefined
    ? {
        ...delivery,
        undoMessages: [
          ...delivery.undoMessages,
          { channel: appChannelName, channelMessageId: itemId },
        ],
      }
    : delivery;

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
    Effect.andThen(transcriptChanged(sinks)),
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
      ({ text, inReplyTo, undoOffers, asksAboutPageId }: OutgoingMessage) =>
      <Sent extends Delivery | ApprovalDelivery>(
        delivery: Sent
      ): Effect.Effect<Sent> => {
        const shown = shownPartOf(delivery, text);
        if (shown === undefined || !hasVisibleText(shown.text)) {
          return Effect.succeed(delivery);
        }
        return transcript
          .appendBillyText(adapter.name, shown.text, {
            channelMessageId: shown.channelMessageId,
            repliedToChannelMessageId: inReplyTo,
            pageId: asksAboutPageId,
            ...(delivery._tag === "Confirmed" && undoOffers !== undefined
              ? { undoButtons: undoButtonsOf(undoOffers) }
              : {}),
          })
          .pipe(
            Effect.tap(() => transcriptChanged(sinks)),
            Effect.map(({ itemId }) => withAppCopy(delivery, itemId)),
            Effect.catchCause((cause) =>
              Effect.logError(
                "A confirmed send was not stored in the Display transcript",
                cause
              ).pipe(Effect.as(delivery))
            )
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
    const recordFile = (file: OutgoingFile) => (delivery: Delivery) =>
      delivery._tag === "Confirmed"
        ? storedThenSynced(
            sinks,
            transcript.appendBillyFile(
              adapter.name,
              file,
              delivery.channelMessageId
            )
          )
        : Effect.void;
    const recordPicture = (picture: OutgoingPicture) => (delivery: Delivery) =>
      delivery._tag === "Confirmed"
        ? storedThenSynced(
            sinks,
            transcript.appendBillyPicture(
              adapter.name,
              picture,
              delivery.channelMessageId
            )
          )
        : Effect.void;
    const recordAlbum = (album: OutgoingAlbum) => (delivery: Delivery) =>
      delivery._tag === "Confirmed"
        ? storedThenSynced(
            sinks,
            transcript.appendBillyAlbum(adapter.name, album, [
              ...(delivery.earlierChannelMessageIds ?? []),
              delivery.channelMessageId,
            ])
          )
        : Effect.void;
    const recordPageCard = (card: OutgoingPageCard) => (delivery: Delivery) =>
      delivery._tag === "Confirmed"
        ? storedThenSynced(
            sinks,
            transcript.appendPageCard(
              adapter.name,
              shownPageCardOf(card),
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
    const withCardCopy =
      ({ approvals }: OutgoingApprovalMessage) =>
      (delivery: ApprovalDelivery): Effect.Effect<ApprovalDelivery> =>
        delivery._tag === "Confirmed"
          ? transcript
              .appendBillyApprovals(adapter.name, { text: "" }, approvals)
              .pipe(
                Effect.tap(() => transcriptChanged(sinks)),
                Effect.map(({ approvalsItem }): ApprovalDelivery => ({
                  ...delivery,
                  copy: {
                    channel: appChannelName,
                    channelMessageId: approvalsItem.itemId,
                  },
                })),
                Effect.catchCause((cause) =>
                  Effect.logError(
                    "A confirmed Approval message was not copied to the app",
                    cause
                  ).pipe(Effect.as(delivery))
                )
              )
          : Effect.succeed(delivery);
    return {
      ...adapter,
      send: (message) =>
        adapter.send(message).pipe(Effect.flatMap(recordText(message))),
      sendWithApprovals: (message) =>
        adapter
          .sendWithApprovals(message)
          .pipe(
            Effect.flatMap(recordText(message)),
            Effect.flatMap(withCardCopy(message))
          ),
      sendDocument: (document) =>
        adapter
          .sendDocument(document)
          .pipe(Effect.tap(recordDocument(document))),
      sendFile: (file) =>
        adapter.sendFile(file).pipe(Effect.tap(recordFile(file))),
      sendPicture: (picture) =>
        adapter.sendPicture(picture).pipe(Effect.tap(recordPicture(picture))),
      sendAlbum: (album) =>
        adapter.sendAlbum(album).pipe(Effect.tap(recordAlbum(album))),
      sendPageCard: (card) =>
        adapter.sendPageCard(card).pipe(Effect.tap(recordPageCard(card))),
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
