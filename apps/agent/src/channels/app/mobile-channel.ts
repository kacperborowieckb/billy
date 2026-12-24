import type {
  ShownApproval as TranscriptApproval,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { Effect, Option } from "effect";
import type { Cause } from "effect";

import { transcriptChanged } from "../../display-transcript/transcript-sinks.ts";
import type { TranscriptSinks } from "../../display-transcript/transcript-sinks.ts";
import type { ChannelName } from "../channel-name.ts";
import type {
  ApprovalDelivery,
  ApprovalMessageEdit,
  ApprovalRequest,
  Channel,
  Delivery,
  FailedDelivery,
  OutgoingAlbum,
  OutgoingApprovalMessage,
  OutgoingMessage,
  ShownApproval,
  UndoMessageEdit,
} from "../channel.ts";
import { shownPageCardOf } from "../page-card.ts";
import { allowedReactionFor, reactionChoices } from "../reactions.ts";
import { TypingNotShown } from "../typing-not-shown.ts";
import { textWithUndoneLines, undoButtonsOf } from "../undo-offer.ts";
import type { UndoOffer } from "../undo-offer.ts";

export const appChannelName: ChannelName = "app";

export const appConversationId = "app";

const notStored: FailedDelivery = {
  _tag: "Failed",
  reason: "The Display transcript did not store the message",
};

const failedAsNotStored = (cause: Cause.Cause<unknown>) =>
  Effect.logError(notStored.reason, cause).pipe(Effect.as(notStored));

const storedThenSynced = (
  sinks: TranscriptSinks,
  append: Effect.Effect<TranscriptItem, unknown>,
  channelMessageIdOf: (item: TranscriptItem) => string
) =>
  append.pipe(
    Effect.tap(() => transcriptChanged(sinks)),
    Effect.map((item): Delivery => ({
      _tag: "Confirmed",
      channelMessageId: channelMessageIdOf(item),
    })),
    Effect.catchCause(failedAsNotStored)
  );

const notEdited: FailedDelivery = {
  _tag: "Failed",
  reason: "The Display transcript has no message to edit",
};

const buttonsOfOffers = (offers: readonly UndoOffer[] | undefined) =>
  offers === undefined ? undefined : undoButtonsOf(offers);

const undoMessagesOf = (
  { undoOffers }: Pick<OutgoingMessage, "undoOffers">,
  channelMessageId: string
) =>
  undoOffers === undefined
    ? {}
    : { undoMessages: [{ channel: appChannelName, channelMessageId }] };

const transcriptApprovalOf = ({
  channelMessageId: _shownIn,
  ...approval
}: ShownApproval): TranscriptApproval => approval;

const requestedApprovalOf = (approval: ApprovalRequest): TranscriptApproval =>
  approval;

const storedApprovalMessage = (
  sinks: TranscriptSinks,
  message: OutgoingApprovalMessage
) =>
  sinks.transcript
    .appendBillyApprovals(
      appChannelName,
      {
        text: message.text,
        undoButtons: buttonsOfOffers(message.undoOffers),
      },
      message.approvals.map(requestedApprovalOf)
    )
    .pipe(
      Effect.tap(() => transcriptChanged(sinks)),
      Effect.map(({ textItem, approvalsItem }): ApprovalDelivery => ({
        _tag: "Confirmed",
        channelMessageId: approvalsItem.itemId,
        ...Option.match(textItem, {
          onNone: () => ({}),
          onSome: ({ itemId }) => ({
            earlierChannelMessageIds: [itemId],
            ...undoMessagesOf(message, itemId),
          }),
        }),
        approvalMessages: message.approvals.map(({ pendingApprovalId }) => ({
          pendingApprovalId,
          channelMessageId: approvalsItem.itemId,
        })),
      })),
      Effect.catchCause(failedAsNotStored)
    );

const confirmedEdit = <E>(
  sinks: TranscriptSinks,
  channelMessageId: string,
  edit: Effect.Effect<Option.Option<TranscriptItem>, E>
) =>
  edit.pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<Delivery>(notEdited),
        onSome: () =>
          transcriptChanged(sinks).pipe(
            Effect.as<Delivery>({ _tag: "Confirmed", channelMessageId })
          ),
      })
    ),
    Effect.catchCause(failedAsNotStored)
  );

const editedApprovalMessage = (
  sinks: TranscriptSinks,
  edit: ApprovalMessageEdit
) =>
  confirmedEdit(
    sinks,
    edit.channelMessageId,
    sinks.transcript.editBillyApprovals(
      edit.channelMessageId,
      edit.turnApprovals
        .filter(
          ({ channelMessageId }) => channelMessageId === edit.channelMessageId
        )
        .map(transcriptApprovalOf)
    )
  );

const editedUndoMessage = (sinks: TranscriptSinks, edit: UndoMessageEdit) =>
  confirmedEdit(
    sinks,
    edit.channelMessageId,
    sinks.transcript.editBillyText(
      edit.channelMessageId,
      textWithUndoneLines(edit.text, edit.undoOffers),
      undoButtonsOf(edit.undoOffers)
    )
  );

const sentText = (sinks: TranscriptSinks, message: OutgoingMessage) =>
  storedThenSynced(
    sinks,
    sinks.transcript.appendBillyText(appChannelName, message.text, {
      repliedToChannelMessageId: message.inReplyTo,
      pageId: message.asksAboutPageId,
      undoButtons: buttonsOfOffers(message.undoOffers),
    }),
    ({ itemId }) => itemId
  ).pipe(
    Effect.map((delivery): Delivery =>
      delivery._tag === "Confirmed"
        ? { ...delivery, ...undoMessagesOf(message, delivery.channelMessageId) }
        : delivery
    )
  );

const storedAlbum = (sinks: TranscriptSinks, album: OutgoingAlbum) =>
  sinks.transcript.appendBillyAlbum(appChannelName, album).pipe(
    Effect.tap(() => transcriptChanged(sinks)),
    Effect.map((items): Delivery => {
      const itemIds = items.map(({ itemId }) => itemId);
      return {
        _tag: "Confirmed",
        channelMessageId: itemIds.at(-1) ?? "",
        earlierChannelMessageIds: itemIds.slice(0, -1),
      };
    }),
    Effect.catchCause(failedAsNotStored)
  );

export const mobileChannelOf = (sinks: TranscriptSinks): Channel["Service"] => {
  const { transcript, sockets } = sinks;
  return {
    name: appChannelName,
    send: (message) => sentText(sinks, message),
    sendWithApprovals: (message) => storedApprovalMessage(sinks, message),
    editApprovalMessage: (edit) => editedApprovalMessage(sinks, edit),
    editUndoMessage: (edit) => editedUndoMessage(sinks, edit),
    showLineSelection: ({ channelMessageId }) =>
      Effect.succeed<Delivery>({ _tag: "Confirmed", channelMessageId }),
    sendDocument: (document) =>
      storedThenSynced(
        sinks,
        transcript.appendBillyDocument(appChannelName, document),
        ({ itemId }) => itemId
      ),
    sendFile: (file) =>
      storedThenSynced(
        sinks,
        transcript.appendBillyFile(appChannelName, file),
        ({ itemId }) => itemId
      ),
    sendPicture: (picture) =>
      storedThenSynced(
        sinks,
        transcript.appendBillyPicture(appChannelName, picture),
        ({ itemId }) => itemId
      ),
    sendAlbum: (album) => storedAlbum(sinks, album),
    sendPageCard: (card) =>
      storedThenSynced(
        sinks,
        transcript.appendPageCard(appChannelName, shownPageCardOf(card)),
        ({ itemId }) => itemId
      ),
    sendOwnerProofLink: (link) =>
      storedThenSynced(
        sinks,
        transcript.appendOwnerProofLink(appChannelName, link),
        ({ itemId }) => itemId
      ),
    showsOwnerProofLinks: true,
    answerPress: ({ pressId, notice }) =>
      sockets.notify({
        _tag: "PressAnswered",
        pressId,
        ...(notice === undefined ? {} : { notice }),
      }),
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
