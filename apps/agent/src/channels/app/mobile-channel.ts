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
  OutgoingApprovalMessage,
  ShownApproval,
} from "../channel.ts";
import { allowedReactionFor, reactionChoices } from "../reactions.ts";
import { TypingNotShown } from "../typing-not-shown.ts";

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
    Effect.tap(() => transcriptChanged(sinks.sockets)),
    Effect.map((item): Delivery => ({
      _tag: "Confirmed",
      channelMessageId: channelMessageIdOf(item),
    })),
    Effect.catchCause(failedAsNotStored)
  );

const notEdited: FailedDelivery = {
  _tag: "Failed",
  reason: "The Display transcript has no Approval message to edit",
};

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
      message.text,
      message.approvals.map(requestedApprovalOf)
    )
    .pipe(
      Effect.tap(() => transcriptChanged(sinks.sockets)),
      Effect.map(({ textItem, approvalsItem }): ApprovalDelivery => ({
        _tag: "Confirmed",
        channelMessageId: approvalsItem.itemId,
        ...Option.match(textItem, {
          onNone: () => ({}),
          onSome: ({ itemId }) => ({ earlierChannelMessageIds: [itemId] }),
        }),
        approvalMessages: message.approvals.map(({ pendingApprovalId }) => ({
          pendingApprovalId,
          channelMessageId: approvalsItem.itemId,
        })),
      })),
      Effect.catchCause(failedAsNotStored)
    );

const editedApprovalMessage = (
  sinks: TranscriptSinks,
  edit: ApprovalMessageEdit
) =>
  sinks.transcript
    .editBillyApprovals(
      edit.channelMessageId,
      edit.turnApprovals
        .filter(
          ({ channelMessageId }) => channelMessageId === edit.channelMessageId
        )
        .map(transcriptApprovalOf)
    )
    .pipe(
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.succeed<Delivery>(notEdited),
          onSome: () =>
            transcriptChanged(sinks.sockets).pipe(
              Effect.as<Delivery>({
                _tag: "Confirmed",
                channelMessageId: edit.channelMessageId,
              })
            ),
        })
      ),
      Effect.catchCause(failedAsNotStored)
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
    sendWithApprovals: (message) => storedApprovalMessage(sinks, message),
    editApprovalMessage: (edit) => editedApprovalMessage(sinks, edit),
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
